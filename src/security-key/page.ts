import { bytesToBase64Url, readBase64 } from "./bytes";
import { installSecurityKeyHook, type SecurityKeyAskResult, type SecurityKeyMaterial } from "./hook";
import { SECURITY_KEY_SOURCE, isSecurityKeyPageReply, type SecurityKeyPageAsk } from "./messages";

/**
 * Runs in the page's own JavaScript world. It asks the content script, which asks the daemon, and returns a
 * credential only when the daemon built one. Any other answer leaves `navigator.credentials` to the browser.
 */

let next = 0;

const crossOrigin = (): boolean => {
  if (window.parent === window) return false;
  try {
    return window.parent.location.origin !== window.location.origin;
  } catch {
    return true;
  }
};

const materialOf = (fields: {
  readonly credentialId: string;
  readonly clientDataJSON: string;
  readonly authenticatorData: string;
  readonly signature: string;
  readonly attestationObject?: string;
}, kind: "create" | "get"): { readonly _tag: "Read"; readonly material: SecurityKeyMaterial } | { readonly _tag: "Rejected" } => {
  const credentialId = readBase64(fields.credentialId);
  const clientDataJSON = readBase64(fields.clientDataJSON);
  const authenticatorData = readBase64(fields.authenticatorData);
  const signature = readBase64(fields.signature);
  if (credentialId._tag === "Rejected" || clientDataJSON._tag === "Rejected" || authenticatorData._tag === "Rejected" || signature._tag === "Rejected") {
    return { _tag: "Rejected" };
  }
  const shared = { credentialId: credentialId.bytes, clientDataJSON: clientDataJSON.bytes, authenticatorData: authenticatorData.bytes, signature: signature.bytes };
  if (kind === "get") return { _tag: "Read", material: { kind: "get", ...shared } };
  if (fields.attestationObject === undefined) return { _tag: "Rejected" };
  const attestationObject = readBase64(fields.attestationObject);
  if (attestationObject._tag === "Rejected") return { _tag: "Rejected" };
  return { _tag: "Read", material: { kind: "create", ...shared, attestationObject: attestationObject.bytes } };
};

const askDaemon = (input: {
  readonly kind: "create" | "get";
  readonly challenge: Uint8Array;
  readonly rpId: string;
  readonly origin: string;
  readonly crossOrigin: boolean;
}): Promise<SecurityKeyAskResult> => new Promise((resolve) => {
  next += 1;
  const requestId = `jive-${Date.now()}-${next}`;
  const finish = (result: SecurityKeyAskResult) => {
    window.removeEventListener("message", onMessage);
    resolve(result);
  };
  const onMessage = (event: MessageEvent) => {
    if (event.source !== window) return;
    const data: unknown = event.data;
    if (!isSecurityKeyPageReply(data) || data.requestId !== requestId) return;
    if ("declined" in data) {
      finish({ declined: true });
      return;
    }
    const material = materialOf(data.answer, input.kind);
    finish(material._tag === "Rejected" ? { declined: true } : { declined: false, material: material.material });
  };
  window.addEventListener("message", onMessage);
  const message: SecurityKeyPageAsk = {
    source: SECURITY_KEY_SOURCE,
    requestId,
    kind: input.kind,
    challenge: bytesToBase64Url(input.challenge),
    rpId: input.rpId,
    origin: input.origin,
    crossOrigin: input.crossOrigin,
  };
  window.postMessage(message, window.location.origin);
});

const credentials = navigator.credentials;
if (credentials !== undefined && credentials !== null) {
  installSecurityKeyHook({
    credentials,
    ask: askDaemon,
    origin: window.location.origin,
    pageHost: window.location.hostname,
    crossOrigin: crossOrigin(),
  });
}
