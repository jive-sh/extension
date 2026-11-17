import { expect, test } from "bun:test";
import { assertionCredential, attestationCredential } from "../src/security-key/credential";
import { installSecurityKeyHook, type SecurityKeyAskResult } from "../src/security-key/hook";
import { isSecurityKeyPageAsk, isSecurityKeyPageReply, SECURITY_KEY_SOURCE } from "../src/security-key/messages";

const bytesOf = (value: unknown): Uint8Array => {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  throw new Error("signature was not bytes");
};

const challenge = Uint8Array.from([1, 2, 3, 4]);
const material = {
  credentialId: Uint8Array.from([9]),
  clientDataJSON: Uint8Array.from([8]),
  authenticatorData: Uint8Array.from([7]),
  signature: Uint8Array.from([6]),
};

const credentialsWith = () => {
  const calls: string[] = [];
  const credentials: {
    create: (options?: { readonly publicKey?: { readonly challenge?: ArrayBuffer | ArrayBufferView; readonly rp?: { readonly id?: string } } }) => Promise<unknown>;
    get: (options?: { readonly publicKey?: { readonly challenge?: ArrayBuffer | ArrayBufferView; readonly rpId?: string } }) => Promise<unknown>;
  } = {
    create: async () => {
      calls.push("create");
      return "original-create";
    },
    get: async () => {
      calls.push("get");
      return "original-get";
    },
  };
  return { calls, credentials };
};

test("a call without publicKey reaches the original credentials", async () => {
  const { calls, credentials } = credentialsWith();
  installSecurityKeyHook({
    credentials,
    ask: async () => ({ declined: true }),
    origin: "https://www.npmjs.com",
    pageHost: "www.npmjs.com",
    crossOrigin: false,
  });
  expect(await credentials.get({})).toBe("original-get");
  expect(await credentials.create({})).toBe("original-create");
  expect(calls).toEqual(["get", "create"]);
});

test("a declined ask falls through to the original call", async () => {
  const { calls, credentials } = credentialsWith();
  installSecurityKeyHook({
    credentials,
    ask: async () => ({ declined: true }),
    origin: "https://www.npmjs.com",
    pageHost: "www.npmjs.com",
    crossOrigin: false,
  });
  const options = { publicKey: { challenge, rpId: "www.npmjs.com" } };
  expect(await credentials.get(options)).toBe("original-get");
  expect(calls).toEqual(["get"]);
});

test("an answered get does not call the original and returns the assertion bytes", async () => {
  const { calls, credentials } = credentialsWith();
  const seen: string[] = [];
  installSecurityKeyHook({
    credentials,
    ask: async (input) => {
      seen.push(input.kind);
      expect(input.challenge).toEqual(challenge);
      expect(input.rpId).toBe("www.npmjs.com");
      const result: SecurityKeyAskResult = { declined: false, material: { kind: "get", ...material } };
      return result;
    },
    origin: "https://www.npmjs.com",
    pageHost: "npmjs.com",
    crossOrigin: false,
  });
  const credential = await credentials.get({ publicKey: { challenge: challenge.buffer, rpId: "www.npmjs.com" } });
  expect(calls).toEqual([]);
  expect(seen).toEqual(["get"]);
  expect(credential).toMatchObject({ type: "public-key", authenticatorAttachment: "cross-platform" });
  if (typeof credential !== "object" || credential === null || !("response" in credential)) throw new Error("no response");
  const response = credential.response;
  if (typeof response !== "object" || response === null || !("signature" in response)) throw new Error("no signature");
  expect(bytesOf(response.signature)).toEqual(material.signature);
});

test("a get with no rpId uses the page host", async () => {
  const { credentials } = credentialsWith();
  let rpId = "";
  installSecurityKeyHook({
    credentials,
    ask: async (input) => {
      rpId = input.rpId;
      return { declined: true };
    },
    origin: "https://npmjs.com",
    pageHost: "npmjs.com",
    crossOrigin: false,
  });
  await credentials.get({ publicKey: { challenge } });
  expect(rpId).toBe("npmjs.com");
});

test("an answered create returns the attestation and does not call the original", async () => {
  const { calls, credentials } = credentialsWith();
  const attestationObject = Uint8Array.from([5, 5, 5]);
  installSecurityKeyHook({
    credentials,
    ask: async () => ({ declined: false, material: { kind: "create", ...material, attestationObject } }),
    origin: "https://www.npmjs.com",
    pageHost: "www.npmjs.com",
    crossOrigin: false,
  });
  const credential = await credentials.create({ publicKey: { challenge, rp: { id: "www.npmjs.com" } } });
  expect(calls).toEqual([]);
  if (typeof credential !== "object" || credential === null || !("toJSON" in credential) || typeof credential.toJSON !== "function") {
    throw new Error("no toJSON");
  }
  const json: unknown = credential.toJSON();
  expect(json).toMatchObject({ type: "public-key", response: { attestationObject: "BQUF" } });
});

test("assertion toJSON uses base64url and the prototypes when the constructors exist", () => {
  const credential = assertionCredential(material);
  expect(credential.getClientExtensionResults()).toEqual({});
  expect(credential.toJSON().response.userHandle).toBeNull();
  const attestation = attestationCredential({ ...material, attestationObject: Uint8Array.from([1]) });
  expect(attestation.toJSON().response.attestationObject).toBe("AQ");
});

test("attestation methods are the credential's own, so a throwing browser method is never called", () => {
  const throwing = class ThrowingAttestation {
    getTransports(): ReadonlyArray<string> {
      throw new Error("browser slot");
    }
    getAuthenticatorData(): ArrayBuffer {
      throw new Error("browser slot");
    }
    getPublicKey(): ArrayBuffer | null {
      throw new Error("browser slot");
    }
    getPublicKeyAlgorithm(): number {
      throw new Error("browser slot");
    }
  };
  const previousAttestation = Reflect.get(globalThis, "AuthenticatorAttestationResponse");
  const previousAssertion = Reflect.get(globalThis, "AuthenticatorAssertionResponse");
  Reflect.set(globalThis, "AuthenticatorAttestationResponse", throwing);
  Reflect.set(globalThis, "AuthenticatorAssertionResponse", class {
    getTransports(): ReadonlyArray<string> {
      throw new Error("browser slot");
    }
  });
  try {
    const x = Uint8Array.from({ length: 32 }, (_, index) => index);
    const y = Uint8Array.from({ length: 32 }, (_, index) => index + 32);
    const authenticatorData = Uint8Array.from([0x21, 0x58, 0x20, ...x, 0x22, 0x58, 0x20, ...y]);
    const attestation = attestationCredential({ ...material, authenticatorData, attestationObject: Uint8Array.from([1]) });
    expect(attestation.response.getTransports()).toEqual([]);
    expect(new Uint8Array(attestation.response.getAuthenticatorData())).toEqual(authenticatorData);
    expect(attestation.response.getPublicKeyAlgorithm()).toBe(-7);
    const publicKey = attestation.response.getPublicKey();
    if (publicKey === null) throw new Error("public key was not read from the authenticator data");
    const spki = new Uint8Array(publicKey);
    expect(spki.length).toBe(91);
    expect(spki[26]).toBe(0x04);
    expect(spki.subarray(27, 59)).toEqual(x);
    expect(spki.subarray(59)).toEqual(y);
    const assertion = assertionCredential({ ...material, authenticatorData });
    expect(assertion.response.getTransports()).toEqual([]);
  } finally {
    Reflect.set(globalThis, "AuthenticatorAttestationResponse", previousAttestation);
    Reflect.set(globalThis, "AuthenticatorAssertionResponse", previousAssertion);
  }
});

test("the bridge's ask is not a reply, and a reply is not an ask", () => {
  const ask = {
    source: SECURITY_KEY_SOURCE,
    requestId: "1",
    kind: "get",
    challenge: "abc",
    rpId: "www.npmjs.com",
    origin: "https://www.npmjs.com",
    crossOrigin: false,
  };
  expect(isSecurityKeyPageAsk(ask)).toBe(true);
  expect(isSecurityKeyPageReply(ask)).toBe(false);
  const reply = { source: SECURITY_KEY_SOURCE, requestId: "1", declined: true };
  expect(isSecurityKeyPageAsk(reply)).toBe(false);
  expect(isSecurityKeyPageReply(reply)).toBe(true);
});
