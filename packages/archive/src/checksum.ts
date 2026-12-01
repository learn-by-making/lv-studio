/**
 * SHA-256 over the exact bytes of a file.
 *
 * Why a checksum at all: a file that was sent is a record of what someone
 * received. The checksum is what turns "we think this is the file" into
 * "this is demonstrably the file" — and it catches the case nobody expects,
 * where a colleague opened the evidence in Excel and saved it.
 *
 * WebCrypto, so this runs unchanged in the browser and in Node.
 */

/** The text encoder used for everything written as UTF-8. */
const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256(bytes: Uint8Array | ArrayBuffer): Promise<string> {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  // Copy into a fresh buffer: a view into a larger buffer would hash too much.
  const digest = await crypto.subtle.digest('SHA-256', data.slice().buffer as ArrayBuffer);
  return toHex(digest);
}

/** Byte length of what will really be written. */
export function byteLengthOfBytes(bytes: Uint8Array): number {
  return bytes.byteLength;
}

export async function sha256Text(text: string): Promise<string> {
  return sha256(encoder.encode(text));
}

export function byteLengthOf(text: string): number {
  return encoder.encode(text).length;
}

/** True when a file still matches what was recorded for it. */
export function matchesChecksum(recorded: string, actual: string): boolean {
  return recorded.length > 0 && recorded === actual;
}
