import { expect, test } from "bun:test";
import { Effect } from "effect";
import type { DaemonResponse } from "@jive-sh/jive";
import { DaemonUnreachable, type IDaemonClient } from "../src/daemon-client/interface";
import { accountText, loadConnectables } from "../src/panel/connections";

const daemonThat = (answer: DaemonResponse | "unreachable"): IDaemonClient => ({
  *request() {
    if (answer === "unreachable") return yield* new DaemonUnreachable({ reason: "the daemon isn't running" });
    return answer;
  },
});
const load = (answer: DaemonResponse | "unreachable") => Effect.runPromise(loadConnectables(daemonThat(answer)));

test("offers the organizations the daemon lists", async () => {
  const organizations = ["acme", "acme-labs"];
  expect(await load({ _tag: "Connectables", organizations })).toEqual({ _tag: "Organizations", organizations });
});

test.each<{ readonly name: string; readonly answer: DaemonResponse | "unreachable"; readonly reason: string }>([
  { name: "isn't there", answer: "unreachable", reason: "the daemon isn't running" },
  { name: "is older than the request", answer: { _tag: "Failed", message: "the daemon could not read that request" }, reason: "the daemon could not read that request" },
  { name: "answers something else", answer: { _tag: "Posted" }, reason: "jive-daemon answered something else" },
])("says why when the daemon $name", async ({ answer, reason }) => {
  expect(await load(answer)).toEqual({ _tag: "Unavailable", reason });
});

test("the account field names the account, or why there is none", () => {
  expect(accountText({ _tag: "Connected", account: "octocat" })).toBe("octocat");
  expect(accountText({ _tag: "Connected", account: "octocat", previousNotEnded: "GitHub didn't answer" })).toContain("GitHub didn't answer");
  expect(accountText({ _tag: "NotConnected", reason: "declined" })).toBe("declined");
});
