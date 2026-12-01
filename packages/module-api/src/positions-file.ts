import { Contribution, contributionNamesToEnglish, PositionKind, AlternativeRole } from '@lv-studio/lv-model';
import { z } from 'zod';
import type { PositionProposal, ProposalResult, Warning } from './index.js';

/**
 * The positions file `lvstudio-positionen/1` (decision 0054): a `ProposalResult` an outside tool
 * writes — bauablauf-4d, a spreadsheet macro, another office program — for the app to take in
 * through the normal merge, exactly like a built-in module's result. Manual values, locks and
 * conflicts then behave as they do for every module; the file never writes the LV.
 *
 * Not to be confused with `lvstudio-vorschlaege/1` (packages/befehle): that one carries single
 * *commands* an AI proposed (set this text, that price), each reviewed by a person. This one
 * carries *positions with their quantity breakdown* — component by component, with `elementId`,
 * `bauabschnitt` and `merkmale` (gbn/13) — which a GAEB file cannot carry.
 *
 * Read as untrusted input:
 * - every position is checked on its own; a broken one is left out **with its number and the
 *   reason**, the others come in (a partial result is a result, not a failure);
 * - keys are put under `extern:<modul>:` so a file can never take over a built-in module's
 *   position (`flaechen:carpet`) and its manual values;
 * - a quantity of `null` is „Menge fehlt", never 0; a sum of the rows that differs from the
 *   quantity is reported, never corrected;
 * - a position without rows is accepted but counted: its quantity cannot be traced.
 */
export const POSITIONS_FILE_FORMAT = 'lvstudio-positionen/1' as const;
export const POSITIONS_FILE_EXTENSION = '.positionen.json';

const Text = z.string();

const ProposalSchema = z.object({
  key: z.string().min(1),
  titleKey: z.string().min(1),
  titleName: Text.default(''),
  positionNumber: z.string().regex(/^\d+$/, 'Positionsnummer nur aus Ziffern'),
  lot: z.string().regex(/^\d+$/, 'Los nur aus Ziffern').optional(),
  unit: Text.default(''),
  shortText: Text.default(''),
  longText: Text.default(''),
  /** `null`: the source has no quantity (Menge fehlt). */
  quantity: z.number().finite().nullable(),
  unitPrice: z.number().finite().nullable().default(null),
  // The file names a row's section and properties `bauabschnitt` and `merkmale` (as `.gbn` did up
  // to gbn/17); the app's rows say `section` and `properties`. Both are read.
  contributions: z.array(z.preprocess(contributionNamesToEnglish, Contribution)).default([]),
  skipped: z.array(Text).default([]),
  formula: Text.default(''),
  positionsart: PositionKind.optional(),
  wahlGruppe: Text.optional(),
  wahlRolle: AlternativeRole.optional(),
  mitGp: z.boolean().optional(),
});

const Header = z.object({
  format: z.literal(POSITIONS_FILE_FORMAT),
  /** The tool that wrote the file, shown in the log and the position's origin. */
  werkzeug: z.object({ name: z.string().min(1), version: Text.optional() }),
  /** Short key for the position keys (`extern:<modul>:…`); default: the tool's name. */
  modul: Text.optional(),
  titel: z.array(z.object({ key: z.string().min(1), name: Text })).default([]),
  positionen: z.array(z.unknown()),
  hinweise: z
    .array(z.object({ kind: Text.optional(), text: z.string(), hint: Text.optional() }))
    .default([]),
});

export interface PositionsFileResult {
  ok: true;
  /** The proposals as a module would return them, keys already namespaced. */
  ergebnis: ProposalResult;
  werkzeug: { name: string; version?: string };
  modul: string;
  /** Positions left out, by number in the file (1-based), with the reason. */
  verworfen: { nr: number; key: string | null; grund: string }[];
  /** Positions without rows: accepted, their quantity cannot be traced. */
  ohneMengenzeilen: string[];
}

export type PositionsFileRead = PositionsFileResult | { ok: false; grund: string };

function slug(s: string): string {
  return (
    s
      .trim()
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'extern'
  );
}

function errorText(e: z.ZodError): string {
  return e.issues
    .map((i) => (i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message))
    .join('; ');
}

const de = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 3 });

/** Read a positions file. Pure: text in, proposals and what was refused out. */
export function readPositionsFile(text: string): PositionsFileRead {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, grund: 'Keine JSON-Datei.' };
  }
  const format = (raw as { format?: unknown } | null)?.format;
  if (format !== POSITIONS_FILE_FORMAT) {
    return {
      ok: false,
      grund:
        typeof format === 'string'
          ? `Format „${format}“ ist keine Positionsdatei (erwartet ${POSITIONS_FILE_FORMAT}).`
          : `Keine Positionsdatei: Angabe „format“: „${POSITIONS_FILE_FORMAT}“ fehlt.`,
    };
  }
  const header = Header.safeParse(raw);
  if (!header.success) return { ok: false, grund: `Kopf der Datei: ${errorText(header.error)}` };
  const k = header.data;
  const moduleName = slug(k.modul ?? k.werkzeug.name);
  const prefix = `extern:${moduleName}:`;

  const discarded: PositionsFileResult['verworfen'] = [];
  const withoutQuantityRows: string[] = [];
  const warnings: Warning[] = k.hinweise.map((h) => ({
    kind: h.kind ?? 'extern',
    text: h.text,
    hint: h.hint ?? `Hinweis aus ${k.werkzeug.name}.`,
  }));
  const proposals: PositionProposal[] = [];
  const seen = new Set<string>();

  k.positionen.forEach((entry, i) => {
    const rowNumber = i + 1;
    const rawKey = (entry as { key?: unknown } | null)?.key;
    const v = ProposalSchema.safeParse(entry);
    if (!v.success) {
      discarded.push({
        nr: rowNumber,
        key: typeof rawKey === 'string' ? rawKey : null,
        grund: errorText(v.error),
      });
      return;
    }
    const p = v.data;
    const key = p.key.startsWith(prefix) ? p.key : `${prefix}${p.key}`;
    if (seen.has(key)) {
      discarded.push({ nr: rowNumber, key: p.key, grund: 'Schlüssel kommt doppelt vor.' });
      return;
    }
    seen.add(key);
    const skipped = [...p.skipped];
    if (p.quantity === null)
      skipped.push(`Menge fehlt in der Datei von ${k.werkzeug.name}; vom Planer einzutragen.`);
    if (p.contributions.length === 0) withoutQuantityRows.push(p.key);
    else if (p.quantity !== null) {
      const sum = p.contributions.reduce((s, c) => s + c.quantity, 0);
      if (Math.abs(sum - p.quantity) > 0.0005 * Math.max(1, Math.abs(p.quantity))) {
        warnings.push({
          kind: 'extern-summe',
          text: `${p.key}: Menge ${de(p.quantity)}, Summe der Mengenzeilen ${de(sum)}.`,
          hint: 'Übernommen wie geliefert — die Abweichung klärt das liefernde Werkzeug.',
        });
      }
    }
    proposals.push({
      key,
      titleKey: p.titleKey,
      titleName: p.titleName,
      positionNumber: p.positionNumber,
      ...(p.lot !== undefined ? { lot: p.lot } : {}),
      unit: p.unit,
      shortText: p.shortText,
      longText: p.longText,
      quantity: p.quantity ?? 0,
      ...(p.quantity === null ? { mengeFehlt: true } : {}),
      unitPrice: p.unitPrice,
      contributions: p.contributions,
      skipped,
      formula: p.formula || `aus ${k.werkzeug.name}`,
      ...(p.positionsart !== undefined ? { positionsart: p.positionsart } : {}),
      ...(p.wahlGruppe !== undefined ? { wahlGruppe: p.wahlGruppe } : {}),
      ...(p.wahlRolle !== undefined ? { wahlRolle: p.wahlRolle } : {}),
      ...(p.mitGp !== undefined ? { mitGp: p.mitGp } : {}),
    });
  });

  if (discarded.length > 0) {
    warnings.push({
      kind: 'extern-verworfen',
      text: `${discarded.length} Position(en) der Datei nicht übernommen: ${discarded
        .map((x) => `Nr. ${x.nr}${x.key ? ` (${x.key})` : ''} — ${x.grund}`)
        .join(' · ')}`,
      hint: 'Die übrigen Positionen sind übernommen; die genannten fehlen im LV.',
    });
  }
  if (withoutQuantityRows.length > 0) {
    warnings.push({
      kind: 'extern-ohne-mengenzeilen',
      text: `${withoutQuantityRows.length} Position(en) ohne Mengenzeilen: ${withoutQuantityRows.join(', ')}.`,
      hint: 'Die Menge ist übernommen, lässt sich aber nicht bis zum Bauteil zurückverfolgen.',
    });
  }

  // Titles: as the file lists them, then any a position names that the list misses.
  const titles = new Map(k.titel.map((t) => [t.key, t]));
  for (const p of proposals)
    if (!titles.has(p.titleKey)) titles.set(p.titleKey, { key: p.titleKey, name: p.titleName });

  return {
    ok: true,
    ergebnis: { titles: [...titles.values()], proposals, warnings: warnings },
    werkzeug: k.werkzeug.version
      ? { name: k.werkzeug.name, version: k.werkzeug.version }
      : { name: k.werkzeug.name },
    modul: moduleName,
    verworfen: discarded,
    ohneMengenzeilen: withoutQuantityRows,
  };
}

/** JSON Schema (2020-12) of the file, for anybody writing one. */
export function positionsFileSchema(): unknown {
  return {
    ...(z.toJSONSchema(Header.extend({ positionen: z.array(ProposalSchema) }), {
      io: 'input',
    }) as Record<string, unknown>),
    $id: POSITIONS_FILE_FORMAT,
    title: 'LV-Studio Positionsdatei',
  };
}
