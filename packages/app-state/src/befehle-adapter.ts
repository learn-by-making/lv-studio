/**
 * The command layer's context over the app's stores (decision 0038).
 *
 * `befehlsKontext()` implements `BefehlsKontext` of `@lv-studio/befehle` over
 * `useStore` and `useStapel`, so the menu, the keyboard, a local model in the
 * chat and the proposals read from the MCP helper's file all go through
 * `fuehreAus()` and its guard rails — one door. Changes go through the
 * store's existing actions (manual values with reason, rule values, mapping,
 * delete, export, generate); nothing here is a second path into the LV.
 *
 * Open proposals live in `useVorschlaege`, **not in the project**: the project
 * format does not change (0038). They are kept beside the project as a
 * proposal file (`vorschlagsdateiText()`), the same format the MCP helper
 * writes; a decided proposal leaves its trace in the log and, for an accepted
 * value, in the value itself (manual value with reason, or `source: 'ki'`).
 */
import {
  breakdownFrom,
  type CommandContext,
  type ReadReport,
  lvViewFrom,
  positionView,
  itemsViewFrom,
  type RuleValueView,
  type Feedback,
  stackViewFrom,
  type CommandProposal,
  type CheckMarkCommandField,
  readProposals,
  writeProposalFile,
} from '@lv-studio/befehle';
import { appendLog } from '@lv-studio/core';
import { ROOM_FIELD_LABEL, ROOM_FIELDS } from '@lv-studio/flaechen';
import type { AiProvenance, CheckMarkField, OverridableField, Position, Project } from '@lv-studio/lv-model';
import type { ConfirmableValue } from '@lv-studio/module-api';
import { answerItem, tasks, withLog, toggleItem } from '@lv-studio/stapel';
import { create } from 'zustand';
import { projectFrom, useStack } from './stack-store.js';
import { type LvFilter, useStore } from './store.js';

/* ------------------------------------------------------------ the review list */

export interface ProposalsState {
  list: CommandProposal[];
  set: (list: CommandProposal[]) => void;
}

/** Open and decided proposals of this session — the review list the UI shows. */
export const useProposals = create<ProposalsState>((set) => ({
  list: [],
  set: (list) => set({ list }),
}));

/* ------------------------------------------------------------ views */

const FILTER: readonly LvFilter[] = ['all', 'manual', 'new', 'removed', 'conflict'];
const FIELD: Record<string, OverridableField> = {
  kurztext: 'shortText',
  langtext: 'longText',
  menge: 'quantity',
};
/** The value a Prüfmarke sits on: the command's word → the position's field (gbn/21). */
const MARK_FIELD: Record<CheckMarkCommandField, CheckMarkField> = {
  menge: 'quantity',
  ep: 'unitPrice',
  kurztext: 'shortText',
  langtext: 'longText',
  einheit: 'unit',
};
function ruleView(key: string, r: ConfirmableValue): RuleValueView {
  return {
    schluessel: key,
    label: r.label,
    wert: r.value,
    einheit: r.unit,
    quelle: r.source,
    bestaetigt: r.confirmed,
  };
}

/* ------------------------------------------------------------ the context */

const st = () => useStore.getState();
const sp = () => useStack.getState();
const yes = (text: string): Feedback => ({ ok: true, text });
const no = (reason: string): Feedback => ({ ok: false, grund: reason });

/** A project of the stack: the open one from the store, any other from its Spur. */
function projectFor(track?: string): Project | null {
  const stack = sp().stack;
  if (!track || !stack || track === sp().activeTrack) return st().project;
  const s = stack.tracks.find((x) => x.id === track);
  if (!s?.content) return null;
  try {
    return projectFrom(s.content);
  } catch {
    return null;
  }
}

/** Changes go to the open Spur only; another Spur is opened first, by the planner. */
function onlyOpenTrack(track?: string): string | null {
  if (track && sp().stack && track !== sp().activeTrack) {
    return `Der Workflow ${track} ist nicht offen. Bitte erst den Workflow öffnen, dann übernehmen.`;
  }
  return null;
}

function positionAfterOz(oz: string, track?: string): Position | null {
  return projectFor(track)?.positions.find((p) => p.oz === oz || p.key === oz) ?? null;
}

/** The position a mark command is about: by OZ, else the one under the cursor (the store's selection). */
function markTarget(oz: string, track?: string): Position | string {
  const lock = onlyOpenTrack(track);
  if (lock) return lock;
  if (oz) return positionAfterOz(oz) ?? `Keine Position ${oz}.`;
  const key = st().selected;
  const p = key ? st().project?.positions.find((x) => x.key === key) : undefined;
  return p ?? 'Keine Position unter dem Cursor: bitte eine Position wählen oder die OZ angeben.';
}

function manualValue(
  oz: string,
  field: OverridableField,
  value: string | number,
  reason: string,
  track?: string,
): Feedback {
  const lock = onlyOpenTrack(track);
  if (lock) return no(lock);
  const p = positionAfterOz(oz);
  if (!p) return no(`Keine Position ${oz}.`);
  st().requestUnlock({ positionKey: p.key, field: field });
  st().applyManualValue(value, reason);
  const after = positionAfterOz(oz);
  return after?.overrides[field]?.value === value
    ? yes(`${oz}: Wert gesetzt (manuell, mit Begründung).`)
    : no(`${oz}: Wert nicht übernommen.`);
}

/** Mark the rule value that was just set as coming from an accepted AI proposal. */
function asAiValue(key: string, ai: AiProvenance): void {
  const s = st();
  const rules = s.settings.rules as unknown as Record<string, ConfirmableValue>;
  if (rules[key]) {
    const next = {
      ...s.settings,
      rules: { ...rules, [key]: { ...rules[key], source: 'ki', ki: ai } },
    } as typeof s.settings;
    useStore.setState({
      settings: next,
      project: s.project
        ? { ...s.project, settings: next as unknown as Record<string, unknown> }
        : s.project,
    });
    return;
  }
  const check = s.checkRules as unknown as Record<string, ConfirmableValue>;
  if (check[key]) {
    useStore.setState({
      checkRules: {
        ...check,
        [key]: { ...check[key], source: 'ki', ki: ai },
      } as unknown as typeof s.checkRules,
    });
  }
}

function itemId(ref: string): string | null {
  const p = sp().stack?.openItems.find((x) => x.id === ref || String(x.nr) === ref);
  return p?.id ?? null;
}

function stackChange(
  fn: Parameters<ReturnType<typeof useStack.getState>['aendere']>[0],
  text: string,
): Feedback {
  if (!sp().stack) return no('Kein Projektstapel geöffnet.');
  const reason = sp().aendere(fn);
  return reason ? no(reason) : yes(text);
}

export function commandContext(): CommandContext {
  return {
    jetzt: () => sp().now(),
    protokollieren: ({ wer: who, was: what }) => {
      if (sp().stack) {
        sp().aendere((s, w) =>
          withLog(s, { now: w.now, who: who }, what, sp().activeTrack ?? undefined),
        );
        return;
      }
      const project = st().project;
      if (!project) return;
      // Without a stack the project log takes it; `edit` is the nearest kind and the text names the AI.
      useStore.setState({
        project: {
          ...project,
          log: appendLog(
            project.log,
            'edit',
            what.startsWith(who) ? what : `${who}: ${what}`,
            sp().now(),
          ),
        },
      });
    },
    lesen: {
      offeneSpur: () => sp().activeTrack,
      stand: () => sp().stack?.changed ?? st().project?.log[0]?.ts ?? '',
      lv: (track) => {
        const p = projectFor(track);
        return p ? lvViewFrom(p) : null;
      },
      position: (oz, track) => {
        const p = positionAfterOz(oz, track);
        return p ? positionView(p) : null;
      },
      aufschluesselung: (oz, track) => {
        const p = positionAfterOz(oz, track);
        return p ? breakdownFrom(p) : null;
      },
      stapel: () => {
        const s = sp().stack;
        return s ? stackViewFrom(s, sp().activeTrack) : null;
      },
      aufgaben: () => {
        const s = sp().stack;
        return s
          ? tasks(s).map((a) => ({
              gruppe: a.group,
              text: a.text,
              spur: a.track,
              wirkung: a.effect,
            }))
          : [];
      },
      offenePunkte: () => {
        const s = sp().stack;
        return s ? itemsViewFrom(s) : [];
      },
      befunde: (track) => {
        if (track && track !== sp().activeTrack && sp().stack) return [];
        return (st().checkResult?.findings ?? []).map((f) => ({
          id: f.id,
          pruefung: f.check,
          schwere: f.severity,
          text: f.text,
          oz: f.at.oz,
          belege: f.evidence.map((e) => ({ label: e.label, wert: e.value })),
        }));
      },
      grundlagen: () => {
        const s = st();
        const rules = s.settings.rules as unknown as Record<string, ConfirmableValue>;
        return {
          projekt: { ...(s.project?.info ?? {}) },
          quellen: (s.project?.inputs ?? []).map((i) => ({ datei: i.fileName, art: i.kind })),
          nichtAngewandt: Object.entries(rules)
            .filter(([, r]) => r.value === null)
            .map(([k]) => k),
        };
      },
      regelwerte: (track) => {
        if (track && track !== sp().activeTrack && sp().stack) return [];
        const s = st();
        const rules = s.settings.rules as unknown as Record<string, ConfirmableValue>;
        const check = s.checkRules as unknown as Record<string, ConfirmableValue>;
        return [...Object.entries(rules), ...Object.entries(check)].map(([k, r]) =>
          ruleView(k, r),
        );
      },
      protokoll: (n) => {
        const s = sp().stack;
        if (s)
          return [...s.log]
            .reverse()
            .slice(0, n)
            .map((e) => ({ am: e.at, wer: e.who, was: e.what }));
        return (st().project?.log ?? [])
          .slice(0, n)
          .map((e) => ({ am: e.ts, wer: '', was: e.text }));
      },
      importSpalten: () => {
        const s = st();
        if (!s.sourceTable) return null;
        const assignment: Record<string, string> = {};
        for (const m of s.project?.mapping ?? []) assignment[m.column] = m.field;
        return {
          art: 'raumliste',
          datei: s.project?.sourceFile ?? '',
          spalten: s.sourceTable.header,
          zuordnung: assignment,
          felder: ROOM_FIELDS.map((k) => ({ key: k, label: ROOM_FIELD_LABEL[k] })),
        };
      },
      konflikte: (track) =>
        (projectFor(track)?.positions ?? []).flatMap((p) =>
          Object.entries(p.conflicts).map(([field, k]) => ({
            oz: p.oz,
            feld: field,
            quelle: String(k?.source ?? ''),
            manuell: String(k?.manual ?? ''),
          })),
        ),
      // Mails and PDF comments have no store yet (packages/post is being built); nothing to sort, said plainly.
      eingang: () => [],
    },
    ansicht: {
      spurOeffnen: (track) =>
        sp().openTrack(track)
          ? yes(`Workflow ${track} geöffnet.`)
          : no(sp().message ?? `Workflow ${track} nicht geöffnet.`),
      filtern: (f) => {
        if (!FILTER.includes(f as LvFilter)) return no(`Unbekannter Filter ${f}.`);
        st().setFilter(f as LvFilter);
        return yes(`Filter ${f}.`);
      },
      suchen: (t) => {
        st().setSearch(t);
        return yes(`Suche „${t}".`);
      },
      fokusOz: (oz, track) => {
        if (track && track !== sp().activeTrack && sp().stack && !sp().openTrack(track))
          return no(`Workflow ${track} nicht geöffnet.`);
        const p = positionAfterOz(oz);
        if (!p) return no(`Keine Position ${oz}.`);
        st().select(p.key);
        return yes(`Position ${oz} ausgewählt.`);
      },
      aufschluesselungZeigen: (oz) => {
        const p = positionAfterOz(oz);
        if (!p) return no(`Keine Position ${oz}.`);
        st().showBreakdown(p.key);
        return yes(`Aufschlüsselung ${oz} geöffnet.`);
      },
      befundOeffnen: (id) => {
        if (!st().checkResult?.findings.some((f) => f.id === id)) return no(`Kein Befund ${id}.`);
        st().openFindingAt(id);
        return yes(`Befund ${id} geöffnet.`);
      },
      projektansicht: (a) => {
        if (!['stapel', 'matrix', 'aufgaben'].includes(a)) return no(`Unbekannte Ansicht ${a}.`);
        sp().setProjectView(a as 'stapel' | 'matrix' | 'aufgaben');
        return yes(`Ansicht ${a}.`);
      },
    },
    vorschlaege: {
      liste: () => useProposals.getState().list,
      ablegen: (v) => {
        const { list, set } = useProposals.getState();
        if (list.some((x) => x.id === v.id)) return no(`Vorschlag ${v.id} liegt schon vor.`);
        set([...list, v]);
        return yes(v.id);
      },
    },
    aendern: {
      textSetzen: (oz, field, text, reason, track) =>
        manualValue(oz, FIELD[field] as OverridableField, text, reason, track),
      mengeSetzen: (oz, quantity, reason, track) => manualValue(oz, 'quantity', quantity, reason, track),
      regelwertSetzen: (key, value, ai, track) => {
        const lock = onlyOpenTrack(track);
        if (lock) return no(lock);
        const s = st();
        if (key in s.settings.rules)
          s.setRuleValue(key as keyof typeof s.settings.rules, value);
        else if (key in s.checkRules)
          s.setCheckRule(key as keyof typeof s.checkRules, value);
        else return no(`Keine Regel ${key}.`);
        if (ai && value !== null) asAiValue(key, ai);
        return yes(`${key}: ${value ?? 'leer'}, unbestätigt.`);
      },
      regelBestaetigen: (ruleKey) => {
        const s = st();
        if (!(ruleKey in s.settings.rules)) return no(`Keine Regel ${ruleKey}.`);
        const key = ruleKey as keyof typeof s.settings.rules;
        if (s.settings.rules[key].value == null)
          return no('Ein leerer Wert lässt sich nicht bestätigen.');
        s.confirmRule(key);
        return yes(`${key} bestätigt.`);
      },
      spaltenzuordnungSetzen: (z, _reason) => {
        const s = st();
        if (!s.sourceTable) return no('Keine Datei im Import.');
        const soFar = s.project?.mapping ?? [];
        const columns = s.sourceTable.header;
        s.setMapping(
          columns.map((column) =>
            column in z
              ? { column, field: z[column] ?? '', confidence: 'manual' as const }
              : (soFar.find((m) => m.column === column) ?? {
                  column,
                  field: '',
                  confidence: 'none' as const,
                }),
          ),
        );
        return yes(`${Object.keys(z).length} Spalten zugeordnet.`);
      },
      punktBeantworten: (ref, answer) => {
        const id = itemId(ref);
        if (!id) return no(`Kein Offener Punkt ${ref}.`);
        return stackChange(
          (s, w) => answerItem(s, id, answer, w),
          `Antwort zu Punkt ${ref} eingetragen.`,
        );
      },
      punktErledigt: (ref) => {
        const id = itemId(ref);
        if (!id) return no(`Kein Offener Punkt ${ref}.`);
        return stackChange((s, w) => toggleItem(s, id, w), `Punkt ${ref} umgeschaltet.`);
      },
      konfliktEntscheiden: (oz, field, choice, track) => {
        const lock = onlyOpenTrack(track);
        if (lock) return no(lock);
        const p = positionAfterOz(oz);
        if (!p) return no(`Keine Position ${oz}.`);
        const r = st().resolveConflict(
          p.key,
          field as OverridableField,
          choice === 'quelle' ? 'source' : 'manual',
        );
        return r.ok ? yes(r.text) : no(r.grund);
      },
      positionenLoeschen: (ozs, reason, track) => {
        const lock = onlyOpenTrack(track);
        if (lock) return no(lock);
        const keys = ozs.map((oz) => positionAfterOz(oz)?.key);
        const missing = ozs.filter((_, i) => !keys[i]);
        if (missing.length > 0) return no(`Keine Position ${missing.join(', ')}.`);
        const r = st().deletePositions(keys as string[], reason);
        return r.ok ? yes(r.text) : no(r.grund);
      },
      pruefmarkeSetzen: (oz, feld, note, track) => {
        const p = markTarget(oz, track);
        if (typeof p === 'string') return no(p);
        const r = st().markSet(p.key, { ...(feld ? { field: MARK_FIELD[feld] } : {}), note });
        return r.ok ? yes(r.text) : no(r.grund);
      },
      pruefmarkeErledigen: (oz, id, track) => {
        const p = markTarget(oz, track);
        if (typeof p === 'string') return no(p);
        const open = (p.marks ?? []).filter((m) => m.done === undefined && (id === undefined || m.id === id));
        if (open.length === 0) return no(`${p.oz}: keine offene Prüfmarke${id ? ` „${id}“` : ''}.`);
        const texts: string[] = [];
        for (const m of open) {
          const r = st().markDone(p.key, m.id, true);
          if (!r.ok) return no(r.grund);
          texts.push(r.text);
        }
        return yes(texts.join(' · '));
      },
      entfalleneEntfernen: (nurZaehlen, track) => {
        const lock = onlyOpenTrack(track);
        if (lock) return no(lock);
        if (nurZaehlen) {
          const n = st().gonePositionCount();
          return yes(`${n === 1 ? '1 entfallene Position' : `${n} entfallene Positionen`} im LV.`);
        }
        const r = st().removeGonePositions();
        return r.ok ? yes(r.text) : no(r.grund);
      },
      exportieren: async (format) => {
        if (!['x83', 'x81', 'x82', 'csv', 'pdf'].includes(format))
          return no(`Unbekanntes Format ${format}.`);
        st().openExport();
        if (!st().exportState) return no('Nichts zu exportieren.');
        st().setExport({ format: format as 'x83' | 'x81' | 'x82' | 'csv' | 'pdf' });
        const r = await st().runExport();
        return r.ok ? yes(`Export ${format} erstellt.`) : no(r.reason);
      },
      workflowAusfuehren: async () => {
        await st().generateLv();
        const r = st().runReport;
        return yes(
          r
            ? `Workflow ausgeführt: ${r.ran.length} ausgeführt, ${r.skipped.length} übersprungen.`
            : 'Workflow ausgeführt.',
        );
      },
      vorschlagEntscheiden: (id, status, reason) => {
        const { list, set } = useProposals.getState();
        const v = list.find((x) => x.id === id);
        if (!v) return no(`Kein Vorschlag ${id}.`);
        set(list.map((x) => (x.id === id ? { ...x, status, ...(reason ? { grund: reason } : {}) } : x)));
        commandContext().protokollieren({
          wer: 'Planer',
          was: `Vorschlag ${id} ${status}${reason ? `: ${reason}` : ''}`,
        });
        return yes(`Vorschlag ${id} ${status}.`);
      },
    },
  };
}

/* ------------------------------------------------------------ the proposal file */

/** Read a proposal file (MCP helper, or one saved earlier) into the review list. Untrusted: checked again. */
export function proposalFileRead(text: string): ReadReport {
  const existing = useProposals.getState().list;
  const r = readProposals(text, { lesen: commandContext().lesen, vorhandene: existing });
  if (r.ok && r.vorschlaege.length > 0)
    useProposals.getState().set([...existing, ...r.vorschlaege]);
  return r;
}

/** The open AI proposals as a proposal file, to keep beside the project. */
export function proposalFileText(): string {
  const p = st().project;
  const stack = sp().stack;
  return writeProposalFile(
    { id: stack?.id ?? p?.name ?? '', name: stack?.name ?? p?.name ?? '', datei: '' },
    useProposals.getState().list,
  );
}
