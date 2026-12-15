/**
 * Die Seiten der App als Katalog: welche Seiten es gibt, welche schon aus
 * gemeinsamen Teilen bestehen und wo eine Station des Workflows hinführt — und für Layouts ohne
 * eigene Seiten eine Anordnung der gemeinsamen Teile je Seite (`SharedPage`).
 *
 * Seiten mit `gemeinsam: false` gibt es noch je Layout (Stapel, Reiter): eigene Bausteine, Tipps, Start,
 * Planansicht, einige Spur- und Modulseiten. Ein schlankes Layout erreicht sie
 * nicht und sagt das, statt sie still wegzulassen; sein Test führt sie als bekannte Lücke.
 *
 * Wo eine Seite liegt (Menüband, Menü, Reiter) und wie sie heißt, ist Sache des Layouts. Gesperrte
 * Seiten gibt es nicht: es gibt eine Fassung für alle.
 */
import { stationFormatOf, tickedFormats, useStore } from '@lv-studio/app-state';
import { blockAt } from '@lv-studio/workflow';
import { type ReactNode, useState } from 'react';
import { FilingTool } from './pages/filing.js';
import { KitOverview } from './dock/kit-overview.js';
import { KitGraph } from './dock/graph.js';
import { AVA_PARTS, AvaHeader, type AvaPart, AvaPartView } from './pages/ava.js';
import {
  Billing,
  ConstructionMeasurements,
  ConstructionMeasurementCheck,
  ConstructionHint,
  ConstructionCostTracking,
  ConstructionServiceProgress,
  ConstructionChangeOrders,
  ConstructionInvoices,
  ConstructionColumnCheck,
  ConstructionAgreement,
  ConstructionValues,
  BidComparisonMoveHint,
  AwardContract,
  InflowAdoption,
} from './pages/construction.js';
import { BimCheck } from './pages/bim.js';
import { FormSheets } from './pages/form-sheets.js';
import { useDesign } from './controls/design.js';
import { AiChat, ProposalList } from './pages/ai.js';
import type { LvTable } from './lv/lv-table.js';
import { PositionParts } from './lv/lv-table-parts.js';
import { importList } from './motor.js';
import { csvBytes } from '@lv-studio/datei';
import { AssumptionPage } from './pages/assumptions.js';
import { PalettePage } from './pages/palette.js';
import { PlanToolPage, studioProgramName } from './pages/plan-page.js';
import { PositionWindow } from './lv/position-window.js';
import { EditPhases } from './pages/phases.js';
import { PostTool } from './pages/post.js';
import { KeyFigureTable, PriceFanTable } from './pages/costs.js';
import { EstimateConfirm } from './dock/estimates.js';
import { EstimatedPricesBase, PriceDatabase } from './pages/price-database.js';
import { TemplateLibrary } from './pages/library.js';
import { AssignQuantitiesPage } from './pages/assign-quantities.js';
import { ListToPositionsPage } from './pages/positionsfaecher.js';
import { QuantityFanPage } from './pages/mengenfaecher.js';
import { ListePage } from './pages/liste.js';
import { ListeLegendsOut } from './pages/liste-legend.js';
import { PdfLvPage } from './pages/pdf-lv.js';
import { IfcViewPage } from './pages/ifc-view.js';
import { ModelListPage } from './pages/model-list.js';
import { AdoptPage } from './pages/adopt.js';
import { LvComparisonPage } from './pages/lv-comparison.js';
import { BlockTextPage } from './pages/block-text.js';
import { ReferencePositionsPage } from './pages/reference-positions.js';
import { PriceAdoptionPage } from './pages/preisuebernahme.js';
import { AwardSchedulePage } from './pages/award-schedule.js';
import { FoundationsRegisterPage } from './pages/register.js';
import {
  BidComparisonBids,
  BidComparisonOffers,
  BidComparisonOutput,
  BidComparisonOutlier,
  BidComparisonBand,
  BidComparisonBudget,
  BidComparisonDatabase,
  BidComparisonSettings,
  BidComparisonHint,
  BidComparisonSums,
  BidComparisonTable,
  BidComparisonRating,
} from './pages/bid-comparison.js';
import {
  Components,
  CheckRules,
  ExportView,
  Notes,
  ProjectView,
  CheckView,
  SourcesView,
  Services,
  PresetsView,
} from './pages/project-pages.js';
import { goToItem, ItemAnswers, IncorporateItem, ItemList, ItemSnapshots } from './pages/items.js';
import { SourceValueComparison } from './pages/source-values.js';
import { navigate } from './dock/frame.js';
import { ExecutionPart, OutputDispatch, TitleNull, SupportingDocumentPart } from './pages/track-pages.js';
import { ScheduleTool } from './pages/dates.js';
import { UndoHistory } from './pages/history.js';
import { StructureEditor } from './lv/structure.js';
import { LeadTimePerTrade } from './pages/lead-time.js';
import { OwnSettings } from './own-settings/own-settings.js';
import { AboutLvStudio } from './controls/about.js';
import { ConverterToolPage } from './pages/converter.js';
import { BlockRulePage } from './dock/block-flow.js';
import { useResultFilesOf } from './dock/result-tile.js';
import { StationFiles } from './dock/station-view.js';
import { isLvKind, OLD_LV_KINDS } from '@lv-studio/stapel';

export type PageGroup = 'projekt' | 'lv' | 'texte' | 'pruefen' | 'export' | 'vergabe' | 'bau' | 'werkzeug';

export interface PageEntry {
  id: string;
  /** Was die Seite ist, in einem Satz (für Tests und Lückenlisten; der Name im Menü ist des Layouts). */
  text: string;
  group: PageGroup;
  /** Aus gemeinsamen Teilen: jedes Layout kann sie zeigen. `false`: noch je Layout. */
  shared: boolean;
  /**
   * Only the frame offers it. Stapel and Reiter are frozen and do not offer it.
   */
  frameOnly?: true;
  /**
   * Not in the Beta: the frame does not open it while the Beta's cut is on
   * (`betaCutOn` in packages/workflow) and says so. Vergabe, Abrechnung, AVA-Datenaustausch, IFC, KI,
   * the palette and the own blocks; in the Beta also Preisdatenbank, Formblätter, Terminplan
   * and Post, which have no way in the frame yet. The page itself stays as it is.
   */
  beta?: false;
}

// Kept `as const` so the ids stay literals for `PageId`; everyone else reads it as `PAGES`.
const PAGE_LIST = [
  { id: 'projekt', text: 'Projektdaten', group: 'projekt', shared: true },
  { id: 'phasen', text: 'Phasen bearbeiten: anlegen, umbenennen, umsortieren, entfernen', group: 'projekt', shared: true },
  { id: 'quellen', text: 'Quellen: Raumliste, Türliste, Einbauten, IFC', group: 'lv', shared: true },
  { id: 'quellwerte', text: 'Neue Quellwerte vergleichen und bestätigen', group: 'lv', shared: true },
  { id: 'vorgaben', text: 'Vorgaben: Regeln und Einheiten der Mengen', group: 'lv', shared: true },
  { id: 'pruefregeln', text: 'Prüfregeln des Mengenchecks', group: 'pruefen', shared: true },
  { id: 'pruefen', text: 'Prüfen: Befunde des Mengenchecks', group: 'pruefen', shared: true },
  { id: 'bauteile', text: 'Bauteilvorgaben und Leitfabrikate', group: 'texte', shared: true },
  { id: 'vorbemerkungen', text: 'Vorbemerkungen', group: 'texte', shared: true },
  { id: 'leistungen', text: 'Leistungsbeschreibungen (Dienste)', group: 'texte', shared: true },
  { id: 'faecher', text: 'Mengenfächer: Eingang, Filter, Ausgang', group: 'texte', shared: true },
  { id: 'ausfuehrung', text: 'Ausführung: Texte je Gliederungspunkt und Langtexte', group: 'texte', shared: true },
  { id: 'unterlagen', text: 'Unterlagen der Grundlagen', group: 'projekt', shared: true },
  { id: 'titel', text: 'Titel 00: übergeordnete Positionen', group: 'lv', shared: true },
  { id: 'punkte', text: 'Offene Punkte, Zwischenstände, Antworten, Einarbeiten', group: 'pruefen', shared: true },
  { id: 'export', text: 'Export: GAEB, PDF, Tabelle, Protokoll und Versand', group: 'export', shared: true },
  { id: 'ava', text: 'AVA-Austausch: Versand, Änderungen, Rücklauf, Abgleich', group: 'export', shared: true, beta: false },
  { id: 'angebote', text: 'Angebotsprüfung: Angebote und Budget lesen', group: 'vergabe', shared: true, beta: false },
  { id: 'preisspiegel', text: 'Preisspiegel mit Rangfolge, Band und Ausreißern', group: 'vergabe', shared: true },
  { id: 'auftrag', text: 'Auftrag: Auftrags-LV aus der Vergabe', group: 'vergabe', shared: true, beta: false },
  { id: 'bau-vertrag', text: 'Abrechnung: Auftrag und Vertragswerte', group: 'bau', shared: true, beta: false },
  { id: 'bau-aufmass', text: 'Abrechnung: Aufmaß und Aufmaßprüfung', group: 'bau', shared: true, beta: false },
  { id: 'bau-nachtraege', text: 'Abrechnung: Nachträge', group: 'bau', shared: true, beta: false },
  { id: 'bau-rechnungen', text: 'Abrechnung: Rechnungen, Leistungsstand, Kosten', group: 'bau', shared: true, beta: false },
  { id: 'abrechnung', text: 'Werkzeug Abrechnung', group: 'bau', shared: true, beta: false },
  { id: 'preisdatenbank', text: 'Eigene Preisdatenbank', group: 'werkzeug', shared: true },
  // KA2.7: what holds for every project (Vorlagenbibliothek, eigener Regelsatz, Bauteilvorgaben,
  // Preisdatenbank), out of the catalogue; each opens its page from here.
  { id: 'eigene-einstellungen', text: 'Eigene Einstellungen: Vorlagenbibliothek, eigener Regelsatz, Bauteilvorgaben, Preisdatenbank', group: 'werkzeug', shared: true, frameOnly: true },
  // Vorlagenbibliothek and Grundlagenregister as shared pages, offered by the frame only.
  { id: 'bibliothek', text: 'Vorlagenbibliothek: Standard-LVs, Positionen und Textbausteine', group: 'texte', shared: true, frameOnly: true },
  { id: 'register', text: 'Grundlagenregister: Pläne und Dokumente mit Plannummer, Index und Prüfvermerk', group: 'projekt', shared: true, frameOnly: true },
  // Mengen zuordnen and Listen → Positionen as shared pages, offered by the frame only.
  { id: 'mengen-zuordnen', text: 'Mengen zuordnen: gerechnete Mengen auf die Positionsliste legen', group: 'lv', shared: true, frameOnly: true },
  { id: 'liste', text: 'Listen → Positionen: Gruppieren und Text (Positionsfächer, Zulage, Positionsvorlage)', group: 'lv', shared: true, frameOnly: true },
  { id: 'liste-spalten', text: 'Liste: Listenart, Überschrift und Spalten mit Art und Einheit', group: 'lv', shared: true, frameOnly: true },
  { id: 'vergabeterminplan', text: 'Vergabeterminplan: je Los die Termine der Vergabe rückwärts vom Ausführungsbeginn', group: 'werkzeug', shared: true, frameOnly: true },
  { id: 'preisdatenbank-uebernehmen', text: 'In Preisdatenbank übernehmen: die Preise eines LV oder Preisspiegels mit Herkunft, auf Klick', group: 'werkzeug', shared: true, frameOnly: true },
  { id: 'lv-vergleich', text: 'LV-Vergleich: zwei LVs links und rechts, die Unterschiede als Befunde', group: 'pruefen', shared: true, frameOnly: true },
  { id: 'bezugspositionen', text: 'Bezugspositionen finden: Vorschläge „Ausführung wie Pos. …, jedoch …“, je Vorschlag übernehmen', group: 'pruefen', shared: true, frameOnly: true },
  { id: 'uebernehmen', text: 'Übernehmen: Positionen der Vorlagen übernehmen, prüfen oder verwerfen', group: 'lv', shared: true, frameOnly: true },
  { id: 'modell-liste', text: 'Modell → Liste: Zeilen (Räume, Türen, Bauteile einer IFC-Klasse) und Spalten mit Abdeckung', group: 'lv', shared: true, frameOnly: true },
  { id: 'ifc-ansicht', text: 'IFC-Ansicht: Grundriss je Geschoss und Axonometrie, Element wählen, Farbe nach IFC-Klasse oder Spalte einer Liste', group: 'lv', shared: true, frameOnly: true },
  { id: 'lv-aus-pdf', text: 'LV aus PDF lesen: das gelesene LV und der Bericht des Lesers', group: 'lv', shared: true, frameOnly: true },
  { id: 'auffaecherung', text: 'Preisauffächerung: Referenzpreise je Position', group: 'lv', shared: true },
  { id: 'kennwerte', text: 'Kostenberechnung: Mengen und Preise gegenübergestellt', group: 'pruefen', shared: true },
  { id: 'formblaetter', text: 'Formblätter und Prüfliste', group: 'werkzeug', shared: true, beta: false },
  { id: 'termine', text: 'Terminplan', group: 'werkzeug', shared: true, beta: false },
  { id: 'vorlauf', text: 'Vorlauf je Gewerk', group: 'werkzeug', shared: true },
  { id: 'wandler', text: 'Wandler: Dateien umformen', group: 'werkzeug', shared: true },
  { id: 'pdf-plan', text: 'PDF-Plan: ansehen, messen, markieren', group: 'werkzeug', shared: true },
  { id: 'annahmen', text: 'Annahmen: Mengen aus Verhältnis, Register', group: 'lv', shared: true },
  { id: 'bim', text: 'BIM-Prüfung', group: 'werkzeug', shared: true, beta: false },
  { id: 'ablage', text: 'Ablage: Projektordner und Sicherungen', group: 'werkzeug', shared: true },
  { id: 'post', text: 'Post: Antworten lesen', group: 'werkzeug', shared: true, beta: false },
  { id: 'ki', text: 'KI: Vorschläge prüfen, Chat', group: 'werkzeug', shared: true, beta: false },
  { id: 'verlauf', text: 'Verlauf: Rückgängig und Wiederholen', group: 'lv', shared: true },
  { id: 'oz-gliederung', text: 'Gliederung und Nummerierung: Gliederungspunkte, OZ-Maske, neu durchnummerieren', group: 'lv', shared: true },
  { id: 'position', text: 'Positionsfenster: eine Position mit Herkunft, Sperren und Verlauf', group: 'lv', shared: true },
  { id: 'palette', text: 'Palette: eigene Workflows und Phasen ablegen, einsetzen, weitergeben', group: 'projekt', shared: true, beta: false },
  // The Baukasten: the workflow as a graph (shared part, a click on a node opens
  // its parameters) above the Übersicht, every block by family, added through the one path.
  { id: 'baukasten', text: 'Baukasten: Workflow als Graph mit Parametern je Knoten, alle Bausteine nach Familie (Übersicht)', group: 'projekt', shared: true },
  // Die Info-Ansicht: Version, Copyright, Lizenz, Quellcode und der Hinweis nach § 7 AGPL.
  { id: 'ueber', text: 'Über LV-Studio: Version, Lizenz, Quellcode', group: 'projekt', shared: true },
  // Noch je Layout: ein schlankes Layout erreicht sie noch nicht.
  { id: 'eigene-bausteine', text: 'Eigene Bausteine', group: 'projekt', shared: false, beta: false },
  { id: 'start', text: 'Start: zuletzt geöffnet, Wiederherstellen, neues Projekt aus Vorlage', group: 'projekt', shared: false },
  { id: 'tipps', text: 'Tipps und Hilfe', group: 'projekt', shared: false },
  { id: 'planansicht', text: 'Planansicht: PDF und IFC', group: 'lv', shared: false },
  { id: 'gliederung', text: 'Gliederung und LV-Morph', group: 'lv', shared: false },
  { id: 'modulseiten', text: 'Modulseiten des Workflows: Schätzpreise, Rückimport, Abgleich KB, Produkte, Vorlagen, Lese-LV', group: 'lv', shared: false },
  { id: 'm3', text: 'Vergabeterminplan, übergeordnete Bausteine, Register, Formate, Normverweise, Qualität', group: 'projekt', shared: false },
] as const satisfies readonly PageEntry[];

/** The id of a page in `PAGES`. A surface record's `page` has this type, so a wrong id fails the typecheck. */
export type PageId = (typeof PAGE_LIST)[number]['id'];

export const PAGES: readonly PageEntry[] = PAGE_LIST;

/** Die Seiten aus gemeinsamen Teilen. */
export const SHARED_PAGES: readonly PageEntry[] = PAGES.filter((s) => s.shared);

/** Wo eine Station des Workflows hinführt; `null` = das LV-Raster; `undefined` = noch je Layout. */
const STATION_PAGE: Readonly<Record<string, string | null>> = {
  'grundlagen/projekt': 'projekt',
  'grundlagen/raumliste': 'quellen',
  'grundlagen/unterlagen': 'unterlagen',
  'produkte/leitfabrikate': 'bauteile',
  'mengen/quellen': 'quellen',
  'mengen/quellwerte': 'quellwerte',
  'mengen/mengen': null,
  'mengen/regeln': 'vorgaben',
  'mengen/pruefen': 'pruefen',
  'mengen/schaetzpreise': 'auffaecherung',
  'mengen/abgleich-kb': 'kennwerte',
  'texte/vorbemerkungen': 'vorbemerkungen',
  'texte/leistungen': 'leistungen',
  'texte/ausfuehrung': 'ausfuehrung',
  'uebergeordnet/titel': 'titel',
  'export/x83': 'export',
  'export/pdf': 'export',
  'export/tabelle': 'export',
  'export/ava': 'ava',
  'export/austausch': 'ava',
  'export/rueckimport': 'ava',
  'vergabe/angebote': 'angebote',
  'vergabe/preisspiegel': 'preisspiegel',
  'vergabe/auftrag': 'auftrag',
  'bau/auftrag': 'bau-vertrag',
  'bau/aufmass': 'bau-aufmass',
  'bau/nachtraege': 'bau-nachtraege',
  'bau/rechnungen': 'bau-rechnungen',
  'offen/sammeln': 'punkte',
  'offen/zwischenstand': 'punkte',
  'offen/antworten': 'punkte',
  'offen/einarbeiten': 'punkte',
};

/**
 * Die Seite einer Station: eine Seiten-Id, `null` für das LV-Raster, `undefined` wenn die Seite
 * noch je Layout ist (das schlanke Layout sagt das an ihrer Stelle).
 */
export function pageForStation(phase: string, station: string | null): string | null | undefined {
  if (!station) return isLvKind(phase) || phase === 'mengen' ? null : undefined;
  // The LV-Erstellung (`lvprojekt/4`) holds the workflows of the old LV kinds: a station of any of
  // them leads to its page, Mengen & Preise first (one page per block for LV tracks).
  const kinds = isLvKind(phase) ? ['mengen', ...Object.keys(OLD_LV_KINDS).filter((k) => k !== 'mengen')] : [phase];
  const key = kinds.map((k) => `${k}/${station}`).find((k) => k in STATION_PAGE);
  return key ? STATION_PAGE[key] : undefined;
}

export interface PageBinding {
  /** Die Seite. */
  id: string;
  /** Ihr Name im Layout. */
  title: string;
  /** Die LV-Tabelle des Layouts (Positionsfenster, Sprünge). */
  table: LvTable;
  /** Zurück zum LV-Raster. */
  toLv: () => void;
  /** Das Positionsfenster schließen. */
  onClose?: () => void;
  /** The block whose values the page shows (report id `wf-x/id`), when it is a station's. */
  block?: string;
}

/** Eine Position anspringen: über die gemeinsame Navigation, im gezeigten Layout. */
function AvaPage({ toLv }: { toLv: () => void }) {
  const { ui, texts } = useDesign();
  const [part, setPart] = useState<AvaPart>('versand');
  return (
    <>
      <AvaHeader onInLv={toLv} />
      <ui.Choice
        label={texts.ava.title}
        name="ava-teil"
        value={part}
        options={AVA_PARTS.map((k) => ({ value: k, label: texts.ava.parts[k] }))}
        onChoice={setPart}
      />
      <AvaPartView part={part} onInLv={toLv} />
    </>
  );
}

function PositionPage({ table, onClose }: { table: LvTable; onClose?: () => void }) {
  const { classes, texts } = useDesign();
  useStore((s) => s.project);
  const p = table.rows()[table.view().cur.r];
  if (!p) return <p className={classes.quiet}>{texts.trackPages.noPositions}</p>;
  return (
    <PositionWindow
      p={p}
      onClose={onClose ?? (() => undefined)}
      onEdit={(f) => table.startEdit(p, f)}
      onReset={(f) => useStore.getState().resetValue(p.key, f)}
      calculationPath={<PositionParts table={table} p={p} only={['aufschluesselung']} />}
      manualValues={<PositionParts table={table} p={p} only={['konflikte', 'preiskonflikt', 'artkonflikt']} />}
    />
  );
}

function contentOf(
  a: PageBinding,
  changeLongText: (key: string, text: string) => void,
  services: ReturnType<typeof useDesign>['services'],
  project: ReturnType<typeof useStore.getState>['project'],
  ozMissing: (oz: string) => string,
): ReactNode {
  switch (a.id) {
    case 'projekt':
      // The Projektbeschreibung's page is its text (NE12.5, a Hauptbaustein); the Projektangaben are its source.
      if (a.block) return <BlockTextPage block={a.block} source={<ProjectView />} />;
      return <ProjectView />;
    case 'phasen':
      return <EditPhases />;
    case 'quellen':
      return <SourcesView />;
    case 'quellwerte':
      return <SourceValueComparison onOz={(key) => { a.toLv(); navigate({ kind: 'position', key }); }} onEnd={a.toLv} />;
    case 'vorgaben':
      return (
        <ByRule block={a.block}>
          <PresetsView own={a.block !== undefined} />
        </ByRule>
      );
    case 'pruefregeln':
      return (
        <ByRule block={a.block}>
          <CheckRules />
        </ByRule>
      );
    case 'pruefen':
      return <CheckView />;
    case 'bauteile':
      return <Components />;
    case 'vorbemerkungen':
      // The Vorbemerkungen's page is its text (NE12.5, a Hauptbaustein); their own blocks are its source.
      if (a.block) return <BlockTextPage block={a.block} source={<Notes />} />;
      return <Notes />;
    case 'leistungen':
      return (
        <ByRule block={a.block}>
          <Services />
        </ByRule>
      );
    case 'faecher':
      // B5.24: three windows, Eingang · Filter · Ausgang, on the block's own groups.
      return <QuantityFanPage {...(a.block ? { block: a.block } : {})} />;
    case 'ausfuehrung':
      return <ExecutionPart lv={project} changeLongText={changeLongText} />;
    case 'unterlagen':
      return <SupportingDocumentPart />;
    case 'titel':
      return <TitleNull toLv={a.toLv} />;
    case 'punkte': {
      const to = (p: { oz?: string; track: string | null }) => goToItem(p, a.toLv, (oz) => services.reportMessage(ozMissing(oz)));
      return (
        <>
          <ItemList toItem={to} />
          <ItemSnapshots />
          <ItemAnswers />
          <IncorporateItem toPosition={to} />
        </>
      );
    }
    case 'export':
      return (
        <ByRule block={a.block}>
          {/* The station of „LV ausgeben“ starts on its first ticked format the station writes. */}
          <ExportView key={a.block ?? ''} initial={exportStart(a.block)} />
          <OutputDispatch />
        </ByRule>
      );
    case 'ava':
      return <AvaPage toLv={a.toLv} />;
    case 'angebote':
      return (
        <>
          <InflowAdoption />
          <BidComparisonMoveHint />
          <BidComparisonBids />
          <BidComparisonBudget />
          <BidComparisonSums />
        </>
      );
    case 'preisspiegel':
      // NE14.3: by the rule — left what arrived (the tendered LV and the offers with their Rolle) and the
      // offers with their bidders and the settings; right the Preisspiegel as the next block gets it (a
      // price per bidder), then the Rangfolge, band, outliers, the file and the Preisdatenbank.
      return a.block ? (
        <ByRule
          block={a.block}
          out={
            <>
              <BidComparisonHint />
              <BidComparisonRating />
              <BidComparisonBand />
              <BidComparisonOutlier />
              <BidComparisonOutput />
              <BidComparisonDatabase />
            </>
          }
        >
          <BidComparisonOffers block={a.block} />
          <BidComparisonSettings />
        </ByRule>
      ) : (
        <>
          <BidComparisonHint />
          <BidComparisonRating />
          <BidComparisonTable max={60} />
          <BidComparisonBand />
          <BidComparisonOutlier />
          <BidComparisonSettings />
          <BidComparisonOutput />
          <BidComparisonDatabase />
        </>
      );
    case 'auftrag':
      return <AwardContract />;
    case 'bau-vertrag':
      return (
        <>
          <ConstructionHint />
          <InflowAdoption />
          <ConstructionAgreement />
          <ConstructionValues />
        </>
      );
    case 'bau-aufmass':
      return (
        <>
          <ConstructionHint />
          <ConstructionMeasurements />
          <ConstructionColumnCheck />
          <ConstructionMeasurementCheck />
        </>
      );
    case 'bau-nachtraege':
      return (
        <>
          <ConstructionHint />
          <ConstructionChangeOrders />
        </>
      );
    case 'bau-rechnungen':
      return (
        <>
          <ConstructionHint />
          <ConstructionInvoices />
          <ConstructionServiceProgress />
          <ConstructionCostTracking />
        </>
      );
    case 'abrechnung':
      return <Billing />;
    case 'preisdatenbank':
      return <PriceDatabase />;
    case 'eigene-einstellungen':
      return <OwnSettings />;
    case 'bibliothek':
      return <TemplateLibrary {...(a.block ? { block: a.block } : {})} />;
    case 'register':
      return (
        <ByRule block={a.block}>
          <FoundationsRegisterPage />
        </ByRule>
      );
    case 'mengen-zuordnen':
      return (
        <ByRule block={a.block}>
          <AssignQuantitiesPage {...(a.block ? { block: a.block } : {})} />
        </ByRule>
      );
    case 'liste':
      return <ListToPositionsPage {...(a.block ? { block: a.block } : {})} />;
    case 'liste-spalten':
      return (
        // NE13: beside the Liste that goes out, unchanged, its legends in words.
        <ByRule block={a.block} out={a.block ? <ListeLegendsOut block={a.block} /> : undefined}>
          <ListePage {...(a.block ? { block: a.block } : {})} />
        </ByRule>
      );
    case 'vergabeterminplan':
      return a.block ? <AwardSchedulePage block={a.block} /> : null;
    case 'preisdatenbank-uebernehmen':
      return a.block ? <PriceAdoptionPage block={a.block} /> : null;
    case 'lv-vergleich':
      return a.block ? <LvComparisonPage block={a.block} /> : null;
    case 'bezugspositionen':
      return a.block ? <ReferencePositionsPage block={a.block} /> : null;
    case 'uebernehmen':
      return a.block ? <AdoptPage block={a.block} /> : null;
    case 'modell-liste':
      return a.block ? <ModelListPage block={a.block} /> : null;
    case 'ifc-ansicht':
      // An Ansicht passes nothing on: right of what arrived and the choice stands the model itself.
      return a.block ? <IfcViewPage block={a.block} /> : null;
    case 'lv-aus-pdf':
      return (
        <ByRule block={a.block}>
          {/* By the rule the LV read stands right, as what goes out; left the reader's report. */}
          <PdfLvPage {...(a.block ? { block: a.block } : {})} table={!a.block} />
        </ByRule>
      );
    case 'auffaecherung':
      return (
        <ByRule block={a.block}>
          <EstimatedPricesBase {...(a.block ? { block: a.block } : {})} />
          <EstimateConfirm {...(a.block ? { block: a.block } : {})} />
          <PriceFanTable {...(a.block ? { block: a.block } : {})} />
        </ByRule>
      );
    case 'kennwerte':
      return (
        <ByRule block={a.block}>
          <KeyFigureTable />
        </ByRule>
      );
    case 'formblaetter':
      return <FormSheets />;
    case 'termine':
      return <ScheduleTool />;
    case 'vorlauf':
      return <LeadTimePerTrade />;
    case 'wandler':
      return <ConverterToolPage />;
    case 'annahmen':
      return <AssumptionPage />;
    case 'pdf-plan':
      return <PlanToolPage />;
    case 'bim':
      return (
        <BimCheck
          onList={async (l) => {
            // The evaluation as a table at IN, read by a „Liste“, into „Listen → Positionen“ (KA6).
            await importList(new File([csvBytes([l.table.header, ...l.table.rows]).slice().buffer as ArrayBuffer], `${l.name}.csv`));
          }}
        />
      );
    case 'ablage':
      return <FilingTool />;
    case 'post':
      return <PostTool />;
    case 'ki':
      return (
        <>
          <ProposalList onToRow={a.toLv} />
          <AiChat />
        </>
      );
    case 'verlauf':
      return <UndoHistory />;
    case 'oz-gliederung':
      return <StructureEditor />;
    case 'baukasten':
      // The graph on top: a click on a node opens its parameters, „Seite öffnen" jumps here.
      return (
        <>
          <KitGraph onPage={(id) => navigate({ kind: 'werkzeug', id })} />
          <KitOverview />
        </>
      );
    case 'position':
      return <PositionPage table={a.table} onClose={a.onClose} />;
    case 'palette':
      return <PalettePage />;
    case 'ueber':
      return <AboutLvStudio name={studioProgramName()} />;
    default:
      return null;
  }
}

/**
 * A block's page by the one rule (NE7): the block's steps on top, what arrived and the page's choices
 * left, what goes out right in the next block's form. Opened without a block (as a tool), the choices alone.
 */
function ByRule({ block, children, out }: { block: string | undefined; children: ReactNode; out?: ReactNode }) {
  const definition = useStore((s) => (block ? blockAt(s.workflow, block)?.definition : undefined));
  if (!block || !definition) return <>{children}</>;
  return (
    <BlockRulePage
      block={block}
      definition={definition}
      choice={children}
      after={
        <>
          {/* `out`: what the page says beside what goes out, before the result files. */}
          {out}
          <BlockFiles block={block} />
        </>
      }
    />
  );
}

/** The result files of a block under what goes out (an Ausgabe's are all it hands out), as the general page lists them. */
function BlockFiles({ block }: { block: string }) {
  const { ui, texts } = useDesign();
  const files = useResultFilesOf(block);
  if (files.length === 0) return null;
  return (
    <div data-station-files-loose="">
      <ui.Subheading>{texts.workflowTabs.stationFiles}</ui.Subheading>
      <StationFiles files={files} label={texts.workflowTabs.stationFiles} />
    </div>
  );
}

/** Eine gemeinsame Seite in der Anordnung, die ein schlankes Layout übernimmt. */
export function SharedPage(a: PageBinding) {
  const { texts, services } = useDesign();
  const project = useStore((s) => s.project);
  const entry = PAGES.find((s) => s.id === a.id);
  if (!entry?.shared) return null;
  const changeLongText = (key: string, text: string) => {
    useStore.getState().requestUnlock({ positionKey: key, field: 'longText' });
    useStore.getState().applyManualValue(text, texts.trackPages.textReason);
  };
  const content = contentOf(a, changeLongText, services, project, texts.lvTable.parts.ozNotInLv);
  return <div data-seite={a.id}>{content}</div>;
}

/** The format the Export-Station starts on when „LV ausgeben“ opened it: its first ticked one the station writes. */
function exportStart(blockId: string | undefined): ReturnType<typeof stationFormatOf> {
  const block = blockId ? blockAt(useStore.getState().workflow, blockId) : undefined;
  if (block?.definition !== 'lv-ausgeben') return undefined;
  return tickedFormats(block.config).map(stationFormatOf).find((f) => f !== undefined);
}
