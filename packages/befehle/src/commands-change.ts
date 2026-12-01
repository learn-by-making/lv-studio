import { from, error, ok, trackArg, text } from './help.js';
import { TRACK, s } from './schema.js';
import type { CheckMarkCommandField, Command, CommandContext, Feedback, CommandProposal } from './types.js';
import { aiProvenanceOf, adoptionReason, proposalOf } from './proposal.js';

const REASON = s.text('Begründung für das Protokoll', { minLength: 3 });
const OZ = s.text('Ordnungszahl', { minLength: 1 });

function change(b: Omit<Command, 'klasse' | 'ki'>): Command {
  return { ...b, klasse: 'aendern', ki: 'verboten' };
}

/**
 * Apply an accepted proposal through the same human paths a person would
 * take: a text becomes a manual value with reason and timestamp, a rule value
 * gets `source: 'ki'` with its provenance, an answer goes onto the point. For
 * kinds without a path into the project yet, acceptance is recorded and the
 * result says so — it does not pretend.
 */
export function applyProposal(ctx: CommandContext, v: CommandProposal): Feedback {
  const reason = adoptionReason(v);
  const track = v.ziel.spur ?? undefined;
  switch (v.ziel.art) {
    case 'kurztext':
    case 'langtext':
      return ctx.aendern.textSetzen(v.ziel.ref, v.ziel.art, String(v.wert), reason, track);
    case 'regelwert':
      return ctx.aendern.regelwertSetzen(
        v.ziel.ref,
        typeof v.wert === 'number' ? v.wert : null,
        aiProvenanceOf(v),
        track,
      );
    case 'spaltenzuordnung':
      return ctx.aendern.spaltenzuordnungSetzen(v.wert as Record<string, string>, reason);
    case 'punktantwort':
      return ctx.aendern.punktBeantworten(v.ziel.ref, String(v.wert));
    default:
      return {
        ok: true,
        text: `Als angenommen vermerkt. Für „${v.ziel.art}" gibt es noch keinen Weg ins Projekt — bitte von Hand übernehmen.`,
      };
  }
}

export const CHANGE_COMMANDS: Command[] = [
  change({
    id: 'vorschlag_annehmen',
    titel: 'Vorschlag annehmen',
    beschreibung:
      'Nimmt einen Vorschlag an und übernimmt ihn: als manuellen Wert mit Begründung, als Regelwert mit Herkunft „ki" oder als Antwort. Nur der Planer.',
    bereich: 'vorschlag',
    eingaben: s.objekt({ id: s.text('Vorschlags-Id', { minLength: 1 }) }, ['id']),
    stichwoerter: ['annehmen', 'uebernimm den vorschlag', 'akzeptieren', 'vorschlag bestaetigen'],
    ausfuehren: (ctx, args) => {
      const v = ctx.vorschlaege.liste().find((x) => x.id === text(args, 'id'));
      if (!v) return error(`Kein Vorschlag ${text(args, 'id')}.`);
      if (v.status !== 'offen') return error(`Vorschlag ${v.id} ist schon ${v.status}.`);
      const r = applyProposal(ctx, v);
      if (!r.ok) return error(`Nicht übernommen: ${r.grund}`);
      const e = ctx.aendern.vorschlagEntscheiden(v.id, 'angenommen');
      if (!e.ok) return error(e.grund);
      return ok(`Vorschlag von ${proposalOf(v)} angenommen. ${r.text}`);
    },
  }),
  change({
    id: 'vorschlag_ablehnen',
    titel: 'Vorschlag ablehnen',
    beschreibung: 'Lehnt einen Vorschlag ab; er bleibt mit Grund in der Liste und im Protokoll.',
    bereich: 'vorschlag',
    eingaben: s.objekt({ id: s.text('Vorschlags-Id', { minLength: 1 }), grund: s.text('Grund') }, [
      'id',
    ]),
    stichwoerter: ['ablehnen', 'verwerfen', 'vorschlag ablehnen'],
    ausfuehren: (ctx, args) => {
      const v = ctx.vorschlaege.liste().find((x) => x.id === text(args, 'id'));
      if (!v) return error(`Kein Vorschlag ${text(args, 'id')}.`);
      if (v.status !== 'offen') return error(`Vorschlag ${v.id} ist schon ${v.status}.`);
      return from(
        ctx.aendern.vorschlagEntscheiden(v.id, 'abgelehnt', text(args, 'grund') || undefined),
      );
    },
  }),
  change({
    id: 'text_setzen',
    titel: 'Text von Hand setzen',
    beschreibung: 'Setzt Kurz- oder Langtext einer Position als manuellen Wert mit Begründung.',
    bereich: 'lv',
    eingaben: s.objekt(
      {
        oz: OZ,
        feld: s.wahl('Feld', ['kurztext', 'langtext']),
        text: s.text('Text', { minLength: 1 }),
        grund: REASON,
        spur: TRACK,
      },
      ['oz', 'feld', 'text', 'grund'],
    ),
    stichwoerter: [
      'setze den kurztext',
      'aendere den text',
      'text aendern',
      'schreib in den kurztext',
    ],
    ausfuehren: (ctx, args) =>
      from(
        ctx.aendern.textSetzen(
          text(args, 'oz'),
          text(args, 'feld') as 'kurztext' | 'langtext',
          text(args, 'text'),
          text(args, 'grund'),
          trackArg(args),
        ),
      ),
  }),
  change({
    id: 'menge_setzen',
    titel: 'Menge von Hand setzen',
    beschreibung:
      'Setzt die Menge einer Position als manuellen Wert, mit Original, Begründung und Zeitpunkt. Nur der Planer — eine KI schreibt keine Menge.',
    bereich: 'lv',
    eingaben: s.objekt(
      { oz: OZ, menge: s.zahl('Menge', { minimum: 0 }), grund: REASON, spur: TRACK },
      ['oz', 'menge', 'grund'],
    ),
    stichwoerter: [
      'setze die menge',
      'menge aendern',
      'menge auf',
      'trag als menge ein',
      'korrigiere die menge',
    ],
    ausfuehren: (ctx, args) =>
      from(
        ctx.aendern.mengeSetzen(
          text(args, 'oz'),
          args.menge as number,
          text(args, 'grund'),
          trackArg(args),
        ),
      ),
  }),
  change({
    id: 'regelwert_setzen',
    titel: 'Regelwert setzen',
    beschreibung: 'Setzt einen Regelwert (unbestätigt); leer heißt: Regel nicht angewandt.',
    bereich: 'regeln',
    eingaben: s.objekt(
      {
        schluessel: s.text('Schlüssel', { minLength: 1 }),
        wert: s.zahl('Wert; weglassen = leer'),
        spur: TRACK,
      },
      ['schluessel'],
    ),
    stichwoerter: ['setze den regelwert', 'regel auf', 'schwelle auf', 'grenzwert setzen'],
    ausfuehren: (ctx, args) =>
      from(
        ctx.aendern.regelwertSetzen(
          text(args, 'schluessel'),
          typeof args.wert === 'number' ? args.wert : null,
          undefined,
          trackArg(args),
        ),
      ),
  }),
  change({
    id: 'regel_bestaetigen',
    titel: 'Regelwert bestätigen',
    beschreibung:
      'Bestätigt einen Regelwert: der Planer steht dahinter. Ein leerer Wert lässt sich nicht bestätigen.',
    bereich: 'regeln',
    eingaben: s.objekt({ schluessel: s.text('Schlüssel', { minLength: 1 }) }, ['schluessel']),
    stichwoerter: ['bestaetige', 'regel bestaetigen', 'bestaetigen', 'freigeben', 'genehmigen'],
    ausfuehren: (ctx, args) => from(ctx.aendern.regelBestaetigen(text(args, 'schluessel'))),
  }),
  change({
    id: 'spaltenzuordnung_setzen',
    titel: 'Spaltenzuordnung setzen',
    beschreibung: 'Übernimmt eine Spaltenzuordnung für den laufenden Import.',
    bereich: 'grundlagen',
    eingaben: s.objekt({ zuordnung: s.karte('Überschrift → Feld', s.text('Feld')), grund: REASON }, [
      'zuordnung',
      'grund',
    ]),
    stichwoerter: ['zuordnung uebernehmen', 'zuordnung setzen'],
    ausfuehren: (ctx, args) =>
      from(
        ctx.aendern.spaltenzuordnungSetzen(
          args.zuordnung as Record<string, string>,
          text(args, 'grund'),
        ),
      ),
  }),
  change({
    id: 'punkt_beantworten',
    titel: 'Offenen Punkt beantworten',
    beschreibung: 'Trägt eine Antwort an einem Offenen Punkt ein.',
    bereich: 'punkte',
    eingaben: s.objekt(
      { punkt: s.text('Id oder Nr.', { minLength: 1 }), antwort: s.text('Antwort') },
      ['punkt', 'antwort'],
    ),
    stichwoerter: ['trag die antwort ein', 'antwort eintragen'],
    ausfuehren: (ctx, args) =>
      from(ctx.aendern.punktBeantworten(text(args, 'punkt'), text(args, 'antwort'))),
  }),
  change({
    id: 'punkt_erledigen',
    titel: 'Offenen Punkt erledigen',
    beschreibung: 'Hakt einen Offenen Punkt ab (oder öffnet ihn wieder).',
    bereich: 'punkte',
    eingaben: s.objekt({ punkt: s.text('Id oder Nr.', { minLength: 1 }) }, ['punkt']),
    stichwoerter: ['erledigt', 'hake ab', 'abhaken', 'punkt schliessen'],
    ausfuehren: (ctx, args) => from(ctx.aendern.punktErledigt(text(args, 'punkt'))),
  }),
  change({
    id: 'konflikt_entscheiden',
    titel: 'Konflikt entscheiden',
    beschreibung:
      'Entscheidet einen Konflikt: neuen Quellwert übernehmen oder manuellen Wert behalten.',
    bereich: 'lv',
    eingaben: s.objekt(
      {
        oz: OZ,
        feld: s.wahl('Feld', ['shortText', 'longText', 'quantity']),
        wahl: s.wahl('Wahl', ['quelle', 'manuell']),
        spur: TRACK,
      },
      ['oz', 'feld', 'wahl'],
    ),
    stichwoerter: ['konflikt entscheiden', 'quellwert uebernehmen', 'manuellen wert behalten'],
    ausfuehren: (ctx, args) =>
      from(
        ctx.aendern.konfliktEntscheiden(
          text(args, 'oz'),
          text(args, 'feld'),
          text(args, 'wahl') as 'quelle' | 'manuell',
          trackArg(args),
        ),
      ),
  }),
  change({
    id: 'positionen_loeschen',
    titel: 'Positionen löschen',
    beschreibung:
      'Markiert Positionen als gelöscht (rückgängig machbar, im Protokoll). Nur der Planer.',
    bereich: 'lv',
    eingaben: s.objekt(
      {
        oz: s.liste('Ordnungszahlen', s.text('OZ', { minLength: 1 }), 1),
        grund: REASON,
        spur: TRACK,
      },
      ['oz', 'grund'],
    ),
    stichwoerter: [
      'loesche',
      'entferne die position',
      'position loeschen',
      'zusammenfuehren',
      'raus damit',
    ],
    ausfuehren: (ctx, args) =>
      from(
        ctx.aendern.positionenLoeschen(
          (args.oz as string[]).map((x) => x.trim()),
          text(args, 'grund'),
          trackArg(args),
        ),
      ),
  }),
  change({
    id: 'pruefmarke_setzen',
    titel: 'Prüfmarke setzen',
    beschreibung:
      'Setzt eine Prüfmarke „!“ an die Position oder an einen ihrer Werte (Menge, EP, Kurztext, Langtext, Einheit), mit Notiz nach Wunsch — eine Erinnerung, die Position später zu prüfen. Ohne OZ: die Position unter dem Cursor. Ändert keinen Wert. Nur der Planer.',
    bereich: 'lv',
    eingaben: s.objekt(
      {
        oz: s.text('Ordnungszahl; leer = Position unter dem Cursor'),
        feld: s.wahl('Wert; weglassen = ganze Position', ['menge', 'ep', 'kurztext', 'langtext', 'einheit']),
        notiz: s.text('Notiz (Hinweis, offener Punkt, Zettel)'),
        spur: TRACK,
      },
      [],
    ),
    stichwoerter: ['pruefmarke', 'pruefmarke setzen', 'spaeter pruefen', 'markiere zum pruefen', 'ausrufezeichen'],
    ausfuehren: (ctx, args) =>
      from(
        ctx.aendern.pruefmarkeSetzen(
          text(args, 'oz'),
          (text(args, 'feld') || undefined) as CheckMarkCommandField | undefined,
          text(args, 'notiz'),
          trackArg(args),
        ),
      ),
  }),
  change({
    id: 'pruefmarke_erledigen',
    titel: 'Prüfmarke erledigt',
    beschreibung:
      'Setzt Prüfmarken einer Position auf „erledigt“ (mit Zeitpunkt; sie bleiben lesbar): die mit der Id, sonst alle offenen. Ohne OZ: die Position unter dem Cursor. Nur der Planer.',
    bereich: 'lv',
    eingaben: s.objekt(
      {
        oz: s.text('Ordnungszahl; leer = Position unter dem Cursor'),
        id: s.text('Id der Prüfmarke; weglassen = alle offenen'),
        spur: TRACK,
      },
      [],
    ),
    stichwoerter: ['pruefmarke erledigt', 'pruefmarke abhaken', 'geprueft'],
    ausfuehren: (ctx, args) =>
      from(ctx.aendern.pruefmarkeErledigen(text(args, 'oz'), text(args, 'id') || undefined, trackArg(args))),
  }),
  change({
    id: 'entfallene_entfernen',
    titel: 'Alle entfallenen Positionen entfernen',
    beschreibung:
      'Entfernt alle entfallenen Positionen (Quellzeile weg, wegen eines Werts von Hand oder einer Prüfmarke behalten) aus dem offenen LV, mit ihren Werten von Hand und Prüfmarken. Ein Schritt zum Rückgängigmachen; das Protokoll nennt jede Position. Mit nur_zaehlen: sagt nur, wie viele es sind. Nur der Planer.',
    bereich: 'lv',
    eingaben: s.objekt(
      {
        nur_zaehlen: s.janein('nur zählen, nichts entfernen'),
        spur: TRACK,
      },
      [],
    ),
    stichwoerter: ['entfallene entfernen', 'entfallene positionen', 'tabula rasa', 'aufraeumen'],
    ausfuehren: (ctx, args) => from(ctx.aendern.entfalleneEntfernen(args.nur_zaehlen === true, trackArg(args))),
  }),
  change({
    id: 'exportieren',
    titel: 'Exportieren',
    beschreibung: 'Exportiert das LV als GAEB X83/X81/X82, CSV oder PDF. Nur der Planer.',
    bereich: 'export',
    eingaben: s.objekt({ format: s.wahl('Format', ['x83', 'x81', 'x82', 'csv', 'pdf']) }, ['format']),
    stichwoerter: [
      'exportiere',
      'export',
      'x83',
      'gaeb datei',
      'pdf erzeugen',
      'als csv',
      'verschicken',
    ],
    ausfuehren: async (ctx, args) => from(await ctx.aendern.exportieren(text(args, 'format'))),
  }),
  change({
    id: 'workflow_ausfuehren',
    titel: 'Workflow ausführen',
    beschreibung:
      'Führt den offenen Workflow aus und erzeugt das LV neu; manuelle Werte bleiben.',
    bereich: 'workflow',
    stichwoerter: [
      'lv erzeugen',
      'workflow ausfuehren',
      'neu berechnen',
      'durchlaufen lassen',
      'neu generieren',
    ],
    eingaben: s.objekt({}),
    ausfuehren: async (ctx) => from(await ctx.aendern.workflowAusfuehren()),
  }),
];
