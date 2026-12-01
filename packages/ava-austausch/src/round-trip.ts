import { exportGaeb, type GaebVersion, importGaeb } from '@lv-studio/gaeb';
import {
  kindOf,
  compareOz,
  longTextOf,
  quantityMissing,
  POSITION_KIND_WORD,
  type Position,
  parseOz,
  quantityOf,
  round2,
  shortTextOf,
  type Title,
} from '@lv-studio/lv-model';
import { titlePosition } from '@lv-studio/rueckimport';
import { normalText } from './fingerprint.js';
import { DRAFT_HINT } from './types.js';

/**
 * The round-trip self test: our exporter writes, our reader reads back, and
 * the two LVs are compared. It shows what **our own** reader loses — Los,
 * Positionsart, a missing quantity, a missing unit — so the planner knows the
 * limits before a file leaves the office.
 *
 * It is **not** a validation. Both sides are this app's unvalidated code: a
 * structure both get wrong in the same way passes here and fails in an AVA.
 */

export const NO_XSD_HINT =
  'Selbsttest mit dem eigenen Exporter und dem eigenen Leser — dieser Test prüft nicht gegen die GAEB-XSD (das tun die Tests des Exporters) und importiert in keine AVA.' as const;

export type LossKind =
  | 'Position'
  | 'OZ'
  | 'Los'
  | 'Titel'
  | 'Positionsart'
  | 'Wahlgruppe'
  | 'Menge'
  | 'Einheit'
  | 'Kurztext'
  | 'Langtext'
  | 'Preis';

export interface Loss {
  art: LossKind;
  oz?: string;
  text: string;
}

export interface RoundTrip {
  phase: '83' | '82';
  version: GaebVersion;
  exportiert: number;
  zurueckgelesen: number;
  /** Positions that came back with every compared field intact. */
  ohneVerlust: number;
  verluste: Loss[];
  /** What never travels in GAEB from this app, by design — not a loss of the reader. */
  grenzen: string[];
  /** The reader's own warnings. */
  leserHinweise: string[];
  zusammenfassung: string;
  hinweis: typeof NO_XSD_HINT;
  entwurf: typeof DRAFT_HINT;
}

export interface RoundTripOptions {
  phase?: '83' | '82';
  version?: GaebVersion;
  /** Label of the lot bracket the exporter writes. */
  losName?: string;
  includeSourceReferences?: boolean;
}

export function roundTripTest(
  lv: { name: string; titles: readonly Title[]; positions: readonly Position[] },
  options: RoundTripOptions = {},
): RoundTrip {
  const phase = options.phase ?? '83';
  const version = options.version ?? '3.3';
  const live = lv.positions.filter((p) => !p.flags.isRemoved);
  const losses: Loss[] = [];
  const limits = [
    'Herkunft der Mengen (Räume, Rechenweg) und Werte von Hand mit Grund reisen nicht mit — nur der wirksame Wert.',
    'Entfernte Positionen werden nicht exportiert.',
    ...(phase === '83' ? ['X83 trägt keine Preise.'] : []),
  ];

  const written = exportGaeb(live, lv.titles, {
    projectName: lv.name,
    phase,
    version,
    ...(options.losName ? { lotLabel: options.losName } : {}),
    ...(options.includeSourceReferences ? { includeSourceReferences: true } : {}),
    programSystem: 'LV-Studio Rundreise-Test',
  });

  let readResult: ReturnType<typeof importGaeb>;
  try {
    readResult = importGaeb(written.xml, `rundreise.X${phase}`);
  } catch (error) {
    const text = error instanceof Error ? error.message : 'unbekannt';
    return {
      phase,
      version,
      exportiert: written.positionCount,
      zurueckgelesen: 0,
      ohneVerlust: 0,
      verluste: [{ art: 'Position', text: `Der eigene Leser liest die Datei nicht: ${text}` }],
      grenzen: limits,
      leserHinweise: [],
      zusammenfassung: 'Die eigene Datei ist mit dem eigenen Leser nicht lesbar.',
      hinweis: NO_XSD_HINT,
      entwurf: DRAFT_HINT,
    };
  }

  // Match by title.position: the reader always composes lot 1.
  const back = new Map<string, Position[]>();
  for (const p of readResult.positions) {
    const k = titlePosition(p.oz) ?? p.oz;
    back.set(k, [...(back.get(k) ?? []), p]);
  }
  const titleBack = new Map(readResult.titles.map((t) => [t.key, t.name]));
  const missing = new Set(readResult.missingQuantity);

  // Lot: written from the first OZ, read back as 1 — and its label is not read at all.
  const lots = [...new Set(live.map((p) => parseOz(p.oz)?.lot).filter((x): x is string => !!x))];
  if (lots.length > 1) {
    losses.push({
      art: 'Los',
      text: `Das LV hat ${lots.length} Lose (${lots.join(', ')}); der Exporter schreibt eine Los-Klammer, der Leser verwirft das Los.`,
    });
  } else if (lots[0] !== undefined && Number(lots[0]) !== 1) {
    losses.push({
      art: 'Los',
      text: `Los ${lots[0]} wird beim Zurücklesen zu Los 1 (der Leser verwirft das Los).`,
    });
  }
  losses.push({
    art: 'Los',
    text: `Die Bezeichnung der Los-Klammer („${options.losName ?? 'Ausbau – Flächengewerke'}“) liest der eigene Leser nicht zurück.`,
  });

  // Titles that hold positions.
  for (const t of lv.titles) {
    if (!live.some((p) => p.title === t.key)) continue;
    const name = titleBack.get(t.key);
    if (name === undefined) {
      losses.push({
        art: 'Titel',
        oz: t.key,
        text: `Titel ${t.key} „${t.name}“ kommt nicht zurück.`,
      });
    } else if (name !== t.name) {
      losses.push({
        art: 'Titel',
        oz: t.key,
        text: `Titel ${t.key}: „${t.name}“ kommt als „${name}“ zurück.`,
      });
    }
  }

  let withoutLoss = 0;
  const used = new Set<Position>();
  for (const p of live.slice().sort((a, b) => compareOz(a.oz, b.oz))) {
    const k = titlePosition(p.oz) ?? p.oz;
    const hits = (back.get(k) ?? []).find((x) => !used.has(x));
    if (!hits) {
      losses.push({ art: 'Position', oz: p.oz, text: `${p.oz}: kommt nicht zurück.` });
      continue;
    }
    used.add(hits);
    const before = losses.length;
    const lot = parseOz(p.oz)?.lot;
    if (hits.oz !== p.oz && !(lot !== undefined && Number(lot) !== 1)) {
      losses.push({ art: 'OZ', oz: p.oz, text: `${p.oz}: kommt als ${hits.oz} zurück.` });
    }
    const kindValue = kindOf(p);
    if (kindValue !== 'normal') {
      losses.push({
        art: 'Positionsart',
        oz: p.oz,
        text: `${p.oz}: ${POSITION_KIND_WORD[kindValue]} kommt als Normalposition zurück (die Art wird nicht geschrieben).`,
      });
    }
    if (p.alternativeGroup && p.alternativeGroup.trim() !== '') {
      losses.push({
        art: 'Wahlgruppe',
        oz: p.oz,
        text: `${p.oz}: Wahlgruppe „${p.alternativeGroup}“ geht verloren.`,
      });
    }
    const backMissing = missing.has(hits.key);
    if (quantityMissing(p) && !backMissing) {
      losses.push({
        art: 'Menge',
        oz: p.oz,
        text: `${p.oz}: Menge fehlt im LV, geht als 0,000 hinaus und kommt als Menge 0 zurück.`,
      });
    } else if (!quantityMissing(p)) {
      const a = round2(quantityOf(p));
      const b = round2(hits.source.quantity);
      if (backMissing || Math.abs(a - b) > 0.0005) {
        losses.push({
          art: 'Menge',
          oz: p.oz,
          text: `${p.oz}: Menge ${a} kommt als ${backMissing ? '„fehlt“' : b} zurück.`,
        });
      }
    }
    if (p.unit.trim() !== hits.unit.trim()) {
      losses.push({
        art: 'Einheit',
        oz: p.oz,
        text: `${p.oz}: Einheit „${p.unit || '—'}“ kommt als „${hits.unit || '—'}“ zurück.`,
      });
    }
    if (normalText(shortTextOf(p)) !== normalText(hits.source.shortText)) {
      losses.push({ art: 'Kurztext', oz: p.oz, text: `${p.oz}: Kurztext kommt anders zurück.` });
    }
    if (
      !options.includeSourceReferences &&
      normalText(longTextOf(p)) !== normalText(hits.source.longText)
    ) {
      losses.push({ art: 'Langtext', oz: p.oz, text: `${p.oz}: Langtext kommt anders zurück.` });
    }
    if (phase === '82') {
      const a = p.unitPrice === null ? null : round2(p.unitPrice);
      const b = hits.unitPrice === null ? null : round2(hits.unitPrice);
      if (a !== b) {
        losses.push({
          art: 'Preis',
          oz: p.oz,
          text: `${p.oz}: EP ${a ?? '—'} kommt als ${b ?? '—'} zurück.`,
        });
      }
    }
    if (losses.length === before) withoutLoss += 1;
  }

  const byKind = new Map<LossKind, number>();
  for (const v of losses) byKind.set(v.art, (byKind.get(v.art) ?? 0) + 1);
  const parts = [...byKind.entries()].map(([a, n]) => `${a} ${n}×`);
  return {
    phase,
    version,
    exportiert: written.positionCount,
    zurueckgelesen: readResult.positions.length,
    ohneVerlust: withoutLoss,
    verluste: losses,
    grenzen: limits,
    leserHinweise: readResult.warnings,
    zusammenfassung: `${withoutLoss} von ${live.length} Position(en) kommen unverändert zurück; Verluste: ${parts.join(', ') || 'keine'}.`,
    hinweis: NO_XSD_HINT,
    entwurf: DRAFT_HINT,
  };
}
