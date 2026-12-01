import type { FoundationsKind } from './types.js';

/**
 * The sorting rules, as data the office can edit (decision 0036).
 *
 * Every word list and pattern here is a **placeholder of ours**
 * (`quelle: 'vorbelegt'`): plausible for a German office, not taken from
 * anybody's practice. The own settings replace them by a JSON file
 * (`regelsatzLesen`), and a rule can be switched off by its id. Rules are
 * deterministic: the same mail and the same rule set give the same proposals.
 */

export const MAIL_RULE_SET_FORMAT = 'lvstudio-post-regeln/1' as const;

export interface FoundationsRule {
  art: FoundationsKind;
  /** Sub-folder of 01_Grundlagen in the Ablage. */
  unterart: string;
  /** File endings (lower case, without dot). Empty = any ending. */
  endungen: string[];
  /** Words in the file name that make an attachment this kind (any; empty = the ending decides). */
  namensWoerter: string[];
  /** Words in the mail text that name this kind („Raumbuch", „Kostenberechnung"). */
  textWoerter: string[];
}

export interface MailRuleSet {
  format: typeof MAIL_RULE_SET_FORMAT;
  quelle: 'vorbelegt' | 'eigene';
  /** Rule ids switched off. */
  aus: string[];
  /** Phrases that make a sentence a question even without „?". */
  fragenWoerter: string[];
  /** Words that make a sentence about a Grundlage an addition to it. */
  aenderungsWoerter: string[];
  /** Extra keywords per Gewerk name (the name itself always counts). */
  gewerkStichworte: Record<string, string[]>;
  /** Checked in this order; the first that fits wins. */
  grundlagen: FoundationsRule[];
  /**
   * Patterns for plan file names (JavaScript regex source, case-insensitive),
   * applied to the name without ending. Named groups: `plannummer` (required),
   * `index`, `name`.
   */
  planMuster: string[];
  /** Words in a subject or quote that say a mail is about open points. */
  zwischenstandWoerter: string[];
}

/** Ids of the rules, for `aus`, for the report and for every proposal's evidence. */
export const RULES = {
  'punkt-nr': 'Verweis auf eine Punktnummer („zu Punkt 3", „Pkt. 3:")',
  'punkt-liste': 'Nummerierte Liste in einer Antwort auf einen Zwischenstand',
  'punkt-oz': 'Verweis auf eine OZ, die genau ein offener Punkt trägt',
  'punkt-inline': 'Antwort direkt unter einem zitierten Punkt',
  frage: 'Frage („?", „bitte klären", „offen:")',
  'grundlage-text': 'Aussage zu einer vorhandenen Grundlage mit Änderungswort',
  'grundlage-anhang': 'Anhang nach Art und Dateiname als Grundlage erkannt',
  'gewerk-stichwort': 'Stichwort eines Gewerks',
  rundschreiben: 'Rundschreiben (List-Unsubscribe / List-Id / Precedence)',
  rest: 'Keine Regel trifft zu',
} as const;

export type RuleId = keyof typeof RULES;

export const DEFAULT_RULES: MailRuleSet = {
  format: MAIL_RULE_SET_FORMAT,
  quelle: 'vorbelegt',
  aus: [],
  fragenWoerter: [
    'bitte klären',
    'bitte um klärung',
    'zu klären',
    'offen:',
    'frage:',
    'bitte um rückmeldung',
    'unklar ist',
  ],
  aenderungsWoerter: [
    'gilt',
    'gültig',
    'ersetzt',
    'geändert',
    'ändert',
    'aktualisiert',
    'überholt',
    'entfällt',
    'achtung',
    'neuer stand',
    'stand',
    'index',
    'unverändert',
    'korrigiert',
    'fehlerhaft',
  ],
  gewerkStichworte: {
    Rohbau: ['beton', 'mauerwerk', 'stahlbeton'],
    Fassade: ['fassade', 'klinker', 'außenwand'],
    Fenster: ['fenster', 'verglasung', 'laibung'],
    Trockenbau: ['trockenbau', 'gipskarton', 'ständerwand', 'abhangdecke', 'akustikdecke'],
    Estrich: ['estrich'],
    Bodenbelag: ['bodenbelag', 'parkett', 'linoleum', 'teppich', 'kautschuk'],
    Fliesen: ['fliese', 'fliesen'],
    Maler: ['maler', 'anstrich', 'tapete'],
    Tischler: ['tischler', 'einbaumöbel', 'innentür'],
    TGA: ['heizung', 'heizkörper', 'lüftung', 'sanitär', 'elektro', 'leitungen'],
    Bühnentechnik: ['bühne', 'zugstange', 'obermaschinerie'],
  },
  grundlagen: [
    {
      art: 'modell',
      unterart: 'Modelle',
      endungen: ['ifc', 'ifczip', 'ifcxml'],
      namensWoerter: [],
      textWoerter: ['modell', 'ifc'],
    },
    {
      art: 'gaeb',
      unterart: 'Sonstiges',
      endungen: [
        'x81',
        'x82',
        'x83',
        'x84',
        'x86',
        'd81',
        'd83',
        'd84',
        'd86',
        'p81',
        'p83',
        'p84',
        'p86',
      ],
      namensWoerter: [],
      textWoerter: ['gaeb'],
    },
    {
      art: 'raumliste',
      unterart: 'Raumlisten',
      endungen: ['xlsx', 'xls', 'csv', 'pdf'],
      namensWoerter: ['raumbuch', 'raumliste', 'raumprogramm', 'flächenliste'],
      textWoerter: ['raumbuch', 'raumliste', 'raumprogramm'],
    },
    {
      art: 'kostenberechnung',
      unterart: 'Kostenberechnung',
      endungen: ['xlsx', 'xls', 'pdf', 'csv'],
      namensWoerter: ['kostenberechnung', 'kostenschätzung', 'kostenanschlag'],
      textWoerter: ['kostenberechnung', 'kostenschätzung'],
    },
    {
      art: 'bauzeitenplan',
      unterart: 'Bauzeitenplan',
      endungen: ['xlsx', 'xls', 'pdf', 'mpp', 'xml'],
      namensWoerter: ['bauzeitenplan', 'terminplan', 'rahmenterminplan'],
      textWoerter: ['bauzeitenplan', 'terminplan'],
    },
    {
      art: 'plan',
      unterart: 'Plaene',
      endungen: ['pdf', 'dwg', 'dxf', 'plt'],
      namensWoerter: ['grundriss', 'schnitt', 'ansicht', 'detail', 'lageplan', 'plan'],
      textWoerter: ['plan', 'grundriss', 'schnitt', 'ansicht'],
    },
  ],
  planMuster: [
    // KH-A-202_Grundriss-2OG_Index-d
    '^(?<plannummer>[A-Z]{1,4}[-_][A-Z]{1,3}[-_]\\d{2,4})[-_ ](?<name>.+?)[-_ ](?:Index|Idx|I)[-_ ]?(?<index>[A-Z0-9]{1,2})$',
    // KH-A-202_d or KH-A-202-Index-d
    '^(?<plannummer>[A-Z]{1,4}[-_][A-Z]{1,3}[-_]\\d{2,4})[-_ ](?:Index[-_ ]?)?(?<index>[A-Z])$',
  ],
  zwischenstandWoerter: ['zwischenstand', 'offene punkte'],
};

export type MailRuleSetResult =
  | { ok: true; regeln: MailRuleSet; hinweise: string[] }
  | { ok: false; fehler: string };

const isList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string');

/**
 * Read an own rule set (JSON). Missing lists keep the placeholder; a
 * pattern that is no valid regex or has no `plannummer` group is refused with
 * its position — a pattern that silently matches nothing is worse.
 */
export function readRuleSet(json: string): MailRuleSetResult {
  let d: unknown;
  try {
    d = JSON.parse(json.replace(/^﻿/, ''));
  } catch {
    return { ok: false, fehler: 'Regelsatz ist kein gültiges JSON.' };
  }
  if (typeof d !== 'object' || d === null)
    return { ok: false, fehler: 'Regelsatz enthält kein Objekt.' };
  const r = d as Partial<Record<keyof MailRuleSet, unknown>>;
  if (r.format !== MAIL_RULE_SET_FORMAT) {
    return {
      ok: false,
      fehler: `Unbekanntes Format „${String(r.format)}", erwartet ${MAIL_RULE_SET_FORMAT}.`,
    };
  }
  const hints: string[] = [];
  const list = (
    name: 'aus' | 'fragenWoerter' | 'aenderungsWoerter' | 'planMuster' | 'zwischenstandWoerter',
  ): string[] => {
    const v = r[name];
    if (v === undefined) {
      hints.push(`${name} fehlt, Vorbelegung verwendet.`);
      return [...DEFAULT_RULES[name]];
    }
    if (!isList(v)) throw new Error(`${name} muss eine Liste von Texten sein.`);
    return v;
  };
  try {
    const planPattern = list('planMuster');
    for (const [i, p] of planPattern.entries()) {
      let re: RegExp;
      try {
        re = new RegExp(p, 'i');
      } catch {
        return { ok: false, fehler: `planMuster ${i + 1} ist kein gültiger regulärer Ausdruck.` };
      }
      if (!re.source.includes('?<plannummer>')) {
        return { ok: false, fehler: `planMuster ${i + 1} hat keine Gruppe „plannummer".` };
      }
    }
    let tradeKeywords = DEFAULT_RULES.gewerkStichworte;
    if (r.gewerkStichworte !== undefined) {
      const g = r.gewerkStichworte;
      if (typeof g !== 'object' || g === null || !Object.values(g).every(isList)) {
        return { ok: false, fehler: 'gewerkStichworte muss Gewerk → Liste von Texten sein.' };
      }
      tradeKeywords = g as Record<string, string[]>;
    }
    let foundations = DEFAULT_RULES.grundlagen;
    if (r.grundlagen !== undefined) {
      if (!Array.isArray(r.grundlagen))
        return { ok: false, fehler: 'grundlagen muss eine Liste sein.' };
      for (const [i, g] of r.grundlagen.entries()) {
        const x = g as Partial<FoundationsRule>;
        if (
          typeof x.art !== 'string' ||
          typeof x.unterart !== 'string' ||
          !isList(x.endungen) ||
          !isList(x.namensWoerter) ||
          !isList(x.textWoerter)
        ) {
          return {
            ok: false,
            fehler: `grundlagen ${i + 1}: art, unterart, endungen, namensWoerter, textWoerter erwartet.`,
          };
        }
      }
      foundations = r.grundlagen as FoundationsRule[];
    }
    return {
      ok: true,
      hinweise: hints,
      regeln: {
        format: MAIL_RULE_SET_FORMAT,
        quelle: 'eigene',
        aus: list('aus'),
        fragenWoerter: list('fragenWoerter'),
        aenderungsWoerter: list('aenderungsWoerter'),
        gewerkStichworte: tradeKeywords,
        grundlagen: foundations,
        planMuster: planPattern,
        zwischenstandWoerter: list('zwischenstandWoerter'),
      },
    };
  } catch (e) {
    return { ok: false, fehler: e instanceof Error ? e.message : String(e) };
  }
}

export function ruleOn(rules: MailRuleSet, id: RuleId): boolean {
  return !rules.aus.includes(id);
}
