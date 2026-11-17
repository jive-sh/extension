import type { NpmStage } from "../npm/account/interface";

/**
 * What the panel and the background say to each other over a `chrome.runtime` port named `PANEL_PORT`. Both are
 * this extension's own pages, built from this file. Nothing here ever holds a token, a secret or a code.
 */

export const PANEL_PORT = "jive-panel";

export type PanelCommand =
  | { readonly type: "refresh" }
  | { readonly type: "signIn" }
  | { readonly type: "signOut" }
  | { readonly type: "connectNpm" };

export type SessionView =
  | { readonly _tag: "Checking" }
  | { readonly _tag: "DaemonUnreachable"; readonly reason: string }
  | { readonly _tag: "SignedOut"; readonly problem?: string }
  | { readonly _tag: "SigningIn"; readonly confirmationCode: string; readonly loginUrl: string }
  | { readonly _tag: "SignedIn"; readonly projectId: string; readonly expiresAt: string };

export const STAGES: ReadonlyArray<NpmStage | "check Jive can take the credential" | "send to Jive"> = [
  "check Jive can take the credential",
  "find the npm user",
  "create the access token",
  "send to Jive",
];
export type Stage = (typeof STAGES)[number];

export type ConnectionView =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "Running"; readonly stage: Stage; readonly waitingFor?: string }
  | { readonly _tag: "Connected"; readonly npmUser: string }
  | {
    readonly _tag: "Stopped";
    readonly stage: Stage;
    readonly reason: string;
    /** For a page that didn't match: what the step looked for, and the page's labels. */
    readonly found: ReadonlyArray<string>;
  };

export interface PanelState {
  readonly session: SessionView;
  readonly connection: ConnectionView;
}
