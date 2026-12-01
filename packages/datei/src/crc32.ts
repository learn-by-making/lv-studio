/**
 * CRC-32 (IEEE 802.3, polynomial 0xEDB88320), as ZIP needs it.
 *
 * Table-driven, the table built once on first use. `seed` lets a caller feed
 * a long file in pieces: `crc32(b, crc32(a))` equals `crc32(a + b)`.
 */

let table: Uint32Array | null = null;

function crcTable(): Uint32Array {
  if (table) return table;
  const out = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    out[n] = c >>> 0;
  }
  table = out;
  return out;
}

export function crc32(data: Uint8Array, seed = 0): number {
  const t = crcTable();
  let crc = (seed ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i += 1) {
    crc = (t[(crc ^ (data[i] as number)) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
