import { Effect, Result } from "effect";
import type { DaemonResponse } from "@jive-sh/jive";
import { daemonClientLayer } from "../daemon-client/impl";
import { DaemonClient } from "../daemon-client/interface";
import { SECURITY_KEY_SOURCE, isSecurityKeyPageAsk, type SecurityKeyPageAsk, type SecurityKeyPageReply } from "./messages";

/**
 * The service worker is the only extension page that can call `connectNative`. It asks `jive-daemon` to sign and
 * sends the answer back to the content script. Anything other than `SecurityKeyAnswer` declines, and the page then
 * calls the browser's own `navigator.credentials`.
 */

const replyFor = (response: DaemonResponse): SecurityKeyPageReply => {
  if (response._tag !== "SecurityKeyAnswer") return { source: SECURITY_KEY_SOURCE, requestId: "", declined: true };
  return {
    source: SECURITY_KEY_SOURCE,
    requestId: "",
    answer: {
      credentialId: response.credentialId,
      clientDataJSON: response.clientDataJSON,
      authenticatorData: response.authenticatorData,
      signature: response.signature,
      ...(response.attestationObject === undefined ? {} : { attestationObject: response.attestationObject }),
    },
  };
};

const answer = Effect.fn(function* (asked: SecurityKeyPageAsk) {
  const daemon = yield* DaemonClient;
  const response = yield* daemon.request({
    _tag: "AnswerSecurityKey",
    kind: asked.kind,
    challenge: asked.challenge,
    rpId: asked.rpId,
    origin: asked.origin,
    crossOrigin: asked.crossOrigin,
  });
  const reply = replyFor(response);
  if ("declined" in reply) return { source: SECURITY_KEY_SOURCE, requestId: asked.requestId, declined: true };
  return { ...reply, requestId: asked.requestId };
});

chrome.action.onClicked.addListener(() => {
  void chrome.tabs.create({ url: chrome.runtime.getURL("panel.html") });
});

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (!isSecurityKeyPageAsk(message)) return false;
  const asked = message;
  void Effect.runPromise(answer(asked).pipe(Effect.provide(daemonClientLayer), Effect.result)).then((result) => {
    if (Result.isSuccess(result)) sendResponse(result.success);
    else sendResponse({ source: SECURITY_KEY_SOURCE, requestId: asked.requestId, declined: true });
  });
  return true;
});
