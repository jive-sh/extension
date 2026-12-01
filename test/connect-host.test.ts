import { expect, test } from "bun:test";
import { Effect, Fiber, Result } from "effect";
import { connectHostOf, type Tabs } from "../src/connect-host/impl";
import { REDIRECT_PERMISSIONS } from "../src/connect-host/interface";

const CALLBACK = "http://127.0.0.1:51739/callback";

const chromeTabs = (current: { url?: string; pendingUrl?: string } = {}) => {
  const updated = new Set<(tabId: number, change: { readonly url?: string | undefined }) => void>();
  const removed = new Set<(tabId: number) => void>();
  const closed: Array<number> = [];
  const opened: Array<string> = [];
  const tabs: Tabs = {
    create: async ({ url }) => { opened.push(url); return { id: 7 }; },
    get: async () => current,
    remove: async (tabId) => { closed.push(tabId); },
    onUpdated: { addListener: (listener) => updated.add(listener), removeListener: (listener) => updated.delete(listener) },
    onRemoved: { addListener: (listener) => removed.add(listener), removeListener: (listener) => removed.delete(listener) },
  };
  const go = (tabId: number, url: string) => { for (const listener of [...updated]) listener(tabId, { url }); };
  const close = (tabId: number) => { for (const listener of [...removed]) listener(tabId); };
  return { tabs, go, close, closed, opened, listeners: () => updated.size + removed.size };
};

/** Opens a page, waits for its redirect while `then` happens, and answers what came of it. */
const redirect = async (browser: ReturnType<typeof chromeTabs>, then: () => void, match: (url: URL) => boolean = () => true) =>
  Effect.runPromise(Effect.gen(function* () {
    const page = yield* connectHostOf(browser.tabs).open("https://github.com/login/oauth/authorize");
    const waiting = yield* Effect.forkChild(Effect.result(page.redirectTo(match)), { startImmediately: true });
    yield* Effect.sleep("5 millis");
    then();
    const outcome = yield* Effect.result(Effect.timeout(Fiber.join(waiting), "50 millis"));
    if (Result.isFailure(outcome)) { yield* Fiber.interrupt(waiting); return "still waiting"; }
    return Result.isSuccess(outcome.success) ? outcome.success.success.href : outcome.success.failure.reason;
  }));

test("the manifest's permission is one port of this machine, never every page or every port", () => {
  expect(REDIRECT_PERMISSIONS).toEqual(["http://127.0.0.1:51739/*"]);
});

test("answers the address the tab is sent to, and closes the tab", async () => {
  const browser = chromeTabs();
  expect(await redirect(browser, () => browser.go(7, `${CALLBACK}?code=c&state=s`))).toBe(`${CALLBACK}?code=c&state=s`);
  expect(browser.closed).toEqual([7]);
  expect(browser.listeners()).toBe(0);
});

test("answers a redirect that came before it listened", async () => {
  expect(await redirect(chromeTabs({ pendingUrl: `${CALLBACK}?code=c` }), () => {})).toBe(`${CALLBACK}?code=c`);
});

test.each([
  { name: "another tab", tabId: 8, url: `${CALLBACK}?code=c` },
  { name: "another port", tabId: 7, url: "http://127.0.0.1:3000/callback?code=c" },
  { name: "another path", tabId: 7, url: "http://127.0.0.1:51739/other?code=c" },
  { name: "a host whose name starts the same", tabId: 7, url: "http://127.0.0.1:51739.example.com/callback" },
  { name: "the system's own page", tabId: 7, url: "https://github.com/callback?code=c" },
])("reads nothing from $name, whatever the connect code accepts", async ({ tabId, url }) => {
  const browser = chromeTabs();
  expect(await redirect(browser, () => browser.go(tabId, url))).toBe("still waiting");
  expect(browser.closed).toEqual([]);
  expect(browser.listeners()).toBe(0);
});

test("keeps waiting for an address the connect code doesn't accept", async () => {
  const browser = chromeTabs();
  expect(await redirect(browser, () => browser.go(7, `${CALLBACK}?x=1`), (url) => url.searchParams.has("code"))).toBe("still waiting");
});

test("stops when the person closes the page", async () => {
  const browser = chromeTabs();
  expect(await redirect(browser, () => browser.close(7))).toBe("the sign-in page was closed");
  expect(browser.listeners()).toBe(0);
});

test("opens no page that isn't HTTPS", async () => {
  const browser = chromeTabs();
  const result = await Effect.runPromise(Effect.result(connectHostOf(browser.tabs).open("http://github.com/")));
  expect(Result.isFailure(result)).toBe(true);
  expect(browser.opened).toEqual([]);
});

test("a random value is a PKCE verifier, and never the same twice", async () => {
  const host = connectHostOf(chromeTabs().tabs);
  const [first, second] = [await Effect.runPromise(host.random()), await Effect.runPromise(host.random())];
  expect(first).toMatch(/^[A-Za-z0-9._~-]{43,128}$/);
  expect(first).not.toBe(second);
});
