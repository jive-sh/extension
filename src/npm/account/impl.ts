import { Effect, Layer } from "effect";
import { BrowserTabs, type IBrowserTabs, type NpmTab, type StepStopped } from "../browser-tab/interface";
import type { TokenSpec } from "../step-outcome";
import { NpmAccount, type INpmAccount, type ReportProgress } from "./interface";

class NpmAccountInBrowser implements INpmAccount {
  constructor(private readonly tabs: IBrowserTabs, private readonly origin: string) {}

  *signedInUser(report: ReportProgress): Effect.fn.Return<{ readonly npmUser: string; readonly tab: NpmTab }, StepStopped> {
    const tab = yield* this.tabs.open(`${this.origin}/`);
    const { npmUser } = yield* this.tabs.drive({
      tab, step: "findSignedInUser", args: () => ({}), onProgress: (progress) => report("find the npm user", progress),
    });
    return { npmUser, tab };
  }

  *createToken(input: { readonly npmUser: string; readonly spec: TokenSpec; readonly report: ReportProgress }): Effect.fn.Return<string, StepStopped> {
    const onProgress = (progress: Parameters<ReportProgress>[1]) => input.report("create the access token", progress);
    // npm's docs: profile picture → Access Tokens → Generate New Token.
    const tab = yield* this.tabs.open(`${this.origin}/settings/${encodeURIComponent(input.npmUser)}/tokens/granular-access-tokens/new`);
    yield* this.tabs.drive({ tab, step: "fillTokenForm", args: () => input.spec, onProgress });
    yield* this.tabs.drive({ tab, step: "submitTokenForm", args: () => ({}), onProgress });
    const { token } = yield* this.tabs.drive({ tab, step: "readGeneratedToken", args: () => ({}), onProgress });
    return token;
  }
}

/** `origin` is https://www.npmjs.com, except in the extension's test build. */
export const npmAccountLayer = (origin: string) => Layer.effect(
  NpmAccount,
  Effect.gen(function* () {
    return new NpmAccountInBrowser(yield* BrowserTabs, origin);
  }),
);
