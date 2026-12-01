import { Effect, Schema } from "effect";
import type { Connect, ConnectHost } from "jive-abstract-connector";
import { OneTimeCode } from "@jive-sh/jive";
import type { IDaemonClient } from "../daemon-client/interface";

/** What a connection's row shows once it was started. */
export type Connection =
  | { readonly _tag: "Connected"; readonly account: string; readonly previousNotEnded?: string }
  | { readonly _tag: "NotConnected"; readonly reason: string };

const decodeOneTimeCode = Schema.decodeUnknownEffect(Schema.fromJsonString(OneTimeCode));

const notConnected = (reason: string): Connection => ({ _tag: "NotConnected", reason });

/**
 * Connects the session account: the connector's own connect code in this browser, then its one-time code to jive-daemon.
 * Nothing but a one-time code is sent on, and nothing here keeps it.
 */
export const connectSystem = ({ connect, host, daemon }: {
  readonly connect: Connect;
  readonly host: ConnectHost;
  readonly daemon: IDaemonClient;
}): Effect.Effect<Connection> => Effect.gen(function* () {
  const brought = yield* Effect.result(connect.run(host));
  if (brought._tag === "Failure") return notConnected(brought.failure.reason);
  const oneTimeCode = yield* Effect.result(decodeOneTimeCode(brought.success.blob));
  // The decode error quotes what it was given, so none of it is shown.
  if (oneTimeCode._tag === "Failure") return notConnected("the connect code brought something other than a one-time code");
  const answer = yield* Effect.result(Effect.gen(() => daemon.request({ _tag: "ConnectSystem", system: "github", oneTimeCode: oneTimeCode.success })));
  if (answer._tag === "Failure") return notConnected(answer.failure.reason);
  switch (answer.success._tag) {
    case "SystemConnected": return { _tag: "Connected", account: answer.success.account, ...(answer.success.previousNotEnded === undefined ? {} : { previousNotEnded: answer.success.previousNotEnded }) };
    case "SystemNotConnected": return notConnected(answer.success.reason);
    case "Failed": return notConnected(answer.success.message);
    default: return notConnected("jive-daemon answered something else");
  }
});
