import type { Message } from '@lv-studio/wandler';

/**
 * Grundlagenregister (Spur 01): every plan and document the LV rests on,
 * with Stand, Eingang, Prüfvermerk, Fassung, Prüfsumme and which Spur uses it.
 *
 * - The register is a value; every function returns a new one plus a report.
 * - Plannummer and Index are read from the file name **only through
 *   configurable rules**; a name no rule matches leaves both empty — never
 *   guessed. The planner can set them by hand (`herkunft: 'planer'`).
 * - A new Index of the same Plannummer marks the older one „überholt" and
 *   lists the Spuren that used it as to be brought forward (nachziehen) — a
 *   report; nothing is re-run here.
 * - Nothing is ever deleted: an entry stays, „überholt" is a status.
 */

export const PLAN_KINDS = [
  'Grundriss',
  'Schnitt',
  'Ansicht',
  'Detail',
  'Raumbuch',
  'Modell',
  'Kostenberechnung',
  'Bauzeitenplan',
  'Sonstiges',
] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

export interface CheckNote {
  /** „gesichtet von … am …" */
  von: string;
  am: string;
  notiz?: string;
}

export interface PlanUse {
  spur: string;
  lvFassung?: string;
}

export type PlanProvenance =
  | { art: 'dateiname'; regel: string }
  | { art: 'planer' }
  | { art: 'plankopf' };

export interface RegisterEntry {
  id: string;
  /** File name as received. */
  name: string;
  /** `null` = nobody said; „Sonstiges" is a choice, not a default. */
  planart: PlanKind | null;
  /** Stand of the content (ISO date), `null` when unknown. */
  stand: string | null;
  /** When it reached the office (ISO date). */
  eingang: string;
  /** Fassung of the same file name: 1, 2, 3 … in order of arrival. */
  fassung: number;
  pruefsumme: string | null;
  bytes: number | null;
  quelle: string | null;
  massstab: number | null;
  planverfasser: string | null;
  plannummer: string | null;
  index: string | null;
  plannummerHerkunft: PlanProvenance | null;
  pruefvermerk: CheckNote | null;
  verwendetVon: PlanUse[];
  status: 'aktuell' | 'ueberholt';
  ueberholtDurch: string | null;
  /** Path in the Ablage, when the app filed it there. */
  pfad: string | null;
  /**
   * Additions from outside (a mail saying „Brüstungshöhen im 2. OG geändert"),
   * append-only (0040): they stand beside the entry's data and never change it.
   * Optional so registers written before stay valid.
   */
  ergaenzungen?: Supplement[];
}

/** One addition to a register entry: what, from where, when. */
export interface Supplement {
  text: string;
  /** „E-Mail von … am …", a file name … */
  quelle: string;
  /** ISO timestamp. */
  am: string;
}

export interface FoundationsRegister {
  eintraege: RegisterEntry[];
}

export const EMPTY_REGISTER: FoundationsRegister = { eintraege: [] };

export interface PlanNumberRule {
  id: string;
  beschreibung: string;
  /** Regular expression over the whole file name with groups `nummer` and `index`. */
  muster: string;
  quelle: 'vorbelegt' | 'eigene';
}

export const DEFAULT_PLAN_NUMBER_RULES: readonly PlanNumberRule[] = [
  {
    id: 'unterstrich-index',
    beschreibung:
      'Teile mit Unterstrich, laufende Nummer, Index als Kleinbuchstabe: GR_EG_A_101_c.pdf',
    muster: '^(?<nummer>(?:[A-Z0-9]{1,4}_){1,5}\\d{2,4})_(?<index>[a-z]{1,2})\\.[A-Za-z0-9]{2,4}$',
    quelle: 'vorbelegt',
  },
  {
    id: 'bindestrich-index',
    beschreibung: 'Teile mit Bindestrich, Index mit Wort: A-GR-EG-101_Index-c.pdf',
    muster:
      '^(?<nummer>(?:[A-Z0-9]{1,4}-){1,5}\\d{2,4})[_ -]Index[_ -]?(?<index>[A-Za-z0-9]{1,2})\\.[A-Za-z0-9]{2,4}$',
    quelle: 'vorbelegt',
  },
];

export function planNumberFromName(
  name: string,
  rules: readonly PlanNumberRule[] = DEFAULT_PLAN_NUMBER_RULES,
): { plannummer: string; index: string; regel: string } | null {
  for (const r of rules) {
    let re: RegExp;
    try {
      re = new RegExp(r.muster, 'u');
    } catch {
      continue;
    }
    const m = re.exec(name.trim());
    const number = m?.groups?.nummer;
    const index = m?.groups?.index;
    if (number && index) return { plannummer: number, index, regel: r.id };
  }
  return null;
}

/** a < b < … < z < aa; 1 < 2 < 10; letters and digits are not compared with each other. */
export function compareIndex(a: string, b: string): number | null {
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  if (/^\d+$/.test(al) && /^\d+$/.test(bl)) return Number(al) - Number(bl);
  if (/^[a-z]+$/.test(al) && /^[a-z]+$/.test(bl))
    return al.length - bl.length || al.localeCompare(bl);
  return null;
}

export interface NewFile {
  name: string;
  eingang: string;
  stand?: string | null;
  pruefsumme?: string | null;
  bytes?: number | null;
  quelle?: string | null;
  planart?: PlanKind | null;
  massstab?: number | null;
  planverfasser?: string | null;
  /** Set by the planner; wins over the file-name rules. */
  plannummer?: string | null;
  index?: string | null;
  pfad?: string | null;
  verwendetVon?: PlanUse[];
}

export interface PlanCatchUp {
  spur: string;
  eintrag: string;
  neu: string;
  grund: string;
}

export interface RegisterResult {
  register: FoundationsRegister;
  eintrag: RegisterEntry | null;
  nachziehen: PlanCatchUp[];
  bericht: Message[];
}

/** The SHA-256 of a file as hex, through the platform's Web Crypto. */
export async function checksum(bytes: Uint8Array): Promise<string> {
  const h = await globalThis.crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function dateFromName(name: string): string | null {
  const hits = [...name.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)];
  if (hits.length !== 1) return null;
  const [, j, m, t] = hits[0] as RegExpMatchArray;
  if (Number(m) < 1 || Number(m) > 12 || Number(t) < 1 || Number(t) > 31) return null;
  return `${j}-${m}-${t}`;
}

/** Mark older indices of each Plannummer „überholt"; returns what to bring forward. */
function revision(
  entries: RegisterEntry[],
  report: Message[],
): { eintraege: RegisterEntry[]; nachziehen: PlanCatchUp[] } {
  const catchUp: PlanCatchUp[] = [];
  const byNumber = new Map<string, RegisterEntry[]>();
  for (const e of entries) {
    if (!e.plannummer || !e.index) continue;
    byNumber.set(e.plannummer, [...(byNumber.get(e.plannummer) ?? []), e]);
  }
  const isNew = new Map<string, RegisterEntry>();
  for (const [number, list] of byNumber) {
    let highest: RegisterEntry | null = null;
    let incomparable = false;
    for (const e of list) {
      if (!highest) {
        highest = e;
        continue;
      }
      const c = compareIndex(e.index as string, highest.index as string);
      if (c === null) incomparable = true;
      else if (c > 0) highest = e;
    }
    if (incomparable) {
      report.push({
        art: 'unklar',
        text: `Plan ${number}: Indizes ${list.map((e) => e.index).join(', ')} lassen sich nicht ordnen (Buchstaben und Zahlen gemischt); nichts als überholt markiert.`,
      });
      continue;
    }
    for (const e of list) {
      if (!highest || e === highest) continue;
      if (compareIndex(e.index as string, highest.index as string) === 0) continue;
      if (e.status === 'ueberholt' && e.ueberholtDurch === highest.id) continue;
      isNew.set(e.id, { ...e, status: 'ueberholt', ueberholtDurch: highest.id });
      report.push({
        art: 'info',
        text: `${e.name} (Index ${e.index}) ist überholt durch ${highest.name} (Index ${highest.index}).`,
      });
      for (const v of e.verwendetVon) {
        catchUp.push({
          spur: v.spur,
          eintrag: e.id,
          neu: highest.id,
          grund: `${v.spur} verwendet ${number} Index ${e.index}${v.lvFassung ? ` (LV-Fassung ${v.lvFassung})` : ''}; neu ist Index ${highest.index}.`,
        });
      }
    }
  }
  return { eintraege: entries.map((e) => isNew.get(e.id) ?? e), nachziehen: catchUp };
}

/**
 * Register a file. Same checksum as an entry already there → not added,
 * reported (its Verwendung merged). Same name, other checksum → next Fassung.
 */
export function registerPlan(
  register: FoundationsRegister,
  file: NewFile,
  rules: readonly PlanNumberRule[] = DEFAULT_PLAN_NUMBER_RULES,
): RegisterResult {
  const report: Message[] = [];
  if (file.pruefsumme) {
    const same = register.eintraege.find((e) => e.pruefsumme === file.pruefsumme);
    if (same) {
      const used = [...same.verwendetVon];
      for (const v of file.verwendetVon ?? [])
        if (!used.some((x) => x.spur === v.spur && x.lvFassung === v.lvFassung))
          used.push(v);
      report.push({
        art: 'info',
        text: `${file.name} ist inhaltlich gleich mit ${same.name} (Fassung ${same.fassung}); nicht doppelt aufgenommen.`,
      });
      const e = { ...same, verwendetVon: used };
      return {
        register: { eintraege: register.eintraege.map((x) => (x === same ? e : x)) },
        eintrag: e,
        nachziehen: [],
        bericht: report,
      };
    }
  } else {
    report.push({
      art: 'unklar',
      text: `${file.name}: ohne Datei-ID aufgenommen; eine spätere Änderung der Datei fällt nicht auf.`,
    });
  }
  const version =
    register.eintraege.filter((e) => e.name.toLowerCase() === file.name.toLowerCase()).length + 1;
  let planNumber = file.plannummer ?? null;
  let index = file.index ?? null;
  let provenance: PlanProvenance | null = planNumber ? { art: 'planer' } : null;
  if (!planNumber) {
    const from = planNumberFromName(file.name, rules);
    if (from) {
      planNumber = from.plannummer;
      index = index ?? from.index;
      provenance = { art: 'dateiname', regel: from.regel };
    } else {
      report.push({
        art: 'info',
        text: `${file.name}: keine Regel erkennt Plannummer und Index im Namen; Felder bleiben leer.`,
      });
    }
  }
  const state = file.stand ?? dateFromName(file.name);
  const entry: RegisterEntry = {
    id: `G${register.eintraege.length + 1}`,
    name: file.name,
    planart: file.planart ?? null,
    stand: state,
    eingang: file.eingang,
    fassung: version,
    pruefsumme: file.pruefsumme ?? null,
    bytes: file.bytes ?? null,
    quelle: file.quelle ?? null,
    massstab: file.massstab ?? null,
    planverfasser: file.planverfasser ?? null,
    plannummer: planNumber,
    index,
    plannummerHerkunft: provenance,
    pruefvermerk: null,
    verwendetVon: file.verwendetVon ?? [],
    status: 'aktuell',
    ueberholtDurch: null,
    pfad: file.pfad ?? null,
  };
  const { eintraege: entries, nachziehen: catchUp } = revision([...register.eintraege, entry], report);
  const final = entries.find((e) => e.id === entry.id) ?? entry;
  if (final.status === 'ueberholt') {
    report.push({
      art: 'unklar',
      text: `${file.name}: älterer Index nachgereicht; sofort als überholt geführt.`,
    });
  }
  return { register: { eintraege: entries }, eintrag: final, nachziehen: catchUp, bericht: report };
}

function change(
  register: FoundationsRegister,
  id: string,
  f: (e: RegisterEntry) => RegisterEntry,
): { register: FoundationsRegister; bericht: Message[] } {
  if (!register.eintraege.some((e) => e.id === id))
    return {
      register,
      bericht: [{ art: 'verworfen', text: `Eintrag ${id} gibt es im Register nicht.` }],
    };
  return {
    register: { eintraege: register.eintraege.map((e) => (e.id === id ? f(e) : e)) },
    bericht: [],
  };
}

/** „gesichtet von … am …". A second Vermerk replaces the first only by explicit call — and the report says so. */
export function noteCheck(register: FoundationsRegister, id: string, note: CheckNote) {
  const old = register.eintraege.find((e) => e.id === id)?.pruefvermerk;
  const r = change(register, id, (e) => ({ ...e, pruefvermerk: note }));
  if (old)
    r.bericht.push({
      art: 'info',
      text: `Prüfvermerk „gesichtet von ${old.von} am ${old.am}" ersetzt.`,
    });
  return r;
}

export function assignTrack(register: FoundationsRegister, id: string, use: PlanUse) {
  return change(register, id, (e) =>
    e.verwendetVon.some((v) => v.spur === use.spur && v.lvFassung === use.lvFassung)
      ? e
      : { ...e, verwendetVon: [...e.verwendetVon, use] },
  );
}

/** Planner sets Plannummer/Index by hand; supersession is re-evaluated. */
export function setPlanNumber(
  register: FoundationsRegister,
  id: string,
  planNumber: string | null,
  index: string | null,
): { register: FoundationsRegister; nachziehen: PlanCatchUp[]; bericht: Message[] } {
  const r = change(register, id, (e) => ({
    ...e,
    plannummer: planNumber,
    index,
    plannummerHerkunft: planNumber ? { art: 'planer' } : null,
  }));
  if (r.bericht.length > 0) return { ...r, nachziehen: [] };
  const { eintraege: entries, nachziehen: catchUp } = revision(r.register.eintraege, r.bericht);
  return { register: { eintraege: entries }, nachziehen: catchUp, bericht: r.bericht };
}

/** Planart, Maßstab, Planverfasser, Stand — fields the planner fills. */
export function setDetails(
  register: FoundationsRegister,
  id: string,
  details: Partial<
    Pick<RegisterEntry, 'planart' | 'massstab' | 'planverfasser' | 'stand' | 'quelle'>
  >,
) {
  return change(register, id, (e) => ({ ...e, ...details }));
}

/**
 * Append an addition to an entry (0040). Never overwrites the entry's data;
 * the same text from the same source is not added twice (reported); an empty
 * text or source is refused.
 */
export function complete(
  register: FoundationsRegister,
  id: string,
  supplement: Supplement,
): { register: FoundationsRegister; bericht: Message[] } {
  const text = supplement.text.trim();
  const source = supplement.quelle.trim();
  if (text === '' || source === '') {
    return {
      register,
      bericht: [
        { art: 'verworfen', text: 'Eine Ergänzung braucht Text und Quelle; nichts ergänzt.' },
      ],
    };
  }
  const e = register.eintraege.find((x) => x.id === id);
  if (!e) {
    return {
      register,
      bericht: [{ art: 'verworfen', text: `Eintrag ${id} gibt es im Register nicht.` }],
    };
  }
  if ((e.ergaenzungen ?? []).some((x) => x.text === text && x.quelle === source)) {
    return {
      register,
      bericht: [
        { art: 'info', text: `${e.name}: diese Ergänzung aus „${source}" ist schon eingetragen.` },
      ],
    };
  }
  const isNew: RegisterEntry = {
    ...e,
    ergaenzungen: [...(e.ergaenzungen ?? []), { text, quelle: source, am: supplement.am }],
  };
  return {
    register: { eintraege: register.eintraege.map((x) => (x.id === id ? isNew : x)) },
    bericht: [{ art: 'info', text: `${e.name}: ergänzt aus ${source}: „${text}".` }],
  };
}

/** Ablage subfolder (decision 0016) for a Planart. */
export function filingSubkind(planKind: PlanKind | null): string {
  switch (planKind) {
    case 'Grundriss':
    case 'Schnitt':
    case 'Ansicht':
    case 'Detail':
      return 'Plaene';
    case 'Raumbuch':
      return 'Raumlisten';
    case 'Modell':
      return 'Modelle';
    case 'Kostenberechnung':
      return 'Kostenberechnung';
    case 'Bauzeitenplan':
      return 'Bauzeitenplan';
    default:
      return 'Sonstiges';
  }
}
