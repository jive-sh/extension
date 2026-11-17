import { NATIVE_HOST_NAME, NativePortMessage, PROTOCOL_VERSION, type DaemonRequest, type DaemonResponse } from "@jive-sh/jive";
import { Effect, Layer, Schema } from "effect";
import { DaemonClient, DaemonUnreachable, type IDaemonClient } from "./interface";

/** Long enough for a daemon busy reaching jive.sh, short enough that a hung one is reported. */
const REQUEST_TIMEOUT_MS = 30_000;
/** A port left open keeps the native host (and this service worker) running; close it once quiet. */
const IDLE_CLOSE_MS = 15_000;

const decodePortMessage = Schema.decodeUnknownSync(NativePortMessage);

/**
 * One native messaging port, opened on first use and closed after a quiet spell. Chrome starts a native host
 * per port, and an open port also keeps this service worker alive, which a running npm connection needs.
 */
class NativeMessagingDaemonClient implements IDaemonClient {
  private port: chrome.runtime.Port | undefined;
  private readonly waiting = new Map<string, { resolve: (response: DaemonResponse) => void; reject: (reason: string) => void }>();
  private next = 0;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;

  *request(request: DaemonRequest): Effect.fn.Return<DaemonResponse, DaemonUnreachable> {
    return yield* Effect.callback<DaemonResponse, DaemonUnreachable>((resume) => {
      const port = this.open();
      this.next += 1;
      const requestId = `${Date.now()}-${this.next}`;
      const timeout = setTimeout(() => settle(Effect.fail(new DaemonUnreachable({ reason: "the Jive daemon did not answer within 30 seconds" }))), REQUEST_TIMEOUT_MS);
      const settle = (outcome: Effect.Effect<DaemonResponse, DaemonUnreachable>) => {
        clearTimeout(timeout);
        this.waiting.delete(requestId);
        this.scheduleIdleClose();
        resume(outcome);
      };
      this.waiting.set(requestId, {
        resolve: (response) => settle(Effect.succeed(response)),
        reject: (reason) => settle(Effect.fail(new DaemonUnreachable({ reason }))),
      });
      if (this.idleTimer !== undefined) clearTimeout(this.idleTimer);
      port.postMessage({ protocolVersion: PROTOCOL_VERSION, requestId, request });
    });
  }

  private open(): chrome.runtime.Port {
    if (this.port !== undefined) return this.port;
    const port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
    port.onMessage.addListener((raw: unknown) => {
      let message: NativePortMessage;
      try {
        message = decodePortMessage(raw);
      } catch {
        return; // Not of this protocol; nothing in it is trusted.
      }
      if ("_tag" in message) this.failAll(message.message);
      else this.waiting.get(message.requestId)?.resolve(message.response);
    });
    port.onDisconnect.addListener(() => {
      this.port = undefined;
      // `lastError` names why Chrome could not start the host: not installed for this browser, most often.
      const reason = chrome.runtime.lastError?.message;
      this.failAll(reason === undefined ? "the Jive daemon closed the connection" : `Chrome could not reach the Jive daemon: ${reason}`);
    });
    this.port = port;
    return port;
  }

  private failAll(reason: string): void {
    for (const pending of [...this.waiting.values()]) pending.reject(reason);
    this.waiting.clear();
  }

  private scheduleIdleClose(): void {
    if (this.waiting.size > 0) return;
    if (this.idleTimer !== undefined) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.waiting.size === 0) {
        this.port?.disconnect();
        this.port = undefined;
      }
    }, IDLE_CLOSE_MS);
  }
}

export const daemonClientLayer = Layer.sync(DaemonClient, () => new NativeMessagingDaemonClient());
