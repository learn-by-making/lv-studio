import { rejected, trackArg, text, lostNumbers, numbersIn } from './help.js';
import { TRACK, s } from './schema.js';
import type {
  Command,
  ReadContext,
  ItemView,
  ProposalDraft,
  ProposalTargetKind,
} from './types.js';
import { newProposal } from './proposal.js';

const JUSTIFICATION = s.text('Warum — kurz, für den Planer, der prüft', { minLength: 3 });
const OZ = s.text('Ordnungszahl der Position', { minLength: 1 });

/** The rule key of the Kurztext limit (packages/qualitaet). Ships empty: a GAEB question. */
export const SHORT_TEXT_RULE = 'kurztextMaxLaenge';

type CommandDraft = ProposalDraft | { grund: string };

/**
 * A proposal command: `entwurf` checks against the project, `ausfuehren`
 * only files the proposal. Nothing in here can write the LV — the context it
 * gets from the dispatcher has no working `aendern` for an AI path anyway.
 */
function proposal(
  b: Omit<Command, 'klasse' | 'ki' | 'ausfuehren' | 'bereich' | 'entwurf' | 'zielArt'> & {
    zielArt: ProposalTargetKind;
    bereich?: Command['bereich'];
    entwurf: (read: ReadContext, args: Record<string, unknown>) => CommandDraft;
  },
): Command {
  return {
    bereich: 'vorschlag',
    ...b,
    klasse: 'vorschlagen',
    ki: 'nur-vorschlag',
    ausfuehren: (ctx, args, call) => {
      const e = b.entwurf(ctx.lesen, args);
      if ('grund' in e) return rejected(e.grund);
      const v = newProposal(b.id, e, call, ctx.jetzt(), args, ctx.lesen.stand());
      const r = ctx.vorschlaege.ablegen(v);
      if (!r.ok) return rejected(r.grund);
      const hint = v.hinweise ? ` Bitte prüfen: ${v.hinweise.join('; ')}.` : '';
      return {
        ok: true,
        text: `Vorschlag ${v.id} liegt zur Prüfung bereit; geändert ist noch nichts.${hint}`,
        vorschlaege: [v],
      };
    },
  };
}

function positionOr(read: ReadContext, oz: string, track?: string) {
  return read.position(oz, track) ?? { grund: `Keine Position ${oz}${track ? ` in ${track}` : ''}.` };
}

/** The Spur a proposal is about: the one named, else the open one. */
function targetTrack(read: ReadContext, args: Record<string, unknown>): string | null {
  return trackArg(args) ?? read.offeneSpur();
}

function findItem(read: ReadContext, ref: string): ItemView | null {
  return (
    read.offenePunkte().find((p) => p.id === ref || (p.nr !== null && String(p.nr) === ref)) ??
    null
  );
}

/** The Kurztext limit as the project has it: a number, or why there is none. */
export function shortTextLimit(read: ReadContext, track?: string): number | { grund: string } {
  const r = read.regelwerte(track).find((x) => x.schluessel === SHORT_TEXT_RULE);
  if (!r || r.wert === null) {
    return {
      grund:
        'Die Regel „Kurztext höchstens" ist leer: wie lang ein GAEB-Kurztext sein darf, ist eine offene Formatfrage (docs/open-questions-gaeb.md). Ohne gesetzte Länge gibt es nichts zu kürzen.',
    };
  }
  return r.wert;
}

function textProposal(
  field: 'kurztext' | 'langtext',
  read: ReadContext,
  args: Record<string, unknown>,
  limit?: number,
): CommandDraft {
  const oz = text(args, 'oz');
  const p = positionOr(read, oz, trackArg(args));
  if ('grund' in p) return p;
  const isNew = text(args, 'text');
  const old = field === 'kurztext' ? p.kurztext : p.langtext;
  if (isNew === old.trim())
    return {
      grund: `Der vorgeschlagene ${field === 'kurztext' ? 'Kurz' : 'Lang'}text ist der heutige.`,
    };
  if (limit !== undefined && isNew.length > limit) {
    return { grund: `${isNew.length} Zeichen, erlaubt sind ${limit}.` };
  }
  const lost = lostNumbers(old, isNew);
  const hints: string[] = [];
  if (lost.length > 0) {
    hints.push(
      `Zahl${lost.length > 1 ? 'en' : ''} ${lost.join(', ')} nicht mehr im Text`,
    );
  }
  const newNumbers = numbersIn(isNew).filter((z) => !numbersIn(old).includes(z));
  if (newNumbers.length > 0)
    hints.push(`neue Zahl${newNumbers.length > 1 ? 'en' : ''} ${newNumbers.join(', ')}`);
  return {
    ziel: { art: field, ref: p.oz, spur: targetTrack(read, args) },
    wert: isNew,
    bisher: old,
    begruendung: text(args, 'begruendung'),
    ...(hints.length > 0 ? { hinweise: hints } : {}),
  };
}

export const PROPOSAL_COMMANDS: Command[] = [
  proposal({
    id: 'vorschlag_kurztext',
    titel: 'Kurztext vorschlagen',
    beschreibung:
      'Schlägt einen neuen Kurztext für eine Position vor. Ändert nichts: der Planer bestätigt oder lehnt ab. Zahlen und Einheiten bleiben, wie sie sind.',
    zielArt: 'kurztext',
    eingaben: s.objekt(
      {
        oz: OZ,
        text: s.text('Neuer Kurztext', { minLength: 1 }),
        begruendung: JUSTIFICATION,
        spur: TRACK,
      },
      ['oz', 'text', 'begruendung'],
    ),
    stichwoerter: [
      'kurztext vorschlagen',
      'besserer kurztext',
      'kurztext umformulieren',
      'formulier den kurztext',
    ],
    entwurf: (read, args) => {
      const g = shortTextLimit(read, trackArg(args));
      return textProposal('kurztext', read, args, typeof g === 'number' ? g : undefined);
    },
  }),
  proposal({
    id: 'vorschlag_langtext',
    titel: 'Langtext vorschlagen',
    beschreibung:
      'Schlägt einen neuen Langtext für eine Position vor. Ändert nichts; nennt keine Produktnamen, sondern neutrale Kriterien.',
    zielArt: 'langtext',
    eingaben: s.objekt(
      {
        oz: OZ,
        text: s.text('Neuer Langtext', { minLength: 1 }),
        begruendung: JUSTIFICATION,
        spur: TRACK,
      },
      ['oz', 'text', 'begruendung'],
    ),
    stichwoerter: [
      'langtext',
      'langtext vorschlagen',
      'langtext glaetten',
      'beschreibung verbessern',
      'formulier den langtext',
    ],
    entwurf: (read, args) => textProposal('langtext', read, args),
  }),
  proposal({
    id: 'vorschlag_kurztext_kuerzen',
    titel: 'Kurztext auf GAEB-Länge kürzen',
    beschreibung:
      'Schlägt einen gekürzten Kurztext vor, der in die Regel „Kurztext höchstens" passt. Abgelehnt, wenn die Regel leer ist oder eine Zahl verloren geht.',
    zielArt: 'kurztext',
    eingaben: s.objekt(
      {
        oz: OZ,
        text: s.text('Gekürzter Kurztext', { minLength: 1 }),
        begruendung: JUSTIFICATION,
        spur: TRACK,
      },
      ['oz', 'text', 'begruendung'],
    ),
    stichwoerter: [
      'kuerzen',
      'zu lang',
      'gaeb laenge',
      'gaeb-laenge',
      'kurztext kuerzen',
      'passt nicht',
    ],
    entwurf: (read, args) => {
      const g = shortTextLimit(read, trackArg(args));
      if (typeof g !== 'number') return g;
      const e = textProposal('kurztext', read, args, g);
      if ('grund' in e) return e;
      const p = read.position(text(args, 'oz'), trackArg(args));
      const lost = p ? lostNumbers(p.kurztext, text(args, 'text')) : [];
      if (lost.length > 0) {
        return {
          grund: `Beim Kürzen ging ${lost.join(', ')} verloren — eine Zahl darf ein Kürzen nicht ändern.`,
        };
      }
      return e;
    },
  }),
  proposal({
    id: 'vorschlag_spaltenzuordnung',
    titel: 'Spaltenzuordnung vorschlagen',
    beschreibung:
      'Schlägt für den laufenden Import vor, welche Spaltenüberschrift zu welchem Feld gehört (Überschrift → Feldschlüssel, leer = als Zusatzinformation behalten). Unsicher? Leer lassen statt raten.',
    zielArt: 'spaltenzuordnung',
    bereich: 'grundlagen',
    eingaben: s.objekt(
      {
        zuordnung: s.karte('Spaltenüberschrift → Feldschlüssel', s.text('Feldschlüssel oder leer')),
        begruendung: JUSTIFICATION,
      },
      ['zuordnung', 'begruendung'],
    ),
    stichwoerter: [
      'zuordnung',
      'spaltenzuordnung',
      'ordne die spalten',
      'welche spalte gehoert',
      'mapping',
    ],
    entwurf: (read, args) => {
      const imp = read.importSpalten();
      if (!imp) return { grund: 'Keine Datei im Import.' };
      const z = (args.zuordnung ?? {}) as Record<string, string>;
      const unknown = Object.keys(z).filter((k) => !imp.spalten.includes(k));
      if (unknown.length > 0)
        return { grund: `Diese Spalten hat die Datei nicht: ${unknown.join(', ')}.` };
      const fields = new Set(imp.felder.map((f) => f.key));
      const wrong = Object.values(z).filter((f) => f !== '' && !fields.has(f));
      if (wrong.length > 0)
        return { grund: `Unbekannte Felder: ${[...new Set(wrong)].join(', ')}.` };
      const duplicate = Object.values(z).filter((f, i, a) => f !== '' && a.indexOf(f) !== i);
      if (duplicate.length > 0)
        return {
          grund: `Ein Feld ist mehreren Spalten zugeordnet: ${[...new Set(duplicate)].join(', ')}.`,
        };
      return {
        ziel: { art: 'spaltenzuordnung', ref: `${imp.art}:${imp.datei}` },
        wert: z,
        begruendung: text(args, 'begruendung'),
      };
    },
  }),
  proposal({
    id: 'vorschlag_punkt_antwort',
    titel: 'Antwort auf Offenen Punkt vorschlagen',
    beschreibung:
      'Schlägt eine Antwort auf einen Offenen Punkt vor (Id oder Nr.). Eingetragen wird sie erst, wenn der Planer sie annimmt.',
    zielArt: 'punktantwort',
    bereich: 'punkte',
    eingaben: s.objekt(
      {
        punkt: s.text('Id oder Nr. des Punkts', { minLength: 1 }),
        antwort: s.text('Antwort', { minLength: 1 }),
        begruendung: JUSTIFICATION,
      },
      ['punkt', 'antwort', 'begruendung'],
    ),
    stichwoerter: ['antwort auf punkt', 'beantworte', 'antwortvorschlag', 'frage beantworten'],
    entwurf: (read, args) => {
      const p = findItem(read, text(args, 'punkt'));
      if (!p) return { grund: `Kein Offener Punkt ${text(args, 'punkt')}.` };
      if (p.erledigt) return { grund: `Punkt ${p.nr ?? p.id} ist erledigt.` };
      return {
        ziel: { art: 'punktantwort', ref: p.id },
        wert: text(args, 'antwort'),
        begruendung: text(args, 'begruendung'),
      };
    },
  }),
  proposal({
    id: 'vorschlag_einordnung',
    titel: 'Kommentar oder Mail einordnen',
    beschreibung:
      'Schlägt vor, was ein Kommentar oder eine Mail ist: frage, hinweis, konflikt, notiz oder kommentar.',
    zielArt: 'klassifikation',
    bereich: 'punkte',
    eingaben: s.objekt(
      {
        eingang: s.text('Id des Kommentars oder der Mail', { minLength: 1 }),
        art: s.wahl('Art', ['frage', 'hinweis', 'konflikt', 'notiz', 'kommentar']),
        begruendung: JUSTIFICATION,
      },
      ['eingang', 'art', 'begruendung'],
    ),
    stichwoerter: [
      'einordnen',
      'klassifiziere',
      'was ist das fuer eine mail',
      'ist das eine frage',
      'kategorie',
    ],
    entwurf: (read, args) => {
      const e = read.eingang().find((x) => x.id === text(args, 'eingang'));
      if (!e) return { grund: `Kein Eingang ${text(args, 'eingang')}.` };
      return {
        ziel: { art: 'klassifikation', ref: e.id },
        wert: text(args, 'art'),
        begruendung: text(args, 'begruendung'),
      };
    },
  }),
  proposal({
    id: 'vorschlag_zuordnung',
    titel: 'Kommentar oder Mail zuordnen',
    beschreibung:
      'Schlägt vor, zu welchem Workflow und/oder Position ein Kommentar oder eine Mail gehört.',
    zielArt: 'sortierung',
    bereich: 'punkte',
    eingaben: s.objekt(
      {
        eingang: s.text('Id des Kommentars oder der Mail', { minLength: 1 }),
        spur: s.text('Workflow-Id'),
        oz: s.text('Ordnungszahl'),
        begruendung: JUSTIFICATION,
      },
      ['eingang', 'begruendung'],
    ),
    stichwoerter: [
      'zuordnen',
      'sortiere',
      'welche spur gehoert',
      'mails sortieren',
      'kommentare sortieren',
    ],
    entwurf: (read, args) => {
      const e = read.eingang().find((x) => x.id === text(args, 'eingang'));
      if (!e) return { grund: `Kein Eingang ${text(args, 'eingang')}.` };
      const track = text(args, 'spur');
      const oz = text(args, 'oz');
      if (!track && !oz) return { grund: 'Weder Workflow noch OZ genannt.' };
      if (track && !read.stapel()?.spuren.some((x) => x.id === track))
        return { grund: `Kein Workflow ${track}.` };
      if (oz && !read.position(oz)) return { grund: `Keine Position ${oz}.` };
      return {
        ziel: { art: 'sortierung', ref: e.id },
        wert: { ...(track ? { spur: track } : {}), ...(oz ? { oz } : {}) },
        begruendung: text(args, 'begruendung'),
      };
    },
  }),
  proposal({
    id: 'vorschlag_produktkriterien',
    titel: 'Produktkriterien vorschlagen',
    beschreibung:
      'Schlägt neutrale Kriterien für eine Position vor (was gefordert ist, nicht wessen Produkt), z. B. „Nutzschicht ≥ 2,5 mm".',
    zielArt: 'produktkriterien',
    eingaben: s.objekt(
      {
        oz: OZ,
        kriterien: s.liste('Kriterien, je ein Satz', s.text('Kriterium', { minLength: 2 }), 1),
        begruendung: JUSTIFICATION,
        spur: TRACK,
      },
      ['oz', 'kriterien', 'begruendung'],
    ),
    stichwoerter: [
      'produktkriterien',
      'neutrale kriterien',
      'produktneutral',
      'leitfabrikat',
      'statt fabrikat',
    ],
    entwurf: (read, args) => {
      const p = positionOr(read, text(args, 'oz'), trackArg(args));
      if ('grund' in p) return p;
      const k = (args.kriterien as string[]).map((x) => x.trim()).filter(Boolean);
      return {
        ziel: { art: 'produktkriterien', ref: p.oz, spur: targetTrack(read, args) },
        wert: k,
        begruendung: text(args, 'begruendung'),
      };
    },
  }),
  proposal({
    id: 'vorschlag_vokabel',
    titel: 'Vokabel vorschlagen',
    beschreibung:
      'Schlägt eine Vereinheitlichung vor („Kalkzementputz" → „Kalkgipsputz"). Ersetzt wird später deterministisch mit Vorschau; Zahlen sind keine Vokabeln.',
    zielArt: 'vokabel',
    bereich: 'lv',
    eingaben: s.objekt(
      {
        von: s.text('Heutiges Wort', { minLength: 1 }),
        nach: s.text('Einheitliches Wort', { minLength: 1 }),
        begruendung: JUSTIFICATION,
        spur: TRACK,
      },
      ['von', 'nach', 'begruendung'],
    ),
    stichwoerter: ['vokabel', 'vereinheitlichen', 'einheitlich', 'schreibweise', 'ersetze'],
    entwurf: (read, args) => {
      const fromValue = text(args, 'von');
      const after = text(args, 'nach');
      if (fromValue === after) return { grund: 'Von und nach sind gleich.' };
      if (numbersIn(fromValue).length > 0 || numbersIn(after).length > 0) {
        return {
          grund: 'Eine Vokabel enthält keine Zahl: Zahlen werden nie per Ersetzen geändert.',
        };
      }
      const lv = read.lv(trackArg(args));
      const count =
        lv?.positionen.filter((p) => `${p.kurztext} ${p.langtext}`.includes(fromValue)).length ?? 0;
      return {
        ziel: { art: 'vokabel', ref: fromValue, spur: targetTrack(read, args) },
        wert: after,
        begruendung: text(args, 'begruendung'),
        hinweise: [`betrifft ${count} Position${count === 1 ? '' : 'en'}`],
      };
    },
  }),
  proposal({
    id: 'vorschlag_filter',
    titel: 'Filter vorschlagen',
    beschreibung:
      'Übersetzt eine Frage in einen Filter, den der Planer übernehmen kann (Art und/oder Suchtext).',
    zielArt: 'filter',
    bereich: 'ansicht',
    eingaben: s.objekt(
      {
        beschreibung: s.text('Was der Filter zeigt, in Worten', { minLength: 3 }),
        art: s.wahl('LV-Filter', ['all', 'manual', 'new', 'removed', 'conflict']),
        suche: s.text('Suchtext'),
        begruendung: JUSTIFICATION,
      },
      ['beschreibung', 'begruendung'],
    ),
    stichwoerter: ['filter vorschlagen', 'filter fuer', 'gespeicherter filter'],
    entwurf: (_read, args) => {
      const kindValue = text(args, 'art');
      const search = text(args, 'suche');
      if (!kindValue && !search) return { grund: 'Ein Filter braucht eine Art oder einen Suchtext.' };
      return {
        ziel: { art: 'filter', ref: text(args, 'beschreibung') },
        wert: { ...(kindValue ? { art: kindValue } : {}), ...(search ? { suche: search } : {}) },
        begruendung: text(args, 'begruendung'),
      };
    },
  }),
  proposal({
    id: 'vorschlag_spalten',
    titel: 'Spalten vorschlagen',
    beschreibung:
      'Schlägt die sichtbaren Spalten der LV-Tabelle vor, z. B. eine schmale Auswahl für die halbe Bildschirmbreite.',
    zielArt: 'spalten',
    bereich: 'ansicht',
    eingaben: s.objekt(
      {
        spalten: s.liste('Spalten in Reihenfolge', s.text('Spalte', { minLength: 1 }), 1),
        begruendung: JUSTIFICATION,
      },
      ['spalten', 'begruendung'],
    ),
    stichwoerter: [
      'spalten vorschlagen',
      'spaltenauswahl',
      'schmale ansicht',
      'welche spalten zeigen',
    ],
    entwurf: (_read, args) => ({
      ziel: { art: 'spalten', ref: 'lv-tabelle' },
      wert: (args.spalten as string[]).map((x) => x.trim()),
      begruendung: text(args, 'begruendung'),
    }),
  }),
  proposal({
    id: 'vorschlag_befund',
    titel: 'Befund vorschlagen',
    beschreibung:
      'Schlägt einen Befund zu einer Position vor — „auffällig", nie „falsch" — mit den Zahlen, auf denen er beruht. Ohne Belege kein Befund.',
    zielArt: 'befund',
    bereich: 'befunde',
    eingaben: s.objekt(
      {
        oz: OZ,
        text: s.text('Der Befund in einem Satz', { minLength: 5 }),
        belege: s.liste(
          'Belege: Bezeichnung und Zahl',
          s.objekt(
            {
              label: s.text('Bezeichnung', { minLength: 1 }),
              wert: s.text('Wert mit Einheit', { minLength: 1 }),
            },
            ['label', 'wert'],
          ),
          1,
        ),
        begruendung: JUSTIFICATION,
        spur: TRACK,
      },
      ['oz', 'text', 'belege', 'begruendung'],
    ),
    stichwoerter: [
      'befund anlegen',
      'befund vorschlagen',
      'markiere als auffaellig',
      'kommt mir komisch vor',
      'plausibel',
    ],
    entwurf: (read, args) => {
      const p = positionOr(read, text(args, 'oz'), trackArg(args));
      if ('grund' in p) return p;
      const evidence = args.belege as { label: string; wert: string }[];
      if (evidence.length === 0)
        return { grund: 'Ein Befund ohne Belege ist ein Urteil auf Vertrauen.' };
      if (/\bfalsch\b/i.test(text(args, 'text'))) {
        return { grund: 'Ein Befund sagt „auffällig", nicht „falsch".' };
      }
      return {
        ziel: { art: 'befund', ref: p.oz, spur: targetTrack(read, args) },
        wert: { text: text(args, 'text'), belege: evidence },
        begruendung: text(args, 'begruendung'),
      };
    },
  }),
  proposal({
    id: 'vorschlag_regelwert',
    titel: 'Regelwert vorschlagen',
    beschreibung:
      'Schlägt einen Wert für eine Regel vor, gelesen aus einer genannten Unterlage (Fundstelle Pflicht). Ein Wert aus dem Gedächtnis wird abgelehnt. Bestätigen bleibt beim Planer.',
    zielArt: 'regelwert',
    bereich: 'regeln',
    eingaben: s.objekt(
      {
        schluessel: s.text('Schlüssel der Regel', { minLength: 1 }),
        wert: s.zahl('Wert in der Einheit der Regel'),
        fundstelle: s.text('Wo der Wert steht: Dokument und Stelle', { minLength: 5 }),
        begruendung: JUSTIFICATION,
        spur: TRACK,
      },
      ['schluessel', 'wert', 'fundstelle', 'begruendung'],
    ),
    stichwoerter: [
      'regelwert vorschlagen',
      'wert fuer die regel',
      'schwelle vorschlagen',
      'grenzwert',
    ],
    entwurf: (read, args) => {
      const r = read
        .regelwerte(trackArg(args))
        .find((x) => x.schluessel === text(args, 'schluessel'));
      if (!r) return { grund: `Keine Regel ${text(args, 'schluessel')}.` };
      if (r.bestaetigt)
        return {
          grund: `„${r.label}" ist bestätigt; ein Vorschlag würde eine Entscheidung übergehen.`,
        };
      return {
        ziel: { art: 'regelwert', ref: r.schluessel, spur: targetTrack(read, args) },
        wert: args.wert,
        bisher: r.wert === null ? '' : String(r.wert),
        begruendung: `${text(args, 'begruendung')} (Fundstelle: ${text(args, 'fundstelle')})`,
        hinweise: [
          `Einheit: ${r.einheit}`,
          r.wert === null ? 'heute leer, also nicht angewandt' : `heute ${r.wert}`,
        ],
      };
    },
  }),
];
