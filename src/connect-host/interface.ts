import { Context } from "effect";
import type { ConnectHost } from "jive-abstract-connector";

/**
 * The addresses a system may send the browser back to at the end of a sign-in, one port each. They are the only
 * addresses of a sign-in the extension can see: its host permissions are exactly these.
 */
export const REDIRECT_ADDRESSES: ReadonlyArray<string> = ["http://127.0.0.1:51739/callback"];

/** The same addresses as Chrome's match patterns: the port is named, or the permission would cover every port. */
export const REDIRECT_PERMISSIONS: ReadonlyArray<string> = REDIRECT_ADDRESSES.map((address) => `${new URL(address).origin}/*`);

/** What runs a connector's connect code in this browser. */
export class BrowserConnectHost extends Context.Service<BrowserConnectHost, ConnectHost>()("BrowserConnectHost") {}
