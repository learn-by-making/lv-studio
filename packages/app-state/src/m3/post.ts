/**
 * Round 3 (decision 0040): „Post" — the project-level tool of decision 0036.
 *
 * The Postfach (`lvstudio-post/1`) lives in the stack, `werkzeuge.post`, like
 * the Terminplan: mails concern the whole project, not one Spur. It holds no
 * file bytes (0036 §5); the bytes of the files read in this session stay in
 * the store (`postDateien`, never saved), because evaluating again, filing a
 * mail in the Ablage and taking an attachment into the Grundlagenregister need
 * the mail itself. After reopening the project the app says „Dateien erneut
 * lesen" — the same rule as for an IFC model.
 *
 * Nothing is applied by reading or evaluating. A proposal reaches the project
 * only through `postVorschlagEntscheiden(id, 'uebernehmen')`, and then through
 * the functions that own the data: `importAnswers`, `addItem`,
 * `addNote` (stapel) and the register actions of `m3/plaene.ts`.
 */
import type { FoundationsRegister } from '@lv-studio/plaene';
import {
  type EvaluationContext,
  filingForMail,
  allProposals,
  asAnswerRows,
  kindFromPlanKind,
  evaluate,
  readIn,
  decide,
  type FoundationStock,
  type CorrespondenceEntry,
  readMail,
  type Mail,
  newMailbox,
  type Mailbox,
  mailReport,
  readMailbox,
  setMailStatus,
  type MailProposal,
  type ProposalKind,
  type ProposalStatus,
} from '@lv-studio/post';
import {
  addNote,
  addItem,
  importAnswers,
  withLog,
  type ProjectStack,
  type When,
  lvTrackOf,
} from '@lv-studio/stapel';
import type { Runners } from '@lv-studio/workflow';
import type { LvResult } from '../lv-actions.js';
import type { BlockFile } from '../runners.js';
import type { ModuleContext } from '../runners-module.js';
import type { StoreState } from '../store.js';
import type { ExampleHelp, ResultValues, Read, SetState } from './typen.js';

export type PostDecision = 'uebernehmen' | 'verwerfen';

export interface PostProposalFilter {
  status?: ProposalStatus;
  art?: ProposalKind | readonly ProposalKind[];
  /** `PostfachMail.schluessel`. */
  mail?: string;
}

/** The register actions of `m3/plaene.ts`, as this file calls them. */
interface RegisterActions {
  registerAdd?: (
    entryId: string,
    e: { text: string; quelle: string; am: string },
  ) => LvResult;
  registerFileTake?: (
    file: BlockFile,
    details?: Record<string, unknown>,
  ) => Promise<LvResult>;
}

export interface PostState {
  /**
   * The files read this session, by file name — not saved (the Postfach keeps
   * names and checksums only). Needed to evaluate again, to file a mail and to
   * take an attachment into the register.
   */
  postFiles: Record<string, Uint8Array>;

  /** Read .eml/.msg files into the Postfach (duplicates by Message-ID or content are counted, not added). */
  postFilesRead: (files: readonly BlockFile[]) => Promise<LvResult>;
  /**
   * Evaluate every mail that is not ignored, against the stack as it is now:
   * open points, Zwischenstände, Gewerke (notes go to the Gewerk's Mengen Spur)
   * and the current entries of the Grundlagenregister. Decided proposals stay.
   */
  postEvaluate: () => LvResult;
  /**
   * Decide one proposal. „uebernehmen" applies it first and marks it only when
   * that worked; a note without a target Spur needs `angaben.spur`. An answer
   * that contradicts an existing one, „nicht zugeordnet" and „unsortiert" are
   * refused — those are the planner's to write by hand.
   */
  postProposalDecide: (
    id: string,
    decision: PostDecision,
    details?: { track?: string },
  ) => Promise<LvResult>;
  /** Mark a mail ignored (or back to new). Only the planner does this. */
  postMailIgnorieren: (key: string, ignorieren: boolean) => LvResult;
  /** The Postfach of the project, or null without a stack (an empty one when nothing was read). */
  mailboxNow: () => Mailbox | null;
  postProposals: (filter?: PostProposalFilter) => MailProposal[];
  /** The files to write for one mail under 83_Korrespondenz (the mail as it came, its attachments). */
  postFiling: (
    key: string,
  ) => Promise<{ ok: true; entries: CorrespondenceEntry[] } | { ok: false; reason: string }>;
  /** The Postfach report as text; `pseudonym` replaces senders (0036 §14). */
  postReportText: (pseudonym?: boolean) => string;
}

function now(): string {
  return new Date().toISOString();
}

function bytesFrom(d: BlockFile): Uint8Array {
  return typeof d.inhalt === 'string' ? new TextEncoder().encode(d.inhalt) : d.inhalt;
}

/** The Postfach stored in a stack; a broken one is refused, never repaired. */
export function mailboxFrom(stack: ProjectStack): Mailbox | { fehler: string } {
  const raw = stack.tools.mailbox;
  if (raw === undefined) return newMailbox();
  const r = readMailbox(JSON.stringify(raw));
  return r.ok ? r.postfach : { fehler: r.fehler };
}

/** The register's current entries as post sees them (0036 „Integration"). */
export function foundationsStock(stack: ProjectStack): FoundationStock[] {
  const register = stack.tools.register as FoundationsRegister | undefined;
  return (register?.eintraege ?? [])
    .filter((e) => e.status === 'aktuell')
    .map((e) => ({
      id: e.id,
      art: kindFromPlanKind(e.planart),
      name: e.name,
      ...(e.plannummer ? { plannummer: e.plannummer } : {}),
      ...(e.index ? { index: e.index } : {}),
      ...(e.stand ? { stand: e.stand } : {}),
      quelle: e.quelle ?? e.name,
    }));
}

/** The evaluation context from the stack. */
export function postContext(stack: ProjectStack): EvaluationContext {
  const trackFor = (tradeId: string): string | null =>
    lvTrackOf(stack, tradeId)?.id ??
    stack.tracks.find((s) => s.trade === tradeId)?.id ??
    null;
  return {
    offenePunkte: stack.openItems,
    zwischenstaende: stack.snapshots,
    // The stack records no Message-IDs of sent Zwischenstände (yet): post anchors
    // a thread on a mail of the folder whose subject names a Zwischenstand.
    versandt: [],
    gewerke: stack.trades.map((g) => ({ name: g.name, spur: trackFor(g.id) })),
    grundlagen: foundationsStock(stack),
  };
}

export function postActions(set: SetState, get: Read): PostState {
  const access = () => get().stackAccess;
  const when = (): When => ({ now: now(), who: 'planer' });

  function mailboxOrError(): Mailbox | { fehler: string } {
    const stack = access()?.read();
    if (!stack) return { fehler: 'Kein Projekt (Stapel) geöffnet — die Post gehört zum Projekt.' };
    return mailboxFrom(stack);
  }

  /** Write the Postfach (and optionally more) into the stack; returns the refusal or null. */
  function write(
    mailbox: Mailbox,
    log: string | null,
    more?: (s: ProjectStack, w: When) => ProjectStack,
  ): string | null {
    const z = access();
    if (!z) return 'Kein Projekt (Stapel) geöffnet.';
    return z.change((s, w) => {
      const base = more ? more(s, w) : s;
      const out = { ...base, tools: { ...base.tools, mailbox: mailbox } };
      return log ? withLog(out, w, log) : out;
    });
  }

  function mailRead(mailbox: Mailbox, key: string): Mail | string {
    const m = mailbox.mails.find((x) => x.schluessel === key);
    if (!m) return `E-Mail „${key}“ ist nicht im Postfach.`;
    for (const d of m.dateien) {
      const bytes = get().postFiles[d.name];
      if (!bytes) continue;
      const r = readMail(bytes, d.name);
      if (r.ok) return r.ergebnis;
    }
    return `„${m.dateien[0]?.name ?? m.betreff}“ ist in dieser Sitzung nicht gelesen — die Datei erneut lesen (das Postfach speichert keine Dateien).`;
  }

  return {
    postFiles: {},

    postFilesRead: async (files) => {
      const p = mailboxOrError();
      if ('fehler' in p) return { ok: false, grund: p.fehler };
      const e = await readIn(
        p,
        files.map((d) => ({ name: d.name, bytes: bytesFrom(d) })),
        when(),
      );
      const newBytes: Record<string, Uint8Array> = {};
      for (const d of files) newBytes[d.name] = bytesFrom(d);
      set({ postFiles: { ...get().postFiles, ...newBytes } });
      const text = `Post gelesen: ${e.neu.length} neu, ${e.doppelt.length} doppelt, ${e.bekannt.length} bekannt, ${e.fehler.length} nicht lesbar${e.andere.length > 0 ? `, ${e.andere.length} keine E-Mail` : ''}`;
      const reason = write(e.postfach, e.neu.length + e.doppelt.length > 0 ? text : null);
      if (reason) return { ok: false, grund: reason };
      return {
        ok: true,
        keys: e.neu.map((m) => m.dateiname),
        text,
        meldungen: [
          ...e.doppelt.map((d) => `${d.datei}: ${d.grund}`),
          ...e.fehler.map((f) => `${f.datei}: ${f.fehler}`),
          ...e.andere.map((a) => `${a}: keine E-Mail (.eml/.msg), nicht gelesen`),
        ],
      };
    },

    postEvaluate: () => {
      const stack = access()?.read();
      if (!stack) return { ok: false, grund: 'Kein Projekt (Stapel) geöffnet.' };
      const start = mailboxFrom(stack);
      if ('fehler' in start) return { ok: false, grund: start.fehler };
      const context = postContext(stack);
      let p = start;
      let evaluated = 0;
      const messages: string[] = [];
      for (const m of start.mails) {
        if (m.status === 'ignoriert') continue;
        const mail = mailRead(p, m.schluessel);
        if (typeof mail === 'string') {
          messages.push(mail);
          continue;
        }
        const r = evaluate(p, mail, when(), context);
        p = r.postfach;
        evaluated += 1;
        messages.push(
          ...r.bericht.filter((b) => b.art !== 'info').map((b) => `${m.betreff}: ${b.text}`),
        );
      }
      const open = allProposals(p, 'vorgeschlagen');
      const text = `Post ausgewertet: ${evaluated} E-Mail(s), ${open.length} Vorschlag/Vorschläge offen`;
      const reason = write(p, evaluated > 0 ? text : null);
      if (reason) return { ok: false, grund: reason };
      if (context.offenePunkte.length === 0) {
        messages.push(
          'Das Projekt hat keine offenen Punkte: Antworten können keinem Punkt zugeordnet werden („nicht zugeordnet“).',
        );
      }
      return { ok: true, keys: open.map((v) => v.id), text, meldungen: messages };
    },

    postProposalDecide: async (id, decision, details = {}) => {
      const start = mailboxOrError();
      if ('fehler' in start) return { ok: false, grund: start.fehler };
      const v = allProposals(start).find((x) => x.id === id);
      if (!v) return { ok: false, grund: `Vorschlag „${id}“ ist nicht im Postfach.` };
      if (v.status !== 'vorgeschlagen')
        return { ok: false, grund: `Vorschlag „${id}“ ist schon ${v.status}.` };
      const w = when();
      if (decision === 'verwerfen') {
        const reason = write(decide(start, id, 'verworfen', w), null);
        return reason
          ? { ok: false, grund: reason }
          : { ok: true, keys: [id], text: `Vorschlag ${id} verworfen` };
      }

      const marked = (p: Mailbox) => decide(p, id, 'uebernommen', w);
      const done = (reason: string | null, text: string): LvResult =>
        reason ? { ok: false, grund: reason } : { ok: true, keys: [id], text };

      switch (v.art) {
        case 'antwort': {
          const rows = asAnswerRows([{ ...v, status: 'uebernommen' }]);
          if (rows.zurueck.length > 0) {
            return {
              ok: false,
              grund: `Punkt hat schon eine andere Antwort — ${rows.zurueck[0]?.grund}. Bitte von Hand entscheiden.`,
            };
          }
          let withoutHit = '';
          const reason = write(marked(start), null, (s, ww) => {
            const r = importAnswers(s, rows.zeilen, ww);
            if (r.withoutHit.length > 0) withoutHit = r.withoutHit[0]?.reason ?? 'ohne Treffer';
            return r.stack;
          });
          if (!reason && withoutHit) {
            // The point went since the evaluation; nothing was answered — take the mark back is not
            // possible (append-only), so say it plainly.
            return { ok: false, grund: `Antwort nicht übernommen: ${withoutHit}` };
          }
          return done(
            reason,
            `Antwort zu Punkt ${v.punktNr ?? v.punktId} übernommen (${v.quelle})`,
          );
        }
        case 'neuer-punkt': {
          const reason = write(marked(start), null, (s, ww) => addItem(s, v.punkt, ww));
          return done(reason, `Neuer offener Punkt: ${v.punkt.topic}`);
        }
        case 'notiz': {
          const track = details.track ?? v.spur;
          if (!track) return { ok: false, grund: `Hinweis für ${v.gewerk}: bitte den Workflow wählen.` };
          const stack = access()?.read();
          if (!stack?.tracks.some((s) => s.id === track)) {
            return { ok: false, grund: `Workflow „${track}“ ist nicht im Projekt.` };
          }
          const reason = write(marked(start), null, (s, ww) => addNote(s, track, v.notiz, ww));
          return done(reason, `Hinweis in ${track}: ${v.notiz.text.slice(0, 60)}`);
        }
        case 'grundlage-ergaenzung': {
          const reg = get() as unknown as RegisterActions;
          if (!reg.registerAdd)
            return { ok: false, grund: 'Grundlagenregister nicht verfügbar.' };
          const r = reg.registerAdd(v.grundlageId, {
            text: v.ergaenzung.text,
            quelle: v.ergaenzung.quelle,
            am: v.ergaenzung.am ?? w.now,
          });
          if (!r.ok) return r;
          // The register action changed the stack; read the Postfach from it again.
          const after = mailboxOrError();
          if ('fehler' in after) return { ok: false, grund: after.fehler };
          return done(
            write(marked(after), null),
            `Ergänzung zur Grundlage: ${v.ergaenzung.text}`,
          );
        }
        case 'grundlage-neu':
        case 'grundlage-fassung': {
          const reg = get() as unknown as RegisterActions;
          if (!reg.registerFileTake)
            return { ok: false, grund: 'Grundlagenregister nicht verfügbar.' };
          const mail = mailRead(start, v.mail);
          if (typeof mail === 'string') return { ok: false, grund: mail };
          const attachment = mail.anhaenge.find((a) => a.dateiname === v.grundlage.dateiname);
          if (!attachment) {
            return {
              ok: false,
              grund: `„${v.grundlage.dateiname}“ ist kein Anhang der E-Mail — die Grundlage wird im Text nur genannt; bitte die Datei selbst ins Register laden.`,
            };
          }
          const r = await reg.registerFileTake(
            { name: attachment.dateiname, inhalt: attachment.bytes },
            {
              quelle: v.quelle,
              ...(v.grundlage.stand ? { stand: v.grundlage.stand } : {}),
            },
          );
          if (!r.ok) return r;
          const after = mailboxOrError();
          if ('fehler' in after) return { ok: false, grund: after.fehler };
          return done(
            write(marked(after), null),
            `${v.grundlage.dateiname} ins Grundlagenregister übernommen${v.art === 'grundlage-fassung' ? ` (${v.meldung})` : ''}`,
          );
        }
        default:
          return {
            ok: false,
            grund:
              v.art === 'nicht-zugeordnet'
                ? `Nicht zugeordnet (${v.grund}) — verwerfen oder von Hand eintragen.`
                : 'Unsortiert — verwerfen oder von Hand eintragen.',
          };
      }
    },

    postMailIgnorieren: (key, ignorieren) => {
      const p = mailboxOrError();
      if ('fehler' in p) return { ok: false, grund: p.fehler };
      try {
        const created = setMailStatus(p, key, ignorieren ? 'ignoriert' : 'neu', when());
        const reason = write(created, null);
        return reason
          ? { ok: false, grund: reason }
          : {
              ok: true,
              keys: [key],
              text: ignorieren ? 'E-Mail ignoriert' : 'E-Mail wieder neu',
            };
      } catch (error) {
        return { ok: false, grund: error instanceof Error ? error.message : 'unbekannt' };
      }
    },

    mailboxNow: () => {
      const p = mailboxOrError();
      return 'fehler' in p ? null : p;
    },

    postProposals: (filter = {}) => {
      const p = get().mailboxNow();
      if (!p) return [];
      const kinds =
        filter.art === undefined
          ? null
          : new Set(Array.isArray(filter.art) ? filter.art : [filter.art]);
      return allProposals(p, filter.status).filter(
        (v) => (!kinds || kinds.has(v.art)) && (!filter.mail || v.mail === filter.mail),
      );
    },

    postFiling: async (key) => {
      const p = mailboxOrError();
      if ('fehler' in p) return { ok: false, reason: p.fehler };
      const mail = mailRead(p, key);
      if (typeof mail === 'string') return { ok: false, reason: mail };
      const input = p.mails.find((m) => m.schluessel === key)?.eingelesen ?? now();
      return { ok: true, entries: await filingForMail(mail, input) };
    },

    postReportText: (pseudonym = false) => {
      const p = get().mailboxNow();
      return p ? mailReport(p, { pseudonym }) : '';
    },
  };
}

export function postRunners(_context: ModuleContext): Runners {
  return {};
}

// biome-ignore lint/suspicious/noEmptyInterface: Post is a project tool, not a block
export interface PostResults {}

export const EMPTY_POST_RESULTS: PostResults = {};

export function postResultsOf(_values: ResultValues): PostResults {
  return {};
}

/** Nothing per Spur: the Postfach is project-wide (`werkzeuge.post`), the bytes are session-only. */
export function postSave(_s: StoreState): unknown {
  return undefined;
}

/** `postDateien` survive a Spur switch (they belong to the session, not to a Spur). */
export function postLoad(_saved: unknown): Partial<StoreState> {
  return {};
}

/** Kranhafen: every mail of the post folder read and evaluated; nothing adopted. */
export async function exampleKranhafenPost(h: ExampleHelp): Promise<void> {
  const { useStore } = await import('../store.js');
  const st = () => useStore.getState();
  const files = h.all(/^post\/.*\.(eml|msg)$/i);
  if (files.length === 0) {
    h.file(/^post\/.*\.eml$/i, 'post/*.eml');
    return;
  }
  const read = await st().postFilesRead(
    files.map((d) => ({ name: d.name.replace(/^post\//, ''), inhalt: d.bytes })),
  );
  if (!read.ok) {
    h.hint(`Post: nicht gelesen (${read.grund}).`);
    return;
  }
  const r = st().postEvaluate();
  const p = st().mailboxNow();
  if (!r.ok || !p) {
    h.hint(`Post: nicht ausgewertet (${r.ok ? 'kein Postfach' : r.grund}).`);
    return;
  }
  const v = allProposals(p, 'vorgeschlagen');
  const n = (...kinds: ProposalKind[]) => v.filter((x) => kinds.includes(x.art)).length;
  const items = st().stackAccess?.read()?.openItems.length ?? 0;
  h.hint(
    `Post: ${files.length} Dateien, ${p.mails.length} E-Mails, ${p.doppeltGezaehlt} Duplikat(e) — Vorschläge: ${n('antwort')} Antworten, ${n('neuer-punkt')} Fragen, ${n('notiz')} Hinweise, ${n('grundlage-neu', 'grundlage-fassung', 'grundlage-ergaenzung')} Grundlagen, ${n('nicht-zugeordnet')} nicht zugeordnet, ${n('unsortiert')} unsortiert; nichts übernommen (das entscheidet der Planer)${items === 0 ? '. Das Projekt hat noch keine offenen Punkte und keinen Zwischenstand, darum bleiben Antworten „nicht zugeordnet“' : ''}.`,
  );
}
