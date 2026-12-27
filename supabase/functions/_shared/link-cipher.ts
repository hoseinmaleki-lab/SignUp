// Seals invitation tokens so that an organizer can copy the same link again. The database
// stores the sealed copy and never sees the key.

const IV_BYTES = 12;

export type LinkKey = CryptoKey;

/** Reads the 32-byte base64 key. Fails before anything is stored if it is missing or wrong. */
export async function importLinkKey(base64: string | undefined): Promise<LinkKey> {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = Uint8Array.from(atob(base64 ?? ''), (char) => char.charCodeAt(0));
  } catch {
    bytes = new Uint8Array();
  }
  if (bytes.length !== 32) throw new Error('INVITATION_TOKEN_KEY must be 32 bytes as base64');
  return await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** 32 random bytes as unpadded base64url. */
export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

/** AES-256-GCM. The token's hash is bound in, so a copy moved to another row will not open. */
export async function sealToken(token: string, hashHex: string, key: LinkKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(hashHex) },
    key,
    new TextEncoder().encode(token),
  );
  return toHex(iv) + toHex(new Uint8Array(sealed));
}

/** Returns null when the copy was sealed with another key or has been altered. */
export async function openToken(
  cipherHex: string,
  hashHex: string,
  key: LinkKey,
): Promise<string | null> {
  const bytes = fromHex(cipherHex);
  try {
    const token = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: bytes.slice(0, IV_BYTES),
        additionalData: new TextEncoder().encode(hashHex),
      },
      key,
      bytes.slice(IV_BYTES),
    );
    return new TextDecoder().decode(token);
  } catch {
    return null;
  }
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}
