import { expect, test } from "bun:test";
import { Effect } from "effect";
import type { Connect, ConnectHost } from "jive-abstract-connector";
import type { DaemonResponse } from "@jive-sh/jive";
import { DaemonUnreachable, type IDaemonClient } from "../src/daemon-client/interface";
import { connectSystem } from "../src/connect/connect-system";

const oneTimeCode = { code: "c", codeVerifier: "v".repeat(43), redirectUri: "http://127.0.0.1:51739/callback" };
const host: ConnectHost = { kind: "extension", canReadPages: false, open: () => Effect.fail({ _tag: "ConnectFailed", reason: "unused" }), random: () => Effect.succeed("") };

const brings = (blob: string): Connect => ({ hosts: ["extension"], run: () => Effect.succeed({ blob, expiresAt: null, refreshable: false }) });

const daemonThat = (answer: DaemonResponse | "unreachable") => {
  const asked: Array<unknown> = [];
  const daemon: IDaemonClient = {
    *request(request) {
      asked.push(request);
      if (answer === "unreachable") return yield* new DaemonUnreachable({ reason: "the daemon isn't running" });
      return answer;
    },
  };
  return { daemon, asked };
};

const run = (connect: Connect, daemon: IDaemonClient) => Effect.runPromise(connectSystem({ connect, host, daemon }));

test("sends the one-time code to the daemon, and answers the account", async () => {
  const { daemon, asked } = daemonThat({ _tag: "SystemConnected", account: "octocat" });
  expect(await run(brings(JSON.stringify(oneTimeCode)), daemon)).toEqual({ _tag: "Connected", account: "octocat" });
  expect(asked).toEqual([{ _tag: "ConnectSystem", system: "github", oneTimeCode }]);
});

test("says when the sign-in before it still works", async () => {
  const { daemon } = daemonThat({ _tag: "SystemConnected", account: "octocat", previousNotEnded: "GitHub didn't answer" });
  expect(await run(brings(JSON.stringify(oneTimeCode)), daemon)).toEqual({ _tag: "Connected", account: "octocat", previousNotEnded: "GitHub didn't answer" });
});

test.each([
  { name: "a token", blob: "gho_token" },
  { name: "a stored credential", blob: JSON.stringify({ accessToken: "gho_token", refreshToken: null }) },
  { name: "a code without its verifier", blob: JSON.stringify({ code: "c", redirectUri: oneTimeCode.redirectUri }) },
])("sends nothing, and shows none of it, when the connect code brings $name", async ({ blob }) => {
  const { daemon, asked } = daemonThat({ _tag: "SystemConnected", account: "octocat" });
  const outcome = await run(brings(blob), daemon);
  expect(outcome).toEqual({ _tag: "NotConnected", reason: "the connect code brought something other than a one-time code" });
  expect(asked).toEqual([]);
});

test("shows why the sign-in stopped, and sends nothing", async () => {
  const { daemon, asked } = daemonThat({ _tag: "SystemConnected", account: "octocat" });
  const stopped: Connect = { hosts: ["extension"], run: () => Effect.fail({ _tag: "ConnectFailed", reason: "the sign-in was declined on GitHub's page" }) };
  expect(await run(stopped, daemon)).toEqual({ _tag: "NotConnected", reason: "the sign-in was declined on GitHub's page" });
  expect(asked).toEqual([]);
});

test("a key beside the code goes no further", async () => {
  const { daemon, asked } = daemonThat({ _tag: "SystemConnected", account: "octocat" });
  await run(brings(JSON.stringify({ ...oneTimeCode, accessToken: "gho_token" })), daemon);
  expect(JSON.stringify(asked)).not.toContain("gho_token");
});

test.each<{ readonly name: string; readonly answer: DaemonResponse | "unreachable"; readonly reason: string }>([
  { name: "the server refused", answer: { _tag: "SystemNotConnected", reason: "This account doesn't own this organization." }, reason: "This account doesn't own this organization." },
  { name: "the daemon failed", answer: { _tag: "Failed", message: "upgrade jive" }, reason: "upgrade jive" },
  { name: "the daemon isn't there", answer: "unreachable", reason: "the daemon isn't running" },
  { name: "the daemon answered something else", answer: { _tag: "Posted" }, reason: "jive-daemon answered something else" },
])("shows why when $name", async ({ answer, reason }) => {
  expect(await run(brings(JSON.stringify(oneTimeCode)), daemonThat(answer).daemon)).toEqual({ _tag: "NotConnected", reason });
});
