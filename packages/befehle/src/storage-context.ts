import type { AiProvenance } from '@lv-studio/lv-model';
import type {
  TaskView,
  BreakdownView,
  CommandContext,
  FindingView,
  InputView,
  FoundationsView,
  ImportView,
  ConflictView,
  LvView,
  PositionCommandView,
  ProtocolView,
  ItemView,
  RuleValueView,
  Feedback,
  StackView,
  CommandProposal,
  CheckMarkCommandField,
} from './types.js';
import { proposalOf } from './proposal.js';

/**
 * An in-memory `BefehlsKontext` over plain views.
 *
 * For tests, the demo, the evaluation harness — and as the starting point for
 * a context over a read project (the MCP helper): with `nurLesen` every change
 * is refused and the view answers „keine Seite", which is exactly what a
 * process that reads a file and has no page can honestly say.
 */

export interface StorageLv {
  lv: LvView;
  aufschluesselungen?: Record<string, BreakdownView>;
  befunde?: FindingView[];
  regelwerte?: RuleValueView[];
  konflikte?: ConflictView[];
}

export interface StorageData {
  /** One LV per Spur; key `''` for a project without a stack. */
  lvs: Record<string, StorageLv>;
  offeneSpur?: string | null;
  stand?: string;
  stapel?: StackView | null;
  aufgaben?: TaskView[];
  punkte?: ItemView[];
  grundlagen?: FoundationsView;
  importSpalten?: ImportView | null;
  eingang?: InputView[];
  vorschlaege?: CommandProposal[];
  /** Prüfmarken set through the commands, by Spur (`''` without a stack). There is no cursor here. */
  pruefmarken?: StorageCheckMark[];
}

/** A Prüfmarke as this in-memory context keeps it. */
export interface StorageCheckMark {
  spur: string;
  oz: string;
  id: string;
  feld?: CheckMarkCommandField;
  notiz?: string;
  erledigt: boolean;
}

export interface StorageOptions {
  jetzt?: () => string;
  /** Refuse every change and every view move (a process without a page). */
  nurLesen?: boolean;
}

export type StorageContext = CommandContext & {
  daten: StorageData;
  protokollEintraege: ProtocolView[];
  /** What the view was asked to do, in order. */
  ansichtVerlauf: string[];
};

export function storageContext(data: StorageData, o: StorageOptions = {}): StorageContext {
  const now = o.jetzt ?? (() => '2026-10-22T09:00:00.000Z');
  const protocolEntries: ProtocolView[] = [];
  const viewHistory: string[] = [];
  data.vorschlaege ??= [];

  const lvOf = (track?: string): StorageLv | null => {
    const key = track ?? data.offeneSpur ?? '';
    return data.lvs[key] ?? null;
  };
  const pos = (oz: string, track?: string): PositionCommandView | null =>
    lvOf(track)?.lv.positionen.find((p) => p.oz === oz || p.key === oz) ?? null;
  const log = (what: string, who = 'Planer') => {
    protocolEntries.unshift({ am: now(), wer: who, was: what });
  };
  const yes = (text: string): Feedback => ({ ok: true, text });
  const no = (reason: string): Feedback => ({ ok: false, grund: reason });
  const item = (ref: string) =>
    (data.punkte ?? []).find((p) => p.id === ref || (p.nr !== null && String(p.nr) === ref));

  const view = (what: string): Feedback => {
    if (o.nurLesen)
      return no('Keine Seite: dieser Prozess liest das Projekt nur, er zeigt nichts an.');
    viewHistory.push(what);
    return yes(what);
  };
  const change =
    <A extends unknown[]>(f: (...a: A) => Feedback) =>
    (...a: A): Feedback =>
      o.nurLesen
        ? no('Dieser Prozess ändert das Projekt nicht; das tut der Planer in LV-Studio.')
        : f(...a);

  return {
    daten: data,
    protokollEintraege: protocolEntries,
    ansichtVerlauf: viewHistory,
    jetzt: now,
    protokollieren: (e) => log(e.was, e.wer),
    lesen: {
      offeneSpur: () => data.offeneSpur ?? null,
      stand: () => data.stand ?? '',
      lv: (track) => lvOf(track)?.lv ?? null,
      position: (oz, track) => pos(oz, track),
      aufschluesselung: (oz, track) => {
        const p = pos(oz, track);
        return p ? (lvOf(track)?.aufschluesselungen?.[p.oz] ?? null) : null;
      },
      stapel: () => data.stapel ?? null,
      aufgaben: () => data.aufgaben ?? [],
      offenePunkte: () => data.punkte ?? [],
      befunde: (track) => lvOf(track)?.befunde ?? [],
      grundlagen: () => data.grundlagen ?? { projekt: {}, quellen: [], nichtAngewandt: [] },
      regelwerte: (track) => lvOf(track)?.regelwerte ?? [],
      protokoll: (n) => protocolEntries.slice(0, n),
      importSpalten: () => data.importSpalten ?? null,
      konflikte: (track) => lvOf(track)?.konflikte ?? [],
      eingang: () => data.eingang ?? [],
    },
    ansicht: {
      spurOeffnen: (track) => {
        if (!o.nurLesen && !data.lvs[track] && !data.stapel?.spuren.some((s) => s.id === track)) {
          return no(`Kein Workflow ${track}.`);
        }
        const r = view(`Workflow ${track} geöffnet.`);
        if (r.ok) data.offeneSpur = track;
        return r;
      },
      filtern: (f) => view(`Filter ${f}.`),
      suchen: (t) => view(`Suche „${t}".`),
      fokusOz: (oz, track) =>
        pos(oz, track) || o.nurLesen ? view(`Position ${oz}.`) : no(`Keine Position ${oz}.`),
      aufschluesselungZeigen: (oz) => view(`Aufschlüsselung ${oz}.`),
      befundOeffnen: (id) => view(`Befund ${id}.`),
      projektansicht: (a) => view(`Ansicht ${a}.`),
    },
    vorschlaege: {
      liste: () => data.vorschlaege ?? [],
      ablegen: (v) => {
        const list = data.vorschlaege ?? [];
        if (list.some((x) => x.id === v.id)) return no(`Vorschlag ${v.id} liegt schon vor.`);
        list.push(v);
        data.vorschlaege = list;
        return yes(v.id);
      },
    },
    aendern: {
      textSetzen: change(
        (oz: string, field: 'kurztext' | 'langtext', text: string, reason: string, track?: string) => {
          const p = pos(oz, track);
          if (!p) return no(`Keine Position ${oz}.`);
          p[field] = text;
          if (!p.manuell.includes(field)) p.manuell.push(field);
          log(`${field === 'kurztext' ? 'Kurztext' : 'Langtext'} ${p.oz} geändert: ${reason}`);
          return yes(`${p.oz}: ${field} gesetzt.`);
        },
      ),
      mengeSetzen: change((oz: string, quantity: number, reason: string, track?: string) => {
        const p = pos(oz, track);
        if (!p) return no(`Keine Position ${oz}.`);
        p.menge = quantity;
        if (!p.manuell.includes('menge')) p.manuell.push('menge');
        log(`Menge ${p.oz} von Hand: ${quantity} — ${reason}`);
        return yes(`${p.oz}: Menge ${quantity}.`);
      }),
      regelwertSetzen: change(
        (key: string, value: number | null, ai?: AiProvenance, track?: string) => {
          const r = lvOf(track)?.regelwerte?.find((x) => x.schluessel === key);
          if (!r) return no(`Keine Regel ${key}.`);
          r.wert = value;
          r.quelle = value === null ? 'vorbelegt' : ai ? 'ki' : 'planer';
          r.bestaetigt = false;
          log(
            `Regelwert ${r.label}: ${value ?? 'leer'}${ai ? ` (KI-Vorschlag, ${proposalOf({ quelle: { pfad: ai.path, modell: ai.model } })})` : ''}`,
          );
          return yes(`${r.label}: ${value ?? 'leer'}, unbestätigt.`);
        },
      ),
      regelBestaetigen: change((key: string) => {
        const r = (lvOf()?.regelwerte ?? []).find((x) => x.schluessel === key);
        if (!r) return no(`Keine Regel ${key}.`);
        if (r.wert === null) return no('Ein leerer Wert lässt sich nicht bestätigen.');
        r.bestaetigt = true;
        log(`Regelwert ${r.label} bestätigt.`);
        return yes(`${r.label} bestätigt.`);
      }),
      spaltenzuordnungSetzen: change((z: Record<string, string>, reason: string) => {
        const imp = data.importSpalten;
        if (!imp) return no('Keine Datei im Import.');
        imp.zuordnung = { ...imp.zuordnung, ...z };
        log(`Spaltenzuordnung ${imp.datei}: ${reason}`);
        return yes(`${Object.keys(z).length} Spalten zugeordnet.`);
      }),
      punktBeantworten: change((ref: string, answer: string) => {
        const p = item(ref);
        if (!p) return no(`Kein Punkt ${ref}.`);
        p.antwort = answer;
        log(`Antwort zu Punkt ${p.nr ?? p.id}: ${answer}`);
        return yes(`Punkt ${p.nr ?? p.id} beantwortet.`);
      }),
      punktErledigt: change((ref: string) => {
        const p = item(ref);
        if (!p) return no(`Kein Punkt ${ref}.`);
        p.erledigt = !p.erledigt;
        log(`Punkt ${p.nr ?? p.id} ${p.erledigt ? 'erledigt' : 'wieder offen'}`);
        return yes(`Punkt ${p.nr ?? p.id} ${p.erledigt ? 'erledigt' : 'wieder offen'}.`);
      }),
      konfliktEntscheiden: change(
        (oz: string, field: string, choice: 'quelle' | 'manuell', track?: string) => {
          const l = lvOf(track);
          const i = l?.konflikte?.findIndex((k) => k.oz === oz && k.feld === field) ?? -1;
          if (!l?.konflikte || i < 0) return no(`Kein Konflikt ${oz}/${field}.`);
          l.konflikte.splice(i, 1);
          log(
            `Konflikt ${oz}/${field}: ${choice === 'quelle' ? 'Quellwert übernommen' : 'manueller Wert behalten'}`,
          );
          return yes('Entschieden.');
        },
      ),
      positionenLoeschen: change((ozs: string[], reason: string, track?: string) => {
        const found = ozs.map((oz) => pos(oz, track));
        const missing = ozs.filter((_, i) => !found[i]);
        if (missing.length > 0) return no(`Keine Position ${missing.join(', ')}.`);
        for (const p of found) if (p) p.entfernt = true;
        log(`${ozs.length} Positionen gelöscht: ${reason}`);
        return yes(`${ozs.length} Positionen als gelöscht markiert.`);
      }),
      pruefmarkeSetzen: change(
        (oz: string, feld: CheckMarkCommandField | undefined, note: string, track?: string) => {
          if (!oz) return no('Keine Position unter dem Cursor: bitte eine OZ angeben.');
          const p = pos(oz, track);
          if (!p) return no(`Keine Position ${oz}.`);
          const spur = track ?? data.offeneSpur ?? '';
          data.pruefmarken ??= [];
          const list = data.pruefmarken;
          const id = `m${list.filter((m) => m.spur === spur && m.oz === p.oz).length + 1}`;
          const notiz = note.trim();
          list.push({ spur, oz: p.oz, id, ...(feld ? { feld } : {}), ...(notiz ? { notiz } : {}), erledigt: false });
          log(`Prüfmarke gesetzt: ${p.oz} ${feld ?? 'Position'}${notiz ? ` · „${notiz}“` : ''}`);
          return yes(`${p.oz}: Prüfmarke ${id} gesetzt.`);
        },
      ),
      pruefmarkeErledigen: change((oz: string, id: string | undefined, track?: string) => {
        if (!oz) return no('Keine Position unter dem Cursor: bitte eine OZ angeben.');
        const p = pos(oz, track);
        if (!p) return no(`Keine Position ${oz}.`);
        const spur = track ?? data.offeneSpur ?? '';
        const open = (data.pruefmarken ?? []).filter(
          (m) => m.spur === spur && m.oz === p.oz && !m.erledigt && (id === undefined || m.id === id),
        );
        if (open.length === 0) return no(`${p.oz}: keine offene Prüfmarke${id ? ` ${id}` : ''}.`);
        for (const m of open) {
          m.erledigt = true;
          log(`Prüfmarke erledigt: ${p.oz} ${m.feld ?? 'Position'}`);
        }
        return yes(`${p.oz}: ${open.length} Prüfmarke(n) erledigt.`);
      }),
      entfalleneEntfernen: change((nurZaehlen: boolean, track?: string) => {
        const lv = data.lvs[track ?? data.offeneSpur ?? '']?.lv;
        const gone = (lv?.positionen ?? []).filter((p) => p.entfallen === true);
        if (nurZaehlen) return yes(`${gone.length} entfallene Position(en).`);
        if (!lv || gone.length === 0) return no('Keine entfallene Position im LV.');
        lv.positionen = lv.positionen.filter((p) => p.entfallen !== true);
        for (const p of gone) log(`Entfallene Position entfernt: ${p.oz} ${p.kurztext}`.trim());
        return yes(`${gone.length} entfallene Position(en) entfernt.`);
      }),
      exportieren: async (format) => {
        if (o.nurLesen) return no('Dieser Prozess exportiert nicht.');
        log(`Export ${format}`);
        return yes(`Export ${format} erstellt.`);
      },
      workflowAusfuehren: async () => {
        if (o.nurLesen) return no('Dieser Prozess führt nichts aus.');
        log('Workflow ausgeführt');
        return yes('Workflow ausgeführt.');
      },
      vorschlagEntscheiden: change(
        (id: string, status: 'angenommen' | 'abgelehnt', reason?: string) => {
          const v = (data.vorschlaege ?? []).find((x) => x.id === id);
          if (!v) return no(`Kein Vorschlag ${id}.`);
          v.status = status;
          if (reason) v.grund = reason;
          log(`Vorschlag ${id} von ${proposalOf(v)} ${status}${reason ? `: ${reason}` : ''}`);
          return yes(`Vorschlag ${id} ${status}.`);
        },
      ),
    },
  };
}
