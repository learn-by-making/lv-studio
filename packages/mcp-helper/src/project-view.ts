import { parseProject } from '@lv-studio/core';
import {
  longTextOf,
  quantityText,
  type Position,
  type Project,
  shortTextOf,
} from '@lv-studio/lv-model';
import type { ProjectStack, Track } from '@lv-studio/stapel';

/**
 * Read-only views of a project stack, for Claude: the summary, the LV as
 * text, the open points. Pure — the helper passes the parsed stack in.
 */

export interface LvRow {
  spur: string;
  spurName: string;
  gewerk: string | null;
  key: string;
  oz: string;
  titel: string;
  kurztext: string;
  langtext: string;
  /** German number or „fehlt" — never a placeholder 0. */
  menge: string;
  einheit: string;
  /** Unit price, `null` when none is known. */
  ep: number | null;
  art: string;
  formel: string;
}

export interface TrackLv {
  spur: Track;
  /** The Spur's project, or why it cannot be read. */
  projekt: Project | null;
  fehler?: string;
}

/** Every Spur that has content, with its project parsed and migrated by core. */
export function tracksWithLv(stack: ProjectStack): TrackLv[] {
  const out: TrackLv[] = [];
  for (const track of stack.tracks) {
    if (track.content === undefined) continue;
    try {
      out.push({ spur: track, projekt: parseProject(JSON.stringify(track.content)) });
    } catch (e) {
      out.push({ spur: track, projekt: null, fehler: (e as Error).message });
    }
  }
  return out;
}

function tradeName(stack: ProjectStack, id: string | null): string {
  if (id === null) return 'Projekt';
  return stack.trades.find((g) => g.id === id)?.name ?? id;
}

/** The LV rows of all Spuren (or one), deleted positions left out. */
export function lvRows(stack: ProjectStack, trackId?: string): LvRow[] {
  const lines: LvRow[] = [];
  for (const { spur: track, projekt: project } of tracksWithLv(stack)) {
    if (!project || (trackId !== undefined && track.id !== trackId)) continue;
    const title = new Map(project.titles.map((t) => [t.key, t.name]));
    for (const p of project.positions) {
      if (p.deleted || p.flags.isRemoved) continue;
      lines.push(line(track, p, title.get(p.title) ?? p.title));
    }
  }
  return lines;
}

function line(track: Track, p: Position, title: string): LvRow {
  return {
    spur: track.id,
    spurName: track.name,
    gewerk: track.trade,
    key: p.key,
    oz: p.oz,
    titel: title,
    kurztext: shortTextOf(p),
    langtext: longTextOf(p),
    menge: quantityText(p),
    einheit: p.unit,
    ep: p.unitPrice,
    art: p.kind ?? 'normal',
    formel: p.formula,
  };
}

/** Find one row by Spur and OZ (or position key). */
export function findRow(stack: ProjectStack, track: string, oz: string): LvRow | undefined {
  return lvRows(stack, track).find((z) => z.oz === oz || z.key === oz);
}

const eur = (n: number) =>
  `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/** The project summary resource. */
export function summaryText(stack: ProjectStack): string {
  const lines = [
    `# ${stack.name}`,
    '',
    `Projektvorlage: ${stack.template}`,
    `Stand: ${stack.changed}`,
    '',
  ];
  lines.push('## Gewerke');
  for (const g of stack.trades) {
    const extra = [g.lot ? `Los ${g.lot}` : '', g.costGroup ? `KG ${g.costGroup}` : '']
      .filter(Boolean)
      .join(', ');
    lines.push(`- ${g.name} (${g.id})${extra ? ` — ${extra}` : ''}`);
  }
  lines.push('', '## Workflows');
  const lv = new Map(tracksWithLv(stack).map((s) => [s.spur.id, s]));
  for (const s of stack.tracks) {
    const isOpen = s.steps
      .filter((x) => x.state !== 'erledigt')
      .map((x) => `${x.label} ${x.state}`);
    const l = lv.get(s.id);
    const lvInfo = l
      ? l.projekt
        ? `, LV mit ${l.projekt.positions.filter((p) => !p.deleted).length} Positionen`
        : `, LV nicht lesbar: ${l.fehler}`
      : '';
    lines.push(
      `- ${s.id} „${s.name}" [${tradeName(stack, s.trade)}]${lvInfo}${isOpen.length ? ` — offen: ${isOpen.join(', ')}` : ''}`,
    );
  }
  const openItems = stack.openItems.filter((p) => !p.done).length;
  lines.push('', `Offene Punkte: ${openItems}`);
  return lines.join('\n');
}

/** The LV as text, all Spuren with content. */
export function lvText(stack: ProjectStack, trackId?: string): string {
  const pieces: string[] = [];
  for (const { spur: track, projekt: project, fehler: error } of tracksWithLv(stack)) {
    if (trackId !== undefined && track.id !== trackId) continue;
    pieces.push(`# ${tradeName(stack, track.trade)} — ${track.name} (${track.id})`);
    if (!project) {
      pieces.push(`(nicht lesbar: ${error})`, '');
      continue;
    }
    let title = '';
    for (const z of lvRows(stack, track.id)) {
      if (z.titel !== title) {
        title = z.titel;
        pieces.push('', `## ${z.titel}`);
      }
      const unitPrice = z.ep === null ? 'EP fehlt' : `EP ${eur(z.ep)}`;
      const kindValue = z.art === 'normal' ? '' : ` [${z.art}]`;
      pieces.push(`${z.oz}  ${z.kurztext}${kindValue}  —  ${z.menge} ${z.einheit}, ${unitPrice}`);
      pieces.push(z.langtext.trim() ? indent(z.langtext) : '    (kein Langtext)');
    }
    pieces.push('');
  }
  if (pieces.length === 0) return 'Dieses Projekt enthält noch kein LV.';
  return pieces.join('\n');
}

function indent(t: string): string {
  return t
    .split(/\r?\n/)
    .map((l) => `    ${l}`)
    .join('\n');
}

/** Open points as text. */
export function openItemsText(stack: ProjectStack): string {
  const isOpen = stack.openItems.filter((p) => !p.done);
  if (isOpen.length === 0) return 'Keine offenen Punkte.';
  return isOpen
    .map((p) => {
      const where = [p.track ?? 'Projekt', p.oz ? `OZ ${p.oz}` : ''].filter(Boolean).join(', ');
      const no = p.nr !== undefined ? `${p.nr}. ` : '';
      return `- ${no}[${p.kind}] ${p.topic} (${where}; ${p.by}, ${p.at})${p.answer ? ` — Antwort: ${p.answer}` : ''}`;
    })
    .join('\n');
}
