/**
 * Vergabeterminplan: backwards from each Los's Ausführungsbeginn (latest
 * dates) and forwards from today (earliest dates). Buffer = the difference.
 * Reports findings; never changes a duration, a procedure or a date.
 */
import type { ScheduleLot } from './construction-schedule.js';
import { type ScheduleFinding, finding, type NotChecked } from './finding.js';
import {
  workingDaysBetween,
  germanDate,
  type IsoDate,
  isoWeek,
  calendarDaysBetween,
  plusKT,
} from './calendar.js';
import { backwards, forwards } from './chain.js';
import { type ActualDate, lots as loseVon, type Status, type Schedule } from './plan';
import { quoteText } from './rule.js';
import {
  type ScheduleRange,
  type StepKind,
  PROCEDURE,
  type Responsible,
  type ProcedureKind,
} from './procedure.js';
import {
  decideAward,
  railFor,
  type ProcedureSource,
  type AwardResult,
} from './award.js';

export interface StepDate {
  schrittId: string;
  art: StepKind;
  label: string;
  verantwortlich: Responsible;
  dauer: number | null;
  einheit: 'AT' | 'KT';
  spaetestBeginn: IsoDate | null;
  spaetestEnde: IsoDate | null;
  fruehestBeginn: IsoDate | null;
  fruehestEnde: IsoDate | null;
  /** Arbeitstage between earliest and latest end. Negative = late. */
  pufferAT: number | null;
  status: Status;
  istBeginn: IsoDate | null;
  istEnde: IsoDate | null;
}

export interface LotDates {
  losId: string;
  gewerk: string;
  gewerkName: string;
  losNr?: string;
  ausfuehrungsbeginn: IsoDate;
  kostenschaetzung: number | null;
  bereich: ScheduleRange | null;
  imKontingent: boolean;
  verfahren: ProcedureKind;
  verfahrenLabel: string;
  verfahrenQuelle: ProcedureSource;
  terminschieneId: string | null;
  berechnet: boolean;
  /** Why the Los could not be computed. */
  grund?: string;
  schritte: StepDate[];
  pufferAT: number | null;
  /** Earliest possible Ausführungsbeginn from today. */
  fruehesterAusfuehrungsbeginn: IsoDate | null;
}

export interface Calculation {
  projektName: string;
  heute: IsoDate;
  vergabe: AwardResult;
  lose: LotDates[];
  befunde: ScheduleFinding[];
  nichtGeprueft: NotChecked[];
}

function actualFor(actual: ActualDate[], lotId: string): ActualDate[] {
  return actual.filter((i) => i.losId === lotId);
}

function calculateLot(
  plan: Schedule,
  l: ScheduleLot,
  today: IsoDate,
  award: AwardResult,
  findings: ScheduleFinding[],
  ng: NotChecked[],
): LotDates {
  const cal = plan.kalender;
  const p = plan.lose.find((x) => x.losId === l.id);
  const v = award.lose.find((x) => x.losId === l.id)!;
  const rail = railFor(plan, p, v.verfahren);
  const base: LotDates = {
    losId: l.id,
    gewerk: l.gewerk,
    gewerkName: l.gewerkName,
    ausfuehrungsbeginn: l.ausfuehrungsbeginn,
    kostenschaetzung: l.kostenschaetzung,
    bereich: v.bereich,
    imKontingent: v.imKontingent,
    verfahren: v.verfahren,
    verfahrenLabel: PROCEDURE[v.verfahren].label,
    verfahrenQuelle: v.verfahrenQuelle,
    terminschieneId: rail?.id ?? null,
    berechnet: false,
    schritte: [],
    pufferAT: null,
    fruehesterAusfuehrungsbeginn: null,
  };
  if (l.losNr) base.losNr = l.losNr;
  if (!rail) {
    base.grund = p?.terminschieneId
      ? `Terminschiene „${p.terminschieneId}" gibt es im Projekt nicht`
      : `Keine Terminschiene für ${PROCEDURE[v.verfahren].label} im Projekt`;
    findings.push(
      finding(
        'nicht-berechenbar',
        'fehler',
        `Los ${l.gewerkName}: ${base.grund}.`,
        { verfahren: v.verfahren },
        { losId: l.id },
      ),
    );
    return base;
  }
  if (rail.verfahren !== v.verfahren) {
    findings.push(
      finding(
        'terminschiene-anderes-verfahren',
        'warnung',
        `Los ${l.gewerkName}: die Terminschiene „${rail.name}" gehört zu einem anderen Verfahren.`,
        { schiene: rail.id, schieneVerfahren: rail.verfahren, verfahren: v.verfahren },
        { losId: l.id },
      ),
    );
  }
  const actual = actualFor(plan.ist, l.id);
  for (const i of actual) {
    if (!rail.schritte.some((s) => s.id === i.schrittId)) {
      findings.push(
        finding(
          'ist-schritt-unbekannt',
          'hinweis',
          `Los ${l.gewerkName}: Ist-Termin zu unbekanntem Schritt „${i.schrittId}".`,
          { schrittId: i.schrittId },
          { losId: l.id },
        ),
      );
    }
    if (i.status === 'erledigt' && !i.ende) {
      findings.push(
        finding(
          'ist-ohne-datum',
          'hinweis',
          `Los ${l.gewerkName}: Schritt als erledigt gemeldet, aber ohne Ist-Ende; es wird mit dem Plan gerechnet.`,
          { schrittId: i.schrittId },
          { losId: l.id, schrittId: i.schrittId },
        ),
      );
    }
  }
  // Last step ends the day before the Ausführungsbeginn.
  const r = backwards(rail.schritte, plusKT(l.ausfuehrungsbeginn, -1), cal);
  const f = forwards(rail.schritte, today, cal, actual);
  if (!r.ok || !f.ok) {
    const error = !r.ok ? r : (f as { ok: false; schrittId: string; grund: string });
    base.grund = error.grund;
    findings.push(
      finding(
        'nicht-berechenbar',
        'fehler',
        `Los ${l.gewerkName}: ${error.grund}.`,
        { schrittId: error.schrittId },
        { losId: l.id, schrittId: error.schrittId },
      ),
    );
    return base;
  }
  base.berechnet = true;
  base.schritte = rail.schritte.map((s, k) => {
    const columnIndex = r.lagen[k]!;
    const fr = f.lagen[k]!;
    const i = actual.find((x) => x.schrittId === s.id);
    return {
      schrittId: s.id,
      art: s.art,
      label: s.label,
      verantwortlich: s.verantwortlich,
      dauer: s.dauer.wert,
      einheit: s.dauer.einheit,
      spaetestBeginn: columnIndex.beginn,
      spaetestEnde: columnIndex.ende,
      fruehestBeginn: fr.beginn,
      fruehestEnde: fr.ende,
      pufferAT: workingDaysBetween(fr.ende, columnIndex.ende, cal),
      status: i?.status ?? 'geplant',
      istBeginn: i?.beginn ?? null,
      istEnde: i?.ende ?? null,
    };
  });
  const lastOne = base.schritte[base.schritte.length - 1]!;
  base.pufferAT = lastOne.pufferAT;
  base.fruehesterAusfuehrungsbeginn = plusKT(lastOne.fruehestEnde!, 1);
  if (base.pufferAT !== null && base.pufferAT < 0) {
    findings.push(
      finding(
        'ausfuehrungsbeginn-nicht-haltbar',
        'fehler',
        `Los ${l.gewerkName}: Ausführungsbeginn ${germanDate(l.ausfuehrungsbeginn)} nicht haltbar, es fehlen ${-base.pufferAT} AT.`,
        {
          ausfuehrungsbeginn: l.ausfuehrungsbeginn,
          fruehesterAusfuehrungsbeginn: base.fruehesterAusfuehrungsbeginn,
          fehlendeAT: -base.pufferAT,
          heute: today,
        },
        { losId: l.id },
      ),
    );
  }

  // Legal minimums and the Bindefrist (on the latest dates = the plan).
  rail.schritte.forEach((s, k) => {
    const m = s.mindestfrist;
    if (!m) return;
    if (m.value === null) {
      ng.push({
        pruefung: `Mindestfrist ${s.label} (${l.gewerkName})`,
        grund: 'Mindestfrist nicht gesetzt; nicht angewendet',
      });
      return;
    }
    if (m.unit !== 'KT') {
      ng.push({
        pruefung: `Mindestfrist ${s.label} (${l.gewerkName})`,
        grund: `Einheit „${m.unit}" statt KT; nicht angewendet`,
      });
      return;
    }
    const beforeEnd = k === 0 ? null : r.lagen[k - 1]!.ende;
    const range = beforeEnd ? calendarDaysBetween(beforeEnd, r.lagen[k]!.ende) : null;
    const planned = s.dauer.einheit === 'KT' ? (s.dauer.wert as number) : range;
    if (planned !== null && planned < m.value) {
      findings.push(
        finding(
          'mindestfrist-unterschritten',
          'warnung',
          `Los ${l.gewerkName}: ${s.label} mit ${planned} KT kürzer als die Mindestfrist von ${m.value} KT. Der geplante Wert bleibt.`,
          {
            geplantKT: planned,
            dauer: s.dauer.wert,
            einheit: s.dauer.einheit,
            mindestfristKT: m.value,
            fundstelle: quoteText(m.citation),
            bestaetigt: m.confirmed ? 'ja' : 'nein, vom Planer zu bestätigen',
          },
          { losId: l.id, schrittId: s.id },
        ),
      );
    }
  });

  const rangeForDeadlines = v.bereich ?? PROCEDURE[v.verfahren].bereich;
  if (rangeForDeadlines === 'eu' && !rail.schritte.some((s) => s.art === 'information-134')) {
    findings.push(
      finding(
        'information-134-fehlt',
        'warnung',
        `Los ${l.gewerkName}: EU-weites Verfahren ohne Schritt für Information und Wartefrist nach § 134 GWB.`,
        { terminschiene: rail.id },
        { losId: l.id },
      ),
    );
  }
  const iSubLetzt = rail.schritte.map((s) => s.art).lastIndexOf('submission');
  const iBid =
    iSubLetzt >= 0 ? iSubLetzt : rail.schritte.map((s) => s.art).lastIndexOf('angebotsfrist');
  const iTo = rail.schritte.findIndex((s) => s.art === 'zuschlag');
  if (iBid >= 0 && iTo > iBid && rangeForDeadlines !== 'privat') {
    const ruleBf =
      rangeForDeadlines === 'eu'
        ? plan.einstellungen.bindefristEu
        : plan.einstellungen.bindefristNational;
    const range = calendarDaysBetween(r.lagen[iBid]!.ende, r.lagen[iTo]!.ende);
    if (ruleBf.value === null) {
      ng.push({
        pruefung: `Bindefrist (${l.gewerkName})`,
        grund: 'Bindefrist nicht gesetzt; nicht angewendet',
      });
    } else if (range > ruleBf.value) {
      findings.push(
        finding(
          'bindefrist-ueberschritten',
          'warnung',
          `Los ${l.gewerkName}: von Angebotsöffnung bis Zuschlag ${range} KT, Bindefrist ${ruleBf.value} KT. Längere Bindefrist begründen oder Schritte straffen.`,
          {
            spanneKT: range,
            bindefristKT: ruleBf.value,
            fundstelle: quoteText(ruleBf.citation),
          },
          { losId: l.id },
        ),
      );
    }
  }

  // Delay against the latest dates.
  for (const st of base.schritte) {
    if (st.status !== 'erledigt' && st.spaetestEnde && st.spaetestEnde < today) {
      findings.push(
        finding(
          'verzug',
          'fehler',
          `Los ${l.gewerkName}: ${st.label} überfällig seit ${workingDaysBetween(st.spaetestEnde, today, cal)} AT (spätestens ${germanDate(st.spaetestEnde)}).`,
          {
            spaetestEnde: st.spaetestEnde,
            heute: today,
            status: st.status,
            verzugAT: workingDaysBetween(st.spaetestEnde, today, cal),
          },
          { losId: l.id, schrittId: st.schrittId },
        ),
      );
    } else if (
      st.status === 'erledigt' &&
      st.istEnde &&
      st.spaetestEnde &&
      st.istEnde > st.spaetestEnde
    ) {
      findings.push(
        finding(
          'erledigt-mit-verzug',
          'hinweis',
          `Los ${l.gewerkName}: ${st.label} ${workingDaysBetween(st.spaetestEnde, st.istEnde, cal)} AT nach dem spätesten Termin erledigt.`,
          { spaetestEnde: st.spaetestEnde, istEnde: st.istEnde },
          { losId: l.id, schrittId: st.schrittId },
        ),
      );
    }
  }
  return base;
}

export function calculateSchedule(plan: Schedule, today: IsoDate): Calculation {
  const award = decideAward(plan);
  const findings: ScheduleFinding[] = [...award.befunde];
  const notChecked: NotChecked[] = [...award.nichtGeprueft];
  const result = loseVon(plan).map((l) =>
    calculateLot(plan, l, today, award, findings, notChecked),
  );
  for (const l of result) {
    if (l.verfahrenQuelle === 'vorlaeufig') {
      findings.push(
        finding(
          'verfahren-vorlaeufig',
          'hinweis',
          `Los ${l.gewerkName}: Vergabeart offen; vorläufig mit ${l.verfahrenLabel} gerechnet (längere Fristen).`,
          { verfahren: l.verfahren },
          { losId: l.losId },
        ),
      );
    }
  }

  // Collisions: more than N Submissionen in one ISO week.
  const max = plan.einstellungen.maxSubmissionenProWoche;
  if (max.value === null) {
    notChecked.push({
      pruefung: 'Submissionen je Woche',
      grund: 'Höchstzahl nicht gesetzt; nicht geprüft',
    });
  } else {
    const weeks = new Map<string, string[]>();
    for (const l of result) {
      const sub =
        [...l.schritte].reverse().find((s) => s.art === 'submission') ??
        l.schritte.find((s) => s.art === 'angebotsfrist');
      if (!sub?.spaetestEnde) continue;
      const w = isoWeek(sub.spaetestEnde);
      weeks.set(w, [...(weeks.get(w) ?? []), l.gewerkName]);
    }
    for (const [w, nameList] of [...weeks].sort()) {
      if (nameList.length > max.value) {
        findings.push(
          finding(
            'submissionen-kollision',
            'warnung',
            `${nameList.length} Submissionen in der Woche ${w}, vorgesehen sind höchstens ${max.value}.`,
            {
              woche: w,
              anzahl: nameList.length,
              hoechstens: max.value,
              lose: nameList.join(', '),
            },
          ),
        );
      }
    }
  }
  return { projektName: plan.projektName, heute: today, vergabe: award, lose: result, befunde: findings, nichtGeprueft: notChecked };
}
