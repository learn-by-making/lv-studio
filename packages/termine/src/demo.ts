/**
 * Fictional demo: „Grundschule Am Weidengrund". All names, dates and costs are
 * invented. The total exceeds the EU threshold so that 80/20 matters.
 */
import type { ScheduleProcess } from './construction-schedule.js';
import { newSchedule, setSettings, type Schedule } from './plan';
import { setRuleValue } from './rule.js';

/** The demo is computed against this date in tests and in the apps' demo mode. */
export const DEMO_TODAY = '2026-10-21';

const v = (
  id: string,
  trade: string,
  tradeName: string,
  lotNo: string,
  startDate: string,
  end: string,
  costs: number | null,
): ScheduleProcess => ({ id, gewerk: trade, gewerkName: tradeName, losNr: lotNo, beginn: startDate, ende: end, kostenschaetzung: costs });

export function demoProcesses(): ScheduleProcess[] {
  return [
    v('BZ-010', 'rohbau', 'Rohbau', '01', '2027-05-03', '2027-07-30', 1_350_000),
    v('BZ-011', 'rohbau', 'Rohbau', '01', '2027-08-02', '2027-11-26', 1_850_000),
    v('BZ-020', 'dach', 'Dachabdichtung', '02', '2027-10-04', '2027-11-19', 620_000),
    v('BZ-030', 'fenster', 'Fenster und Außentüren', '03', '2027-10-18', '2027-12-17', 850_000),
    v('BZ-040', 'fassade', 'Fassade', '04', '2028-03-06', '2028-06-30', 980_000),
    v('BZ-050', 'hls', 'Heizung, Lüftung, Sanitär', '05', '2027-09-06', '2028-07-28', 1_900_000),
    v('BZ-060', 'elektro', 'Elektro', '06', '2027-09-13', '2028-07-28', 1_100_000),
    v('BZ-070', 'schlosser', 'Schlosserarbeiten', '07', '2027-11-08', '2028-05-26', 290_000),
    v('BZ-080', 'trockenbau', 'Trockenbau', '08', '2028-01-10', '2028-04-28', 540_000),
    v('BZ-090', 'estrich', 'Estrich', '09', '2028-02-07', '2028-03-24', 210_000),
    v('BZ-100', 'aufzug', 'Aufzug', '10', '2028-02-14', '2028-04-21', 120_000),
    v('BZ-110', 'fliesen', 'Fliesenarbeiten', '11', '2028-04-03', '2028-05-26', 180_000),
    v('BZ-120', 'tischler', 'Tischlerarbeiten', '12', '2028-04-17', '2028-07-14', 460_000),
    v('BZ-130', 'maler', 'Malerarbeiten', '13', '2028-05-02', '2028-07-21', 240_000),
    v('BZ-140', 'bodenbelag', 'Bodenbelag', '14', '2028-05-15', '2028-07-14', 320_000),
    v('BZ-150', 'aussenanlagen', 'Außenanlagen', '15', '2028-04-03', '2028-08-11', 680_000),
  ];
}

export function demoSchedule(): Schedule {
  const plan = newSchedule({
    projektName: 'Grundschule Am Weidengrund',
    vorgaenge: demoProcesses(),
    kalender: {
      land: 'BE',
      schliesszeiten: [
        { von: '2026-12-21', bis: '2027-01-01', grund: 'Weihnachtspause (fiktiv)' },
        { von: '2027-12-20', bis: '2027-12-31', grund: 'Weihnachtspause (fiktiv)' },
      ],
    },
  });
  return setSettings(plan, {
    maxSubmissionenProWoche: setRuleValue(plan.einstellungen.maxSubmissionenProWoche, 2),
  });
}
