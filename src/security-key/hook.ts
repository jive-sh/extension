import { assertionCredential, attestationCredential } from "./credential";

/**
 * Wraps `credentials.create` and `credentials.get` only when the call carries `publicKey`. A password-manager call
 * has none and is left alone. When the ask is declined, or no repository was prepared, the original call runs, so a
 * person's own passkey prompt still appears.
 */

interface CredentialBytes {
  readonly credentialId: Uint8Array;
  readonly clientDataJSON: Uint8Array;
  readonly authenticatorData: Uint8Array;
  readonly signature: Uint8Array;
}

export type SecurityKeyMaterial =
  | (CredentialBytes & { readonly kind: "get" })
  | (CredentialBytes & { readonly kind: "create"; readonly attestationObject: Uint8Array });

export type SecurityKeyAskResult = { readonly declined: true } | { readonly declined: false; readonly material: SecurityKeyMaterial };

export interface SecurityKeyAskInput {
  readonly kind: "create" | "get";
  readonly challenge: Uint8Array;
  readonly rpId: string;
  readonly origin: string;
  readonly crossOrigin: boolean;
}

const bytesOf = (buffer: ArrayBuffer | ArrayBufferView): Uint8Array => {
  if (ArrayBuffer.isView(buffer)) return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  return new Uint8Array(buffer);
};

const challengeOf = (challenge: ArrayBuffer | ArrayBufferView | undefined): { readonly _tag: "Read"; readonly bytes: Uint8Array } | { readonly _tag: "Missing" } =>
  challenge === undefined ? { _tag: "Missing" } : { _tag: "Read", bytes: bytesOf(challenge) };

/** The page's `publicKey` fields this hook reads. Anything else is left for the original call. */
const publicKeyOf = (options: unknown): {
  readonly challenge: ArrayBuffer | ArrayBufferView | undefined;
  readonly rpId: string | undefined;
  readonly relyingPartyId: string | undefined;
} | undefined => {
  if (typeof options !== "object" || options === null || !("publicKey" in options)) return undefined;
  const publicKey = options.publicKey;
  if (typeof publicKey !== "object" || publicKey === null) return undefined;
  const challenge = "challenge" in publicKey && (publicKey.challenge instanceof ArrayBuffer || ArrayBuffer.isView(publicKey.challenge))
    ? publicKey.challenge
    : undefined;
  const rpId = "rpId" in publicKey && typeof publicKey.rpId === "string" ? publicKey.rpId : undefined;
  const relyingParty = "rp" in publicKey && typeof publicKey.rp === "object" && publicKey.rp !== null ? publicKey.rp : undefined;
  const relyingPartyId = relyingParty !== undefined && "id" in relyingParty && typeof relyingParty.id === "string" ? relyingParty.id : undefined;
  return { challenge, rpId, relyingPartyId };
};

export const installSecurityKeyHook = <CreateOptions, GetOptions>(input: {
  readonly credentials: {
    create: (options?: CreateOptions) => Promise<unknown>;
    get: (options?: GetOptions) => Promise<unknown>;
  };
  readonly ask: (input: SecurityKeyAskInput) => Promise<SecurityKeyAskResult>;
  readonly origin: string;
  readonly pageHost: string;
  readonly crossOrigin: boolean;
}): void => {
  const originalCreate = input.credentials.create.bind(input.credentials);
  const originalGet = input.credentials.get.bind(input.credentials);

  const answered = async (asked: SecurityKeyAskInput): Promise<{ readonly present: false } | { readonly present: true; readonly credential: unknown }> => {
    const result = await input.ask(asked);
    if (result.declined || result.material.kind !== asked.kind) return { present: false };
    if (result.material.kind === "get") return { present: true, credential: assertionCredential(result.material) };
    return { present: true, credential: attestationCredential(result.material) };
  };

  input.credentials.create = async (options) => {
    const publicKey = publicKeyOf(options);
    const challenge = challengeOf(publicKey?.challenge);
    const rpId = publicKey?.relyingPartyId;
    if (publicKey === undefined || challenge._tag === "Missing" || rpId === undefined || rpId.length === 0) return originalCreate(options);
    const produced = await answered({ kind: "create", challenge: challenge.bytes, rpId, origin: input.origin, crossOrigin: input.crossOrigin });
    return produced.present ? produced.credential : originalCreate(options);
  };

  input.credentials.get = async (options) => {
    const publicKey = publicKeyOf(options);
    const challenge = challengeOf(publicKey?.challenge);
    if (publicKey === undefined || challenge._tag === "Missing") return originalGet(options);
    const named = publicKey.rpId;
    const rpId = named !== undefined && named.length > 0 ? named : input.pageHost;
    const produced = await answered({ kind: "get", challenge: challenge.bytes, rpId, origin: input.origin, crossOrigin: input.crossOrigin });
    return produced.present ? produced.credential : originalGet(options);
  };
};
