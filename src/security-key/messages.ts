/** The page and the content script share this source so each ignores the other's half of the exchange. */
export const SECURITY_KEY_SOURCE = "jive-security-key";

export interface SecurityKeyPageAsk {
  readonly source: typeof SECURITY_KEY_SOURCE;
  readonly requestId: string;
  readonly kind: "create" | "get";
  readonly challenge: string;
  readonly rpId: string;
  readonly origin: string;
  readonly crossOrigin: boolean;
}

export interface SecurityKeyAnswerFields {
  readonly credentialId: string;
  readonly clientDataJSON: string;
  readonly authenticatorData: string;
  readonly signature: string;
  readonly attestationObject?: string;
}

export type SecurityKeyPageReply =
  | { readonly source: typeof SECURITY_KEY_SOURCE; readonly requestId: string; readonly declined: true }
  | { readonly source: typeof SECURITY_KEY_SOURCE; readonly requestId: string; readonly answer: SecurityKeyAnswerFields };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isKind = (value: unknown): value is "create" | "get" => value === "create" || value === "get";

/** A page ask. A reply already carries `answer` or `declined`, so the bridge does not send it again. */
export const isSecurityKeyPageAsk = (value: unknown): value is SecurityKeyPageAsk => {
  if (!isRecord(value)) return false;
  if (value.source !== SECURITY_KEY_SOURCE) return false;
  if ("answer" in value || "declined" in value) return false;
  return typeof value.requestId === "string"
    && isKind(value.kind)
    && typeof value.challenge === "string"
    && typeof value.rpId === "string"
    && typeof value.origin === "string"
    && typeof value.crossOrigin === "boolean";
};

const isAnswerFields = (value: unknown): value is SecurityKeyAnswerFields => {
  if (!isRecord(value)) return false;
  return typeof value.credentialId === "string"
    && typeof value.clientDataJSON === "string"
    && typeof value.authenticatorData === "string"
    && typeof value.signature === "string"
    && (value.attestationObject === undefined || typeof value.attestationObject === "string");
};

/** A reply. An ask has neither `answer` nor `declined`, so the page does not answer itself. */
export const isSecurityKeyPageReply = (value: unknown): value is SecurityKeyPageReply => {
  if (!isRecord(value)) return false;
  if (value.source !== SECURITY_KEY_SOURCE || typeof value.requestId !== "string") return false;
  if (value.declined === true) return true;
  return isAnswerFields(value.answer);
};
