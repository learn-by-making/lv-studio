/**
 * Compound File Binary format ([MS-CFB]), read only.
 *
 * An Outlook .msg is a small file system: a header, a FAT of sector chains,
 * a directory of storages and streams (a red-black tree per storage), and a
 * mini stream for streams under the cutoff (4096 bytes). This reader follows
 * the chains with loop and bounds guards and refuses a broken file with a
 * reason instead of returning half of it.
 */

export const CFB_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;

const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const NOSTREAM = 0xffffffff;

export class CfbError extends Error {
  override name = 'CfbFehler';
}

export interface CfbEntry {
  name: string;
  typ: 'speicher' | 'strom' | 'wurzel';
  kinder: CfbEntry[];
  start: number;
  groesse: number;
}

export interface Cfb {
  wurzel: CfbEntry;
  lies(entry: CfbEntry): Uint8Array;
}

export function isCfb(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && CFB_SIGNATURE.every((b, i) => bytes[i] === b);
}

export function readCfb(bytes: Uint8Array): Cfb {
  if (!isCfb(bytes)) throw new CfbError('Keine Compound-Datei (Signatur fehlt).');
  if (bytes.length < 512) throw new CfbError('Compound-Datei kürzer als ihr Kopf.');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => dv.getUint16(o, true);
  const u32 = (o: number) => dv.getUint32(o, true);
  const version = u16(0x1a);
  const sectorShift = u16(0x1e);
  const miniShift = u16(0x20);
  if (sectorShift !== 9 && sectorShift !== 12)
    throw new CfbError(`Unbekannte Sektorgröße 2^${sectorShift}.`);
  const sector = 1 << sectorShift;
  const miniSector = 1 << miniShift;
  const fatCount = u32(0x2c);
  const firstDir = u32(0x30);
  const cutoff = u32(0x38);
  const firstMiniFat = u32(0x3c);
  const firstDifat = u32(0x44);
  const difatCount = u32(0x48);

  const sectorOffset = (n: number) => {
    const o = (n + 1) * sector;
    if (o >= bytes.length) throw new CfbError(`Sektor ${n} liegt hinter dem Dateiende.`);
    return o;
  };

  // DIFAT: 109 entries in the header, then chained DIFAT sectors.
  const fatSectors: number[] = [];
  for (let i = 0; i < 109 && fatSectors.length < fatCount; i++) {
    const s = u32(0x4c + i * 4);
    if (s !== FREESECT) fatSectors.push(s);
  }
  let difat = firstDifat;
  const seenDifat = new Set<number>();
  for (let k = 0; k < difatCount && difat !== ENDOFCHAIN && difat !== FREESECT; k++) {
    if (seenDifat.has(difat)) throw new CfbError('DIFAT-Kette läuft im Kreis.');
    seenDifat.add(difat);
    const o = sectorOffset(difat);
    const perSector = sector / 4 - 1;
    for (let i = 0; i < perSector && fatSectors.length < fatCount; i++) {
      const s = u32(o + i * 4);
      if (s !== FREESECT) fatSectors.push(s);
    }
    difat = u32(o + perSector * 4);
  }
  const fat: number[] = [];
  for (const s of fatSectors) {
    const o = sectorOffset(s);
    for (let i = 0; i < sector / 4; i++)
      fat.push(o + i * 4 + 4 <= bytes.length ? u32(o + i * 4) : FREESECT);
  }

  const chain = (start: number, table: readonly number[], what: string): number[] => {
    const out: number[] = [];
    const seen = new Set<number>();
    let s = start;
    while (s !== ENDOFCHAIN) {
      if (s === FREESECT || s >= table.length)
        throw new CfbError(`${what}: Kette verweist auf ungültigen Sektor ${s}.`);
      if (seen.has(s)) throw new CfbError(`${what}: Kette läuft im Kreis.`);
      seen.add(s);
      out.push(s);
      s = table[s] ?? ENDOFCHAIN;
    }
    return out;
  };

  const readChain = (start: number, size: number | null, what: string): Uint8Array => {
    const sectors = chain(start, fat, what);
    const out = new Uint8Array(sectors.length * sector);
    for (const [i, s] of sectors.entries()) {
      const o = sectorOffset(s);
      out.set(bytes.subarray(o, Math.min(o + sector, bytes.length)), i * sector);
    }
    if (size !== null) {
      if (size > out.length) throw new CfbError(`${what}: Strom kürzer als angegeben.`);
      return out.subarray(0, size);
    }
    return out;
  };

  // Directory
  const dirBytes = readChain(firstDir, null, 'Verzeichnis');
  const ddv = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
  interface Raw {
    name: string;
    typ: number;
    links: number;
    rechts: number;
    kind: number;
    start: number;
    groesse: number;
  }
  const raw: Raw[] = [];
  for (let o = 0; o + 128 <= dirBytes.length; o += 128) {
    const length = ddv.getUint16(o + 0x40, true);
    let name = '';
    for (let i = 0; i + 1 < Math.min(length, 64) - 1; i += 2)
      name += String.fromCharCode(ddv.getUint16(o + i, true));
    const small = ddv.getUint32(o + 0x78, true);
    const large = ddv.getUint32(o + 0x7c, true);
    raw.push({
      name,
      typ: dirBytes[o + 0x42] ?? 0,
      links: ddv.getUint32(o + 0x44, true),
      rechts: ddv.getUint32(o + 0x48, true),
      kind: ddv.getUint32(o + 0x4c, true),
      start: ddv.getUint32(o + 0x74, true),
      // Version 3 files may carry garbage in the high half.
      groesse: version === 3 ? small : large * 2 ** 32 + small,
    });
  }
  const rootRaw = raw[0];
  if (rootRaw?.typ !== 5) throw new CfbError('Verzeichnis ohne Wurzeleintrag.');

  const visited = new Set<number>();
  const build = (id: number): CfbEntry => {
    const r = raw[id];
    if (!r) throw new CfbError(`Verzeichniseintrag ${id} fehlt.`);
    const e: CfbEntry = {
      name: r.name,
      typ: r.typ === 5 ? 'wurzel' : r.typ === 1 ? 'speicher' : 'strom',
      kinder: [],
      start: r.start,
      groesse: r.groesse,
    };
    if (r.typ === 1 || r.typ === 5) {
      const siblings = (k: number) => {
        if (k === NOSTREAM) return;
        if (visited.has(k)) throw new CfbError('Verzeichnisbaum läuft im Kreis.');
        visited.add(k);
        const kr = raw[k];
        if (!kr) throw new CfbError(`Verzeichniseintrag ${k} fehlt.`);
        siblings(kr.links);
        if (kr.typ !== 0) e.kinder.push(build(k));
        siblings(kr.rechts);
      };
      siblings(r.kind);
    }
    return e;
  };
  visited.add(0);
  const rootDir = build(0);

  let miniStream: Uint8Array | null = null;
  let miniFat: number[] | null = null;
  const mini = () => {
    if (!miniStream || !miniFat) {
      miniStream =
        rootRaw.start === ENDOFCHAIN
          ? new Uint8Array(0)
          : readChain(rootRaw.start, rootRaw.groesse, 'Ministrom');
      const mf =
        firstMiniFat === ENDOFCHAIN ? new Uint8Array(0) : readChain(firstMiniFat, null, 'MiniFAT');
      const mdv = new DataView(mf.buffer, mf.byteOffset, mf.byteLength);
      miniFat = [];
      for (let i = 0; i + 4 <= mf.length; i += 4) miniFat.push(mdv.getUint32(i, true));
    }
    return { strom: miniStream, tabelle: miniFat };
  };

  return {
    wurzel: rootDir,
    lies(e: CfbEntry): Uint8Array {
      if (e.typ !== 'strom') throw new CfbError(`„${e.name}" ist kein Strom.`);
      if (e.groesse === 0) return new Uint8Array(0);
      if (e.groesse < cutoff) {
        const { strom: stream, tabelle: table } = mini();
        const sectors = chain(e.start, table, e.name);
        const out = new Uint8Array(sectors.length * miniSector);
        for (const [i, s] of sectors.entries()) {
          const o = s * miniSector;
          if (o + miniSector > stream.length)
            throw new CfbError(`${e.name}: Minisektor ${s} hinter dem Ministrom.`);
          out.set(stream.subarray(o, o + miniSector), i * miniSector);
        }
        if (e.groesse > out.length) throw new CfbError(`${e.name}: Strom kürzer als angegeben.`);
        return out.slice(0, e.groesse);
      }
      return readChain(e.start, e.groesse, e.name).slice();
    },
  };
}

export function kind(e: CfbEntry, name: string): CfbEntry | undefined {
  const l = name.toLowerCase();
  return e.kinder.find((k) => k.name.toLowerCase() === l);
}
