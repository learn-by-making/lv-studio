/**
 * Die Seiten der App als Katalog (0055): welche Seiten es gibt, welche schon aus
 * gemeinsamen Teilen bestehen und wo eine Station des Workflows hinführt — und für Layouts ohne
 * eigene Seiten eine Anordnung der gemeinsamen Teile je Seite (`SharedPage`).
 *
 * Seiten mit `gemeinsam: false` gibt es noch je Layout (Stapel, Reiter): eigene Bausteine, Tipps, Start,
 * Planansicht, einige Spur- und Modulseiten. Ein schlankes Layout erreicht sie
 * nicht und sagt das, statt sie still wegzulassen; sein Test führt sie als bekannte Lücke.
 *
 * Wo eine Seite liegt (Menüband, Menü, Reiter) und wie sie heißt, ist Sache des Layouts. Gesperrte
 * Seiten gibt es seit Entscheidung 0065 (06.11.2026, ein Build) nicht mehr.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { blockAt } from '@lv-studio/workflow';
import { type ReactNode, useState } from 'react';
import { FilingTool } from './filing.js';
import { KitOverview } from './kit-overview.js';
import { KitGraph } from './graph.js';
import { AVA_PARTS, AvaHeader, type AvaPart, AvaPartView } from './ava.js';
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
} from './construction.js';
import { BimCheck } from './bim.js';
import { FormSheets } from './form-sheets.js';
import { useDesign } from './design.js';
import { AiChat, ProposalList } from './ai.js';
import type { LvTable } from './lv-table.js';
import { PositionParts } from './lv-table-parts.js';
import { ensureBlock, inputLoaded } from './motor.js';
import { AssumptionPage } from './assumptions.js';
import { PalettePage } from './palette.js';
import { PlanToolPage } from './plan-page.js';
import { PositionWindow } from './position-window.js';
import { EditPhases } from './phases.js';
import { PostTool } from './post.js';
import { KeyFigureTable, PriceFanTable } from './costs.js';
import { EstimateConfirm } from './estimates.js';
import { PriceDatabase } from './price-database.js';
import { TemplateLibrary } from './library.js';
import { AssignQuantitiesPage } from './assign-quantities.js';
import { ListToLvPage } from './list-to-lv.js';
import { FoundationsRegisterPage } from './register.js';
import {
  BidComparisonBids,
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
} from './bid-comparison.js';
import {
  Components,
  CheckRules,
  ExportView,
  Fans,
  Notes,
  ProjectView,
  CheckView,
  SourcesView,
  Services,
  PresetsView,
} from './project-pages.js';
import { ItemAnswers, IncorporateItem, ItemList, ItemSnapshots } from './items.js';
import { SourceValueComparison } from './source-values.js';
import { navigate } from './frame.js';
import { ExecutionPart, OutputDispatch, TitleNull, SupportingDocumentPart } from './track-pages.js';
import { ScheduleTool } from './dates.js';
import { UndoHistory } from './history.js';
import { StructureEditor } from './structure.js';
import { LeadTimePerTrade } from './lead-time.js';
import { AboutLvStudio } from './about.js';
import { SingleConverter, ConverterHub } from './converter.js';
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
   * Built after the older layouts were frozen (20 Nov 2026): only the frame offers it. Stapel, Reiter,
   * Tabelle, Klassisch and Explorer stay as they were, so their page check (`checkPages`) leaves it out.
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

export const PAGES: readonly PageEntry[] = [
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
  { id: 'faecher', text: 'Leistungs- und Mengenfächer', group: 'texte', shared: true },
  { id: 'ausfuehrung', text: 'Ausführung: Hinweise je Titel und Langtexte', group: 'texte', shared: true },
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
  { id: 'preisdatenbank', text: 'Preisdatenbank des Büros', group: 'werkzeug', shared: true, beta: false },
  // Vorlagenbibliothek and Grundlagenregister, before only on Stapel's pages.
  { id: 'bibliothek', text: 'Vorlagenbibliothek: Standard-LVs, Positionen und Textbausteine', group: 'texte', shared: true, frameOnly: true },
  { id: 'register', text: 'Grundlagenregister: Pläne und Dokumente mit Plannummer, Index und Prüfvermerk', group: 'projekt', shared: true, frameOnly: true },
  // Mengen zuordnen and Listen → LV, before without a surface in any layout.
  { id: 'mengen-zuordnen', text: 'Mengen zuordnen: gerechnete Mengen auf die Positionsliste legen', group: 'lv', shared: true, frameOnly: true },
  { id: 'liste', text: 'Listen → LV: Liste, Zuordnung, Gruppierung, Vorschau', group: 'lv', shared: true, frameOnly: true },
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
  { id: 'oz-gliederung', text: 'Gliederung und Nummerierung: Titel, OZ-Maske, neu durchnummerieren', group: 'lv', shared: true },
  { id: 'position', text: 'Positionsfenster: eine Position mit Herkunft, Sperren und Verlauf', group: 'lv', shared: true },
  { id: 'palette', text: 'Palette: eigene Workflows und Phasen ablegen, einsetzen, weitergeben', group: 'projekt', shared: true, beta: false },
  // The Baukasten: the workflow as a graph (shared part, a click on a node opens
  // its parameters) above the Übersicht, every block by family, added through the one path.
  { id: 'baukasten', text: 'Baukasten: Workflow als Graph mit Parametern je Knoten, alle Bausteine nach Familie (Übersicht)', group: 'projekt', shared: true },
  // Die Info-Ansicht (0065): Version, Copyright, Lizenz, Quellcode und der Hinweis nach § 7 AGPL.
  { id: 'ueber', text: 'Über LV-Studio: Version, Lizenz, Quellcode', group: 'projekt', shared: true },
  // Noch je Layout: ein schlankes Layout erreicht sie noch nicht.
  { id: 'eigene-bausteine', text: 'Eigene Bausteine', group: 'projekt', shared: false, beta: false },
  { id: 'start', text: 'Start: zuletzt geöffnet, Wiederherstellen, neues Projekt aus Vorlage', group: 'projekt', shared: false },
  { id: 'tipps', text: 'Tipps und Hilfe', group: 'projekt', shared: false },
  { id: 'planansicht', text: 'Planansicht: PDF und IFC', group: 'lv', shared: false },
  { id: 'gliederung', text: 'Gliederung und LV-Morph', group: 'lv', shared: false },
  { id: 'modulseiten', text: 'Modulseiten des Workflows: Schätzpreise, Rückimport, Abgleich KB, Produkte, Vorlagen, Lese-LV', group: 'lv', shared: false },
  { id: 'm3', text: 'Vergabeterminplan, übergeordnete Bausteine, Register, Formate, Normverweise, Qualität', group: 'projekt', shared: false },
];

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
function toOz(oz: string | undefined, toLv: () => void): boolean {
  if (!oz) return false;
  const p = useStore.getState().project?.positions.find((x) => x.oz === oz || x.oz.endsWith(oz));
  if (!p) return false;
  toLv();
  navigate({ kind: 'position', key: p.key });
  return true;
}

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
      return <ProjectView />;
    case 'phasen':
      return <EditPhases />;
    case 'quellen':
      return <SourcesView />;
    case 'quellwerte':
      return <SourceValueComparison onOz={(key) => { a.toLv(); navigate({ kind: 'position', key }); }} onEnd={a.toLv} />;
    case 'vorgaben':
      return <PresetsView />;
    case 'pruefregeln':
      return <CheckRules />;
    case 'pruefen':
      return <CheckView />;
    case 'bauteile':
      return <Components />;
    case 'vorbemerkungen':
      return <Notes />;
    case 'leistungen':
      return <Services />;
    case 'faecher':
      return <Fans />;
    case 'ausfuehrung':
      return <ExecutionPart lv={project} changeLongText={changeLongText} />;
    case 'unterlagen':
      return <SupportingDocumentPart />;
    case 'titel':
      return <TitleNull toLv={a.toLv} />;
    case 'punkte': {
      const to = (p: { oz?: string; track: string | null }) => {
        if (toOz(p.oz, a.toLv)) return;
        if (p.oz) services.reportMessage(ozMissing(p.oz));
        const track = useStack.getState().stack?.tracks.find((x) => x.id === p.track);
        if (track) navigate({ kind: 'workflow', phase: track.phase, track: track.id, trade: track.trade ?? null, station: null });
      };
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
        <>
          {/* The station „PDF schreiben“ starts on PDF, „GAEB schreiben“ on X83. */}
          <ExportView key={a.block ?? ''} initial={a.block && blockAt(useStore.getState().workflow, a.block)?.definition === 'pdf-schreiben' ? 'pdf' : undefined} />
          <OutputDispatch />
        </>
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
      return (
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
    case 'bibliothek':
      return <TemplateLibrary {...(a.block ? { block: a.block } : {})} />;
    case 'register':
      return <FoundationsRegisterPage />;
    case 'mengen-zuordnen':
      return <AssignQuantitiesPage {...(a.block ? { block: a.block } : {})} />;
    case 'liste':
      return <ListToLvPage {...(a.block ? { block: a.block } : {})} />;
    case 'auffaecherung':
      return (
        <>
          <EstimateConfirm {...(a.block ? { block: a.block } : {})} />
          <PriceFanTable {...(a.block ? { block: a.block } : {})} />
        </>
      );
    case 'kennwerte':
      return <KeyFigureTable />;
    case 'formblaetter':
      return <FormSheets />;
    case 'termine':
      return <ScheduleTool />;
    case 'vorlauf':
      return <LeadTimePerTrade />;
    case 'wandler':
      return (
        <>
          <ConverterHub />
          <SingleConverter />
        </>
      );
    case 'annahmen':
      return <AssumptionPage />;
    case 'pdf-plan':
      return <PlanToolPage />;
    case 'bim':
      return (
        <BimCheck
          onList={async (l) => {
            useStore.getState().adoptList(l.table, l.name);
            ensureBlock('list2lv');
            await inputLoaded({ kind: 'liste' });
            services.reportMessage(l.name);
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
      return <AboutLvStudio />;
    default:
      return null;
  }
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
