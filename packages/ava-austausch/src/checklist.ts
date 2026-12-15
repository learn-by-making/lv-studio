import {
  kindOf,
  DEFAULT_OZ_MASK,
  hasAnyOpenConflict,
  isHintText,
  quantityMissing,
  type OzMask,
  POSITION_KIND_WORD,
  type Position,
  shortTextOf,
} from '@lv-studio/lv-model';
import type { ChangesSinceDispatch } from './changes.js';
import { csvCell } from './protocol.js';
import type { RoundTrip } from './round-trip.js';
import { type AvaProgramProfile, type WritablePhase, VIEWER_HINT } from './types.js';

/**
 * Vor dem Export — die Prüfliste. It **reports**; it stops a dispatch only
 * when the planner switched that on (`blockieren`), and then only for points
 * that are „auffällig“. A point that could not be checked says „nicht
 * geprüft“ with the reason — never „in Ordnung“.
 */

export type ItemState = 'ok' | 'auffaellig' | 'hinweis' | 'nicht-geprueft';

export const STATE_WORD: Readonly<Record<ItemState, string>> = {
  ok: 'in Ordnung',
  auffaellig: 'auffällig',
  hinweis: 'Hinweis',
  'nicht-geprueft': 'nicht geprüft',
};

export type ItemId =
  | 'qualitaet'
  | 'menge'
  | 'einheit'
  | 'preise'
  | 'positionsart'
  | 'oz-maske'
  | 'kurztext-laenge'
  | 'konflikte'
  | 'regelwerte'
  | 'aenderungen'
  | 'rundreise'
  | 'gaeb-viewer';

export interface ChecklistItem {
  id: ItemId;
  titel: string;
  zustand: ItemState;
  /** The state as a word (ZUSTAND_WORT). */
  wort: string;
  /** One sentence with the numbers. */
  text: string;
  /** Positions concerned. */
  oz: string[];
}

export interface Checklist {
  punkte: ChecklistItem[];
  /** The planner asked to stop on „auffällig“ and at least one point is. */
  blockiert: boolean;
  /** The points that stop the dispatch, when it is stopped. */
  gruende: string[];
  zusammenfassung: string;
  hinweis: typeof VIEWER_HINT;
}

/** The parts of a Qualitätsbericht (`packages/qualitaet`) the list reads — passed in, not run here. */
export interface QualityBrief {
  zusammenfassung: string;
  befunde: readonly { severity: string; text: string; at: { oz: string } }[];
  /** How many checks did not run. */
  nichtGeprueft: number;
}

export interface ChecklistInput {
  positionen: readonly Position[];
  phase: WritablePhase;
  profil?: AvaProgramProfile | null;
  /** The project's OZ mask (`lvOptionen.mask`); the profile's mask is compared against it. */
  ozMaske?: OzMask | null;
  /** The Qualitätsprüfung's report; `null`/missing = „nicht geprüft“. */
  qualitaet?: QualityBrief | null;
  /** The planner's limit for the short text (qualitaet rule `kurztextMaxLaenge`); `null` = not set. */
  kurztextMax?: number | null;
  /** Rule values used that the planner has not confirmed; `null` = not known. */
  unbestaetigteRegeln?: number | null;
  aenderungen?: ChangesSinceDispatch | null;
  rundreise?: RoundTrip | null;
  /**
   * The sync state from the exchange log. A return from the AVA that differs from a value set by
   * hand is a conflict too, even though it is not stored on the position: otherwise
   * the checklist would say „keine offenen Konflikte" while the LV shows one.
   */
  synchron?: { zeilen: readonly { oz: string; status: string }[] } | null;
  /** Stop the dispatch on „auffällig“. Default: report only. */
  blockieren?: boolean;
}

function item(
  id: ItemId,
  titleValue: string,
  state: ItemState,
  text: string,
  oz: string[] = [],
): ChecklistItem {
  return { id, titel: titleValue, zustand: state, wort: STATE_WORD[state], text, oz };
}

function ozList(oz: readonly string[], max = 8): string {
  return oz.length <= max
    ? oz.join(', ')
    : `${oz.slice(0, max).join(', ')} und ${oz.length - max} weitere`;
}

/** Do the OZ fit a mask (digits per part)? A malformed OZ is named. */
export function ozAgainstMask(
  positionList: readonly Position[],
  mask: OzMask,
): { passt: boolean; abweichend: string[]; unlesbar: string[] } {
  const deviating: string[] = [];
  const unreadable: string[] = [];
  // Every part against its level's digits (gbn/23: one to four outline levels, then the position).
  const widths = [...mask.headings, mask.position];
  for (const p of positionList) {
    const t = p.oz.trim().split('.');
    if (t.length !== widths.length || t.some((x) => !/^[0-9]+$/.test(x))) {
      unreadable.push(p.oz);
      continue;
    }
    if (t.some((x, i) => x.length !== widths[i])) deviating.push(p.oz);
  }
  return { passt: deviating.length + unreadable.length === 0, abweichend: deviating, unlesbar: unreadable };
}

function maskText(m: OzMask): string {
  return [...m.headings, m.position].map((n) => 'N'.repeat(n)).join('.');
}

export function checklist(e: ChecklistInput): Checklist {
  const live = e.positionen.filter((p) => !p.flags.isRemoved);
  const items: ChecklistItem[] = [];

  // 1. Qualitätsprüfung
  if (!e.qualitaet) {
    items.push(
      item(
        'qualitaet',
        'Qualitätsprüfung',
        'nicht-geprueft',
        'Die Qualitätsprüfung ist nicht gelaufen.',
      ),
    );
  } else {
    const severe = e.qualitaet.befunde.filter(
      (b) => b.severity === 'fehler' || b.severity === 'auffaellig',
    );
    const light = e.qualitaet.befunde.length - severe.length;
    items.push(
      item(
        'qualitaet',
        'Qualitätsprüfung',
        severe.length > 0
          ? 'auffaellig'
          : light > 0 || e.qualitaet.nichtGeprueft > 0
            ? 'hinweis'
            : 'ok',
        e.qualitaet.zusammenfassung,
        [...new Set(severe.map((b) => b.at.oz).filter((x) => x !== ''))],
      ),
    );
  }

  // 2. Menge
  const withoutQuantity = live.filter((p) => !isHintText(p) && quantityMissing(p)).map((p) => p.oz);
  items.push(
    withoutQuantity.length > 0
      ? item(
          'menge',
          'Mengen',
          'auffaellig',
          `${withoutQuantity.length} Position(en) ohne Menge (${ozList(withoutQuantity)}) — sie gehen ohne <Qty> hinaus, nie als 0; ob die AVA das in dieser Phase annimmt, ist offen.`,
          withoutQuantity,
        )
      : item('menge', 'Mengen', 'ok', 'Jede Position hat eine Menge.'),
  );

  // 3. Einheit
  const withoutUnit = live
    .filter((p) => !isHintText(p) && p.unit.trim() === '')
    .map((p) => p.oz);
  items.push(
    withoutUnit.length > 0
      ? item(
          'einheit',
          'Einheiten',
          'auffaellig',
          `${withoutUnit.length} Position(en) ohne Einheit (${ozList(withoutUnit)}).`,
          withoutUnit,
        )
      : item('einheit', 'Einheiten', 'ok', 'Jede Position hat eine Einheit.'),
  );

  // 4. Preise (X82 only)
  if (e.phase === 'X82') {
    const withoutPrice = live
      .filter((p) => !isHintText(p) && p.unitPrice === null)
      .map((p) => p.oz);
    items.push(
      withoutPrice.length > 0
        ? item(
            'preise',
            'Preise (X82)',
            'auffaellig',
            `${withoutPrice.length} Position(en) ohne Einheitspreis (${ozList(withoutPrice)}) — sie gehen ohne <UP> hinaus; ob das in X82 gültig ist, ist offen.`,
            withoutPrice,
          )
        : item('preise', 'Preise (X82)', 'ok', 'Jede Position hat einen Einheitspreis.'),
    );
  }

  // 5. Positionsart (a text goes out as `Remark` since GL.6: not counted)
  const special = live.filter((p) => kindOf(p) !== 'normal' && kindOf(p) !== 'text');
  if (special.length > 0) {
    const kinds = [...new Set(special.map((p) => POSITION_KIND_WORD[kindOf(p)]))].join(', ');
    items.push(
      item(
        'positionsart',
        'Positionsart',
        'hinweis',
        `${special.length} Position(en) mit Positionsart (${kinds}: ${ozList(special.map((p) => p.oz))}) — die Art wird nicht in GAEB geschrieben, dort Normalposition. Im PDF steht sie.`,
        special.map((p) => p.oz),
      ),
    );
  } else {
    items.push(item('positionsart', 'Positionsart', 'ok', 'Nur Grundpositionen.'));
  }

  // 6. OZ-Maske
  const projectMask = e.ozMaske ?? DEFAULT_OZ_MASK;
  const inLv = ozAgainstMask(live, projectMask);
  const profileMask = e.profil?.ozMaske ?? null;
  const maskTexts: string[] = [];
  let maskState: ItemState = 'ok';
  const maskOz = [...inLv.unlesbar, ...inLv.abweichend];
  if (!inLv.passt) {
    maskState = 'auffaellig';
    if (inLv.unlesbar.length > 0)
      maskTexts.push(`${inLv.unlesbar.length} OZ nicht lesbar (${ozList(inLv.unlesbar)})`);
    if (inLv.abweichend.length > 0)
      maskTexts.push(
        `${inLv.abweichend.length} OZ passen nicht zur Maske ${maskText(projectMask)} (${ozList(inLv.abweichend)})`,
      );
  } else {
    maskTexts.push(`Alle OZ passen zur Maske ${maskText(projectMask)}`);
  }
  if (profileMask && maskText(profileMask) !== maskText(projectMask)) {
    maskState = 'auffaellig';
    maskTexts.push(
      `das Profil „${e.profil?.name}“ nennt ${maskText(profileMask)}, das Projekt nummeriert ${maskText(projectMask)}`,
    );
  }
  maskTexts.push('die Datei nennt je Gliederungsebene ihre Stellen (BoQBkdn, eine BoQLevel je Ebene)');
  items.push(item('oz-maske', 'OZ-Maske', maskState, `${maskTexts.join('; ')}.`, maskOz));

  // 7. Kurztext-Länge
  if (e.kurztextMax == null) {
    items.push(
      item(
        'kurztext-laenge',
        'Kurztext-Länge',
        'nicht-geprueft',
        'Keine Höchstlänge hinterlegt — die Grenze ist eine GAEB-Frage und wird mit Fundstelle eingetragen.',
      ),
    );
  } else {
    const max = e.kurztextMax;
    const tooLong = live.filter((p) => [...shortTextOf(p)].length > max).map((p) => p.oz);
    items.push(
      tooLong.length > 0
        ? item(
            'kurztext-laenge',
            'Kurztext-Länge',
            'auffaellig',
            `${tooLong.length} Kurztext(e) länger als ${max} Zeichen (${ozList(tooLong)}).`,
            tooLong,
          )
        : item('kurztext-laenge', 'Kurztext-Länge', 'ok', `Kein Kurztext über ${max} Zeichen.`),
    );
  }

  // 8. Konflikte
  const fromAva = (e.synchron?.zeilen ?? []).filter((z) => z.status === 'konflikt').map((z) => z.oz);
  const conflicts = [...new Set([...live.filter(hasAnyOpenConflict).map((p) => p.oz), ...fromAva])];
  items.push(
    conflicts.length > 0
      ? item(
          'konflikte',
          'Offene Konflikte',
          'auffaellig',
          `${conflicts.length} Position(en) mit offenem Konflikt (${ozList(conflicts)})${fromAva.length > 0 ? `, davon ${fromAva.length} aus der Rückmeldung der AVA` : ''} — exportiert wird der Wert von Hand.`,
          conflicts,
        )
      : item('konflikte', 'Offene Konflikte', 'ok', 'Keine offenen Konflikte.'),
  );

  // 9. Regelwerte
  if (e.unbestaetigteRegeln == null) {
    items.push(
      item(
        'regelwerte',
        'Regelwerte',
        'nicht-geprueft',
        'Ob Regelwerte unbestätigt sind, ist nicht bekannt.',
      ),
    );
  } else {
    items.push(
      e.unbestaetigteRegeln > 0
        ? item(
            'regelwerte',
            'Regelwerte',
            'hinweis',
            `${e.unbestaetigteRegeln} Regelwert(e) vom Planer noch nicht bestätigt — Mengen beruhen auf vorbelegten Werten.`,
          )
        : item('regelwerte', 'Regelwerte', 'ok', 'Alle verwendeten Regelwerte sind bestätigt.'),
    );
  }

  // 10. Änderungen seit dem letzten Versand
  if (e.aenderungen?.versand) {
    const a = e.aenderungen;
    const n = a.geaendert.length + a.neu.length + a.entfallen.length;
    items.push(
      item(
        'aenderungen',
        'Seit dem letzten Versand',
        n > 0 ? 'hinweis' : 'ok',
        a.zusammenfassung,
        [...a.geaendert, ...a.neu, ...a.entfallen].map((x) => x.oz),
      ),
    );
  }

  // 11. Rundreise
  if (e.rundreise) {
    const r = e.rundreise;
    items.push(
      item(
        'rundreise',
        'Eigener Leser liest zurück',
        r.verluste.length > 0 ? 'hinweis' : 'ok',
        r.verluste.length > 0
          ? `${r.zusammenfassung} Kein Abgleich mit der XSD.`
          : `Der eigene Leser liest alles zurück, was geprüft wird. Kein Abgleich mit der XSD.`,
        [...new Set(r.verluste.map((v) => v.oz).filter((x): x is string => !!x))],
      ),
    );
  }

  // 12. GAEB unvalidated — always.
  items.push(item('gaeb-viewer', 'GAEB-Datei', 'hinweis', VIEWER_HINT));

  const notable = items.filter((x) => x.zustand === 'auffaellig');
  const blocked = e.blockieren === true && notable.length > 0;
  const number = (z: ItemState) => items.filter((x) => x.zustand === z).length;
  const summary = [
    `${number('ok')} in Ordnung`,
    `${number('auffaellig')} auffällig`,
    `${number('hinweis')} Hinweis(e)`,
    `${number('nicht-geprueft')} nicht geprüft`,
  ].join(' · ');
  return {
    punkte: items,
    blockiert: blocked,
    gruende: blocked ? notable.map((x) => `${x.titel}: ${x.text}`) : [],
    zusammenfassung: blocked
      ? `${summary} — Versand angehalten (so eingestellt)`
      : summary,
    hinweis: VIEWER_HINT,
  };
}

/** The checklist as text for the Austausch-Paket (UTF-8 with BOM, CRLF). */
export function checklistText(list: Checklist, header: string): string {
  const lines = [
    header,
    `Prüfliste vor dem Export — ${list.zusammenfassung}`,
    '',
    ...list.punkte.flatMap((x) => [`[${x.wort}] ${x.titel}: ${x.text}`]),
    '',
    list.hinweis,
  ];
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** The checklist as CSV (`;`, BOM, CRLF). */
export function checklistCsv(list: Checklist): string {
  const header = ['Punkt', 'Zustand', 'Text', 'OZ'].join(';');
  const lines = list.punkte.map((x) =>
    [x.titel, x.wort, x.text, x.oz.join(', ')].map(csvCell).join(';'),
  );
  return `﻿${[header, ...lines].join('\r\n')}\r\n`;
}
