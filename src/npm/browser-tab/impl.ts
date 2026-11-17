import { Duration, Effect, Layer } from "effect";
import { PAGE_STEPS_GLOBAL, type StepArgs, type StepName, type StepOutcome, type StepValue } from "../step-outcome";
import { BrowserTabs, StepStopped, type IBrowserTabs, type NpmTab, type StepProgress } from "./interface";

const LOOK_INTERVAL = Duration.seconds(1);
const NOT_YET_LIMIT_MS = 20_000;
const PERSON_LIMIT_MS = 10 * 60_000;
const PAGE_STEPS_FILE = "npm-steps.js";

/** Chrome's tabs and scripting APIs. Promise interop for them lives here and nowhere else. */
const chromeCall = <A>(step: string, run: () => Promise<A>): Effect.Effect<A, StepStopped> => Effect.tryPromise({
  try: run,
  catch: (cause) => new StepStopped({ step, kind: "tabClosed", reason: `Chrome refused: ${cause instanceof Error ? cause.message : String(cause)}`, found: [] }),
});

/** Runs one look of a step in the tab. A page between navigations can't be scripted; that is a `NotYet`. */
function look<S extends StepName>(tab: NpmTab, step: S, args: StepArgs<S>): Effect.Effect<StepOutcome<StepValue<S>>, StepStopped> {
  return Effect.gen(function* () {
    const alive = yield* Effect.promise(() => chrome.tabs.get(tab.tabId).then(() => true, () => false));
    if (!alive) return yield* new StepStopped({ step, kind: "tabClosed", reason: "the npm tab was closed", found: [] });
    const results = yield* Effect.promise(async () => {
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.tabId }, files: [PAGE_STEPS_FILE] });
        return await chrome.scripting.executeScript({
          target: { tabId: tab.tabId },
          func: (global: string, name: string, stepArgs: unknown) =>
            (globalThis as unknown as Record<string, Record<string, (a: unknown) => unknown>>)[global]![name]!(stepArgs),
          args: [PAGE_STEPS_GLOBAL, step, args],
        });
      } catch {
        return undefined;
      }
    });
    const result = results?.[0]?.result as StepOutcome<StepValue<S>> | undefined;
    return result ?? { _tag: "NotYet" };
  });
}

class ChromeBrowserTabs implements IBrowserTabs {
  *open(url: string): Effect.fn.Return<NpmTab, StepStopped> {
    const tab = yield* chromeCall("open npm", () => chrome.tabs.create({ url, active: true }));
    if (tab.id === undefined) return yield* new StepStopped({ step: "open npm", kind: "tabClosed", reason: "Chrome opened no tab", found: [] });
    return { tabId: tab.id };
  }

  *navigate(tab: NpmTab, url: string): Effect.fn.Return<void, StepStopped> {
    yield* chromeCall("open npm", () => chrome.tabs.update(tab.tabId, { url, active: true }));
  }

  *drive<S extends StepName>(input: {
    readonly tab: NpmTab;
    readonly step: S;
    readonly args: () => StepArgs<S>;
    readonly onProgress: (progress: StepProgress) => Effect.Effect<void>;
    readonly onClicked?: (clicked: string) => void;
  }): Effect.fn.Return<StepValue<S>, StepStopped> {
    const started = Date.now();
    let lastProgress = Date.now();
    let waitingFor: string | undefined;
    while (true) {
      const outcome = yield* look(input.tab, input.step, input.args());
      switch (outcome._tag) {
        case "Done":
          if (waitingFor !== undefined) yield* input.onProgress({ _tag: "Working" });
          return outcome.value;
        case "Progressed":
          input.onClicked?.(outcome.clicked);
          lastProgress = Date.now();
          break;
        case "WaitingForPerson":
          if (waitingFor !== outcome.what) yield* input.onProgress({ _tag: "WaitingForPerson", what: outcome.what });
          waitingFor = outcome.what;
          lastProgress = Date.now();
          if (Date.now() - started > PERSON_LIMIT_MS) {
            return yield* new StepStopped({ step: input.step, kind: "timedOut", reason: `waited ten minutes for: ${outcome.what}`, found: [] });
          }
          break;
        case "NotYet":
          if (Date.now() - lastProgress > NOT_YET_LIMIT_MS) {
            const outline = yield* look(input.tab, "outline", {});
            return yield* new StepStopped({
              step: input.step,
              kind: "timedOut",
              reason: "the page never showed what this step looks for",
              found: outline._tag === "Done" ? outline.value as ReadonlyArray<string> : [],
            });
          }
          break;
        case "Failed":
          return yield* new StepStopped({ step: input.step, kind: "failed", reason: outcome.reason, found: outcome.found });
        case "Mismatch":
          return yield* new StepStopped({ step: input.step, kind: "mismatch", reason: `expected ${outcome.reason}`, found: outcome.found });
      }
      if (outcome._tag !== "WaitingForPerson" && waitingFor !== undefined) {
        waitingFor = undefined;
        yield* input.onProgress({ _tag: "Working" });
      }
      yield* Effect.sleep(LOOK_INTERVAL);
    }
  }
}

export const browserTabsLayer = Layer.succeed(BrowserTabs, new ChromeBrowserTabs());
