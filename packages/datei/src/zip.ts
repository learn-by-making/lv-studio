import { crc32 } from './crc32.js';

/**
 * ZIP without a library.
 *
 * Writing: `zipSchreiben` stores every entry uncompressed and is synchronous;
 * `zipSchreibenKomprimiert` deflates through the platform's
 * `CompressionStream('deflate-raw')` (browsers, Node 20+) and is therefore
 * asynchronous. Where the stream is missing, or where deflating would make an
 * entry larger, that entry is stored — the archive is valid either way.
 *
 * Reading: `zipVerzeichnis` lists the central directory synchronously;
 * `zipLesenGespeichert` returns the contents synchronously as long as every
 * entry is stored (our own files); `zipLesen` also inflates `deflate`
 * entries through `DecompressionStream('deflate-raw')`.
 *
 * Deliberately out of scope: ZIP64 (over 4 GB or 65 535 entries), encryption,
 * multi-disk archives and methods other than 0 (stored) and 8 (deflate). Each
 * of these is refused with a German message, never half-read.
 *
 * Determinism: without an explicit date every entry carries 1 Jan 1980 00:00,
 * the earliest DOS date. The same input then gives the same bytes, so a
 * checksum of a written file means something.
 */

export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipFehler';
  }
}

export interface ZipEntry {
  /** Path inside the archive, forward slashes, no leading slash. */
  name: string;
  /** Text is written as UTF-8. */
  daten: Uint8Array | string;
  /** Modification time; default 1 Jan 1980 00:00 (deterministic output). */
  datum?: Date;
}

export interface ZipEntryInfo {
  name: string;
  /** 0 = gespeichert, 8 = deflate. */
  methode: number;
  groesse: number;
  komprimiert: number;
  crc: number;
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const UTF8_FLAG = 0x0800;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesOf(data: Uint8Array | string): Uint8Array {
  return typeof data === 'string' ? encoder.encode(data) : data;
}

function dosTime(date: Date | undefined): { zeit: number; tag: number } {
  if (!date) return { zeit: 0, tag: (1 << 5) | 1 };
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  return {
    zeit: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    tag: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function checkName(name: string): void {
  if (name === '' || name.startsWith('/') || name.includes('\\')) {
    throw new ZipError(`Ungültiger Name im Archiv: „${name}“.`);
  }
}

interface Prepared {
  name: Uint8Array;
  methode: 0 | 8;
  crc: number;
  groesse: number;
  inhalt: Uint8Array;
  zeit: number;
  tag: number;
}

function prepare(entry: ZipEntry, method: 0 | 8, content: Uint8Array): Prepared {
  const raw = bytesOf(entry.daten);
  const { zeit: time, tag } = dosTime(entry.datum);
  return {
    name: encoder.encode(entry.name),
    methode: method,
    crc: crc32(raw),
    groesse: raw.length,
    inhalt: content,
    zeit: time,
    tag,
  };
}

function assemble(parts: readonly Prepared[]): Uint8Array {
  if (parts.length > 0xffff)
    throw new ZipError('Mehr als 65 535 Einträge werden nicht unterstützt.');
  const seen = new Set<string>();
  let local = 0;
  let central = 0;
  for (const part of parts) {
    const name = decoder.decode(part.name);
    if (seen.has(name)) throw new ZipError(`Doppelter Name im Archiv: „${name}“.`);
    seen.add(name);
    local += 30 + part.name.length + part.inhalt.length;
    central += 46 + part.name.length;
  }
  const total = local + central + 22;
  if (total > 0xffffffff) throw new ZipError('Archive über 4 GB werden nicht unterstützt.');

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  const offsets: number[] = [];
  let pos = 0;

  for (const part of parts) {
    offsets.push(pos);
    view.setUint32(pos, LOCAL, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, UTF8_FLAG, true);
    view.setUint16(pos + 8, part.methode, true);
    view.setUint16(pos + 10, part.zeit, true);
    view.setUint16(pos + 12, part.tag, true);
    view.setUint32(pos + 14, part.crc, true);
    view.setUint32(pos + 18, part.inhalt.length, true);
    view.setUint32(pos + 22, part.groesse, true);
    view.setUint16(pos + 26, part.name.length, true);
    view.setUint16(pos + 28, 0, true);
    out.set(part.name, pos + 30);
    out.set(part.inhalt, pos + 30 + part.name.length);
    pos += 30 + part.name.length + part.inhalt.length;
  }

  const centralStart = pos;
  parts.forEach((part, index) => {
    view.setUint32(pos, CENTRAL, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 20, true);
    view.setUint16(pos + 8, UTF8_FLAG, true);
    view.setUint16(pos + 10, part.methode, true);
    view.setUint16(pos + 12, part.zeit, true);
    view.setUint16(pos + 14, part.tag, true);
    view.setUint32(pos + 16, part.crc, true);
    view.setUint32(pos + 20, part.inhalt.length, true);
    view.setUint32(pos + 24, part.groesse, true);
    view.setUint16(pos + 28, part.name.length, true);
    // extra, comment, disk, internal attributes: 0
    view.setUint32(pos + 38, 0, true);
    view.setUint32(pos + 42, offsets[index] as number, true);
    out.set(part.name, pos + 46);
    pos += 46 + part.name.length;
  });

  view.setUint32(pos, END, true);
  view.setUint16(pos + 8, parts.length, true);
  view.setUint16(pos + 10, parts.length, true);
  view.setUint32(pos + 12, pos - centralStart, true);
  view.setUint32(pos + 16, centralStart, true);
  return out;
}

/** Every entry stored, uncompressed. Synchronous. */
export function writeZip(entries: readonly ZipEntry[]): Uint8Array {
  return assemble(
    entries.map((entry) => {
      checkName(entry.name);
      return prepare(entry, 0, bytesOf(entry.daten));
    }),
  );
}

/** Whether this platform can deflate (`CompressionStream('deflate-raw')`). */
export function canDeflate(): boolean {
  try {
    if (typeof CompressionStream === 'undefined') return false;
    new CompressionStream('deflate-raw');
    return true;
  } catch {
    return false;
  }
}

/** Whether this platform can inflate (`DecompressionStream('deflate-raw')`). */
export function canInflate(): boolean {
  try {
    if (typeof DecompressionStream === 'undefined') return false;
    new DecompressionStream('deflate-raw');
    return true;
  } catch {
    return false;
  }
}

async function throughStream(
  data: Uint8Array,
  stream: {
    writable: WritableStream<ArrayBufferView | ArrayBuffer>;
    readable: ReadableStream<Uint8Array>;
  },
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // Write and close without awaiting: the readable side has to be drained at
  // the same time, or a large input stalls on back-pressure.
  const written = writer
    .write(new Uint8Array(data))
    .then(() => writer.close())
    .catch(() => undefined);
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    length += value.length;
  }
  await written;
  const out = new Uint8Array(length);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

/** Raw deflate (RFC 1951) of one buffer. Throws when the platform cannot. */
export async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (!canDeflate()) throw new ZipError('Komprimieren wird hier nicht unterstützt.');
  return throughStream(data, new CompressionStream('deflate-raw'));
}

/** Raw inflate (RFC 1951) of one buffer. Throws on corrupt data. */
export async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (!canInflate()) {
    throw new ZipError('Komprimierte ZIP-Einträge können hier nicht entpackt werden.');
  }
  try {
    return await throughStream(data, new DecompressionStream('deflate-raw'));
  } catch {
    throw new ZipError('Ein komprimierter Eintrag im Archiv ist beschädigt.');
  }
}

/**
 * Deflated where that helps and the platform can, stored otherwise.
 * Asynchronous because the platform's compression streams are.
 */
export async function writeZipCompressed(
  entries: readonly ZipEntry[],
): Promise<Uint8Array> {
  const compress = canDeflate();
  const parts: Prepared[] = [];
  for (const entry of entries) {
    checkName(entry.name);
    const raw = bytesOf(entry.daten);
    if (compress && raw.length > 0) {
      const isPacked = await deflateRaw(raw);
      if (isPacked.length < raw.length) {
        parts.push(prepare(entry, 8, isPacked));
        continue;
      }
    }
    parts.push(prepare(entry, 0, raw));
  }
  return assemble(parts);
}

interface ReadEntry extends ZipEntryInfo {
  daten: Uint8Array;
}

function readRaw(bytes: Uint8Array): ReadEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  const lowerBound = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= lowerBound; i -= 1) {
    if (view.getUint32(i, true) === END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ZipError('Keine ZIP-Datei: das Inhaltsverzeichnis fehlt.');

  const count = view.getUint16(end + 10, true);
  const centralStart = view.getUint32(end + 16, true);
  if (count === 0xffff || centralStart === 0xffffffff) {
    throw new ZipError('ZIP64-Archive werden nicht unterstützt.');
  }
  if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0) {
    throw new ZipError('Mehrteilige ZIP-Archive werden nicht unterstützt.');
  }

  const out: ReadEntry[] = [];
  let pos = centralStart;
  for (let n = 0; n < count; n += 1) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== CENTRAL) {
      throw new ZipError('Das Inhaltsverzeichnis der ZIP-Datei ist beschädigt.');
    }
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    const crc = view.getUint32(pos + 16, true);
    const compressed = view.getUint32(pos + 20, true);
    const size = view.getUint32(pos + 24, true);
    const nameLength = view.getUint16(pos + 28, true);
    const extraLength = view.getUint16(pos + 30, true);
    const commentLength = view.getUint16(pos + 32, true);
    const local = view.getUint32(pos + 42, true);
    // Bit 11 says UTF-8; without it the name is CP437, which for the ASCII
    // names an xlsx uses reads the same. Non-ASCII CP437 names are read as UTF-8.
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLength));
    if (flags & 0x1) throw new ZipError(`Verschlüsselter Eintrag „${name}“ wird nicht gelesen.`);

    if (local + 30 > bytes.length || view.getUint32(local, true) !== LOCAL) {
      throw new ZipError(`Eintrag „${name}“ ist beschädigt.`);
    }
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (start + compressed > bytes.length) {
      throw new ZipError(`Eintrag „${name}“ ist unvollständig.`);
    }
    out.push({
      name,
      methode: method,
      groesse: size,
      komprimiert: compressed,
      crc,
      daten: bytes.subarray(start, start + compressed),
    });
    pos += 46 + nameLength + extraLength + commentLength;
  }
  return out;
}

/** The archive's table of contents. Synchronous, reads no content. */
export function zipDirectory(bytes: Uint8Array): ZipEntryInfo[] {
  return readRaw(bytes).map(({ daten: _daten, ...info }) => info);
}

function checkCrc(entry: ReadEntry, data: Uint8Array): Uint8Array {
  if (data.length !== entry.groesse || crc32(data) !== entry.crc) {
    throw new ZipError(
      `Eintrag „${entry.name}“: Prüfsumme stimmt nicht, die Datei ist beschädigt.`,
    );
  }
  return data;
}

function isDirectory(entry: ReadEntry): boolean {
  return entry.name.endsWith('/') && entry.groesse === 0;
}

/**
 * Contents of an archive whose entries are all stored. Synchronous; refuses
 * a deflated entry with a reason instead of returning it compressed.
 */
export function readZipStored(bytes: Uint8Array): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const entry of readRaw(bytes)) {
    if (isDirectory(entry)) continue;
    if (entry.methode !== 0) {
      throw new ZipError(
        `Eintrag „${entry.name}“ ist komprimiert; dafür das asynchrone zipLesen verwenden.`,
      );
    }
    out[entry.name] = checkCrc(entry, entry.daten.slice());
  }
  return out;
}

/** Contents of an archive, stored and deflated entries. Every CRC is checked. */
export async function readZip(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Uint8Array> = {};
  for (const entry of readRaw(bytes)) {
    if (isDirectory(entry)) continue;
    if (entry.methode === 0) out[entry.name] = checkCrc(entry, entry.daten.slice());
    else if (entry.methode === 8) {
      out[entry.name] = checkCrc(entry, await inflateRaw(entry.daten));
    } else {
      throw new ZipError(
        `Eintrag „${entry.name}“ nutzt die Kompressionsmethode ${entry.methode}; gelesen werden nur gespeichert und deflate.`,
      );
    }
  }
  return out;
}

/** UTF-8 text of one entry, or `null` when the archive has no such entry. */
export function textFrom(files: Record<string, Uint8Array>, name: string): string | null {
  const data = files[name];
  return data ? decoder.decode(data) : null;
}
