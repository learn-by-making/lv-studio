import { error, ok, trackArg, text } from './help.js';
import { TRACK, s } from './schema.js';
import type { Command } from './types.js';

const OZ = s.text('Ordnungszahl der Position, z. B. 01.0010', { minLength: 1 });
const empty = s.objekt({});
const trackOnly = s.objekt({ spur: TRACK });

function read(
  b: Omit<Command, 'klasse' | 'ki' | 'eingaben'> & { eingaben?: Command['eingaben'] },
): Command {
  return { ...b, eingaben: b.eingaben ?? empty, klasse: 'lesen', ki: 'erlaubt' };
}

/** Reading — and moving the view, which changes what the planner sees, never the project. */
export const READ_COMMANDS: Command[] = [
  read({
    id: 'lv_lesen',
    titel: 'LV lesen',
    beschreibung:
      'Liest das geöffnete LV: Titel und Positionen mit OZ, Kurztext, Menge, Einheit und Rechenweg. Fehlende Mengen sind leer.',
    bereich: 'lv',
    eingaben: trackOnly,
    stichwoerter: [
      'lv',
      'leistungsverzeichnis',
      'alle positionen',
      'ueberblick',
      'zeig mir das lv',
    ],
    ausfuehren: (ctx, args) => {
      const lv = ctx.lesen.lv(trackArg(args));
      if (!lv) return error('Kein LV geöffnet.');
      return ok(`${lv.name}: ${lv.positionen.length} Positionen in ${lv.titel.length} Titeln.`, lv);
    },
  }),
  read({
    id: 'position_lesen',
    titel: 'Position lesen',
    beschreibung:
      'Liest eine Position mit Kurz- und Langtext, Menge, Einheit, Preis, Rechenweg, manuellen Werten und Konflikten.',
    bereich: 'lv',
    eingaben: s.objekt({ oz: OZ, spur: TRACK }, ['oz']),
    stichwoerter: ['position', 'was steht in', 'langtext von', 'details zu'],
    ausfuehren: (ctx, args) => {
      const p = ctx.lesen.position(text(args, 'oz'), trackArg(args));
      return p ? ok(`${p.oz} ${p.kurztext}`, p) : error(`Keine Position ${text(args, 'oz')}.`);
    },
  }),
  read({
    id: 'positionen_suchen',
    titel: 'Positionen suchen',
    beschreibung:
      'Sucht Positionen, deren OZ, Kurz- oder Langtext den Suchtext enthält. Liest nur.',
    bereich: 'lv',
    eingaben: s.objekt({ text: s.text('Suchtext', { minLength: 1 }), spur: TRACK }, ['text']),
    stichwoerter: ['welche positionen', 'finde', 'suche nach', 'enthalten', 'wo kommt'],
    ausfuehren: (ctx, args) => {
      const lv = ctx.lesen.lv(trackArg(args));
      if (!lv) return error('Kein LV geöffnet.');
      const q = text(args, 'text').toLowerCase();
      const hits = lv.positionen.filter((p) =>
        `${p.oz} ${p.kurztext} ${p.langtext}`.toLowerCase().includes(q),
      );
      return ok(`${hits.length} Positionen enthalten „${text(args, 'text')}".`, hits);
    },
  }),
  read({
    id: 'mengen_lesen',
    titel: 'Mengen lesen',
    beschreibung:
      'Liest Menge und Einheit jeder Position und nennt die Positionen ohne Menge. Ändert keine Menge.',
    bereich: 'lv',
    eingaben: trackOnly,
    stichwoerter: ['mengen', 'menge', 'wie viel', 'quadratmeter', 'ohne menge', 'mengenliste'],
    ausfuehren: (ctx, args) => {
      const lv = ctx.lesen.lv(trackArg(args));
      if (!lv) return error('Kein LV geöffnet.');
      const data = {
        mengen: lv.positionen.map((p) => ({ oz: p.oz, menge: p.menge, einheit: p.einheit })),
        ohneMenge: lv.ohneMenge,
      };
      return ok(`${lv.positionen.length} Positionen, ${lv.ohneMenge.length} ohne Menge.`, data);
    },
  }),
  read({
    id: 'aufschluesselung_lesen',
    titel: 'Rechenweg lesen',
    beschreibung:
      'Liest die Aufschlüsselung einer Menge: jede Zeile (Raum, Tür oder Einbau) mit Basis, Abzug und Menge, den Rechenweg in Worten und was übersprungen wurde.',
    bereich: 'lv',
    eingaben: s.objekt({ oz: OZ, spur: TRACK }, ['oz']),
    stichwoerter: [
      'rechenweg',
      'aufschluesselung',
      'woher kommt die menge',
      'wie berechnet',
      'welche raeume',
    ],
    ausfuehren: (ctx, args) => {
      const a = ctx.lesen.aufschluesselung(text(args, 'oz'), trackArg(args));
      return a
        ? ok(`${a.oz}: ${a.zeilen.length} Zeilen. ${a.rechenweg}`, a)
        : error(`Keine Position ${text(args, 'oz')}.`);
    },
  }),
  read({
    id: 'stapel_lesen',
    titel: 'Stapel lesen',
    beschreibung:
      'Liest den Projektstapel: Gewerke, Workflows mit Phase und Zustand, der offene Workflow.',
    bereich: 'stapel',
    stichwoerter: ['stapel', 'projektstapel', 'gewerke', 'wie weit', 'stand des projekts'],
    ausfuehren: (ctx) => {
      const st = ctx.lesen.stapel();
      if (!st) return error('Kein Projektstapel geöffnet.');
      return ok(`${st.name}: ${st.gewerke.length} Gewerke, ${st.spuren.length} Workflows.`, st);
    },
  }),
  read({
    id: 'spuren_lesen',
    titel: 'Workflows lesen',
    beschreibung:
      'Listet die Workflows, optional nur eines Gewerks, mit ihrem Zustand (fertig, zu tun, nachziehen …).',
    bereich: 'stapel',
    eingaben: s.objekt({ gewerk: s.text('Gewerk-Id, leer = alle') }),
    stichwoerter: ['spuren', 'spur', 'nachziehen', 'welche spuren'],
    ausfuehren: (ctx, args) => {
      const st = ctx.lesen.stapel();
      if (!st) return error('Kein Projektstapel geöffnet.');
      const g = text(args, 'gewerk');
      const tracks = g ? st.spuren.filter((x) => x.gewerk === g) : st.spuren;
      return ok(`${tracks.length} Workflows.`, tracks);
    },
  }),
  read({
    id: 'aufgaben_lesen',
    titel: 'Aufgaben lesen',
    beschreibung:
      'Liest die Aufgabenliste des Projekts, nach Wirkung sortiert (hält auf, nachziehen, Lese-LV, offen).',
    bereich: 'stapel',
    stichwoerter: ['aufgaben', 'was ist zu tun', 'todo', 'was haelt auf', 'naechste schritte'],
    ausfuehren: (ctx) => {
      const a = ctx.lesen.aufgaben();
      return ok(`${a.length} Aufgaben.`, a);
    },
  }),
  read({
    id: 'punkte_lesen',
    titel: 'Offene Punkte lesen',
    beschreibung:
      'Liest die Offenen Punkte (Fragen, Notizen, Konflikte, Hinweise, Kommentare) mit Antwort und Stand.',
    bereich: 'punkte',
    eingaben: s.objekt({ nurOffen: s.janein('Nur nicht erledigte Punkte') }),
    stichwoerter: ['offene punkte', 'punkte', 'fragen', 'offene fragen', 'punkteliste'],
    ausfuehren: (ctx, args) => {
      const all = ctx.lesen.offenePunkte();
      const items = args.nurOffen === true ? all.filter((p) => !p.erledigt) : all;
      return ok(`${items.length} Punkte.`, items);
    },
  }),
  read({
    id: 'befunde_lesen',
    titel: 'Befunde lesen',
    beschreibung:
      'Liest die Befunde der Prüfungen mit ihren Belegen. Ein Befund heißt „auffällig", nicht „falsch".',
    bereich: 'befunde',
    eingaben: s.objekt({ oz: s.text('Nur Befunde zu dieser OZ'), spur: TRACK }),
    stichwoerter: [
      'befunde',
      'befund',
      'pruefung',
      'auffaellig',
      'mengencheck',
      'was ist auffaellig',
    ],
    ausfuehren: (ctx, args) => {
      const oz = text(args, 'oz');
      const b = ctx.lesen.befunde(trackArg(args)).filter((x) => !oz || x.oz === oz);
      return ok(`${b.length} Befunde.`, b);
    },
  }),
  read({
    id: 'grundlagen_lesen',
    titel: 'Grundlagen lesen',
    beschreibung:
      'Liest die Projektdaten, die eingelesenen Quelldateien und welche Regelwerte leer und darum nicht angewandt sind.',
    bereich: 'grundlagen',
    stichwoerter: [
      'grundlagen',
      'projektdaten',
      'bauherr',
      'quelldateien',
      'welche dateien',
      'bauvorhaben',
    ],
    ausfuehren: (ctx) => {
      const g = ctx.lesen.grundlagen();
      return ok(
        `${g.quellen.length} Quellen, ${g.nichtAngewandt.length} Regeln nicht angewandt.`,
        g,
      );
    },
  }),
  read({
    id: 'regelwerte_lesen',
    titel: 'Regelwerte lesen',
    beschreibung:
      'Liest die Regelwerte mit Wert, Einheit, Herkunft (vorbelegt, atv, eigene, planer, ki) und ob sie bestätigt sind. Leer heißt: nicht angewandt.',
    bereich: 'regeln',
    eingaben: trackOnly,
    stichwoerter: [
      'regelwerte',
      'regeln',
      'abzugsregel',
      'schwellenwert',
      'bestaetigt',
      'uebermessen',
    ],
    ausfuehren: (ctx, args) => {
      const r = ctx.lesen.regelwerte(trackArg(args));
      return ok(`${r.length} Regelwerte, ${r.filter((x) => !x.bestaetigt).length} unbestätigt.`, r);
    },
  }),
  read({
    id: 'protokoll_lesen',
    titel: 'Protokoll lesen',
    beschreibung: 'Liest die letzten Einträge des Protokolls, neueste zuerst.',
    bereich: 'grundlagen',
    eingaben: s.objekt({
      anzahl: s.ganz('Wie viele Einträge (Standard 20)', { minimum: 1, maximum: 200 }),
    }),
    stichwoerter: ['protokoll', 'log', 'was wurde geaendert', 'verlauf', 'wer hat'],
    ausfuehren: (ctx, args) => {
      const n = typeof args.anzahl === 'number' ? args.anzahl : 20;
      const p = ctx.lesen.protokoll(n);
      return ok(`${p.length} Einträge.`, p);
    },
  }),
  read({
    id: 'konflikte_lesen',
    titel: 'Konflikte lesen',
    beschreibung:
      'Liest die offenen Konflikte zwischen neuem Quellwert und manuellem Wert. Entscheiden darf nur der Planer.',
    bereich: 'lv',
    eingaben: trackOnly,
    stichwoerter: ['konflikte', 'konflikt', 'widerspruch', 'quellwert'],
    ausfuehren: (ctx, args) => {
      const k = ctx.lesen.konflikte(trackArg(args));
      return ok(`${k.length} offene Konflikte.`, k);
    },
  }),
  read({
    id: 'import_spalten_lesen',
    titel: 'Importspalten lesen',
    beschreibung:
      'Liest die Spaltenüberschriften der gerade eingelesenen Datei, die heutige Zuordnung und die möglichen Zielfelder.',
    bereich: 'grundlagen',
    stichwoerter: ['spalten', 'ueberschriften', 'import', 'kopfzeile', 'welche spalten hat'],
    ausfuehren: (ctx) => {
      const i = ctx.lesen.importSpalten();
      return i
        ? ok(`${i.datei}: ${i.spalten.length} Spalten.`, i)
        : error('Keine Datei im Import.');
    },
  }),
  read({
    id: 'eingang_lesen',
    titel: 'Eingang lesen',
    beschreibung:
      'Liest Kommentare und Mails, die noch einem Workflow oder einem Punkt zuzuordnen sind.',
    bereich: 'punkte',
    stichwoerter: ['mails', 'mail', 'kommentare', 'eingang', 'postfach', 'pdf kommentare'],
    ausfuehren: (ctx) => {
      const e = ctx.lesen.eingang();
      return ok(`${e.length} Einträge im Eingang.`, e);
    },
  }),
  read({
    id: 'vorschlaege_lesen',
    titel: 'Vorschläge lesen',
    beschreibung: 'Liest die Vorschläge in der Prüfliste mit Stand (offen, angenommen, abgelehnt).',
    bereich: 'vorschlag',
    eingaben: s.objekt({
      status: s.wahl('Nur dieser Stand', ['offen', 'angenommen', 'abgelehnt']),
    }),
    stichwoerter: ['vorschlaege', 'pruefliste', 'offene vorschlaege', 'was hast du vorgeschlagen'],
    ausfuehren: (ctx, args) => {
      const st = text(args, 'status');
      const v = ctx.vorschlaege.liste().filter((x) => !st || x.status === st);
      return ok(`${v.length} Vorschläge.`, v);
    },
  }),
];
