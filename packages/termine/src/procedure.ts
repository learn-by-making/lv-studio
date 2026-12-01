import type { DurationUnit } from './calendar.js';
import { type RuleValue, rule, QUOTES } from './rule.js';

export type ScheduleRange = 'eu' | 'national' | 'privat';

export type ProcedureKind =
  // VOB/A Abschnitt 2 (EU)
  | 'offenes-verfahren'
  | 'nicht-offenes-verfahren'
  | 'verhandlungsverfahren-mit-tw'
  | 'verhandlungsverfahren-ohne-tw'
  | 'wettbewerblicher-dialog'
  | 'innovationspartnerschaft'
  // VOB/A Abschnitt 1 (national)
  | 'oeffentliche-ausschreibung'
  | 'beschraenkte-ausschreibung-mit-tw'
  | 'beschraenkte-ausschreibung-ohne-tw'
  | 'freihaendige-vergabe'
  | 'direktauftrag'
  // private client: free choice, no procurement law
  | 'preisanfrage'
  | 'verhandlung';

export interface ProcedureInfo {
  art: ProcedureKind;
  label: string;
  bereich: ScheduleRange;
  /** Where the procedure type is named (a reference, no wording). */
  fundstelle?: string;
  /** Freely choosable without further conditions (§ 3a EU Abs. 1 / § 3a Abs. 1). */
  freiWaehlbar: boolean;
}

export const PROCEDURE: Record<ProcedureKind, ProcedureInfo> = {
  'offenes-verfahren': {
    art: 'offenes-verfahren',
    label: 'Offenes Verfahren',
    bereich: 'eu',
    fundstelle: '§ 3 EU Nr. 1 VOB/A 2026',
    freiWaehlbar: true,
  },
  'nicht-offenes-verfahren': {
    art: 'nicht-offenes-verfahren',
    label: 'Nicht offenes Verfahren',
    bereich: 'eu',
    fundstelle: '§ 3 EU Nr. 2 VOB/A 2026',
    freiWaehlbar: true,
  },
  'verhandlungsverfahren-mit-tw': {
    art: 'verhandlungsverfahren-mit-tw',
    label: 'Verhandlungsverfahren mit Teilnahmewettbewerb',
    bereich: 'eu',
    fundstelle: '§ 3 EU Nr. 3, § 3a EU Abs. 2 VOB/A 2026',
    freiWaehlbar: false,
  },
  'verhandlungsverfahren-ohne-tw': {
    art: 'verhandlungsverfahren-ohne-tw',
    label: 'Verhandlungsverfahren ohne Teilnahmewettbewerb',
    bereich: 'eu',
    fundstelle: '§ 3 EU Nr. 3, § 3a EU Abs. 3 VOB/A 2026',
    freiWaehlbar: false,
  },
  'wettbewerblicher-dialog': {
    art: 'wettbewerblicher-dialog',
    label: 'Wettbewerblicher Dialog',
    bereich: 'eu',
    fundstelle: '§ 3 EU Nr. 4 VOB/A 2026',
    freiWaehlbar: false,
  },
  innovationspartnerschaft: {
    art: 'innovationspartnerschaft',
    label: 'Innovationspartnerschaft',
    bereich: 'eu',
    fundstelle: '§ 3 EU Nr. 5 VOB/A 2026',
    freiWaehlbar: false,
  },
  'oeffentliche-ausschreibung': {
    art: 'oeffentliche-ausschreibung',
    label: 'Öffentliche Ausschreibung',
    bereich: 'national',
    fundstelle: '§ 3 Nr. 1 VOB/A 2019',
    freiWaehlbar: true,
  },
  'beschraenkte-ausschreibung-mit-tw': {
    art: 'beschraenkte-ausschreibung-mit-tw',
    label: 'Beschränkte Ausschreibung mit Teilnahmewettbewerb',
    bereich: 'national',
    fundstelle: '§ 3 Nr. 2, § 3a Abs. 1 VOB/A',
    freiWaehlbar: true,
  },
  'beschraenkte-ausschreibung-ohne-tw': {
    art: 'beschraenkte-ausschreibung-ohne-tw',
    label: 'Beschränkte Ausschreibung ohne Teilnahmewettbewerb',
    bereich: 'national',
    fundstelle: '§ 3 Nr. 2, § 3a Abs. 2 VOB/A',
    freiWaehlbar: false,
  },
  'freihaendige-vergabe': {
    art: 'freihaendige-vergabe',
    label: 'Freihändige Vergabe',
    bereich: 'national',
    fundstelle: '§ 3 Nr. 3, § 3a Abs. 3 VOB/A',
    freiWaehlbar: false,
  },
  direktauftrag: {
    art: 'direktauftrag',
    label: 'Direktauftrag',
    bereich: 'national',
    fundstelle: '§ 3a Abs. 4 VOB/A',
    freiWaehlbar: false,
  },
  preisanfrage: {
    art: 'preisanfrage',
    label: 'Preisanfrage',
    bereich: 'privat',
    freiWaehlbar: true,
  },
  verhandlung: { art: 'verhandlung', label: 'Verhandlung', bereich: 'privat', freiWaehlbar: true },
};

/** What a step is, independent of its editable id and label. */
export type StepKind =
  | 'lv-bearbeitung'
  | 'lv-pruefung'
  | 'freigabe'
  | 'versand'
  | 'teilnahmefrist'
  | 'auswahl'
  | 'angebotsfrist'
  | 'submission'
  | 'verhandlung'
  | 'wertung'
  | 'vergabevorschlag'
  | 'beschluss'
  | 'information-134'
  | 'zuschlag'
  | 'vorlauf'
  | 'sonstig';

export type Responsible = 'Planer' | 'AG' | 'Bieter' | 'Vergabestelle';

export interface ScheduleDuration {
  /** `null` = not set; the Terminschiene cannot be computed until it is. */
  wert: number | null;
  einheit: DurationUnit;
  quelle: 'vorbelegt' | 'eigene' | 'planer';
  bestaetigt: boolean;
}

export interface ScheduleStep {
  id: string;
  art: StepKind;
  label: string;
  dauer: ScheduleDuration;
  /** Legal minimum, separate from the planned duration. Unit is always KT. */
  mindestfrist?: RuleValue;
  verantwortlich: Responsible;
}

export interface DateRail {
  id: string;
  verfahren: ProcedureKind;
  name: string;
  schritte: ScheduleStep[];
}

function d(value: number, unit: DurationUnit): ScheduleDuration {
  return { wert: value, einheit: unit, quelle: 'vorbelegt', bestaetigt: false };
}

function s(
  id: string,
  kindValue: StepKind,
  label: string,
  duration: ScheduleDuration,
  responsible: Responsible,
  minimumPeriod?: RuleValue,
): ScheduleStep {
  const x: ScheduleStep = { id, art: kindValue, label, dauer: duration, verantwortlich: responsible };
  if (minimumPeriod) x.mindestfrist = minimumPeriod;
  return x;
}

export interface ExampleOptions {
  /** Electronic submission accepted → the reduced EU minimum applies. Default true. */
  elektronisch?: boolean;
}

/** Legal minimum deadlines (KT). All `vorbelegt`, unconfirmed. */
export function minimumPeriods(opt: ExampleOptions = {}) {
  const el = opt.elektronisch ?? true;
  return {
    euOffenAngebot: rule(
      el ? 'Angebotsfrist offenes Verfahren, elektronisch' : 'Angebotsfrist offenes Verfahren',
      el ? 30 : 35,
      'KT',
      QUOTES.voba_eu_2026(el ? '§ 10a EU Abs. 1 und 4' : '§ 10a EU Abs. 1'),
    ),
    euTeilnahme: rule('Teilnahmefrist', 30, 'KT', QUOTES.voba_eu_2026('§ 10b EU Abs. 1')),
    euNichtOffenAngebot: rule(
      el
        ? 'Angebotsfrist nicht offenes Verfahren, elektronisch'
        : 'Angebotsfrist nicht offenes Verfahren',
      el ? 25 : 30,
      'KT',
      QUOTES.voba_eu_2026(el ? '§ 10b EU Abs. 2 und 4' : '§ 10b EU Abs. 2'),
    ),
    euVvMitTwTeilnahme: rule(
      'Teilnahmefrist',
      30,
      'KT',
      QUOTES.voba_eu_2026('§ 10c EU Abs. 1 i. V. m. § 10b EU Abs. 1'),
    ),
    euVvMitTwAngebot: rule(
      'Angebotsfrist Verhandlungsverfahren mit TW',
      el ? 25 : 30,
      'KT',
      QUOTES.voba_eu_2026(
        el
          ? '§ 10c EU Abs. 1 i. V. m. § 10b EU Abs. 2 und 4'
          : '§ 10c EU Abs. 1 i. V. m. § 10b EU Abs. 2',
      ),
    ),
    euVvOhneTwAngebot: rule(
      'Angebotsfrist Verhandlungsverfahren ohne TW',
      10,
      'KT',
      QUOTES.voba_eu_2026('§ 10c EU Abs. 2'),
    ),
    euDialogTeilnahme: rule('Teilnahmefrist', 30, 'KT', QUOTES.voba_eu_2026('§ 10d EU')),
    wartefrist134: rule('Wartefrist nach Information, elektronisch', 10, 'KT', QUOTES.gwb_134()),
    nationalAngebot: rule('Angebotsfrist', 10, 'KT', QUOTES.voba_1('§ 10 Abs. 1')),
  };
}

/** Bindefrist rules (KT, counted from the end of the Angebotsfrist). */
export function bindingPeriods() {
  return {
    eu: rule(
      'Bindefrist regelmäßig',
      60,
      'KT',
      QUOTES.voba_eu_2026('§ 10a EU Abs. 8, § 10b EU Abs. 8'),
    ),
    national: rule('Bindefrist ohne Begründung höchstens', 30, 'KT', QUOTES.voba_1('§ 10 Abs. 4')),
  };
}

function header(): ScheduleStep[] {
  return [
    s('lv', 'lv-bearbeitung', 'LV-Erstellung', d(20, 'AT'), 'Planer'),
    s('lv-pruefung', 'lv-pruefung', 'LV-Prüfung durch AG', d(10, 'AT'), 'AG'),
    s('freigabe', 'freigabe', 'Freigabe der Vergabeunterlagen', d(3, 'AT'), 'AG'),
  ];
}

function end(eu: boolean): ScheduleStep[] {
  const m = minimumPeriods();
  const r: ScheduleStep[] = [
    s('wertung', 'wertung', 'Prüfung und Wertung', d(15, 'AT'), 'Planer'),
    s('vorschlag', 'vergabevorschlag', 'Vergabevorschlag', d(3, 'AT'), 'Planer'),
    s('beschluss', 'beschluss', 'Gremium/Beschluss', d(10, 'AT'), 'AG'),
  ];
  if (eu) {
    r.push(
      s(
        'info134',
        'information-134',
        'Information und Wartefrist (§ 134 GWB)',
        d(10, 'KT'),
        'Vergabestelle',
        m.wartefrist134,
      ),
    );
  }
  r.push(
    s('zuschlag', 'zuschlag', 'Zuschlag', d(1, 'AT'), 'Vergabestelle'),
    s(
      'vorlauf',
      'vorlauf',
      'Vorlauf bis Ausführungsbeginn (Arbeitsvorbereitung)',
      d(15, 'AT'),
      'Bieter',
    ),
  );
  return r;
}

const submission = () =>
  s('submission', 'submission', 'Submission/Angebotsöffnung', d(0, 'AT'), 'Vergabestelle');

/**
 * Example Terminschiene for a procedure. Durations are `vorbelegt` placeholders;
 * the project copies them and edits them. Legal minimums are separate values.
 */
export function exampleDateRail(
  procedure: ProcedureKind,
  opt: ExampleOptions = {},
): DateRail {
  const m = minimumPeriods(opt);
  const info = PROCEDURE[procedure];
  const steps: ScheduleStep[] = [];
  switch (procedure) {
    case 'offenes-verfahren':
      steps.push(
        ...header(),
        s(
          'versand',
          'versand',
          'Absendung der Auftragsbekanntmachung',
          d(2, 'AT'),
          'Vergabestelle',
        ),
        s(
          'angebotsfrist',
          'angebotsfrist',
          'Angebotsfrist',
          d(35, 'KT'),
          'Bieter',
          m.euOffenAngebot,
        ),
        submission(),
        ...end(true),
      );
      break;
    case 'nicht-offenes-verfahren':
    case 'verhandlungsverfahren-mit-tw':
    case 'wettbewerblicher-dialog':
    case 'innovationspartnerschaft': {
      const vv = procedure === 'verhandlungsverfahren-mit-tw';
      const dialog =
        procedure === 'wettbewerblicher-dialog' || procedure === 'innovationspartnerschaft';
      steps.push(
        ...header(),
        s(
          'versand',
          'versand',
          'Absendung der Auftragsbekanntmachung',
          d(2, 'AT'),
          'Vergabestelle',
        ),
        s(
          'teilnahmefrist',
          'teilnahmefrist',
          'Teilnahmefrist',
          d(30, 'KT'),
          'Bieter',
          dialog ? m.euDialogTeilnahme : vv ? m.euVvMitTwTeilnahme : m.euTeilnahme,
        ),
        s(
          'auswahl',
          'auswahl',
          'Prüfung der Teilnahmeanträge, Aufforderung zur Angebotsabgabe',
          d(10, 'AT'),
          'Vergabestelle',
        ),
      );
      if (dialog) {
        steps.push(
          s(
            'dialog',
            'verhandlung',
            procedure === 'wettbewerblicher-dialog' ? 'Dialogphase' : 'Verhandlungsphase',
            d(40, 'AT'),
            'Vergabestelle',
          ),
        );
      }
      steps.push(
        s(
          'angebotsfrist',
          'angebotsfrist',
          'Angebotsfrist',
          d(30, 'KT'),
          'Bieter',
          dialog ? undefined : vv ? m.euVvMitTwAngebot : m.euNichtOffenAngebot,
        ),
        submission(),
      );
      if (vv)
        steps.push(s('verhandlung', 'verhandlung', 'Verhandlung', d(10, 'AT'), 'Vergabestelle'));
      steps.push(...end(true));
      break;
    }
    case 'verhandlungsverfahren-ohne-tw':
      steps.push(
        ...header(),
        s('versand', 'versand', 'Aufforderung zur Angebotsabgabe', d(2, 'AT'), 'Vergabestelle'),
        s(
          'angebotsfrist',
          'angebotsfrist',
          'Angebotsfrist',
          d(15, 'KT'),
          'Bieter',
          m.euVvOhneTwAngebot,
        ),
        submission(),
        s('verhandlung', 'verhandlung', 'Verhandlung', d(10, 'AT'), 'Vergabestelle'),
        ...end(true),
      );
      break;
    case 'oeffentliche-ausschreibung':
      steps.push(
        ...header(),
        s('versand', 'versand', 'Bekanntmachung/Versand', d(2, 'AT'), 'Vergabestelle'),
        s(
          'angebotsfrist',
          'angebotsfrist',
          'Angebotsfrist',
          d(21, 'KT'),
          'Bieter',
          m.nationalAngebot,
        ),
        submission(),
        ...end(false),
      );
      break;
    case 'beschraenkte-ausschreibung-mit-tw':
      steps.push(
        ...header(),
        s(
          'versand',
          'versand',
          'Bekanntmachung des Teilnahmewettbewerbs',
          d(2, 'AT'),
          'Vergabestelle',
        ),
        // § 10 Abs. 3 VOB/A: „ausreichend", no number → no minimum value.
        s('teilnahmefrist', 'teilnahmefrist', 'Bewerbungsfrist', d(14, 'KT'), 'Bieter'),
        s(
          'auswahl',
          'auswahl',
          'Auswahl der Bewerber, Versand der Unterlagen',
          d(5, 'AT'),
          'Vergabestelle',
        ),
        s(
          'angebotsfrist',
          'angebotsfrist',
          'Angebotsfrist',
          d(18, 'KT'),
          'Bieter',
          m.nationalAngebot,
        ),
        submission(),
        ...end(false),
      );
      break;
    case 'beschraenkte-ausschreibung-ohne-tw':
      steps.push(
        ...header(),
        s('versand', 'versand', 'Versand an ausgewählte Unternehmen', d(2, 'AT'), 'Vergabestelle'),
        s(
          'angebotsfrist',
          'angebotsfrist',
          'Angebotsfrist',
          d(18, 'KT'),
          'Bieter',
          m.nationalAngebot,
        ),
        submission(),
        ...end(false),
      );
      break;
    case 'freihaendige-vergabe':
      steps.push(
        ...header(),
        s('versand', 'versand', 'Angebotsanfrage', d(2, 'AT'), 'Vergabestelle'),
        s(
          'angebotsfrist',
          'angebotsfrist',
          'Angebotsfrist',
          d(14, 'KT'),
          'Bieter',
          m.nationalAngebot,
        ),
        submission(),
        s('verhandlung', 'verhandlung', 'Aufklärung/Verhandlung', d(5, 'AT'), 'Vergabestelle'),
        ...end(false),
      );
      break;
    case 'direktauftrag':
      steps.push(
        s('lv', 'lv-bearbeitung', 'Leistungsbeschreibung', d(5, 'AT'), 'Planer'),
        s('lv-pruefung', 'lv-pruefung', 'Prüfung durch AG', d(3, 'AT'), 'AG'),
        s('versand', 'versand', 'Angebot einholen', d(1, 'AT'), 'Vergabestelle'),
        s('angebotsfrist', 'angebotsfrist', 'Angebotsfrist', d(10, 'KT'), 'Bieter'),
        s('zuschlag', 'zuschlag', 'Beauftragung', d(3, 'AT'), 'AG'),
        s('vorlauf', 'vorlauf', 'Vorlauf bis Ausführungsbeginn', d(10, 'AT'), 'Bieter'),
      );
      break;
    case 'preisanfrage':
    case 'verhandlung':
      steps.push(
        s('lv', 'lv-bearbeitung', 'LV-Erstellung', d(20, 'AT'), 'Planer'),
        s('lv-pruefung', 'lv-pruefung', 'LV-Prüfung durch Bauherrn', d(5, 'AT'), 'AG'),
        s('versand', 'versand', 'Versand der Anfrage', d(1, 'AT'), 'Planer'),
        s(
          'angebotsfrist',
          'angebotsfrist',
          'Angebotsfrist',
          d(procedure === 'preisanfrage' ? 21 : 14, 'KT'),
          'Bieter',
        ),
        submission(),
        s('wertung', 'wertung', 'Auswertung/Preisspiegel', d(5, 'AT'), 'Planer'),
        ...(procedure === 'verhandlung'
          ? [s('verhandlung', 'verhandlung', 'Vergabeverhandlung', d(10, 'AT'), 'AG')]
          : []),
        s('zuschlag', 'zuschlag', 'Auftrag', d(5, 'AT'), 'AG'),
        s('vorlauf', 'vorlauf', 'Vorlauf bis Ausführungsbeginn', d(15, 'AT'), 'Bieter'),
      );
      break;
  }
  return { id: `beispiel-${procedure}`, verfahren: procedure, name: `Beispiel: ${info.label}`, schritte: steps };
}

export function exampleDateRails(opt: ExampleOptions = {}): DateRail[] {
  return (Object.keys(PROCEDURE) as ProcedureKind[]).map((v) => exampleDateRail(v, opt));
}
