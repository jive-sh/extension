import { SECURITY_KEY_SOURCE, isSecurityKeyPageAsk, isSecurityKeyPageReply } from "./messages";

/**
 * The isolated content script. The page script runs in the page's own world, where it cannot call `chrome`, so this
 * relays one ask to the service worker and posts the reply back. It ignores a message that is already a reply.
 * The page script is its own content script, so nothing here inserts a tag: a tag would load too late and npm's
 * page policy can refuse it.
 */

window.addEventListener("message", (event) => {
  if (event.source !== window) return;
  const data: unknown = event.data;
  if (!isSecurityKeyPageAsk(data)) return;
  chrome.runtime.sendMessage(data, (response: unknown) => {
    const failed = chrome.runtime.lastError !== undefined;
    const reply = !failed && isSecurityKeyPageReply(response) ? response : {
      source: SECURITY_KEY_SOURCE,
      requestId: data.requestId,
      declined: true,
    };
    window.postMessage(reply, window.location.origin);
  });
});
