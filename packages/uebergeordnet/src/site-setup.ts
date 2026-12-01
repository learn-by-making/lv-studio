import type { Warning } from '@lv-studio/module-api';
import type { ConstructionTime } from './construction-time.js';
import {
  result,
  type MissingDetail,
  missingAsWarning,
  type PositionDraft,
  STANDARD_TITLE,
  slug,
  type OverarchingTitle,
  type OverarchingResult,
  count,
} from './shared.js';

/**
 * Baustelleneinrichtung (Spur 06) as proposals for one Gewerk's title
 * „Übergeordnete Positionen".
 *
 * Every quantity comes from a value somebody gave: the planner (BE-Fläche,
 * containers, fence length, yes/no for power and water) or another module (the
 * Bauzeit from the Bauzeitenplan). A missing value gives a proposal with
 * „Menge fehlt" and a line in `fehlend` — never a plausible number. „Nein" to
 * Baustrom is an answer (no position); no answer is not a „nein".
 */

export const SITE_SETUP_POSITIONS = [
  'einrichten',
  'raeumen',
  'vorhalten',
  'flaeche',
  'bauzaun',
  'container',
  'baustrom',
  'bauwasser',
] as const;
export type SiteSetupPosition = (typeof SITE_SETUP_POSITIONS)[number];

export type TimeUnit = 'Wo' | 'Mon';

export interface SiteSetupInput {
  gewerk: string;
  /** From `bauzeitJeGewerk()`; `null`/absent = not known. */
  bauzeit?: ConstructionTime | null;
  /** The planner's own Vorhaltedauer; beats the Bauzeit. Never converted between units. */
  vorhaltung?: { wert: number | null; einheit: TimeUnit } | null;
  /** Unit the time-based positions are billed in. Default `Mon`. */
  vorhalteEinheit?: TimeUnit;
  /** m². */
  beFlaeche?: number | null;
  /** Number of containers. */
  container?: number | null;
  /** m. */
  bauzaunLaenge?: number | null;
  baustrom?: boolean | null;
  bauwasser?: boolean | null;
  /** Which positions to propose; default all. */
  positionen?: readonly SiteSetupPosition[];
  /** € per unit where the planner has one; otherwise `null`. */
  preise?: Partial<Record<SiteSetupPosition, number | null>>;
}

const SHORT_TEXT: Record<SiteSetupPosition, string> = {
  einrichten: 'Baustelleneinrichtung einrichten',
  raeumen: 'Baustelleneinrichtung räumen',
  vorhalten: 'Baustelleneinrichtung vorhalten',
  flaeche: 'Baustelleneinrichtungsfläche',
  bauzaun: 'Bauzaun',
  container: 'Container vorhalten',
  baustrom: 'Baustromversorgung',
  bauwasser: 'Bauwasserversorgung',
};

const UNIT_TEXT: Record<TimeUnit, string> = { Wo: 'Wochen', Mon: 'Monate' };

/** The Vorhaltedauer in the billing unit, with its path in words — or why there is none. */
export function provisionDuration(
  e: Pick<SiteSetupInput, 'bauzeit' | 'vorhaltung' | 'vorhalteEinheit' | 'gewerk'>,
): { wert: number; formel: string } | { wert: null; grund: string } {
  const unitText = e.vorhalteEinheit ?? 'Mon';
  if (e.vorhaltung && e.vorhaltung.wert !== null) {
    if (e.vorhaltung.einheit !== unitText) {
      return {
        wert: null,
        grund:
          `Vorhaltung vom Planer in ${UNIT_TEXT[e.vorhaltung.einheit]}, abgerechnet wird in ` +
          `${UNIT_TEXT[unitText]} — nicht umgerechnet (ein Umrechnungsfaktor wäre geraten)`,
      };
    }
    return {
      wert: e.vorhaltung.wert,
      formel: `Vorhaltung ${count(e.vorhaltung.wert)} ${UNIT_TEXT[unitText]} (Planer)`,
    };
  }
  if (e.bauzeit) {
    const value = unitText === 'Wo' ? e.bauzeit.wochen : e.bauzeit.monate;
    return { wert: value, formel: e.bauzeit.formel };
  }
  return {
    wert: null,
    grund: `Bauzeit für „${e.gewerk}“ fehlt (kein Vorgang im Bauzeitenplan, keine Vorhaltung vom Planer)`,
  };
}

export interface SiteSetupOptions {
  titel?: OverarchingTitle;
}

/** Proposals for the Baustelleneinrichtung of one Gewerk. */
export function proposeSiteSetup(
  e: SiteSetupInput,
  options: SiteSetupOptions = {},
): OverarchingResult {
  const title = options.titel ?? STANDARD_TITLE;
  const unitText = e.vorhalteEinheit ?? 'Mon';
  const wanted = new Set(e.positionen ?? SITE_SETUP_POSITIONS);
  const drafts: PositionDraft[] = [];
  const missing: MissingDetail[] = [];
  const warnings: Warning[] = [];
  const key = (kind: SiteSetupPosition) => `uebergeordnet:${slug(e.gewerk)}:be:${kind}`;
  const price = (kind: SiteSetupPosition) => e.preise?.[kind] ?? null;
  const duration = provisionDuration(e);

  const isMissing = (kind: SiteSetupPosition, field: string, reason: string, unit: string) => {
    const f = { position: key(kind), feld: field, grund: `${SHORT_TEXT[kind]} („${e.gewerk}“): ${reason}` };
    missing.push(f);
    warnings.push(missingAsWarning(f, 'Position ohne Menge vorgeschlagen; Wert eintragen.'));
    drafts.push({
      key: key(kind),
      shortText: SHORT_TEXT[kind],
      unit,
      quantity: null,
      unitPrice: price(kind),
      formula: `Menge fehlt: ${reason}.`,
      skipped: [reason],
    });
  };

  for (const kind of SITE_SETUP_POSITIONS) {
    if (!wanted.has(kind)) continue;
    switch (kind) {
      case 'einrichten':
      case 'raeumen':
        drafts.push({
          key: key(kind),
          shortText: SHORT_TEXT[kind],
          unit: 'psch',
          quantity: 1,
          unitPrice: price(kind),
          formula: 'pauschal = 1',
        });
        break;
      case 'vorhalten':
        if (duration.wert === null) isMissing(kind, 'bauzeit', duration.grund, unitText);
        else
          drafts.push({
            key: key(kind),
            shortText: SHORT_TEXT[kind],
            unit: unitText,
            quantity: duration.wert,
            unitPrice: price(kind),
            formula: `${duration.formel} → ${count(duration.wert)} ${unitText}`,
          });
        break;
      case 'flaeche':
        if (e.beFlaeche == null) isMissing(kind, 'beFlaeche', 'BE-Fläche nicht angegeben', 'm²');
        else
          drafts.push({
            key: key(kind),
            shortText: SHORT_TEXT[kind],
            unit: 'm²',
            quantity: e.beFlaeche,
            unitPrice: price(kind),
            formula: `BE-Fläche ${count(e.beFlaeche)} m² (Planer)`,
          });
        break;
      case 'bauzaun':
        if (e.bauzaunLaenge == null)
          isMissing(kind, 'bauzaunLaenge', 'Bauzaunlänge nicht angegeben', 'm');
        else
          drafts.push({
            key: key(kind),
            shortText: SHORT_TEXT[kind],
            unit: 'm',
            quantity: e.bauzaunLaenge,
            unitPrice: price(kind),
            formula: `Bauzaun ${count(e.bauzaunLaenge)} m (Planer)`,
          });
        break;
      case 'container': {
        // GAEB `QU` holds at most 4 characters: „StMo“/„StWo“, not „St·Mon“.
        const unit = unitText === 'Wo' ? 'StWo' : 'StMo';
        if (e.container == null) isMissing(kind, 'container', 'Anzahl Container nicht angegeben', unit);
        else if (duration.wert === null) isMissing(kind, 'bauzeit', duration.grund, unit);
        else
          drafts.push({
            key: key(kind),
            shortText: SHORT_TEXT[kind],
            unit,
            quantity: e.container * duration.wert,
            unitPrice: price(kind),
            formula:
              `${count(e.container)} Container (Planer) × ${count(duration.wert)} ${unitText} ` +
              `[${duration.formel}] = ${count(e.container * duration.wert)} ${unit}`,
          });
        break;
      }
      case 'baustrom':
      case 'bauwasser': {
        const value = kind === 'baustrom' ? e.baustrom : e.bauwasser;
        const what = kind === 'baustrom' ? 'Baustrom' : 'Bauwasser';
        if (value === false) {
          warnings.push({
            kind: 'uebergeordnet-nicht-vorgesehen',
            text: `${what} für „${e.gewerk}“: vom Planer mit „nein“ beantwortet — keine Position.`,
            hint: 'Antwort des Planers, kein fehlender Wert.',
          });
        } else if (value == null) {
          isMissing(kind, kind, `${what} ja/nein nicht angegeben`, 'psch');
        } else {
          drafts.push({
            key: key(kind),
            shortText: SHORT_TEXT[kind],
            unit: 'psch',
            quantity: 1,
            unitPrice: price(kind),
            formula: `${what}: ja (Planer) — pauschal = 1`,
          });
        }
        break;
      }
    }
  }
  return result(e.gewerk, title, drafts, warnings, missing);
}
