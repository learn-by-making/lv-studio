/**
 * Text checks of the Qualitätsprüfung.
 *
 * They read positions and return findings; nothing here writes a text, a
 * quantity or a price. Every finding says „auffällig" or „Hinweis", carries the
 * words or numbers it was found by, and a check whose switch is empty is listed
 * in `notRun` with its reason — „nichts gefunden" and „nicht geprüft" stay
 * apart.
 *
 * Where a question can be asked of the numbers, it is: whether a quantity is a
 * count is read off the breakdown rows, never off the formula in words
 * (docs/invariants.md, „Ask the numbers, not the prose").
 */

import {
  kindOf,
  executionDescriptionOf,
  type Contribution,
  normalisedUnit,
  eur,
  fmt,
  hasQuantityAndPrice,
  provenanceLabel,
  isTextElement,
  longTextOf,
  type Position,
  arithmeticAmount,
  shortTextOf,
  alternativeRoleOf,
  addOnBase,
  addOnUnitProblem,
  missingTextRefs,
  withResolvedTextRefs,
} from '@lv-studio/lv-model';
import type { QualityFinding, PartResult, TextCheckId } from './finding.js';
import { type QualityRules, rulesWithDefault } from './rules.js';

/* ------------------------------------------------------------------ *
 * Reading numbers with units.
 * ------------------------------------------------------------------ */

/** Units read next to a number. Longest first so „m²" wins over „m". */
const UNITS = [
  'N/mm²',
  'kN/m²',
  'kg/m²',
  'mm',
  'cm',
  'dm',
  'm²',
  'm2',
  'm³',
  'm3',
  'm',
  'kg',
  'kN',
  'dB',
  '°C',
  '%',
  'l',
] as const;

/** Lengths compare across mm/cm/dm/m; everything else only with itself. */
const LENGTH_IN_MM: Record<string, number> = { mm: 1, cm: 10, dm: 100, m: 1000 };

function normaliseUnit(e: string): string {
  if (e === 'm2') return 'm²';
  if (e === 'm3') return 'm³';
  return e;
}

export interface Dimension {
  /** As written, e.g. „2,5 mm". */
  wort: string;
  zahl: number;
  einheit: string;
}

const ESC = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const DIMENSION_RE = new RegExp(
  `(?<![\\w.,])(\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?|\\d+(?:[.,]\\d+)?)\\s?(${UNITS.map(ESC).join('|')})(?![A-Za-zÄÖÜäöüß0-9²³/])`,
  'g',
);

/** A German number: „1.234,5", „2,5"; a lone dot with 1–2 decimals („3.0") is a decimal point. */
export function germanNumber(text: string): number | null {
  let t = text;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '');
  t = t.replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Every „number unit" in a text, in order. */
export function readDimensions(text: string): Dimension[] {
  const out: Dimension[] = [];
  for (const m of text.matchAll(DIMENSION_RE)) {
    const number = germanNumber(m[1] as string);
    if (number == null) continue;
    out.push({ wort: m[0].trim(), zahl: number, einheit: normaliseUnit(m[2] as string) });
  }
  return out;
}

function comparable(a: Dimension, b: Dimension): boolean {
  return a.einheit === b.einheit || (a.einheit in LENGTH_IN_MM && b.einheit in LENGTH_IN_MM);
}

function same(a: Dimension, b: Dimension): boolean {
  if (!comparable(a, b)) return false;
  const fa = LENGTH_IN_MM[a.einheit] ?? 1;
  const fb = LENGTH_IN_MM[b.einheit] ?? 1;
  return Math.abs(a.zahl * fa - b.zahl * fb) < 1e-9;
}

/* ------------------------------------------------------------------ *
 * Materials.
 * ------------------------------------------------------------------ */

/**
 * Words for materials, as they turn up inside compounds („Kautschukbelag").
 * A vocabulary of nouns, not a catalogue of anything: no class, no property,
 * no standard. Callers may pass their own.
 */
export const MATERIAL_WORDS: readonly string[] = [
  'Kautschuk',
  'Linoleum',
  'PVC',
  'Vinyl',
  'Parkett',
  'Laminat',
  'Teppich',
  'Fliese',
  'Naturstein',
  'Betonwerkstein',
  'Beton',
  'Estrich',
  'Gipsplatte',
  'Gipskarton',
  'Gipsfaser',
  'Zementplatte',
  'Mineralwolle',
  'Holz',
  'Eiche',
  'Buche',
  'Fichte',
  'Edelstahl',
  'Stahl',
  'Aluminium',
  'Kupfer',
  'Zink',
  'Glas',
  'Kalkzement',
  'Silikat',
  'Dispersion',
  'Epoxid',
  'Polyurethan',
];

/** Material words in a text; a shorter word only found inside a longer found one is the same mention. */
export function readMaterials(
  text: string,
  words: readonly string[] = MATERIAL_WORDS,
): string[] {
  const small = text.toLowerCase();
  const hits: { wort: string; von: number; bis: number }[] = [];
  for (const word of words) {
    const w = word.toLowerCase();
    let i = small.indexOf(w);
    while (i >= 0) {
      hits.push({ wort: word, von: i, bis: i + w.length });
      i = small.indexOf(w, i + 1);
    }
  }
  const keep = hits.filter(
    (t) =>
      !hits.some(
        (u) => u !== t && u.bis - u.von > t.bis - t.von && u.von <= t.von && u.bis >= t.bis,
      ),
  );
  return [...new Set(keep.map((t) => t.wort))];
}

/* ------------------------------------------------------------------ *
 * Placeholders.
 * ------------------------------------------------------------------ */

const PLACEHOLDER: { name: string; re: RegExp }[] = [
  { name: 'Doppelklammer', re: /\[\[[^\]]*\]\]/g },
  { name: 'XX', re: /(?<![A-Za-zÄÖÜäöüß])X{2,}(?![A-Za-zÄÖÜäöüß])/g },
  { name: 'x,xx', re: /(?<![A-Za-z0-9])[xX]+,[xX]+(?![A-Za-z0-9])/g },
  { name: '???', re: /\?{2,}/g },
];

const CHOICE_CLIENT = /nach Wahl de[sr] (?:AG|Auftraggeber(?:s|in)?|Bauherr(?:n|in)?)/i;

/** The sentence around a position in a text. */
function sentenceAround(text: string, index: number): string {
  const before = text.lastIndexOf('.', index - 1);
  const line = text.lastIndexOf('\n', index - 1);
  const start = Math.max(before, line) + 1;
  const end = text.slice(index).search(/[.\n]/);
  return text.slice(start, end < 0 ? undefined : index + end).trim();
}

export interface PlaceholderFind {
  art: string;
  wort: string;
  satz: string;
}

/**
 * Placeholders in a text. „nach Wahl des AG" counts only when its sentence
 * offers no choice: no colon after the phrase and no „oder" in the sentence.
 */
export function findPlaceholders(text: string): PlaceholderFind[] {
  const out: PlaceholderFind[] = [];
  for (const { name, re } of PLACEHOLDER) {
    for (const m of text.matchAll(re)) {
      out.push({ art: name, wort: m[0], satz: sentenceAround(text, m.index ?? 0) });
    }
  }
  const choice = CHOICE_CLIENT.exec(text);
  if (choice) {
    const sentence = sentenceAround(text, choice.index);
    const afterPhrase = text.slice(choice.index + choice[0].length, choice.index + choice[0].length + 3);
    if (!/^\s*:/.test(afterPhrase) && !/\boder\b/i.test(sentence)) {
      out.push({ art: 'Wahl ohne Auswahl', wort: choice[0], satz: sentence });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Units.
 * ------------------------------------------------------------------ */

type QuantityKind = 'flaeche' | 'laenge' | 'volumen' | 'stueck' | 'andere';

export function quantityKindOfUnit(unitText: string): QuantityKind {
  const e = unitText.trim().toLowerCase().replace(/\.$/, '');
  if (['m²', 'm2', 'qm'].includes(e)) return 'flaeche';
  if (['m', 'lfm', 'lfdm'].includes(e)) return 'laenge';
  if (['m³', 'm3', 'cbm'].includes(e)) return 'volumen';
  if (['st', 'stk', 'stck', 'stück'].includes(e)) return 'stueck';
  return 'andere';
}

/** A row with no geometric basis whose quantity is a whole number: a count. */
function countRow(row: Contribution): boolean {
  return (
    row.floorArea == null &&
    row.perimeter == null &&
    row.height == null &&
    Number.isInteger(row.quantity)
  );
}

/* ------------------------------------------------------------------ *
 * The checks.
 * ------------------------------------------------------------------ */

export interface TextCheckOptions {
  regeln?: Partial<QualityRules>;
  /** Material vocabulary; default `MATERIALWOERTER`. */
  materialwoerter?: readonly string[];
}

function live(positions: readonly Position[]): Position[] {
  return positions.filter((p) => !p.flags.isRemoved);
}

function at(p: Position) {
  return { positionKey: p.key, oz: p.oz };
}

const quote = (xs: readonly string[]) => xs.map((x) => `„${x}"`).join(', ');

export function checkShortLongNumber(positions: readonly Position[]): QualityFinding[] {
  const out: QualityFinding[] = [];
  for (const p of live(positions)) {
    if (isTextElement(p)) continue;
    const short = readDimensions(shortTextOf(p));
    const long = readDimensions(longTextOf(p));
    if (longTextOf(p).trim() === '') continue;
    for (const k of short) {
      if (long.some((l) => same(k, l))) continue;
      // Named as the competing values only in the same written unit: 100 mm
      // against a 3,50 m wall height is not the same dimension.
      const others = long.filter((l) => l.einheit === k.einheit);
      out.push({
        id: `kurzLangZahl:${p.key}:${k.wort}`,
        check: 'kurzLangZahl',
        quelle: 'text',
        severity: others.length > 0 ? 'auffaellig' : 'hinweis',
        text:
          others.length > 0
            ? `${p.oz}: Kurztext nennt ${k.wort}, Langtext ${others.map((a) => a.wort).join(', ')}`
            : `${p.oz}: ${k.wort} steht nur im Kurztext`,
        hint:
          others.length > 0
            ? 'Ein Maß im Kurztext, das im Langtext so nicht vorkommt, während dort andere Werte derselben Größe stehen — prüfen, welcher gilt.'
            : 'Der Langtext beschreibt die Leistung; ein Maß nur im Kurztext ist leicht überlesen.',
        at: at(p),
        evidence: [
          { label: 'Kurztext', value: shortTextOf(p) },
          { label: 'Maß im Kurztext', value: k.wort },
          {
            label: 'Werte derselben Größe im Langtext',
            value: others.length > 0 ? others.map((a) => a.wort).join(', ') : 'keine',
          },
        ],
      });
    }
  }
  return out;
}

export function checkShortLongMaterial(
  positions: readonly Position[],
  words: readonly string[] = MATERIAL_WORDS,
): QualityFinding[] {
  const out: QualityFinding[] = [];
  for (const p of live(positions)) {
    if (isTextElement(p) || longTextOf(p).trim() === '') continue;
    const short = readMaterials(shortTextOf(p), words);
    const long = readMaterials(longTextOf(p), words);
    const shortOnly = short.filter((m) => !long.includes(m));
    if (shortOnly.length === 0) continue;
    const longOnly = long.filter((m) => !short.includes(m));
    const contradiction = longOnly.length > 0 && short.every((m) => !long.includes(m));
    out.push({
      id: `kurzLangMaterial:${p.key}`,
      check: 'kurzLangMaterial',
      quelle: 'text',
      severity: contradiction ? 'auffaellig' : 'hinweis',
      text: contradiction
        ? `${p.oz}: Kurztext nennt ${quote(shortOnly)}, Langtext ${quote(longOnly)}`
        : `${p.oz}: ${quote(shortOnly)} nur im Kurztext`,
      hint: contradiction
        ? 'Kurz- und Langtext nennen verschiedene Materialien und keines gemeinsam — prüfen, welcher Text gilt.'
        : 'Ein Material, das der Langtext nicht beschreibt, ist für den Bieter nicht festgelegt.',
      at: at(p),
      evidence: [
        { label: 'Kurztext', value: shortTextOf(p) },
        { label: 'Material im Kurztext', value: quote(short) },
        { label: 'Material im Langtext', value: long.length > 0 ? quote(long) : 'keines erkannt' },
      ],
    });
  }
  return out;
}

export function checkShortTextLength(
  positions: readonly Position[],
  rules: QualityRules,
): QualityFinding[] {
  const rule = rules.kurztextMaxLaenge;
  const max = rule.value;
  if (max == null) return [];
  const foundAt =
    [rule.reference, rule.clause, rule.edition].filter((s) => s && s.trim() !== '').join(', ') ||
    'ohne Fundstelle';
  const out: QualityFinding[] = [];
  for (const p of live(positions)) {
    const n = [...shortTextOf(p)].length;
    if (n <= max) continue;
    out.push({
      id: `kurztextLaenge:${p.key}`,
      check: 'kurztextLaenge',
      quelle: 'text',
      severity: 'auffaellig',
      text: `${p.oz}: Kurztext hat ${n} Zeichen, Grenze ${max}`,
      hint: 'Ein zu langer Kurztext wird von manchen Programmen abgeschnitten — kürzen und den Rest in den Langtext.',
      at: at(p),
      evidence: [
        { label: 'Zeichen', value: String(n) },
        {
          label: 'Grenze',
          value: `${max} (${provenanceLabel(rule.source)}${rule.confirmed ? ', bestätigt' : ', unbestätigt'})`,
        },
        { label: 'Fundstelle', value: foundAt },
      ],
    });
  }
  return out;
}

export function checkPlaceholders(positions: readonly Position[]): QualityFinding[] {
  const out: QualityFinding[] = [];
  for (const p of live(positions)) {
    const finds = [
      ...findPlaceholders(shortTextOf(p)).map((f) => ({ ...f, wo: 'Kurztext' })),
      ...findPlaceholders(longTextOf(p)).map((f) => ({ ...f, wo: 'Langtext' })),
    ];
    if (finds.length === 0) continue;
    out.push({
      id: `platzhalter:${p.key}`,
      check: 'platzhalter',
      quelle: 'text',
      severity: 'auffaellig',
      text: `${p.oz}: ${finds.length === 1 ? 'Platzhalter' : `${finds.length} Platzhalter`} im Text`,
      hint: 'Vor dem Versand ausfüllen oder die Auswahl nennen — ein Platzhalter lässt den Bieter raten.',
      at: at(p),
      evidence: finds.map((f) => ({
        label: `${f.wo}: ${f.art}`,
        value: `„${f.wort}" in „${f.satz}"`,
      })),
    });
  }
  return out;
}

export function checkUnitQuantityKind(positions: readonly Position[]): QualityFinding[] {
  const out: QualityFinding[] = [];
  for (const p of live(positions)) {
    const rows = p.contributions;
    if (rows.length === 0) continue;
    const kindWord = quantityKindOfUnit(p.unit);
    const sum = rows.reduce((s, r) => s + r.quantity, 0);
    if ((kindWord === 'flaeche' || kindWord === 'laenge' || kindWord === 'volumen') && rows.every(countRow)) {
      out.push({
        id: `einheitMengenart:${p.key}`,
        check: 'einheitMengenart',
        quelle: 'text',
        severity: 'auffaellig',
        text: `${p.oz}: Einheit ${p.unit}, die Menge ist aber gezählt`,
        hint: 'Keine Zeile hat eine Fläche, einen Umfang oder eine Höhe, alle Mengen sind ganze Zahlen — das ist eine Stückzahl, keine Fläche oder Länge.',
        at: at(p),
        evidence: [
          { label: 'Einheit', value: p.unit },
          { label: 'Zeilen', value: String(rows.length) },
          {
            label: 'Mengen je Zeile',
            value:
              rows
                .slice(0, 6)
                .map((r) => fmt(r.quantity))
                .join(', ') + (rows.length > 6 ? ' …' : ''),
          },
          { label: 'Geometrie in den Zeilen', value: 'keine' },
          { label: 'Summe', value: fmt(sum) },
        ],
      });
    } else if (kindWord === 'stueck') {
      const fraction = rows.filter((r) => !Number.isInteger(r.quantity));
      if (fraction.length === 0) continue;
      out.push({
        id: `einheitMengenart:${p.key}`,
        check: 'einheitMengenart',
        quelle: 'text',
        severity: 'auffaellig',
        text: `${p.oz}: Einheit ${p.unit}, aber Bruchteile in der Menge`,
        hint: 'Eine Stückzahl ist ganz; Bruchteile deuten auf eine gemessene Größe mit falscher Einheit.',
        at: at(p),
        evidence: [
          { label: 'Einheit', value: p.unit },
          { label: 'Zeilen mit Bruchteil', value: `${fraction.length} von ${rows.length}` },
          { label: 'Beispiel', value: `${fraction[0]?.roomId}: ${fmt(fraction[0]?.quantity)}` },
        ],
      });
    }
  }
  return out;
}

function normaliseText(t: string): string {
  return t.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function checkLongTextPrice(
  positions: readonly Position[],
  rules: QualityRules,
): QualityFinding[] {
  const min = rules.langtextDoppeltMinLaenge.value;
  if (min == null) return [];
  const groups = new Map<string, Position[]>();
  for (const p of live(positions)) {
    if (p.unitPrice == null) continue;
    const t = normaliseText(longTextOf(p));
    if (t.length < min) continue;
    const k = `${p.unit.trim().toLowerCase()}\u0000${t}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const out: QualityFinding[] = [];
  for (const group of groups.values()) {
    const prices = new Set(group.map((p) => p.unitPrice));
    if (group.length < 2 || prices.size < 2) continue;
    const first = group[0] as Position;
    out.push({
      id: `langtextPreis:${first.key}`,
      check: 'langtextPreis',
      quelle: 'text',
      severity: 'auffaellig',
      text: `${group.map((p) => p.oz).join(', ')}: gleicher Langtext, ${prices.size} verschiedene Preise`,
      hint: 'Gleiche Leistung, gleiche Einheit, anderer Einheitspreis — entweder unterscheiden sich die Leistungen (dann die Texte), oder ein Preis ist veraltet.',
      at: at(first),
      evidence: [
        { label: 'Einheit', value: first.unit },
        ...group.map((p) => ({ label: p.oz, value: eur(p.unitPrice) })),
        { label: 'Langtext (Anfang)', value: longTextOf(first).slice(0, 80) },
      ],
    });
  }
  return out;
}

/** OZ references like „01.0010" or „1.01.0010" in a text. */
const OZ_REF = /(?<![\d.,])\d{1,4}(?:\.\d{1,4}){0,2}\.\d{2,4}(?!\d)(?!\.\d)/g;

function ozParts(oz: string): number[] {
  return oz.split('.').map((s) => Number(s));
}

/** A reference matches a position when its parts equal the trailing parts of the position's OZ. */
function ozFits(ref: string, oz: string): boolean {
  const r = ozParts(ref);
  const o = ozParts(oz);
  if (r.length > o.length) return false;
  const tail = o.slice(o.length - r.length);
  return r.every((n, i) => n === tail[i]);
}

function isAddOn(p: Position): 'art' | 'text' | null {
  if (kindOf(p) === 'zulage') return 'art';
  return /^\s*zulage\b/i.test(shortTextOf(p)) ? 'text' : null;
}

export function checkAddOnWithoutBase(positions: readonly Position[]): QualityFinding[] {
  const all = live(positions);
  const out: QualityFinding[] = [];
  for (const p of all) {
    const how = isAddOn(p);
    if (!how) continue;
    const identifier = how === 'art' ? 'Positionsart Zulage' : 'Kurztext beginnt mit „Zulage"';
    // The base set by key is the answer when there is one.
    if (how === 'art' && p.addOnTo !== undefined) {
      if (addOnBase(p, all)) continue;
      const gone = positions.find((q) => q.key === p.addOnTo);
      out.push({
        id: `zulageOhneGrund:${p.key}`,
        check: 'zulageOhneGrund',
        quelle: 'text',
        severity: 'auffaellig',
        text: `${p.oz}: Zulage zu einer Grundposition, die nicht mehr im LV steht`,
        hint: 'Die zugeordnete Grundposition wurde gelöscht oder hat keine Menge mehr; ohne sie lässt sich die Zulage nicht bepreisen. Grundposition neu zuordnen.',
        at: at(p),
        evidence: [
          { label: 'Erkannt als Zulage', value: identifier },
          {
            label: 'Zugeordnete Grundposition',
            value: gone ? `${gone.oz}${gone.flags.isRemoved ? ' (gelöscht)' : ''}` : p.addOnTo,
          },
        ],
      });
      continue;
    }
    const refs = [...longTextOf(p).matchAll(OZ_REF), ...shortTextOf(p).matchAll(OZ_REF)]
      .map((m) => m[0])
      .filter((r) => !ozFits(r, p.oz));
    const named = [...new Set(refs)];
    if (named.length > 0) {
      const missing = named.filter((r) => !all.some((q) => q !== p && ozFits(r, q.oz)));
      if (missing.length === 0) continue;
      out.push({
        id: `zulageOhneGrund:${p.key}`,
        check: 'zulageOhneGrund',
        quelle: 'text',
        severity: 'auffaellig',
        text: `${p.oz}: Zulage verweist auf ${missing.join(', ')} — nicht im LV`,
        hint: 'Die genannte Grundposition fehlt; ohne sie lässt sich die Zulage nicht bepreisen.',
        at: at(p),
        evidence: [
          { label: 'Erkannt als Zulage', value: identifier },
          { label: 'Genannte OZ', value: named.join(', ') },
          { label: 'Nicht gefunden', value: missing.join(', ') },
        ],
      });
      continue;
    }
    const reason = all.filter(
      (q) => q !== p && q.title === p.title && !isAddOn(q) && hasQuantityAndPrice(q),
    );
    if (reason.length > 0) continue;
    out.push({
      id: `zulageOhneGrund:${p.key}`,
      check: 'zulageOhneGrund',
      quelle: 'text',
      severity: 'auffaellig',
      text: `${p.oz}: Zulage ohne Grundposition im Titel`,
      hint: 'Der Text nennt keine Grundposition, und im Titel steht keine andere Position, zu der die Zulage gehören kann.',
      at: at(p),
      evidence: [
        { label: 'Erkannt als Zulage', value: identifier },
        { label: 'Titel', value: p.title || '—' },
        { label: 'Andere Positionen im Titel', value: '0' },
      ],
    });
  }
  return out;
}

/**
 * A Zulage whose base has another unit, or is a lump sum (`zulageEinheitProblem`
 * in lv-model). Only a base set by key is judged — a base named in the text is
 * a guess this check does not build on.
 */
export function checkAddOnUnit(positions: readonly Position[]): QualityFinding[] {
  const all = live(positions);
  const out: QualityFinding[] = [];
  for (const p of all) {
    if (kindOf(p) !== 'zulage') continue;
    const base = addOnBase(p, all);
    if (!base) continue;
    const problemText = addOnUnitProblem(p, base);
    if (!problemText) continue;
    out.push({
      id: `zulageEinheit:${p.key}`,
      check: 'zulageEinheit',
      quelle: 'text',
      severity: 'auffaellig',
      text: `${p.oz}: Zulage zu ${base.oz} — ${normalisedUnit(base.unit) === 'psch' ? 'Grundposition pauschal' : 'andere Einheit'}`,
      hint: problemText,
      at: at(p),
      evidence: [
        { label: 'Einheit der Zulage', value: p.unit.trim() || '—' },
        { label: `Einheit der Grundposition ${base.oz}`, value: base.unit.trim() || '—' },
      ],
    });
  }
  return out;
}

const IDENTIFIER_WORD = /bedarf|eventual|wahl|alternativ/i;

export function checkContingencyAlternative(positions: readonly Position[]): QualityFinding[] {
  const out: QualityFinding[] = [];
  for (const p of live(positions)) {
    const kindWord = kindOf(p);
    if (kindWord !== 'bedarf' && kindWord !== 'wahl') continue;
    const text = `${shortTextOf(p)}\n${longTextOf(p)}`;
    const group = p.alternativeGroup?.trim() ?? '';
    const isMissing: string[] = [];
    if (kindWord === 'wahl' && group === '') isMissing.push('Wahlgruppe');
    if (!IDENTIFIER_WORD.test(text)) isMissing.push('Kennung im Text');
    if (isMissing.length === 0) continue;
    out.push({
      id: `bedarfWahlOhneKennung:${p.key}`,
      check: 'bedarfWahlOhneKennung',
      quelle: 'text',
      severity: isMissing.includes('Wahlgruppe') ? 'auffaellig' : 'hinweis',
      text: `${p.oz}: ${kindWord === 'wahl' ? 'Wahlposition' : 'Bedarfsposition'} ohne ${isMissing.join(' und ')}`,
      hint:
        kindWord === 'wahl' && group === ''
          ? 'Ohne Gruppe ist nicht zu erkennen, wogegen die Wahlposition steht.'
          : 'Die Positionsart geht nicht in die GAEB-Datei (0025); ohne Wort im Text liest der Bieter eine normale Position.',
      at: at(p),
      evidence: [
        { label: 'Positionsart', value: kindWord },
        { label: 'Wahlgruppe', value: group || '—' },
        { label: 'Gesucht im Text', value: '„Bedarf", „Eventual", „Wahl", „Alternativ"' },
      ],
    });
  }
  return out;
}

/**
 * Wahl groups: a group needs exactly one Grundposition. None — the
 * bidder does not know what the alternatives replace, and the total holds
 * none of them; two — two alternatives are both in the total. A Wahlposition
 * whose role nobody set counts in the total and is
 * reported with its group.
 */
export function checkAlternativeGroups(positions: readonly Position[]): QualityFinding[] {
  const groups = new Map<string, Position[]>();
  for (const p of live(positions)) {
    if (kindOf(p) !== 'wahl') continue;
    const g = p.alternativeGroup?.trim() ?? '';
    if (g === '') continue; // reported by bedarfWahlOhneKennung
    groups.set(g, [...(groups.get(g) ?? []), p]);
  }
  const out: QualityFinding[] = [];
  for (const [group, ps] of groups) {
    const reason = ps.filter((p) => alternativeRoleOf(p) === 'grund');
    const alternative = ps.filter((p) => alternativeRoleOf(p) === 'alternativ');
    const open = ps.filter((p) => alternativeRoleOf(p) === null);
    const evidence = [
      { label: 'Wahlgruppe', value: group },
      { label: 'Grundposition', value: reason.map((p) => p.oz).join(', ') || 'keine' },
      { label: 'Alternativ', value: alternative.map((p) => p.oz).join(', ') || 'keine' },
      { label: 'Rolle nicht gesetzt', value: open.map((p) => p.oz).join(', ') || 'keine' },
    ];
    const first = ps[0] as Position;
    if (reason.length > 1) {
      out.push({
        id: `wahlGruppeGrund:${group}:zwei`,
        check: 'wahlGruppeGrund',
        quelle: 'text',
        severity: 'auffaellig',
        text: `Wahlgruppe ${group}: ${reason.length} Grundpositionen (${reason.map((p) => p.oz).join(', ')})`,
        hint: 'Je Wahlgruppe steht eine Grundposition in der Summe; mit zwei zählen zwei Ausführungen derselben Leistung.',
        at: at(reason[1] as Position),
        evidence,
      });
    } else if (reason.length === 0 && open.length === 0) {
      out.push({
        id: `wahlGruppeGrund:${group}:keine`,
        check: 'wahlGruppeGrund',
        quelle: 'text',
        severity: 'auffaellig',
        text: `Wahlgruppe ${group}: keine Grundposition, nur Alternativen`,
        hint: 'Alternativen stehen nicht in der Summe; ohne Grundposition fehlt die Leistung im Gesamtpreis, und der Bieter weiß nicht, was sie ersetzen.',
        at: at(first),
        evidence,
      });
    }
    if (open.length > 0) {
      out.push({
        id: `wahlGruppeGrund:${group}:offen`,
        check: 'wahlGruppeGrund',
        quelle: 'text',
        severity: 'hinweis',
        text: `Wahlgruppe ${group}: Rolle nicht gesetzt bei ${open.map((p) => p.oz).join(', ')}`,
        hint: 'Ohne Rolle zählt die Position in die Summe (wie vor gbn/11). „Grund" oder „alternativ" setzen, damit die Summe sagt, was gemeint ist.',
        at: at(open[0] as Position),
        evidence,
      });
    }
  }
  return out;
}

/** „Ausführung wie AB …" that points to an Ausführungsbeschreibung no longer in the LV. */
export function checkExecutionAs(positions: readonly Position[]): QualityFinding[] {
  const out: QualityFinding[] = [];
  for (const p of live(positions)) {
    if (p.executionAs === undefined) continue;
    if (executionDescriptionOf(p, positions)) continue;
    const target = positions.find((q) => q.key === p.executionAs);
    out.push({
      id: `ausfuehrungWieOhneAb:${p.key}`,
      check: 'ausfuehrungWieOhneAb',
      quelle: 'text',
      severity: 'auffaellig',
      text: `${p.oz}: „Ausführung wie" verweist auf eine Ausführungsbeschreibung, die nicht im LV steht`,
      hint: 'Die Position beschreibt sich über die Ausführungsbeschreibung; fehlt sie, fehlt dem Bieter die Beschreibung. Verweis neu setzen oder lösen.',
      at: at(p),
      evidence: [
        {
          label: 'Verweis auf',
          value: target
            ? `${target.oz} (${target.flags.isRemoved ? 'gelöscht' : `jetzt ${kindOf(target)}`})`
            : `Schlüssel ${p.executionAs} — nicht im LV`,
        },
      ],
    });
  }
  return out;
}

/**
 * A Bedarfsposition ohne GP is not an error — the finding explains what it
 * means for the total, with the arithmetic amount kept out of it.
 */
export function checkContingencyWithoutTotal(positions: readonly Position[]): QualityFinding[] {
  const out: QualityFinding[] = [];
  for (const p of live(positions)) {
    if (kindOf(p) !== 'bedarf' || p.withTotal !== false) continue;
    const amount = arithmeticAmount(p);
    out.push({
      id: `bedarfOhneGp:${p.key}`,
      check: 'bedarfOhneGp',
      quelle: 'text',
      severity: 'hinweis',
      text: `${p.oz}: Bedarfsposition ohne GP — nicht in der Summe`,
      hint: 'Der Bieter gibt nur den Einheitspreis an; der Gesamtpreis wird nicht gebildet und steht in keiner Summe. Soll der Betrag in die Wertung, „mit GP" wählen.',
      at: at(p),
      evidence: [
        { label: 'Positionsart', value: 'Bedarfsposition ohne GP' },
        {
          label: 'Rechnerisch (Menge × EP), nicht in der Summe',
          value: amount === null ? 'ohne Preis oder Menge' : eur(amount),
        },
      ],
    });
  }
  return out;
}

/**
 * A reference in a position's text („Ausführung wie Pos. …“, NE11.1) whose target is no longer in the LV.
 * The text then says „Bezugsposition nicht mehr im LV“ where the OZ stood; the check lists it.
 */
export function checkTextReferences(positions: readonly Position[]): QualityFinding[] {
  return missingTextRefs(positions).map(({ position: p, key, ozBefore }, i) => ({
    id: `bezugOhneZiel:${p.key}:${i}`,
    check: 'bezugOhneZiel',
    quelle: 'text',
    severity: 'auffaellig',
    text: `${p.oz}: der Text verweist auf eine Bezugsposition, die nicht mehr im LV steht`,
    hint: 'Der Bieter liest „wie Pos. …“ ohne die Position, auf die es sich bezieht. Text neu fassen oder die Position wieder aufnehmen.',
    at: at(p),
    evidence: [{ label: 'Verweis auf', value: ozBefore ? `${ozBefore} (gelöscht)` : `Schlüssel ${key} — nicht im LV` }],
  }));
}

/* ------------------------------------------------------------------ *
 * All text checks.
 * ------------------------------------------------------------------ */

export function textCheck(
  stored: readonly Position[],
  options: TextCheckOptions = {},
): PartResult<TextCheckId> {
  // The checks read a text as the bidder reads it: a reference with its target's OZ (NE11.1).
  const positions = withResolvedTextRefs(stored);
  const rules = rulesWithDefault(options.regeln);
  const findings: QualityFinding[] = [];
  const ran: TextCheckId[] = [];
  const notRun: { check: TextCheckId; grund: string }[] = [];

  const switches: [TextCheckId, keyof QualityRules, () => QualityFinding[], string][] = [
    [
      'kurzLangZahl',
      'kurzLangZahl',
      () => checkShortLongNumber(positions),
      'Maßvergleich Kurz-/Langtext ist ausgeschaltet.',
    ],
    [
      'kurzLangMaterial',
      'kurzLangMaterial',
      () => checkShortLongMaterial(positions, options.materialwoerter),
      'Materialvergleich Kurz-/Langtext ist ausgeschaltet.',
    ],
    [
      'kurztextLaenge',
      'kurztextMaxLaenge',
      () => checkShortTextLength(positions, rules),
      'Keine Höchstlänge für den Kurztext hinterlegt — die Grenze ist eine GAEB-Frage (docs/open-questions-gaeb.md).',
    ],
    [
      'platzhalter',
      'platzhalter',
      () => checkPlaceholders(positions),
      'Platzhaltersuche ist ausgeschaltet.',
    ],
    [
      'einheitMengenart',
      'einheitMengenart',
      () => checkUnitQuantityKind(positions),
      'Vergleich Einheit/Mengenart ist ausgeschaltet.',
    ],
    [
      'langtextPreis',
      'langtextDoppeltMinLaenge',
      () => checkLongTextPrice(positions, rules),
      'Keine Mindestlänge für den Langtextvergleich gesetzt.',
    ],
    [
      'zulageOhneGrund',
      'zulageOhneGrund',
      () => checkAddOnWithoutBase(positions),
      'Zulagenprüfung ist ausgeschaltet.',
    ],
    [
      'zulageEinheit',
      'zulageEinheit',
      () => checkAddOnUnit(positions),
      'Einheitenprüfung der Zulagen ist ausgeschaltet.',
    ],
    [
      'bedarfWahlOhneKennung',
      'bedarfWahlOhneKennung',
      () => checkContingencyAlternative(positions),
      'Prüfung der Bedarfs-/Wahlpositionen ist ausgeschaltet.',
    ],
    [
      'wahlGruppeGrund',
      'wahlGruppeGrund',
      () => checkAlternativeGroups(positions),
      'Prüfung der Wahlgruppen ist ausgeschaltet.',
    ],
    [
      'ausfuehrungWieOhneAb',
      'ausfuehrungWieOhneAb',
      () => checkExecutionAs(positions),
      'Prüfung der Verweise auf Ausführungsbeschreibungen ist ausgeschaltet.',
    ],
    [
      'bezugOhneZiel',
      'bezugOhneZiel',
      () => checkTextReferences(stored),
      'Prüfung der Verweise auf Bezugspositionen ist ausgeschaltet.',
    ],
    [
      'bedarfOhneGp',
      'bedarfOhneGp',
      () => checkContingencyWithoutTotal(positions),
      'Hinweis zu Bedarfspositionen ohne GP ist ausgeschaltet.',
    ],
  ];
  for (const [check, rule, run, reason] of switches) {
    if (rules[rule].value == null) {
      notRun.push({ check, grund: reason });
      continue;
    }
    findings.push(...run());
    ran.push(check);
  }
  return { befunde: findings, ran, notRun };
}
