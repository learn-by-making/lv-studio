import { from, trackArg, text } from './help.js';
import { TRACK, s } from './schema.js';
import type { Command } from './types.js';

function view(
  b: Omit<Command, 'klasse' | 'ki' | 'bereich'> & { bereich?: Command['bereich'] },
): Command {
  // Moving the view is reading: it changes what the planner looks at, not the
  // project. An AI beside the LV may do it — that is the point.
  return { bereich: 'ansicht', ...b, klasse: 'lesen', ki: 'erlaubt' };
}

export const LV_FILTER = ['all', 'manual', 'new', 'removed', 'conflict'] as const;

export const VIEW_COMMANDS: Command[] = [
  view({
    id: 'spur_oeffnen',
    titel: 'Workflow öffnen',
    beschreibung:
      'Öffnet einen Workflow des Stapels (z. B. „bodenbelag/mengen"). Ändert nichts am Projekt.',
    eingaben: s.objekt({ spur: s.text('Workflow-Id', { minLength: 1 }) }, ['spur']),
    stichwoerter: ['oeffne die spur', 'spur oeffnen', 'wechsle zu', 'geh in die spur'],
    ausfuehren: (ctx, args) => from(ctx.ansicht.spurOeffnen(text(args, 'spur'))),
  }),
  view({
    id: 'lv_filtern',
    titel: 'LV filtern',
    beschreibung:
      'Zeigt nur einen Teil des LV: all (alle), manual (manuell geändert), new (neu), removed (entfernt), conflict (mit Konflikt).',
    eingaben: s.objekt({ filter: s.wahl('Filter', [...LV_FILTER]) }, ['filter']),
    stichwoerter: [
      'zeig nur',
      'filter',
      'nur die manuell',
      'nur konflikte',
      'nur neue',
      'alle wieder zeigen',
    ],
    ausfuehren: (ctx, args) => from(ctx.ansicht.filtern(text(args, 'filter'))),
  }),
  view({
    id: 'lv_suchen',
    titel: 'Im LV suchen',
    beschreibung:
      'Setzt den Suchtext der LV-Ansicht, sodass nur passende Positionen sichtbar sind.',
    eingaben: s.objekt({ text: s.text('Suchtext') }, ['text']),
    stichwoerter: ['such im lv', 'suchfeld', 'markiere alle mit'],
    ausfuehren: (ctx, args) => from(ctx.ansicht.suchen(text(args, 'text'))),
  }),
  view({
    id: 'oz_fokussieren',
    titel: 'Zu OZ springen',
    beschreibung: 'Wählt die Position mit dieser OZ aus und scrollt zu ihr.',
    eingaben: s.objekt({ oz: s.text('Ordnungszahl', { minLength: 1 }), spur: TRACK }, ['oz']),
    stichwoerter: ['spring zu', 'geh zu position', 'zeig position', 'fokus auf'],
    ausfuehren: (ctx, args) => from(ctx.ansicht.fokusOz(text(args, 'oz'), trackArg(args))),
  }),
  view({
    id: 'aufschluesselung_zeigen',
    titel: 'Aufschlüsselung zeigen',
    beschreibung: 'Öffnet den Dialog mit der Aufschlüsselung der Menge einer Position.',
    eingaben: s.objekt({ oz: s.text('Ordnungszahl', { minLength: 1 }) }, ['oz']),
    stichwoerter: ['aufschluesselung zeigen', 'oeffne den rechenweg', 'zeig die aufschluesselung'],
    ausfuehren: (ctx, args) => from(ctx.ansicht.aufschluesselungZeigen(text(args, 'oz'))),
  }),
  view({
    id: 'befund_oeffnen',
    titel: 'Befund öffnen',
    beschreibung: 'Öffnet einen Befund und springt zu seiner Stelle im LV.',
    eingaben: s.objekt({ id: s.text('Befund-Id', { minLength: 1 }) }, ['id']),
    stichwoerter: ['oeffne den befund', 'zeig den befund', 'befund oeffnen'],
    ausfuehren: (ctx, args) => from(ctx.ansicht.befundOeffnen(text(args, 'id'))),
  }),
  view({
    id: 'projektansicht_wechseln',
    titel: 'Projektansicht wechseln',
    beschreibung: 'Wechselt die Projektansicht: stapel, matrix oder aufgaben.',
    bereich: 'stapel',
    eingaben: s.objekt({ ansicht: s.wahl('Ansicht', ['stapel', 'matrix', 'aufgaben']) }, [
      'ansicht',
    ]),
    stichwoerter: [
      'matrix',
      'matrixansicht',
      'aufgabenansicht',
      'stapelansicht',
      'ansicht wechseln',
    ],
    ausfuehren: (ctx, args) => from(ctx.ansicht.projektansicht(text(args, 'ansicht'))),
  }),
];
