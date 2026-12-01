/**
 * Test helpers only (not exported from the package): a small Compound File
 * writer ([MS-CFB] version 3, 512-byte sectors, mini stream for streams under
 * 4096 bytes) and an Outlook .msg builder on top of it. Enough to build test
 * files; it writes no red-black ordering (siblings are a right-hand chain),
 * which the reader does not need.
 */

import type { EvaluationContext } from './evaluate.js';
import type { MailOpenItem, MailSnapshot } from './types.js';

const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const FATSECT = 0xfffffffd;
const NOSTREAM = 0xffffffff;

export interface CfbNode {
  name: string;
  kinder?: CfbNode[];
  daten?: Uint8Array;
}

interface FlatText {
  name: string;
  typ: 1 | 2 | 5;
  kind: number;
  rechts: number;
  daten?: Uint8Array;
  start: number;
  groesse: number;
}

export function writeCfb(rootDir: CfbNode[]): Uint8Array {
  const flat: FlatText[] = [
    { name: 'Root Entry', typ: 5, kind: NOSTREAM, rechts: NOSTREAM, start: ENDOFCHAIN, groesse: 0 },
  ];
  const add = (node: CfbNode[], parents: number) => {
    let previousValue = -1;
    for (const k of node) {
      const id = flat.length;
      const e: FlatText = {
        name: k.name,
        typ: k.kinder ? 1 : 2,
        kind: NOSTREAM,
        rechts: NOSTREAM,
        start: ENDOFCHAIN,
        groesse: 0,
      };
      if (k.daten) e.daten = k.daten;
      flat.push(e);
      if (previousValue < 0) (flat[parents] as FlatText).kind = id;
      else (flat[previousValue] as FlatText).rechts = id;
      previousValue = id;
      if (k.kinder) add(k.kinder, id);
    }
  };
  add(rootDir, 0);

  // mini stream
  const mini: number[] = [];
  const miniFat: number[] = [];
  const large: FlatText[] = [];
  for (const e of flat) {
    if (e.typ !== 2 || !e.daten) continue;
    e.groesse = e.daten.length;
    if (e.daten.length === 0) continue;
    if (e.daten.length >= 4096) {
      large.push(e);
      continue;
    }
    const count = Math.ceil(e.daten.length / 64);
    const firstOne = mini.length / 64;
    e.start = firstOne;
    for (let i = 0; i < count; i++) miniFat.push(i === count - 1 ? ENDOFCHAIN : firstOne + i + 1);
    const padded = new Uint8Array(count * 64);
    padded.set(e.daten);
    mini.push(...padded);
  }
  const sec = (n: number) => Math.ceil(n / 512);
  const nDir = sec(flat.length * 128);
  const nMiniFat = sec(miniFat.length * 4);
  const nMini = sec(mini.length);
  const nLarge = large.reduce((s, e) => s + sec(e.groesse), 0);
  let nFat = 1;
  while (nFat * 128 < nFat + nDir + nMiniFat + nMini + nLarge) nFat++;
  if (nFat > 109) throw new Error('Testdatei zu groß für den Kopf-DIFAT.');
  const total = nFat + nDir + nMiniFat + nMini + nLarge;
  const fat = new Array<number>(nFat * 128).fill(FREESECT);
  for (let i = 0; i < nFat; i++) fat[i] = FATSECT;
  let pos = nFat;
  const chain = (count: number): number => {
    if (count === 0) return ENDOFCHAIN;
    const start = pos;
    for (let i = 0; i < count; i++) fat[pos + i] = i === count - 1 ? ENDOFCHAIN : pos + i + 1;
    pos += count;
    return start;
  };
  const dirStart = chain(nDir);
  const miniFatStart = chain(nMiniFat);
  const miniStart = chain(nMini);
  const root = flat[0] as FlatText;
  root.start = nMini > 0 ? miniStart : ENDOFCHAIN;
  root.groesse = mini.length;
  for (const e of large) e.start = chain(sec(e.groesse));

  const out = new Uint8Array(512 * (1 + total));
  const dv = new DataView(out.buffer);
  [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].forEach((b, i) => {
    out[i] = b;
  });
  dv.setUint16(0x18, 0x3e, true);
  dv.setUint16(0x1a, 3, true);
  dv.setUint16(0x1c, 0xfffe, true);
  dv.setUint16(0x1e, 9, true);
  dv.setUint16(0x20, 6, true);
  dv.setUint32(0x2c, nFat, true);
  dv.setUint32(0x30, dirStart, true);
  dv.setUint32(0x38, 4096, true);
  dv.setUint32(0x3c, nMiniFat > 0 ? miniFatStart : ENDOFCHAIN, true);
  dv.setUint32(0x40, nMiniFat, true);
  dv.setUint32(0x44, ENDOFCHAIN, true);
  dv.setUint32(0x48, 0, true);
  for (let i = 0; i < 109; i++) dv.setUint32(0x4c + i * 4, i < nFat ? i : FREESECT, true);
  const sectorOffset = (n: number) => (n + 1) * 512;
  for (let i = 0; i < fat.length; i++)
    dv.setUint32(sectorOffset(Math.floor(i / 128)) + (i % 128) * 4, fat[i] ?? FREESECT, true);
  // directory
  for (let i = 0; i < nDir * 4; i++) {
    const o = sectorOffset(dirStart) + i * 128;
    const e = flat[i];
    if (!e) {
      dv.setUint32(o + 0x44, NOSTREAM, true);
      dv.setUint32(o + 0x48, NOSTREAM, true);
      dv.setUint32(o + 0x4c, NOSTREAM, true);
      continue;
    }
    for (let k = 0; k < e.name.length; k++) dv.setUint16(o + k * 2, e.name.charCodeAt(k), true);
    dv.setUint16(o + 0x40, (e.name.length + 1) * 2, true);
    out[o + 0x42] = e.typ;
    out[o + 0x43] = 1;
    dv.setUint32(o + 0x44, NOSTREAM, true);
    dv.setUint32(o + 0x48, e.rechts, true);
    dv.setUint32(o + 0x4c, e.kind, true);
    dv.setUint32(o + 0x74, e.typ === 1 ? 0 : e.start, true);
    dv.setUint32(o + 0x78, e.groesse, true);
  }
  for (let i = 0; i < miniFat.length; i++)
    dv.setUint32(sectorOffset(miniFatStart) + i * 4, miniFat[i] ?? FREESECT, true);
  if (mini.length > 0) out.set(mini, sectorOffset(miniStart));
  for (const e of large) if (e.daten) out.set(e.daten, sectorOffset(e.start));
  return out;
}

/* ---------- .msg ---------- */

export type MsgValue =
  | { typ: 'text'; wert: string }
  | { typ: 'text8'; wert: Uint8Array }
  | { typ: 'binaer'; wert: Uint8Array }
  | { typ: 'zahl'; wert: number }
  | { typ: 'zeit'; wert: Date };

const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, '0');

function utf16(text: string): Uint8Array {
  const out = new Uint8Array((text.length + 1) * 2);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < text.length; i++) dv.setUint16(i * 2, text.charCodeAt(i), true);
  return out;
}

function properties(values: Record<number, MsgValue>, header: number): CfbNode[] {
  const node: CfbNode[] = [];
  const entries: Uint8Array[] = [];
  for (const [idText, w] of Object.entries(values)) {
    const id = Number(idText);
    const e = new Uint8Array(16);
    const dv = new DataView(e.buffer);
    const type = { text: 0x001f, text8: 0x001e, binaer: 0x0102, zahl: 0x0003, zeit: 0x0040 }[w.typ];
    dv.setUint32(0, (id << 16) | type, true);
    dv.setUint32(4, 6, true);
    if (w.typ === 'zahl') dv.setInt32(8, w.wert, true);
    else if (w.typ === 'zeit') {
      const ticks = BigInt(w.wert.getTime() + 11644473600000) * 10000n;
      dv.setBigUint64(8, ticks, true);
    } else {
      const data = w.typ === 'text' ? utf16(w.wert) : w.wert;
      dv.setUint32(8, data.length, true);
      node.push({ name: `__substg1.0_${hex4(id)}${hex4(type)}`, daten: data });
    }
    entries.push(e);
  }
  const stream = new Uint8Array(header + entries.length * 16);
  entries.forEach((e, i) => {
    stream.set(e, header + i * 16);
  });
  node.push({ name: '__properties_version1.0', daten: stream });
  return node;
}

export interface MsgBuilder {
  eigenschaften: Record<number, MsgValue>;
  empfaenger?: Record<number, MsgValue>[];
  anhaenge?: Record<number, MsgValue>[];
  /** Leave the properties stream out (a broken file). */
  ohneEigenschaften?: boolean;
}

export function writeMsg(m: MsgBuilder): Uint8Array {
  const node: CfbNode[] = properties(m.eigenschaften, 32).filter(
    (k) => !(m.ohneEigenschaften && k.name === '__properties_version1.0'),
  );
  (m.empfaenger ?? []).forEach((r, i) => {
    node.push({
      name: `__recip_version1.0_#${i.toString(16).toUpperCase().padStart(8, '0')}`,
      kinder: properties(r, 8),
    });
  });
  (m.anhaenge ?? []).forEach((a, i) => {
    node.push({
      name: `__attach_version1.0_#${i.toString(16).toUpperCase().padStart(8, '0')}`,
      kinder: properties(a, 8),
    });
  });
  node.push({ name: '__nameid_version1.0', kinder: [] });
  return writeCfb(node);
}

/* ---------- the fictional Kranhafen context of the demo mails ---------- */

const item = (no: number, topic: string, extra: Partial<MailOpenItem> = {}): MailOpenItem => ({
  id: `p${no}`,
  nr: no,
  kind: 'frage',
  topic: topic,
  track: null,
  by: 'L. Albers',
  at: '2026-10-14T16:00:00+02:00',
  done: false,
  ...extra,
});

export const ITEMS: MailOpenItem[] = [
  item(1, 'Brandschutz Tür T0.11 Technik: welcher Feuerwiderstand?'),
  item(2, 'Bodenbelag Saal 0.02: Parkett Eiche oder Industrieparkett?'),
  item(3, 'Lastannahme Speicherboden 3. OG: Ausstellung oder Lager?'),
  item(4, 'Kranbahnträger Bestand: Ertüchtigung erforderlich?'),
  item(5, 'Café 0.03: eigene Zugangskontrolle?'),
  item(6, 'Wandhöhe Trockenbau Magazin 1.09', { oz: '03.0010', track: 'trockenbau/mengen' }),
  item(7, 'Fensterlaibungen 1. OG: Heizkörpernischen abstimmen', { kind: 'notiz' }),
];

export const ZS2: MailSnapshot = {
  id: 'z2',
  name: 'Zwischenstand 2',
  at: '2026-10-14T16:00:00+02:00',
  items: ITEMS,
};

export const CONTEXT: EvaluationContext = {
  offenePunkte: ITEMS,
  zwischenstaende: [
    {
      id: 'z1',
      name: 'Zwischenstand 1',
      at: '2026-09-30T10:00:00+02:00',
      items: ITEMS.slice(0, 3),
    },
    ZS2,
  ],
  versandt: [
    { messageId: 'zs2-20261014.4711@muster-architekten.example.org', zwischenstand: 'z2' },
  ],
  gewerke: [
    'Rohbau',
    'Fassade',
    'Fenster',
    'Trockenbau',
    'Estrich',
    'Bodenbelag',
    'Fliesen',
    'Maler',
    'Tischler',
    'TGA',
    'Bühnentechnik',
  ].map((name) => ({
    name,
    spur: `${name.toLowerCase().replace('ü', 'ue')}/mengen`,
  })),
  grundlagen: [
    {
      id: 'g-a201',
      art: 'plan',
      name: 'Grundriss 1. OG',
      plannummer: 'KH-A-201',
      index: 'c',
      stand: '2026-09-30',
      quelle: 'E-Mail Nordufer 30.09.',
    },
    {
      id: 'g-a202',
      art: 'plan',
      name: 'Grundriss 2. OG',
      plannummer: 'KH-A-202',
      index: 'c',
      stand: '2026-09-30',
      quelle: 'E-Mail Nordufer 30.09.',
    },
    {
      id: 'g-raumbuch',
      art: 'raumliste',
      name: 'Raumbuch Kranhafen',
      stand: '2026-10-05',
      quelle: '03_Raumbuch_Kranhafen.xlsx',
    },
    {
      id: 'g-kosten',
      art: 'kostenberechnung',
      name: 'Kostenberechnung Kranhafen',
      stand: '2026-09-15',
      quelle: '05_Kostenberechnung_Kranhafen.xlsx',
    },
    {
      id: 'g-bzp',
      art: 'bauzeitenplan',
      name: 'Bauzeitenplan Kranhafen',
      stand: '2026-10-05',
      quelle: '06_Bauzeitenplan_Kranhafen.xlsx',
    },
    {
      id: 'g-modell',
      art: 'modell',
      name: 'Kranhafen Modell',
      stand: '2026-10-19',
      quelle: '02_Kranhafen_Modell_Stand-2026-10-19.ifc',
    },
  ],
};
