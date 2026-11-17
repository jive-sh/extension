import { Context, Data, type Effect } from "effect";
import type { StepArgs, StepName, StepValue } from "../step-outcome";

/** Why a step on an npm page stopped. `found` outlines the page by its labels only. */
export class StepStopped extends Data.TaggedError("StepStopped")<{
  readonly step: string;
  readonly kind: "failed" | "mismatch" | "timedOut" | "tabClosed";
  readonly reason: string;
  readonly found: ReadonlyArray<string>;
}> {}

/** What a step reports while it runs, for the panel: npm waiting on the person, or a click it made. */
export type StepProgress =
  | { readonly _tag: "WaitingForPerson"; readonly what: string }
  | { readonly _tag: "Working" };

export interface NpmTab {
  readonly tabId: number;
}

/**
 * Tabs on npm in the person's own browser, and the steps run in them. A step is run about once a second until it
 * is done or stops. While npm waits on the person (password, security key) it waits up to ten minutes; while the
 * page simply lacks what the step needs, it gives up after twenty seconds with an outline of the page.
 */
export interface IBrowserTabs {
  open(url: string): Effect.fn.Return<NpmTab, StepStopped>;
  navigate(tab: NpmTab, url: string): Effect.fn.Return<void, StepStopped>;
  drive<S extends StepName>(input: {
    readonly tab: NpmTab;
    readonly step: S;
    /** Recomputed before every look, so a step can be told what it already clicked. */
    readonly args: () => StepArgs<S>;
    readonly onProgress: (progress: StepProgress) => Effect.Effect<void>;
    readonly onClicked?: (clicked: string) => void;
  }): Effect.fn.Return<StepValue<S>, StepStopped>;
}

export class BrowserTabs extends Context.Service<BrowserTabs, IBrowserTabs>()("BrowserTabs") {}
