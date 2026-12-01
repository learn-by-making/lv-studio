import type { Measurement, BillingMark, CalculationApproach } from './measurement.js';

/**
 * REB-Aufmaß in the 80-column format of REB-VB 23.003, Ausgabe 2009 (BASt, freely published),
 * section 2.2.2: a DA 00 header per Berechnungsabschnitt and DA 11 lines with the Rechenansätze.
 *
 * DA 00: 1–2 „00", 3–10 Auftrag, 11–16 VB-Nummer „23.003", 17–20 VB-Ausgabe, 21–71 Überschrift,
 * 72–80 OZ-Maske. DA 11: 1–2 „11", 3–11 OZ, 12 V, 13 KZ, 14–22 Erläuterung, 23 Vorzeichen, 24–29
 * Anzahl/Faktor (three decimals, no separator), 30–31 FN, 32–69 Werte, 70–73 Blatt, 74 Zeile,
 * 75 Index, 76–80 z.b.V. A multi-line Ansatz carries FN in every line, factor and sign in the first,
 * the Kennzeichen in the last; its address is that of the last line.
 *
 * Written is always **FN 91** (free notation): it is fully specified and readable back without any
 * assumption. Read are all lines; FN 00 and 01–90 keep their values as written and are reported as
 * not evaluated (see `berechne`).
 */

export const DA11_EXTENSION = /\.(d11|da11|reb|x31)$/i;

function field(z: string, from: number, until: number): string {
  return z.slice(from - 1, until);
}

/** The DA11 OZ (Stellen 3–11, nine characters) by the OZ mask → `S1.S2.P` (dots between levels). */
export function ozFromMask(raw: string, mask: string | null): string {
  const m = (mask && mask.trim() !== '' ? mask : '1122PPPPI').padEnd(9, '0');
  const parts: Record<string, string> = {};
  for (let i = 0; i < 9; i++) {
    const k = m[i] as string;
    if (k === '0') continue;
    parts[k] = (parts[k] ?? '') + (raw[i] ?? ' ');
  }
  const levels = ['1', '2', '3', '4'].filter((k) => k in parts).map((k) => (parts[k] as string).trim());
  const pos = (parts.P ?? '').trim();
  const index = (parts.I ?? '').trim();
  return [...levels.map((s) => s.replace(/^0+(?=\d)/, '') || '0'), `${pos}${index}`].join('.');
}

/** The other way: an LV OZ `1.01.0010` and its parts' widths → the 9-character DA11 OZ and mask. */
export function ozInMask(oz: string, widths: { lot: number; title: number; position: number }): { oz: string; maske: string } {
  const [lot = '', title = '', pos = ''] = oz.split('.');
  const mask = `${'1'.repeat(widths.lot)}${'2'.repeat(widths.title)}${'P'.repeat(widths.position)}`.padEnd(9, '0');
  const text = `${lot.padStart(widths.lot, '0')}${title.padStart(widths.title, '0')}${pos.padStart(widths.position, '0')}`.padEnd(9, ' ');
  return { oz: text, maske: mask };
}

export interface Da11Reading {
  aufmasse: Measurement[];
  meldungen: string[];
}

/** Read a DA11 file (already decoded). One Aufmaß per DA 00; lines before any DA 00 form one too. */
export function readDa11(text: string, fileName: string): Da11Reading {
  const messages: string[] = [];
  const measurements: Measurement[] = [];
  let current: Measurement | null = null;
  let open: { zeilen: string[]; erste: string } | null = null;
  let texts: string[] = [];
  let running = 0;

  const isNew = (heading: string, mask: string | null, output: string | null, contract: string): Measurement => {
    const a: Measurement = {
      id: `${fileName}#${measurements.length + 1}`,
      name: heading || fileName,
      quelle: fileName,
      datum: null,
      kopf: { ueberschrift: heading, maske: mask, ausgabe: output, auftrag: contract },
      ansaetze: [],
      meldungen: [],
    };
    measurements.push(a);
    return a;
  };

  const finish = (last: string, rowNo: number) => {
    if (!open || !current) return;
    const first = open.erste;
    const fn = field(first, 30, 31).trim() || '00';
    const values = open.zeilen.map((z) => field(z, 32, 69)).join(fn === '91' ? '' : ' ');
    const factorRaw = field(first, 24, 29).trim();
    const adr = `${field(last, 70, 73).trim()}${field(last, 74, 75).trim()}`;
    const kz = field(last, 13, 13).trim().toUpperCase();
    const rate: CalculationApproach = {
      id: `${current.id}:${++running}`,
      oz: ozFromMask(field(first, 3, 11), current.kopf.maske),
      v: field(first, 12, 12).trim(),
      kz: (['H', 'Z', 'P', 'S'].includes(kz) ? kz : '') as BillingMark,
      erlaeuterung: open.zeilen.map((z) => field(z, 14, 22).trim()).filter(Boolean).join(' '),
      abzug: field(first, 23, 23) === '-',
      faktor: factorRaw === '' ? null : /^\d+$/.test(factorRaw) ? Number(factorRaw) / 1000 : Number.NaN,
      fn,
      ausdruck: values.trim(),
      adresse: adr === '' ? null : adr,
      ...(texts.length > 0 ? { texte: texts } : {}),
    };
    if (Number.isNaN(rate.faktor)) {
      current.meldungen.push(`Zeile ${rowNo}: Faktor „${factorRaw}“ nicht lesbar — Ansatz ohne Ergebnis`);
      rate.fn = 'faktor?';
      rate.faktor = null;
    }
    if (kz !== '' && !['H', 'Z', 'P', 'S'].includes(kz)) current.meldungen.push(`Zeile ${rowNo}: Kennzeichen „${kz}“ unbekannt — wie ohne behandelt`);
    current.ansaetze.push(rate);
    open = null;
    texts = [];
  };

  text.split(/\r?\n/).forEach((raw, i) => {
    const no = i + 1;
    if (raw.trim() === '') return;
    const z = raw.padEnd(80, ' ');
    const there = field(z, 1, 2);
    if (there === '00') {
      if (open) {
        messages.push(`Zeile ${no}: Rechenansatz vor neuer DA 00 nicht mit „=" abgeschlossen`);
        finish(open.zeilen.at(-1) as string, no);
      }
      const vb = field(z, 11, 16).trim();
      const output = field(z, 17, 20).trim() || null;
      if (vb && vb !== '23.003') messages.push(`Zeile ${no}: VB-Nummer „${vb}“ statt 23.003 — trotzdem gelesen`);
      if (output && output !== '2009') messages.push(`Zeile ${no}: VB-Ausgabe ${output} — gelesen nach den Regeln der Ausgabe 2009`);
      current = isNew(field(z, 21, 71).trim(), field(z, 72, 80).trim() || null, output, field(z, 3, 10).trim());
      return;
    }
    if (there !== '11') {
      messages.push(`Zeile ${no}: Datenart „${there}“ nicht gelesen`);
      return;
    }
    current ??= isNew(fileName, null, null, '');
    if (field(z, 13, 13) === '*') {
      if (open) {
        current.meldungen.push(`Zeile ${no}: Textzeile innerhalb eines Rechenansatzes`);
        return;
      }
      texts.push(field(z, 14, 69).trim());
      return;
    }
    if (!open) open = { zeilen: [z], erste: z };
    else open.zeilen.push(z);
    const fn = field(open.erste, 30, 31).trim();
    const values = field(z, 32, 69).trimEnd();
    // FN 91 and FN 00 end with „="; a one-value FN 00 may lack it; FN 01–90 is one line unless „=" is needed.
    const end = values.endsWith('=') || (fn !== '91' && fn !== '00') || (fn === '00' && open.zeilen.length === 1 && !/[+\-*/]\s*$/.test(values));
    if (end || open.zeilen.length >= 20) {
      if (!end) current.meldungen.push(`Zeile ${no}: Rechenansatz über 20 Zeilen ohne „=" — beendet`);
      finish(z, no);
    }
  });
  if (open && current) {
    messages.push('Letzter Rechenansatz nicht mit „=" abgeschlossen');
    finish((open as { zeilen: string[] }).zeilen.at(-1) as string, -1);
  }
  for (const a of measurements) messages.push(...a.meldungen.map((m) => `${a.name}: ${m}`));
  return { aufmasse: measurements, meldungen: messages };
}

function right(text: string, width: number): string {
  return text.slice(0, width).padStart(width, ' ');
}
function left(text: string, width: number): string {
  return text.slice(0, width).padEnd(width, ' ');
}

/** Address n → `0001A0` … `0001Z9`, then the next Blatt. */
function addressNo(n: number): string {
  const sheet = Math.floor(n / 260) + 1;
  const rest = n % 260;
  return `${String(sheet).padStart(4, '0')}${String.fromCharCode(65 + Math.floor(rest / 10))}${rest % 10}`;
}

/** Split an expression on spaces into lines of at most 38 characters (no value broken, 2.1.4). */
function linesOf(expression: string): string[] {
  const chunks: string[] = [];
  let line = '';
  for (const w of expression.split(/\s+/)) {
    if (line && `${line} ${w}`.length > 38) {
      chunks.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  chunks.push(line);
  return chunks;
}

/**
 * Write an Aufmaß as DA11, every Ansatz in FN 91. Addresses are given anew in order (they set the
 * order of processing, 2.2.5), one per line; references inside expressions follow the new ones.
 */
export function writeDa11(
  measurement: Measurement,
  widths: { lot: number; title: number; position: number },
): { text: string; meldungen: string[] } {
  const messages: string[] = [];
  const mask = ozInMask('0.0.0', widths).maske;
  const lines: string[] = [`00${left(measurement.kopf.auftrag, 8)}${left('23.003', 6)}2009${left(measurement.kopf.ueberschrift || measurement.name, 51)}${mask}`];
  // First pass: the lines of every Ansatz and their new addresses.
  let n = 0;
  const isNew = new Map<string, string>();
  const plan = measurement.ansaetze.map((a) => {
    const expression = a.fn === '91' && !a.ausdruck.trim().endsWith('=') ? `${a.ausdruck.trim()} =` : a.ausdruck.trim();
    const chunks = a.fn === '91' ? linesOf(expression) : [expression];
    const addresses = chunks.map(() => addressNo(n++));
    if (a.adresse) isNew.set(a.adresse, addresses.at(-1) as string);
    return { a, stuecke: chunks, adressen: addresses };
  });
  for (const { a, stuecke: chunks, adressen: addresses } of plan) {
    for (const t of a.texte ?? []) lines.push(`11${' '.repeat(10)}*${left(t, 56)}`);
    if (a.fn !== '91') messages.push(`${a.oz}: FN ${a.fn} wird unverändert als Werte geschrieben`);
    const oz = ozInMask(a.oz, widths).oz;
    const factor = a.faktor === null || a.faktor === 1 ? '      ' : right(String(Math.round(a.faktor * 1000)), 6);
    chunks.forEach((raw, i) => {
      const st = raw.replace(/\b\d{1,4}[A-Z]\d\b/g, (x) => isNew.get(x) ?? x);
      const last = i === chunks.length - 1;
      const adr = addresses[i] as string;
      lines.push(
        `11${left(oz, 9)}${left(a.v, 1)}${last ? left(a.kz, 1) : ' '}${left(i === 0 ? a.erlaeuterung : '', 9)}${i === 0 && a.abzug ? '-' : ' '}${i === 0 ? factor : '      '}${a.fn === '91' ? '91' : left(a.fn, 2)}${left(st, 38)}${adr}`,
      );
    });
  }
  return { text: `${lines.map((z) => z.trimEnd()).join('\r\n')}\r\n`, meldungen: messages };
}
