import { Effect, Result } from "effect";
import type { IDaemonClient } from "../daemon-client/interface";
import type { Connection } from "../connect/connect-system";

export type Connectables =
  | { readonly _tag: "Organizations"; readonly organizations: ReadonlyArray<string> }
  | { readonly _tag: "Unavailable"; readonly reason: string };

/** Which organizations the panel offers, from jive-daemon. */
export const loadConnectables = (daemon: IDaemonClient): Effect.Effect<Connectables> => Effect.gen(function* () {
  const answer = yield* Effect.result(Effect.gen(() => daemon.request({ _tag: "ListConnectable", system: "github" })));
  if (Result.isFailure(answer)) return { _tag: "Unavailable", reason: answer.failure.reason };
  switch (answer.success._tag) {
    case "Connectables": return { _tag: "Organizations", organizations: answer.success.organizations };
    case "Failed": return { _tag: "Unavailable", reason: answer.success.message };
    default: return { _tag: "Unavailable", reason: "jive-daemon answered something else" };
  }
});

/** The account field: who it is connected as, or why it isn't. */
export const accountText = (connection: Connection): string => {
  if (connection._tag === "NotConnected") return connection.reason;
  return connection.previousNotEnded === undefined ? connection.account : `${connection.account} (earlier sign-in not ended: ${connection.previousNotEnded})`;
};
