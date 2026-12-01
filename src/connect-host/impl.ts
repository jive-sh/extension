import { Duration, Effect, Layer, pipe } from "effect";
import type { ConnectFailed, ConnectHost, ConnectPage } from "jive-abstract-connector";
import { BrowserConnectHost, REDIRECT_ADDRESSES } from "./interface";

/** How long a person may take on the system's page. */
const PERSON_LIMIT = Duration.minutes(10);
const RANDOM_BYTES = 32;

/** The part of Chrome's tabs API the host uses. */
export interface Tabs {
  create(options: { readonly url: string; readonly active: boolean }): Promise<{ readonly id?: number | undefined }>;
  get(tabId: number): Promise<{ readonly url?: string | undefined; readonly pendingUrl?: string | undefined }>;
  remove(tabId: number): Promise<void>;
  readonly onUpdated: Event<(tabId: number, change: { readonly url?: string | undefined }) => void>;
  readonly onRemoved: Event<(tabId: number) => void>;
}

interface Event<Listener> {
  addListener(listener: Listener): void;
  removeListener(listener: Listener): void;
}

const failed = (reason: string): ConnectFailed => ({ _tag: "ConnectFailed", reason });

/** One of the addresses the manifest names, or nothing: a page elsewhere is never read, whatever `match` accepts. */
const redirectAddress = (address: string | undefined): URL | null => {
  if (address === undefined || !URL.canParse(address)) return null;
  const url = new URL(address);
  return REDIRECT_ADDRESSES.includes(`${url.origin}${url.pathname}`) ? url : null;
};

/**
 * The address the system sends this tab to, read without a page ever loading there: nothing listens on it. The tab is
 * closed as soon as it is read, so the one-time code in it doesn't stay in an open tab.
 */
const redirectOf = (tabs: Tabs, tabId: number, match: (url: URL) => boolean): Effect.Effect<URL, ConnectFailed> => pipe(
  Effect.callback<URL, ConnectFailed>((resume) => {
    let done = false;
    const stop = () => {
      tabs.onUpdated.removeListener(updated);
      tabs.onRemoved.removeListener(removed);
    };
    const settle = (outcome: Effect.Effect<URL, ConnectFailed>) => {
      if (done) return;
      done = true;
      stop();
      resume(outcome);
    };
    const look = (address: string | undefined) => {
      const url = redirectAddress(address);
      if (url === null || !match(url)) return;
      settle(Effect.as(Effect.ignore(Effect.tryPromise(() => tabs.remove(tabId))), url));
    };
    const updated = (changed: number, change: { readonly url?: string | undefined }) => {
      if (changed === tabId) look(change.url);
    };
    const removed = (closed: number) => {
      if (closed === tabId) settle(Effect.fail(failed("the sign-in page was closed")));
    };
    tabs.onUpdated.addListener(updated);
    tabs.onRemoved.addListener(removed);
    // The system may have sent the tab back before the listener was there.
    void tabs.get(tabId).then(({ url, pendingUrl }) => { look(pendingUrl); look(url); }, () => settle(Effect.fail(failed("the sign-in page was closed"))));
    return Effect.sync(stop);
  }),
  Effect.timeoutOrElse({ duration: PERSON_LIMIT, orElse: () => Effect.fail(failed("nobody finished the sign-in within ten minutes")) }),
);

const noReading = Effect.fail(failed("the extension doesn't read or fill this system's pages"));

const pageOf = (tabs: Tabs, tabId: number): ConnectPage => ({
  redirectTo: (match) => redirectOf(tabs, tabId, match),
  fill: () => noReading,
  read: () => noReading,
});

const toBase64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

export const connectHostOf = (tabs: Tabs): ConnectHost => ({
  kind: "extension",
  canReadPages: false,
  open: (url) => Effect.gen(function* () {
    if (!URL.canParse(url) || new URL(url).protocol !== "https:") return yield* Effect.fail(failed("a sign-in page is opened over HTTPS only"));
    const tab = yield* Effect.tryPromise({ try: () => tabs.create({ url, active: true }), catch: () => failed("Chrome opened no tab") });
    if (tab.id === undefined) return yield* Effect.fail(failed("Chrome opened no tab"));
    return pageOf(tabs, tab.id);
  }),
  random: () => Effect.sync(() => toBase64Url(crypto.getRandomValues(new Uint8Array(RANDOM_BYTES)))),
});

export const browserConnectHostLayer = Layer.sync(BrowserConnectHost, () => connectHostOf(chrome.tabs));
