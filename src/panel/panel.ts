import { Effect, pipe } from "effect";
import { connect as github } from "jive-connector-git-host-github/connect";
import { connectSystem } from "../connect/connect-system";
import { browserConnectHostLayer } from "../connect-host/impl";
import { BrowserConnectHost, REDIRECT_PERMISSIONS } from "../connect-host/interface";
import { daemonClientLayer } from "../daemon-client/impl";
import { DaemonClient } from "../daemon-client/interface";
import { accountText, loadConnectables } from "./connections";

/**
 * Chrome closes a popup when it opens the permission prompt, so the panel runs as a separate page.
 * The click starts one GitHub sign-in for all eligible organizations.
 */
const runInBrowser = <A>(effect: Effect.Effect<A, never, BrowserConnectHost | DaemonClient>): Promise<A> =>
  Effect.runPromise(pipe(effect, Effect.provide(browserConnectHostLayer), Effect.provide(daemonClientLayer)));

const field = (id: string): HTMLElement => document.getElementById(id)!;
const organizationField = field("organizations");
const accountField = field("account");
const button = field("connect") as HTMLButtonElement;

const show = (text: string): void => {
  accountField.textContent = text;
};

button.addEventListener("click", () => {
  button.disabled = true;
  void chrome.permissions.request({ origins: [...REDIRECT_PERMISSIONS] }).then(async (granted) => {
    if (!granted) { show("Chrome's permission was declined"); return; }
    show("Waiting for GitHub");
    const outcome = await runInBrowser(Effect.gen(function* () {
      return yield* connectSystem({ connect: github, host: yield* BrowserConnectHost, daemon: yield* DaemonClient });
    }));
    show(accountText(outcome));
  }).catch(() => show("Could not start GitHub sign-in")).finally(() => {
    button.disabled = false;
  });
});

void runInBrowser(Effect.gen(function* () { return yield* loadConnectables(yield* DaemonClient); })).then((loaded) => {
  if (loaded._tag === "Unavailable") { show(loaded.reason); return; }
  organizationField.textContent = loaded.organizations.join(", ");
  button.disabled = loaded.organizations.length === 0;
  show(button.disabled ? "No organization you own is bound to a GitHub account" : "Ready to connect");
});
