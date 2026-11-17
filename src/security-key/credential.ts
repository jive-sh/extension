import { bytesToBase64Url } from "./bytes";

/** One buffer the page can hand to `instanceof` checks and to `response.clientDataJSON`. */
const bufferOf = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
};

const usePrototype = (target: object, name: string): void => {
  const constructor: unknown = Reflect.get(globalThis, name);
  if (typeof constructor !== "function") return;
  const prototype: unknown = Reflect.get(constructor, "prototype");
  if (typeof prototype === "object" && prototype !== null) Object.setPrototypeOf(target, prototype);
};

interface CredentialFields {
  readonly credentialId: Uint8Array;
  readonly clientDataJSON: Uint8Array;
  readonly authenticatorData: Uint8Array;
  readonly signature: Uint8Array;
}

const idFields = (credentialId: Uint8Array) => ({
  id: bytesToBase64Url(credentialId),
  rawId: bufferOf(credentialId),
  type: "public-key",
  authenticatorAttachment: "cross-platform",
  getClientExtensionResults: () => ({}),
});

/**
 * Own methods, not the browser's. Setting the response's prototype makes `instanceof` succeed, and the browser's
 * methods then throw because this object has none of their internal slots. A page that calls them, as the WebAuthn
 * guide does after `credentials.create`, would fail the ceremony.
 */
const responseMethods = (authenticatorData: Uint8Array) => ({
  getTransports: (): ReadonlyArray<string> => [],
  getAuthenticatorData: () => bufferOf(authenticatorData),
});

/** A `PublicKeyCredential` whose `response` is an assertion. The page posts it the way it already posts a credential. */
export const assertionCredential = (input: CredentialFields) => {
  const response = {
    clientDataJSON: bufferOf(input.clientDataJSON),
    authenticatorData: bufferOf(input.authenticatorData),
    signature: bufferOf(input.signature),
    userHandle: null,
    ...responseMethods(input.authenticatorData),
  };
  const credential = {
    ...idFields(input.credentialId),
    response,
    toJSON: () => ({
      id: bytesToBase64Url(input.credentialId),
      rawId: bytesToBase64Url(input.credentialId),
      type: "public-key",
      authenticatorAttachment: "cross-platform",
      response: {
        clientDataJSON: bytesToBase64Url(input.clientDataJSON),
        authenticatorData: bytesToBase64Url(input.authenticatorData),
        signature: bytesToBase64Url(input.signature),
        userHandle: null,
      },
      clientExtensionResults: {},
    }),
  };
  usePrototype(credential, "PublicKeyCredential");
  usePrototype(response, "AuthenticatorAssertionResponse");
  return credential;
};

/** A `PublicKeyCredential` whose `response` is an attestation, `fmt` none, already wrapped in `attestationObject`. */
/**
 * SubjectPublicKeyInfo for the P-256 key at the end of attested authenticator data, or null when those bytes are
 * not that key. `getPublicKey` returns null in that case, which is what the browser returns when it cannot
 * extract one.
 */
const spkiFromAuthenticatorData = (authenticatorData: Uint8Array): ArrayBuffer | null => {
  const suffix = 70;
  if (authenticatorData.length < suffix) return null;
  const start = authenticatorData.length - suffix;
  const marker = authenticatorData[start];
  const xHead = authenticatorData[start + 1];
  const xLength = authenticatorData[start + 2];
  const yMarker = authenticatorData[start + 35];
  const yHead = authenticatorData[start + 36];
  const yLength = authenticatorData[start + 37];
  if (marker !== 0x21 || xHead !== 0x58 || xLength !== 0x20 || yMarker !== 0x22 || yHead !== 0x58 || yLength !== 0x20) return null;
  const spki = new Uint8Array(91);
  spki.set(Uint8Array.from([
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
    0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
  ]), 0);
  spki[26] = 0x04;
  spki.set(authenticatorData.subarray(start + 3, start + 35), 27);
  spki.set(authenticatorData.subarray(start + 38, start + 70), 59);
  return bufferOf(spki);
};

export const attestationCredential = (input: CredentialFields & { readonly attestationObject: Uint8Array }) => {
  const response = {
    clientDataJSON: bufferOf(input.clientDataJSON),
    attestationObject: bufferOf(input.attestationObject),
    ...responseMethods(input.authenticatorData),
    getPublicKey: (): ArrayBuffer | null => spkiFromAuthenticatorData(input.authenticatorData),
    getPublicKeyAlgorithm: () => -7,
  };
  const credential = {
    ...idFields(input.credentialId),
    response,
    toJSON: () => ({
      id: bytesToBase64Url(input.credentialId),
      rawId: bytesToBase64Url(input.credentialId),
      type: "public-key",
      authenticatorAttachment: "cross-platform",
      response: {
        clientDataJSON: bytesToBase64Url(input.clientDataJSON),
        attestationObject: bytesToBase64Url(input.attestationObject),
      },
      clientExtensionResults: {},
    }),
  };
  usePrototype(credential, "PublicKeyCredential");
  usePrototype(response, "AuthenticatorAttestationResponse");
  return credential;
};
