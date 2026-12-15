/**
 * „LV aus der AVA zurückholen“: the store side of the
 * three-way comparison in `packages/ava-austausch` (`dreiwegeAbgleich`).
 *
 * Reading a returned LV (X83, or X82/X84/X86) records it in the exchange log
 * with its full content and applies **nothing**. The review model is computed
 * from the log (base), the record (THEIRS) and the open LV (MINE) whenever a
 * layout asks. Applying takes the planner's selection, turns it into
 * operations (`abgleichPlan`) and runs them through core's paths — manual
 * values (`setOverride`), the price layer (`setzePreis`), lvedit (insert,
 * delete, restore, Positionsart, title) — in **one** undo step with one log
 * entry, then appends an Anwendungsvermerk with every decision per field.
 */

import { sha256, sha256Text } from '@lv-studio/archive';
import {
  type AvaComparison,
  type ComparisonOperation,
  type ExchangeProcess,
  type AvaProtocolData,
  comparisonBase,
  comparisonPlan,
  noteApplication,
  type AvaReference,
  AVA_ASSIGNMENT_SOURCE,
  threeWayComparison,
  setSettings,
  type FieldDecision,
  LEADING_WORD,
  LEADING_SYSTEMS,
  type LeadingSystem,
  leadingFor,
  contentFromFile,
  feedbackFrom,
  processesFor,
  createProcess,
} from '@lv-studio/ava-austausch';
import {
  appendLog,
  insertPosition,
  insertTitle,
  type LogDetails,
  type Lv,
  deletePositions,
  rememberStep,
  nextHistoryId,
  setOverride,
  setPositionKind,
  setPrice,
  restorePositions,
  historyStep,
} from '@lv-studio/core';
import {
  compareOz,
  compareDotted,
  joinOz,
  parentTitleKey,
  type ManualChange,
  type OverridableField,
  type Position,
  type PositionKind,
} from '@lv-studio/lv-model';
import { readEditedLv, compare } from '@lv-studio/rueckimport';
import { withLog } from '@lv-studio/stapel';
import { withDuplicatesSettled } from '../check-marks.js';
import type { LvResult } from '../lv-actions.js';
import type { Read, SetState } from '../areas/typen.js';
import { type AvaFileInput, avaProtocolFrom, withAva } from './ava-exchange.js';

/* ------------------------------------------------------------------ types */

export type AvaEditedResult =
  | {
      ok: true;
      vorgang: ExchangeProcess;
      bezug: AvaReference | null;
      /** The review model, as it stands right after reading. Nothing is applied. */
      abgleich: AvaComparison;
      meldungen: string[];
    }
  | { ok: false; grund: string };

export type AvaComparisonResult = { ok: true; abgleich: AvaComparison } | { ok: false; grund: string };

export type AvaComparisonApplyResult =
  | {
      ok: true;
      text: string;
      /** Proposals applied („aus AVA übernommen“). */
      angewendet: number;
      /** Proposals not chosen („LV-Studio behalten“). */
      behalten: number;
      /** Chosen but not applied, with the reason. */
      abgelehnt: { vorschlag: string; grund: string }[];
      /** Positions touched, e.g. to select them. */
      keys: string[];
      meldungen: string[];
    }
  | { ok: false; grund: string };

export interface AvaComparisonState {
  /** Read an LV the AVA worked on (X83; X82/X84/X86 too), record it with its content — nothing applied. */
  avaEditedLvRead: (
    file: AvaFileInput,
    details?: { profilId?: string | null; occasion?: string; at?: string; who?: string },
  ) => Promise<AvaEditedResult>;
  /** The three-way review model of a returned LV (default: the last one of the open Gewerk). */
  avaComparison: (importId?: string) => AvaComparisonResult;
  /**
   * Apply the selected proposals (ids; default: the pre-selection — a deletion
   * only when named) in one undoable step, logged per field.
   */
  avaComparisonApply: (
    importId: string,
    chosen?: readonly string[],
  ) => AvaComparisonApplyResult;
  /** Which system leads in a conflict (pre-selection only). */
  avaLeading: () => { setting: LeadingSystem; word: string } | null;
  avaLeadingSet: (f: LeadingSystem) => LvResult;
}

function now(): string {
  return new Date().toISOString();
}

function textFrom(content: Uint8Array | string): string {
  return typeof content === 'string' ? content : new TextDecoder('utf-8').decode(content);
}

function checksumFrom(content: Uint8Array | string): Promise<string> {
  return typeof content === 'string' ? sha256Text(content) : sha256(content);
}

const FIELD: Partial<Record<string, OverridableField>> = {
  Menge: 'quantity',
  Kurztext: 'shortText',
  Langtext: 'longText',
};

/* ---------------------------------------------------------------- actions */

export function avaComparisonActions(set: SetState, get: Read): AvaComparisonState {
  const access = () => get().stackAccess;

  function protocol(): AvaProtocolData | { fehler: string } {
    const stack = access()?.read();
    if (!stack) {
      return {
        fehler: 'Kein Projekt (Stapel) geöffnet — das Austauschprotokoll gehört zum Projekt.',
      };
    }
    return avaProtocolFrom(stack);
  }

  function write(p: AvaProtocolData, log: string | null): string | null {
    const z = access();
    if (!z) return 'Kein Projekt (Stapel) geöffnet.';
    return z.change((s, w) => {
      const out = withAva(s, p);
      return log ? withLog(out, w, log, z.activeTrack() ?? undefined) : out;
    });
  }

  const trade = () => get().trackContext?.trade ?? null;

  function comparisonFor(p: AvaProtocolData, importId?: string): AvaComparisonResult {
    const project = get().project;
    if (!project) return { ok: false, grund: 'Kein Projekt geöffnet.' };
    const v = importId
      ? p.vorgaenge.find((x) => x.id === importId)
      : processesFor(p, trade())
          .filter((x) => x.richtung === 'ein' && x.bearbeitet)
          .at(-1);
    if (!v) {
      return {
        ok: false,
        grund: importId
          ? `${importId} gibt es im Austauschprotokoll nicht.`
          : 'Noch kein bearbeitetes LV aus der AVA gelesen.',
      };
    }
    if (v.richtung !== 'ein' || !v.inhalt) {
      return { ok: false, grund: `${v.id} ist kein als bearbeitetes LV gelesener Rücklauf.` };
    }
    return {
      ok: true,
      abgleich: threeWayComparison({
        datei: { name: v.datei, phase: v.phase, inhalt: v.inhalt },
        basis: comparisonBase(p, v.id),
        lv: { positions: project.positions, titles: project.titles },
        fuehrend: leadingFor(p, v.id, v.gewerk ?? trade()),
        importId: v.id,
        bestaetigt: get().assignments.filter((g) => g.quelle === AVA_ASSIGNMENT_SOURCE),
      }),
    };
  }

  return {
    avaEditedLvRead: async (file, details = {}) => {
      const project = get().project;
      if (!project) return { ok: false, grund: 'Kein Projekt geöffnet.' };
      const start = protocol();
      if ('fehler' in start) return { ok: false, grund: start.fehler };
      const xml = textFrom(file.inhalt);
      const r = readEditedLv(xml, file.name);
      if (!r.ok) return { ok: false, grund: `${file.name}: ${r.fehler}` };
      const comparison = compare(project.positions, r.datei);
      const feedback = feedbackFrom(comparison);
      const at = details.at ?? now();
      const phase = `X${r.datei.phase}` as ExchangeProcess['phase'];
      // The version as the file states it in <Version> — the element our own reader reads.
      const version = /<Version>\s*([^<\s]+)\s*<\/Version>/.exec(xml)?.[1] ?? null;
      const created = createProcess(start, {
        richtung: 'ein',
        programm: details.profilId ?? null,
        datei: file.name,
        phase,
        gaebVersion: version,
        lvFassung: null,
        pruefsumme: await checksumFrom(file.inhalt),
        bytes:
          typeof file.inhalt === 'string'
            ? new TextEncoder().encode(file.inhalt).length
            : file.inhalt.byteLength,
        am: at,
        wer: details.who ?? 'planer',
        anlass: details.occasion ?? 'bearbeitetes LV aus der AVA',
        gewerk: trade(),
        spur: get().trackContext?.track ?? null,
        lvName: r.datei.name,
        rueckmeldung: feedback,
        inhalt: contentFromFile(r.datei, r.titel),
        bearbeitet: true,
        dateiOz: r.datei.positionen.filter((x) => !x.doppelt).map((x) => x.oz),
      });
      if (!created.ok) return { ok: false, grund: created.grund };
      const { protokoll: p, vorgang: process } = created.wert;
      const a = comparisonFor(p, process.id);
      if (!a.ok) return { ok: false, grund: a.grund };
      const logText = `AVA-Rücklauf ${process.id}: ${file.name} (${phase}) als bearbeitetes LV gelesen · Bezug: ${process.bezug?.exportId ?? 'keiner'} (${process.bezug?.sicherheit ?? '—'}) · ${a.abgleich.zusammenfassung}`;
      const reason = write(p, logText);
      if (reason) return { ok: false, grund: reason };
      const after = get().project;
      if (after) {
        set({
          project: { ...after, log: appendLog(after.log, 'import', logText, at) },
          dirty: true,
          saved: false,
        });
      }
      set({ avaFiles: { ...get().avaFiles, [process.id]: [file] } });
      return {
        ok: true,
        vorgang: process,
        bezug: process.bezug ?? null,
        abgleich: a.abgleich,
        meldungen: [
          ...r.bericht.filter((m) => m.art !== 'info').map((m) => m.text),
          ...(process.bezug && process.bezug.sicherheit !== 'eindeutig'
            ? [process.bezug.grund]
            : []),
          a.abgleich.basis.text,
        ],
      };
    },

    avaComparison: (importId) => {
      const p = protocol();
      return 'fehler' in p ? { ok: false, grund: p.fehler } : comparisonFor(p, importId);
    },

    avaComparisonApply: (importId, chosen) => {
      const project = get().project;
      if (!project) return { ok: false, grund: 'Kein Projekt geöffnet.' };
      const p = protocol();
      if ('fehler' in p) return { ok: false, grund: p.fehler };
      const a = comparisonFor(p, importId);
      if (!a.ok) return a;
      const plan = comparisonPlan(a.abgleich, chosen);
      const at = now();
      const mask = get().lvOptions.mask;
      const messages: string[] = [];
      const rejected = plan.abgelehnt.map((x) => ({ vorschlag: x.vorschlag.id, grund: x.grund }));
      const not = (op: ComparisonOperation, reason: string) => {
        rejected.push({ vorschlag: op.vorschlag, grund: reason });
      };
      let lv: Lv = { titles: project.titles, positions: project.positions };
      let history: ManualChange[] = [...project.manualHistory];
      const titleAlias = new Map<string, string>();
      const keys = new Set<string>();
      const adopted: LogDetails['sections'][number]['rows'] = [];
      const replace = (q: Position) => {
        lv = { ...lv, positions: lv.positions.map((x) => (x.key === q.key ? q : x)) };
      };
      const finde = (key: string) => lv.positions.find((x) => x.key === key);
      const titleFrom = (key: string) => titleAlias.get(key) ?? key;
      // An OZ is the key of its Gliederungspunkt and the position part (gbn/23: what was the lot is in the key).
      const splitParts = (oz: string): { title: string; position: string } | null => {
        const p = oz.trim().split('.');
        return p.length >= 2 && p.every((x) => /^[0-9]+$/.test(x)) ? { title: p.slice(0, -1).join('.'), position: p.at(-1) as string } : null;
      };
      const ozWithTitle = (oz: string): string | null => {
        const t = splitParts(oz);
        if (!t) return null;
        return joinOz({ title: titleFrom(t.title), position: t.position }, mask);
      };
      const row = (kind: string, subject: string, before: string, after: string) => {
        adopted.push({ kind, subject, before, after });
      };

      // Renumbering is applied together: a target freed by another move is free.
      const renumberOps = plan.operationen.filter(
        (o): o is Extract<ComparisonOperation, { art: 'umnummerieren' }> => o.art === 'umnummerieren',
      );
      let renumberDone = false;
      const renumber = () => {
        if (renumberDone) return;
        renumberDone = true;
        const move = new Set(renumberOps.map((o) => o.positionKey));
        const targets = new Map<string, string>();
        for (const o of renumberOps) {
          const q = finde(o.positionKey);
          if (!q) {
            not(o, `${o.oz}: Position nicht mehr im LV.`);
            continue;
          }
          const target = ozWithTitle(o.ozNeu);
          const title = target ? splitParts(target)?.title : undefined;
          if (!target || !title || !lv.titles.some((t) => t.key === title)) {
            not(o, `${o.oz} → ${o.ozNeu}: den Gliederungspunkt gibt es in LV-Studio nicht.`);
            continue;
          }
          const taken = lv.positions.find(
            (x) => x.oz === target && !x.flags.isRemoved && !move.has(x.key),
          );
          if (taken || [...targets.values()].includes(target)) {
            not(
              o,
              `${o.oz} → ${target}: die OZ ist in LV-Studio vergeben${taken ? ` (${taken.oz} ${taken.source.shortText})` : ''}.`,
            );
            continue;
          }
          targets.set(o.positionKey, target);
        }
        for (const [key, target] of targets) {
          const q = finde(key) as Position;
          const title = splitParts(target)?.title ?? q.title;
          // As lvedit does: a generated position keeps its source link and gets `ozGesetzt`.
          replace({ ...q, oz: target, title, ...(q.manual ? {} : { ozSet: true }) });
          keys.add(key);
          row('OZ', q.oz, q.oz, target);
        }
      };

      for (const op of plan.operationen) {
        switch (op.art) {
          case 'titelEinfuegen': {
            if (lv.titles.some((t) => t.key === op.key)) {
              titleAlias.set(op.key, op.key);
              messages.push(`Gliederungspunkt ${op.key} gibt es schon — nicht doppelt eingefügt.`);
              break;
            }
            // Among the Gliederungspunkte of its parent, at the place of its number (gbn/23).
            const parent = parentTitleKey(op.key);
            const index = lv.titles.filter((t) => parentTitleKey(t.key) === parent && compareDotted(t.key, op.key) < 0).length;
            const r = insertTitle(lv, index, op.name, { mask }, parent);
            if (!r.ok) {
              not(op, r.grund);
              break;
            }
            lv = r.lv;
            const key = r.titleKey ?? op.key;
            titleAlias.set(op.key, key);
            if (key !== op.key)
              messages.push(`Titel ${op.key} der AVA als Gliederungspunkt ${key} eingefügt (keine freie Nummer).`);
            row('Titel', key, '—', op.name);
            break;
          }
          case 'titelUmbenennen': {
            const t = lv.titles.find((x) => x.key === op.key);
            if (!t) {
              not(op, `Gliederungspunkt ${op.key} gibt es in LV-Studio nicht.`);
              break;
            }
            // A renamed generated title is marked as the planner's, so a regeneration keeps the name.
            lv = {
              ...lv,
              titles: lv.titles.map((x) =>
                x.key === op.key ? { ...x, name: op.name, manual: true } : x,
              ),
            };
            row('Titel', op.key, t.name, op.name);
            break;
          }
          case 'wiederherstellen': {
            const r = restorePositions(lv, [op.positionKey]);
            if (!r.ok) not(op, r.grund);
            else {
              lv = r.lv;
              keys.add(op.positionKey);
              row('Position', op.oz, 'entfernt', 'wiederhergestellt');
            }
            break;
          }
          case 'umnummerieren':
            renumber();
            break;
          case 'wert': {
            const q = finde(op.positionKey);
            if (!q) {
              not(op, `${op.oz}: Position nicht mehr im LV.`);
              break;
            }
            const f = FIELD[op.feld];
            if (f) {
              const r = setOverride(
                q,
                f,
                op.wert as string | number,
                plan.grund,
                at,
                nextHistoryId(history),
              );
              replace(r.position);
              history = [r.change, ...history];
            } else if (op.feld === 'EP') {
              const r = setPrice(q, Number(op.wert), plan.grund, at);
              if ('fehler' in r) {
                not(op, r.fehler);
                break;
              }
              replace(r.position);
            } else if (op.feld === 'Einheit') {
              if (q.manual !== true) {
                not(
                  op,
                  `${op.oz}: Einheit einer erzeugten Position — in den Einstellungen ändern.`,
                );
                break;
              }
              const withoutPrice = !op.epFolgt && q.unitPrice !== null;
              const { manualPrice: _m, priceConflict: _k, ...rest } = q;
              replace(
                withoutPrice
                  ? { ...rest, unit: String(op.wert), unitPrice: null }
                  : { ...q, unit: String(op.wert) },
              );
              if (withoutPrice)
                messages.push(
                  `${op.oz}: mit der Einheit entfällt der EP (${q.unitPrice} € je ${q.unit}).`,
                );
            } else if (op.feld === 'Positionsart') {
              const r = setPositionKind(lv, [op.positionKey], op.wert as PositionKind);
              if (!r.ok) {
                not(op, r.grund);
                break;
              }
              lv = r.lv;
            } else {
              not(op, `${op.feld}: kein Weg zum Übernehmen.`);
              break;
            }
            keys.add(op.positionKey);
            row(op.feld, op.oz, op.vorher, op.wert === null ? '—' : String(op.wert));
            break;
          }
          case 'einfuegen': {
            const n = op.neu;
            const title = titleFrom(n.titel);
            if (!lv.titles.some((t) => t.key === title)) {
              not(op, `${n.oz}: Gliederungspunkt ${n.titel} gibt es in LV-Studio nicht.`);
              break;
            }
            const r = insertPosition(
              lv,
              { title },
              {
                shortText: n.kurztext,
                longText: n.langtext,
                unit: n.einheit,
                ...(n.menge !== null ? { quantity: n.menge } : {}),
                art: n.art as PositionKind,
              },
              { mask },
            );
            if (!r.ok) {
              not(op, r.grund);
              break;
            }
            lv = r.lv;
            const key = r.keys[0] as string;
            const q = finde(key) as Position;
            // The AVA's OZ where it is free in LV-Studio; otherwise the one lvedit gave, and said so.
            const target = ozWithTitle(n.oz);
            const free =
              target &&
              !lv.positions.some((x) => x.key !== key && x.oz === target && !x.flags.isRemoved);
            const withOz = free && target ? { oz: target } : {};
            if (!free) messages.push(`${n.oz} ist in LV-Studio vergeben — als ${q.oz} eingefügt.`);
            const withoutQuantity = n.menge === null && n.einheit !== '';
            replace({
              ...q,
              ...withOz,
              formula: `${plan.grund}: in der AVA neu angelegt (${n.artHinweis})`,
              ...(withoutQuantity ? { quantityMissing: true } : {}),
            });
            keys.add(key);
            row('Position', free && target ? target : q.oz, '—', `${n.kurztext} (${n.art})`);
            break;
          }
          case 'entfernen': {
            const r = deletePositions(
              lv,
              [op.positionKey],
              at,
              `${plan.grund}: in der AVA entfernt`,
            );
            if (!r.ok) not(op, r.grund);
            else {
              lv = r.lv;
              keys.add(op.positionKey);
              row('Position', op.oz, 'im LV', 'entfernt');
            }
            break;
          }
        }
      }
      lv = { ...lv, positions: [...lv.positions].sort((x, y) => compareOz(x.oz, y.oz)) };

      const rejectedIds = new Set(rejected.map((x) => x.vorschlag));
      const decisions: FieldDecision[] = plan.entscheidungen.map(
        ({ vorschlag: v, wahl: choice }) => ({
          oz: v.oz,
          positionKey: v.positionKey,
          feld:
            v.feld ??
            (v.art === 'einfuegen' || v.art === 'entfernen' || v.art === 'wiederherstellen'
              ? 'Position'
              : v.art),
          wahl: rejectedIds.has(v.id) ? 'lvstudio' : choice,
          avaWert: v.avaWert,
        }),
      );
      const applied = decisions.filter((x) => x.wahl === 'ava').length;
      const keepList = plan.entscheidungen.filter(
        (x) => x.wahl === 'lvstudio' || rejectedIds.has(x.vorschlag.id),
      );
      const v = a.abgleich;
      const text = `AVA-Rücklauf ${v.datei} (${v.importId}) abgeglichen: ${applied} aus AVA übernommen · ${keepList.length} LV-Studio behalten${rejected.length > 0 ? ` · ${rejected.length} nicht anwendbar` : ''}`;
      const details: LogDetails = {
        sections: [
          { title: 'Aus AVA übernommen', rows: adopted },
          {
            title: 'LV-Studio behalten',
            rows: keepList.map(({ vorschlag: x }) => ({
              kind: x.feld ?? x.art,
              subject: x.oz,
              before: x.lvWert,
              after: `${x.avaWert} — ${x.vorauswahlGrund}`,
            })),
          },
          {
            title: 'Nicht angewendet',
            rows: rejected.map((x) => {
              const vs = v.vorschlaege.find((y) => y.id === x.vorschlag);
              return {
                kind: vs?.feld ?? vs?.art ?? '',
                subject: vs?.oz ?? '',
                before: vs?.lvWert ?? '',
                after: x.grund,
              };
            }),
          },
        ],
      };
      const before: Lv = { titles: project.titles, positions: project.positions };
      // A „Duplikat“ mark goes with the first change of its position (gbn/22).
      const next = withDuplicatesSettled(
        before,
        { ...project, titles: lv.titles, positions: lv.positions, manualHistory: history, log: appendLog(project.log, 'update', text, at, details) },
        at,
      );
      set({
        project: {
          ...next,
          history: rememberStep(
            project.history,
            historyStep(before, { titles: next.titles, positions: next.positions }, `AVA-Rücklauf ${v.datei}`, at),
          ),
        },
        dirty: true,
        saved: false,
      });

      const note = noteApplication(p, {
        importId: v.importId as string,
        am: at,
        wer: 'planer',
        optionen: {
          preise: decisions.some((x) => x.wahl === 'ava' && x.feld === 'EP'),
          mengen: decisions.some((x) => x.wahl === 'ava' && x.feld === 'Menge'),
          texte: decisions.some(
            (x) => x.wahl === 'ava' && (x.feld === 'Kurztext' || x.feld === 'Langtext'),
          ),
        },
        angewendet: applied,
        konflikte: v.vorschlaege.filter((x) => x.ausgang === 'konflikt').length,
        text,
        entscheidungen: decisions,
      });
      if (note.ok) {
        const reason = write(note.wert, text);
        if (reason) messages.push(`Austauschprotokoll nicht geschrieben: ${reason}`);
      } else messages.push(note.grund);
      return {
        ok: true,
        text,
        angewendet: applied,
        behalten: keepList.length,
        abgelehnt: rejected,
        keys: [...keys],
        meldungen: messages,
      };
    },

    avaLeading: () => {
      const p = protocol();
      if ('fehler' in p) return null;
      const setting = p.einstellungen.fuehrend ?? 'nachVersand';
      return { setting, word: LEADING_WORD[setting] };
    },

    avaLeadingSet: (f) => {
      if (!(LEADING_SYSTEMS as readonly string[]).includes(f)) {
        return { ok: false, grund: `„${f}“ ist keine Wahl (${LEADING_SYSTEMS.join(', ')}).` };
      }
      const p = protocol();
      if ('fehler' in p) return { ok: false, grund: p.fehler };
      const reason = write(
        setSettings(p, { fuehrend: f }),
        `AVA: führendes System — ${LEADING_WORD[f]} (nur Vorauswahl bei Konflikten)`,
      );
      return reason ? { ok: false, grund: reason } : { ok: true, keys: [], text: LEADING_WORD[f] };
    },
  };
}
