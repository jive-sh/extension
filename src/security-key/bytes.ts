/** Standard base64 and base64url. Kept here so the page script does not import the daemon. */

export const bytesToBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
};

export type ReadBytes = { readonly _tag: "Read"; readonly bytes: Uint8Array } | { readonly _tag: "Rejected" };

export const readBase64 = (value: string): ReadBytes => {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return { _tag: "Read", bytes };
  } catch {
    return { _tag: "Rejected" };
  }
};
