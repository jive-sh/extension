import { Context, type Effect } from "effect";
import type { NpmTab, StepProgress, StepStopped } from "../browser-tab/interface";
import type { TokenSpec } from "../step-outcome";

/** One stage of connecting npm, as the panel lists them. */
export type NpmStage = "find the npm user" | "create the access token";

export type ReportProgress = (stage: NpmStage, progress: StepProgress) => Effect.Effect<void>;

/**
 * The person's npm account, acted on through their own signed-in tabs on npm's website. Only what needs a
 * signed-in person's browser lives here; storing and using the results is the Jive server's job.
 */
export interface INpmAccount {
  /** Opens npm and reads who is signed in, waiting for the person to sign in if nobody is. */
  signedInUser(report: ReportProgress): Effect.fn.Return<{ readonly npmUser: string; readonly tab: NpmTab }, StepStopped>;
  /** Creates a granular access token in a new tab and returns it. The second factor is the signing passkey, answered on npm's page by the security-key hook. */
  createToken(input: { readonly npmUser: string; readonly spec: TokenSpec; readonly report: ReportProgress }): Effect.fn.Return<string, StepStopped>;
}

export class NpmAccount extends Context.Service<NpmAccount, INpmAccount>()("NpmAccount") {}
