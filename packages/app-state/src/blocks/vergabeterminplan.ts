import {
  buildLots,
  calculateSchedule,
  calendarDeviations,
  defaultCalendar,
  lotPlanningFor,
  newSchedule,
  sameLot,
  type Schedule,
  type ScheduleProcess as TerminVorgang,
} from '@lv-studio/termine';
import { sameName } from '@lv-studio/uebergeordnet';
import { type Bundle, valuesOf } from '@lv-studio/workflow';
import {
  aFile,
  constructionScheduleRead,
  heldFilesOf,
  scheduleFrom,
  stackOf,
  todayFrom,
} from '../areas/overarching-run.js';
import type { AwardSchedulePayload } from '../areas/overarching.js';
import { listenAt, scheduleListeFile } from '../liste-read.js';
import type { ModuleContext, ModuleFile } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

/**
 * Where the Bauzeitenplan comes from (NE8.6), first that holds: a Bauablaufplan IN read (`termine` on the
 * wire), a Liste on the wire (of the Listenart Termine; else the first Liste of another Listenart that reads
 * as a Bauzeitenplan, as the Listenart is only a preset; none: refused by its name), the file
 * the block holds, else the project's own Terminplan with its Vorgänge per Gewerk (`projekt`).
 */
function scheduleSource(
  inputs: Bundle,
  held: readonly ModuleFile[],
  config: Record<string, unknown>,
  project: Schedule | null,
): ModuleFile | 'projekt' {
  const plan = valuesOf<ModuleFile>(inputs, 'termine').find((f) => typeof f?.name === 'string' && f.inhalt !== undefined);
  if (plan) return plan;
  const listen = listenAt(inputs);
  try {
    const fromList = scheduleListeFile(listen);
    if (fromList) return fromList;
  } catch (error) {
    // No Liste of the Listenart Termine: the first Liste with its file that reads as a Bauzeitenplan.
    for (const l of listen) {
      if (!l.file) continue;
      try {
        constructionScheduleRead(l.file);
        return l.file;
      } catch {
        // not a Bauzeitenplan: the next one
      }
    }
    throw error;
  }
  if (held.length === 0 && project && project.vorgaenge.length > 0) return 'projekt';
  return aFile(held, config, 'Bauzeitenplan');
}

/** The Vergabe dates from the project's own Terminplan: its Vorgänge per Gewerk, its decisions per Los. */
function projectSchedule(
  context: ModuleContext,
  instance: { id: string; config: Record<string, unknown> },
  st: ReturnType<typeof stackOf>,
): Bundle {
  const plan = scheduleFrom(st) as Schedule;
  const today = todayFrom(context, instance.config);
  const withoutProcess = st ? st.trades.filter((g) => !plan.vorgaenge.some((v) => v.gewerk === g.id)).map((g) => g.name) : [];
  const p: AwardSchedulePayload = {
    kind: 'vergabeterminplan',
    block: instance.id,
    datei: 'Terminplan des Projekts',
    plan,
    berechnung: calculateSchedule(plan, today),
    heute: today,
    // Nothing was read from a table: no column was taken for any field.
    gelesen: {
      vorgaenge: plan.vorgaenge.length,
      ausgelassen: [],
      hinweise: [],
      zuordnung: { id: null, gewerkId: null, gewerk: null, losNr: null, beginn: null, ende: null, kosten: null },
      spaltenWahl: [],
    },
    ohneGewerk: [],
    ohneVorgang: withoutProcess,
    bericht: [
      `Aus dem Terminplan des Projekts: ${plan.vorgaenge.length} Vorgänge, die Entscheidungen je Los wie dort.`,
      ...(withoutProcess.length > 0 ? [`Gewerke ohne Vorgang im Terminplan (kein Termin): ${withoutProcess.join(', ')}`] : []),
    ],
  };
  return { list: [p] };
}

export const vergabeterminplanBehaviour = defineBehaviour('vergabeterminplan', {
  // Files held, nothing wired. The empty list keeps it out of the generic wiring.
  wireTo: [],
  runner: (context) => ({ instance, inputs }) => {
    const st = stackOf(context);
    const file = scheduleSource(inputs, heldFilesOf(context, instance.id), instance.config, scheduleFrom(st));
    if (file === 'projekt') return projectSchedule(context, instance, st);
    // A plan from Bauablauf-Studio (bauablauf-plan/1) is a Bauzeitenplan too: its current dates.
    const { ausBauablauf: fromConstructionSchedule, gelesen: read } = constructionScheduleRead(file);
    const report: string[] = [
      ...(fromConstructionSchedule ? [`Bauzeitenplan aus Bauablauf-Studio (${fromConstructionSchedule.vorgaenge.length} Vorgänge, aktueller Stand${fromConstructionSchedule.statusdatum ? `, Statusdatum ${fromConstructionSchedule.statusdatum}` : ''})`, ...fromConstructionSchedule.meldungen] : []),
      ...read.spaltenWahl,
    ];
    const withoutTrade: string[] = [];
    const lotWithoutLv = new Set<string>();
    const processes: TerminVorgang[] = read.vorgaenge.map((v) => {
      if (!st) return v;
      const name = v.gewerkName ?? v.gewerk;
      // A plan with Lose (bauablauf-plan/1): the Los decides the Gewerk, compared as the
      // first OZ part („01" = „1"); a Los without an LV in the project is named, not guessed.
      const g = v.losNr
        ? (st.trades.find((x) => sameLot(x.lot, v.losNr)) ?? (fromConstructionSchedule?.ok && fromConstructionSchedule.mitLosen ? undefined : st.trades.find((x) => sameName(x.name, name))))
        : st.trades.find((x) => sameName(x.name, name));
      if (!g) {
        if (v.losNr && fromConstructionSchedule?.ok && fromConstructionSchedule.mitLosen) lotWithoutLv.add(v.losNr);
        else withoutTrade.push(name);
        return v;
      }
      const out: TerminVorgang = { ...v, gewerk: g.id, gewerkName: g.name };
      const lot = v.losNr ?? g.lot;
      if (lot) out.losNr = lot;
      return out;
    });
    const withoutProcess = st
      ? st.trades.filter((g) => !processes.some((v) => v.gewerk === g.id)).map((g) => g.name)
      : [];
    if (!st) report.push('Ohne Projektstapel: die Lose kommen nur aus dem Bauzeitenplan.');
    if (withoutTrade.length > 0) {
      report.push(
        `Vorgänge ohne Gewerk im Projekt (unter eigenem Namen behalten): ${[...new Set(withoutTrade)].join(', ')}`,
      );
    }
    if (lotWithoutLv.size > 0) {
      report.push(`Lose des Plans ohne LV im Projekt (kein Gewerk mit diesem Los): ${[...lotWithoutLv].join(', ')}`);
    }
    if (fromConstructionSchedule?.ok) report.push(...calendarDeviations(fromConstructionSchedule.kalender, scheduleFrom(st)?.kalender ?? defaultCalendar()));
    if (withoutProcess.length > 0) {
      report.push(
        `Gewerke ohne Vorgang im Bauzeitenplan (kein Termin): ${withoutProcess.join(', ')}`,
      );
    }
    const soFar = scheduleFrom(st);
    const plan: Schedule = soFar
      ? {
          ...soFar,
          vorgaenge: processes,
          lose: lotPlanningFor(buildLots(processes), soFar.lose),
        }
      : newSchedule({ projektName: st?.name ?? context.lvName ?? 'Projekt', vorgaenge: processes });
    if (soFar) report.push('Entscheidungen je Los aus dem Terminplan des Projekts behalten.');
    const today = todayFrom(context, instance.config);
    const p: AwardSchedulePayload = {
      kind: 'vergabeterminplan',
      block: instance.id,
      datei: file.name,
      plan,
      berechnung: calculateSchedule(plan, today),
      heute: today,
      gelesen: {
        vorgaenge: read.vorgaenge.length,
        ausgelassen: read.ausgelassen,
        // A plan from Bauablauf-Studio carries no cost estimate by design: no hint per row for that.
        hinweise: fromConstructionSchedule?.ok ? read.hinweise.filter((h) => h.feld !== 'kosten') : read.hinweise,
        zuordnung: read.zuordnung,
        spaltenWahl: read.spaltenWahl,
      },
      ohneGewerk: [...new Set(withoutTrade)],
      ohneVorgang: withoutProcess,
      bericht: report,
    };
    // No port carries a plan: reachable through modulErgebnisse only.
    return { list: [p] };
  },
});
