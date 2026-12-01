import { phaseOf } from './phases.js';
import { replaceTrack, freeId, withLog, StackError, trackById, trackTitle } from './stack.js';
import type {
  TrackHint,
  HintScope,
  Note,
  OpenItem,
  ProjectStack,
  ItemKind,
  When,
  Snapshot,
} from './types.js';

/**
 * Notes, Spur hints and open points.
 *
 * - A **Notiz** belongs to one Spur: a note or a question written while working.
 * - A **Hinweis** (`TrackHint`) is guidance from the own settings or a module, valid for one
 *   Spur („diese Spur“), one phase of every Gewerk, or all Spuren. It is advice,
 *   not an open point, and is never collected as one.
 * - An **offener Punkt** is something to answer. `collectItems` gathers them
 *   from the notes of every Spur plus what the app passes in (conflicts and
 *   program hints, which live in the LV, not here).
 * - A **Zwischenstand** is a frozen copy of the open points at one moment.
 *   Nothing changes it afterwards; it is deep-frozen to make that literal.
 */

function enter(text: string, what: string): string {
  const t = text.trim();
  return t.length > 80 ? `${what}: ${t.slice(0, 79)}…` : `${what}: ${t}`;
}

/* ---------- Notizen ---------- */

export interface NoteInput {
  text: string;
  kind?: 'notiz' | 'frage';
  oz?: string;
  by?: string;
  origin?: Note['origin'];
}

export function addNote(
  stack: ProjectStack,
  trackId: string,
  n: NoteInput,
  when: When,
): ProjectStack {
  const track = trackById(stack, trackId);
  const text = n.text.trim();
  if (!text) return stack;
  const note: Note = {
    id: freeId(
      `n${track.notes.length + 1}`,
      track.notes.map((x) => x.id),
    ),
    text,
    by: n.by ?? when.who ?? 'planer',
    at: when.now,
    origin: n.origin ?? 'planer',
    kind: n.kind ?? 'notiz',
  };
  if (n.oz?.trim()) note.oz = n.oz.trim();
  const out = replaceTrack(stack, trackId, (s) => ({
    ...s,
    notes: [...s.notes, note],
    changed: when.now,
  }));
  return withLog(
    out,
    when,
    enter(text, note.kind === 'frage' ? 'Frage notiert' : 'Notiz'),
    trackId,
  );
}

/* ---------- Hinweise (SpurHinweis) ---------- */

export interface HintInput {
  text: string;
  /** „diese Spur“ → `{ track: spur }`, „alle Spuren“ → `'alle'`. */
  scope: HintScope;
  author?: string;
  provenance?: TrackHint['origin'];
  oz?: string;
}

export function addHint(stack: ProjectStack, h: HintInput, when: When): ProjectStack {
  const text = h.text.trim();
  if (!text) return stack;
  if (typeof h.scope === 'object' && 'track' in h.scope) trackById(stack, h.scope.track);
  const existing = stack.hints ?? [];
  const hint: TrackHint = {
    id: freeId(
      `h${existing.length + 1}`,
      existing.map((x) => x.id),
    ),
    text,
    scope: h.scope,
    by: h.author ?? when.who ?? 'planer',
    at: when.now,
    origin: h.provenance ?? 'planer',
  };
  if (h.oz?.trim()) hint.oz = h.oz.trim();
  return withLog(
    { ...stack, hints: [...existing, hint] },
    when,
    enter(text, 'Hinweis ergänzt'),
  );
}

/** „alle Spuren“, „diese Spur“ or the phase label. */
export function scopeText(scope: HintScope, forTrack?: string): string {
  if (scope === 'alle') return 'alle Workflows';
  if ('track' in scope) return scope.track === forTrack ? 'dieser Workflow' : `Workflow ${scope.track}`;
  return phaseOf(scope.phase).label;
}

/** The hints that apply to a Spur: all-Spuren ones, its phase's, and its own. */
export function hintsFor(
  stack: ProjectStack,
  trackId: string,
): (TrackHint & { scopeText: string })[] {
  const track = trackById(stack, trackId);
  return (stack.hints ?? [])
    .filter(
      (h) =>
        h.scope === 'alle' ||
        ('track' in h.scope && h.scope.track === trackId) ||
        ('phase' in h.scope && h.scope.phase === track.phase),
    )
    .map((h) => ({ ...h, scopeText: scopeText(h.scope, trackId) }));
}

/* ---------- Offene Punkte ---------- */

function nextNr(stack: ProjectStack): number {
  return stack.openItems.reduce((n, p) => Math.max(n, p.nr ?? 0), 0) + 1;
}

function itemById(stack: ProjectStack, id: string): OpenItem {
  const p = stack.openItems.find((x) => x.id === id);
  if (!p) throw new StackError(`Offener Punkt „${id}“ ist nicht im Projekt.`);
  return p;
}

export interface ItemInput {
  kind: ItemKind;
  topic: string;
  track?: string | null;
  oz?: string;
  by?: string;
  source?: string;
}

function newItem(e: ItemInput, nr: number, when: When): OpenItem {
  const p: OpenItem = {
    id: `p${nr}`,
    nr,
    kind: e.kind,
    topic: e.topic.trim(),
    track: e.track ?? null,
    by: e.by ?? when.who ?? 'planer',
    at: when.now,
    done: false,
  };
  if (e.oz?.trim()) p.oz = e.oz.trim();
  if (e.source) p.source = e.source;
  return p;
}

export function addItem(stack: ProjectStack, e: ItemInput, when: When): ProjectStack {
  if (!e.topic.trim()) return stack;
  if (e.track) trackById(stack, e.track);
  const p = newItem(e, nextNr(stack), when);
  return withLog(
    { ...stack, openItems: [...stack.openItems, p] },
    when,
    enter(p.topic, `Punkt ${p.nr}`),
  );
}

export function answerItem(
  stack: ProjectStack,
  id: string,
  answer: string,
  when: When,
): ProjectStack {
  const p = itemById(stack, id);
  const text = answer.trim();
  if ((p.answer ?? '') === text) return stack;
  const out = {
    ...stack,
    openItems: stack.openItems.map((x) => {
      if (x.id !== id) return x;
      const { answer: _alt, ...rest } = x;
      return text ? { ...rest, answer: text } : rest;
    }),
  };
  return withLog(
    out,
    when,
    enter(text || '(leer)', `Antwort zu Punkt ${p.nr ?? p.id}`),
    p.track ?? undefined,
  );
}

export function toggleItem(stack: ProjectStack, id: string, when: When): ProjectStack {
  const p = itemById(stack, id);
  const out = {
    ...stack,
    openItems: stack.openItems.map((x) =>
      x.id === id ? { ...x, done: !x.done } : x,
    ),
  };
  return withLog(
    out,
    when,
    `Punkt ${p.nr ?? p.id} ${p.done ? 'wieder offen' : 'erledigt'}`,
    p.track ?? undefined,
  );
}

function sameItem(a: OpenItem, b: ItemInput): boolean {
  if (a.source && b.source) return a.source === b.source;
  return (
    a.kind === b.kind &&
    a.track === (b.track ?? null) &&
    (a.oz ?? '') === (b.oz ?? '') &&
    a.topic === b.topic.trim()
  );
}

/**
 * Collect open points from the notes of every Spur, plus `extra` from the app
 * (conflicts, program hints — `art` 'konflikt' / 'hinweis', with a `quelle`
 * key when the app has one). Points already in the list keep their number,
 * answer and tick; only new ones are added. Returns how many were new.
 */
export function collectItems(
  stack: ProjectStack,
  extra: (ItemInput | OpenItem)[],
  when: When,
): { stack: ProjectStack; created: number } {
  const candidates: ItemInput[] = [];
  for (const track of stack.tracks) {
    for (const n of track.notes) {
      candidates.push({
        kind: n.origin === 'modul' ? 'hinweis' : n.kind === 'frage' ? 'frage' : 'notiz',
        topic: n.text,
        track: track.id,
        ...(n.oz ? { oz: n.oz } : {}),
        by: n.by,
        source: `notiz:${track.id}:${n.id}`,
      });
    }
  }
  for (const e of extra) {
    candidates.push({
      kind: e.kind,
      topic: e.topic,
      track: e.track ?? null,
      ...(e.oz ? { oz: e.oz } : {}),
      by: e.by ?? 'programm',
      ...(e.source ? { source: e.source } : {}),
    });
  }
  let items = [...stack.openItems];
  let nr = nextNr(stack);
  let created = 0;
  for (const k of candidates) {
    if (!k.topic.trim() || items.some((p) => sameItem(p, k))) continue;
    items = [...items, newItem(k, nr, when)];
    nr += 1;
    created += 1;
  }
  const out = withLog(
    { ...stack, openItems: items },
    when,
    `Offene Punkte gesammelt: ${items.length} Punkte, ${created} neu`,
  );
  return { stack: out, created: created };
}

function deepFrozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) deepFrozen(v);
    Object.freeze(value);
  }
  return value;
}

function date(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

/** Freeze the open points as they are now, e.g. before a meeting. The copy is never modified later. */
export function createSnapshot(
  stack: ProjectStack,
  when: When,
  name?: string,
): { stack: ProjectStack; snapshot: Snapshot } {
  const snap: Snapshot = deepFrozen({
    id: freeId(
      `z${stack.snapshots.length + 1}`,
      stack.snapshots.map((z) => z.id),
    ),
    name: name?.trim() || `Zwischenstand ${date(when.now)}`,
    at: when.now,
    items: structuredClone(stack.openItems),
  });
  const open = snap.items.filter((p) => !p.done).length;
  const out = withLog(
    { ...stack, snapshots: [...stack.snapshots, snap] },
    when,
    `${snap.name} erstellt: ${snap.items.length} Punkte, ${open} offen`,
  );
  return { stack: out, snapshot: snap };
}

/* ---------- answers from a table ---------- */

export interface AnswerRow {
  /** Row number in the table (1 = first data row), for the report. */
  row: number;
  id?: string;
  nr?: number;
  oz?: string;
  answer?: string;
  done?: boolean;
}

type Column = 'id' | 'nr' | 'oz' | 'antwort' | 'erledigt';

function columnOfPlace(head: string): Column | null {
  const l = head.trim().toLowerCase();
  if (/^(id|kennung)$/.test(l)) return 'id';
  if (/^(nr|lfd|nummer|#)/.test(l)) return 'nr';
  if (/^(oz|ordnungszahl|pos)/.test(l)) return 'oz';
  if (/antwort|rückmeldung|ergebnis|stellungnahme/.test(l)) return 'antwort';
  if (/erledigt|status|ok/.test(l)) return 'erledigt';
  return null;
}

const YES_PATTERN = /^(x|ja|ok|erledigt|1|true|✓)$/i;

/** Read answer rows from a table: columns Nr / OZ / Antwort / Erledigt are found by their heading. */
export function answerRows(header: string[], rows: string[][]): AnswerRow[] {
  const columns = header.map(columnOfPlace);
  const idx = (s: Column) => columns.indexOf(s);
  return rows.map((r, i) => {
    const z: AnswerRow = { row: i + 1 };
    const value = (s: Column) => {
      const k = idx(s);
      return k >= 0 ? (r[k] ?? '').trim() : '';
    };
    if (value('id')) z.id = value('id');
    const nr = Number.parseInt(value('nr'), 10);
    if (Number.isFinite(nr) && nr > 0) z.nr = nr;
    if (value('oz')) z.oz = value('oz');
    if (value('antwort')) z.answer = value('antwort');
    if (value('erledigt')) z.done = YES_PATTERN.test(value('erledigt'));
    return z;
  });
}

export interface AnswerImport {
  stack: ProjectStack;
  adopted: number;
  /** Rows that matched no point, or several, with the reason. */
  withoutHit: { row: number; reason: string }[];
}

/**
 * Take answers from a returned table. A row is matched by id, else by Nr,
 * else by OZ — and by OZ only when exactly one point carries it; several
 * points with one OZ is reported, never guessed.
 */
export function importAnswers(
  stack: ProjectStack,
  rowList: AnswerRow[],
  when: When,
): AnswerImport {
  let out = stack;
  let adopted = 0;
  const withoutHit: { row: number; reason: string }[] = [];
  for (const z of rowList) {
    if (z.answer === undefined && z.done === undefined) continue;
    let hits: OpenItem | undefined;
    if (z.id) hits = out.openItems.find((p) => p.id === z.id);
    if (!hits && z.nr !== undefined) hits = out.openItems.find((p) => p.nr === z.nr);
    if (!hits && z.oz) {
      const withOz = out.openItems.filter((p) => p.oz === z.oz);
      if (withOz.length > 1) {
        withoutHit.push({
          row: z.row,
          reason: `OZ ${z.oz} gehört zu ${withOz.length} Punkten. Bitte die Nr. angeben.`,
        });
        continue;
      }
      hits = withOz[0];
    }
    if (!hits) {
      const what = z.id
        ? `Id ${z.id}`
        : z.nr !== undefined
          ? `Nr. ${z.nr}`
          : z.oz
            ? `OZ ${z.oz}`
            : 'ohne Nr. und OZ';
      withoutHit.push({ row: z.row, reason: `Kein offener Punkt zu ${what}.` });
      continue;
    }
    if (z.answer !== undefined) out = answerItem(out, hits.id, z.answer, when);
    const now = out.openItems.find((p) => p.id === hits?.id) as OpenItem;
    if (z.done !== undefined && z.done !== now.done)
      out = toggleItem(out, hits.id, when);
    adopted += 1;
  }
  out = withLog(
    out,
    when,
    `Antworten eingelesen: ${adopted} übernommen, ${withoutHit.length} ohne Treffer`,
  );
  return { stack: out, adopted: adopted, withoutHit: withoutHit };
}

/** All notes of a Spur with its title, for the „Notizen“ panel. */
export function notesFor(
  stack: ProjectStack,
  trackId: string,
): { title: string; notes: Note[] } {
  const track = trackById(stack, trackId);
  return { title: trackTitle(stack, track), notes: track.notes };
}
