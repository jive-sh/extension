import type { DaemonRequest, DaemonResponse } from "@jive-sh/jive";
import { Context, Data, type Effect } from "effect";

/** The daemon is not running, or not installed for this browser. Carries the native host's or Chrome's reason. */
export class DaemonUnreachable extends Data.TaggedError("DaemonUnreachable")<{ readonly reason: string }> {}

/**
 * The Jive daemon, reached through Chrome native messaging (`@jive-sh/jive`'s `jive-daemon` protocol). One request, one
 * response. The extension never holds the session: every answer about it is signed in or not.
 */
export interface IDaemonClient {
  request<Tag extends DaemonRequest["_tag"]>(request: Extract<DaemonRequest, { readonly _tag: Tag }>): Effect.fn.Return<DaemonResponse, DaemonUnreachable>;
}

export class DaemonClient extends Context.Service<DaemonClient, IDaemonClient>()("DaemonClient") {}
