import type { AiBlockId } from '../ai-blocks.js';
import type { BlockDefinition, CatalogueBlockDefinition, ShippedBlockDefinition } from '../catalogue.js';
import type { WorkflowNodeId } from '../nodes.js';
import { assignQuantitiesBlock } from './assign-quantities.js';
import { aufmassvorlageBlock } from './aufmassvorlage.js';
import { ausgangBlock } from './ausgang.js';
import { avaAustauschBlock } from './ava-austausch.js';
import { avaRueckimportBlock } from './ava-rueckimport.js';
import { baustelleneinrichtungBlock } from './baustelleneinrichtung.js';
import { bauteilvorgabenBlock } from './bauteilvorgaben.js';
import { berichtSchreibenBlock } from './bericht-schreiben.js';
import { bimPruefungBlock } from './bim-pruefung.js';
import { claudeMcpBlock } from './claude-mcp.js';
import { eigeneRegelnBlock } from './eigene-regeln.js';
import { einarbeitenBlock } from './einarbeiten.js';
import { eingangBlock } from './eingang.js';
import { flaechengewerkeBlock } from './flaechengewerke.js';
import { gaebTabelleBlock } from './gaeb-tabelle.js';
import { geruestBlock } from './geruest.js';
import { grundlagenregisterBlock } from './grundlagenregister.js';
import { herstellertexteNeutralisierenBlock } from './herstellertexte-neutralisieren.js';
import { hinweistabelleBlock } from './hinweistabelle.js';
import { ifcAnsichtBlock } from './ifc-ansicht.js';
import { kiLokalBlock } from './ki-lokal.js';
import { kiWinzigBlock } from './ki-winzig.js';
import { kostenabgleichBlock } from './kostenabgleich.js';
import { kostengruppenDin276Block } from './kostengruppen-din276.js';
import { langdockBlock } from './langdock.js';
import { leistungsfaecherBlock } from './leistungsfaecher.js';
import { list2lvBlock } from './list2lv.js';
import { lvBlock } from './lv.js';
import { listeBlock } from './liste.js';
import { lvAusPdfBlock } from './lv-aus-pdf.js';
import { lvAusgebenBlock } from './lv-ausgeben.js';
import { lvMorphBlock } from './lv-morph.js';
import { lvQualitaetBlock } from './lv-qualitaet.js';
import { lvVergleichBlock } from './lv-vergleich.js';
import { lvmorphBlock } from './lvmorph.js';
import { mengenAusPdfBlock } from './mengen-aus-pdf.js';
import { mengencheckBlock } from './mengencheck.js';
import { mengenfaecherBlock } from './mengenfaecher.js';
import { modellLesenBlock } from './modell-lesen.js';
import { modellListeBlock } from './modell-liste.js';
import { modellvergleichBlock } from './modellvergleich.js';
import { normverweiseBlock } from './normverweise.js';
import { pdfKommentareBlock } from './pdf-kommentare.js';
import { planAnsichtPdfBlock } from './plan-ansicht-pdf.js';
import { positionenAusDateiBlock } from './positionen-aus-datei.js';
import { positionsfaecherBlock } from './positionsfaecher.js';
import { preisdatenbankUebernehmenBlock } from './preisdatenbank-uebernehmen.js';
import { preiseLesenBlock } from './preise-lesen.js';
import { preisspiegelBlock } from './preisspiegel.js';
import { produktcheckBlock } from './produktcheck.js';
import { projektbeschreibungBlock } from './projektbeschreibung.js';
import { qualitaetspruefungBlock } from './qualitaetspruefung.js';
import { schaetzpreiseBlock } from './schaetzpreise.js';
import { stundenlohnBlock } from './stundenlohn.js';
import { termineLesenBlock } from './termine-lesen.js';
import { uebernehmenBewertenBlock } from './uebernehmen-bewerten.js';
import { vergabeterminplanBlock } from './vergabeterminplan.js';
import { vorbemerkungenBlock } from './vorbemerkungen.js';
import { vorlagenbibliothekBlock } from './vorlagenbibliothek.js';
import { wandlerBlock } from './wandler.js';
import { workflowBlock } from './workflow.js';

/**
 * The shipped catalogue in its order (`BLOCKS`), one file per definition, named by its id. The
 * tuple keeps each literal id, so `BlockId` is derived from it.
 */
export const CATALOGUE_BLOCKS = [
  // KA2: one Liste for every table (was Raumliste, Türliste, Einbauten, Excel → Tabelle,
  // Leitfabrikat-Liste, Kostenberechnung lesen).
  listeBlock,
  // KA2.3: one Liste from the model (was BIM / IFC-Raumdaten, IFC → Tabelle, Informationsauswertung).
  modellListeBlock,
  flaechengewerkeBlock,
  lvBlock,
  // In the family LV beside the LVZ (08.12.2026): it hands the Positionsliste on with its quantities.
  assignQuantitiesBlock,
  mengencheckBlock,
  qualitaetspruefungBlock,
  produktcheckBlock,
  aufmassvorlageBlock,
  vorbemerkungenBlock,
  projektbeschreibungBlock,
  list2lvBlock,
  mengenfaecherBlock,
  leistungsfaecherBlock,
  // Planned, greyed in Beta 2 (KA6 postponed): a Liste becomes positions, column by column.
  positionsfaecherBlock,
  bauteilvorgabenBlock,
  lvmorphBlock,
  eigeneRegelnBlock,
  // The BIM checks, the converters and the module blocks. Three groups:
  //
  // 1. **Working blocks on code that exists** — the BIM checks
  //    (`modules/bim-pruefung`) and the converters (`packages/wandler`). A block
  //    that reads a model or a file **holds** it, like the room list holds its
  //    spreadsheet; the file is shown at the block's edge through `files`. An
  //    IFC file port is also connectable (`kind: 'model'`): the model
  //    the BIM block holds can be wired in, and without a wire the block reads
  //    its own.
  // 2. **The module blocks** — each one runs; the Vergabeterminplan's plan is
  //    the block's result, taken into the project-wide Terminplan by the
  //    planner. „Textbausteine" is not among
  //    them: the Vorbemerkungen block already composes the own text blocks.
  /* ------------------------------------------------------------ working */
  bimPruefungBlock,
  modellvergleichBlock,
  gaebTabelleBlock,
  // Decision 2 (08.12.2026): a printed LV as PDF → LV, beside „LV lesen“ for GAEB.
  lvAusPdfBlock,
  wandlerBlock,

  /* ----------------------------------------------- module blocks */
  // Grundlagen
  // Produkte
  herstellertexteNeutralisierenBlock,
  // Vorlagen
  lvVergleichBlock,
  uebernehmenBewertenBlock,
  positionenAusDateiBlock,
  // Mengen & Preise
  schaetzpreiseBlock,
  kostenabgleichBlock,
  // Export
  avaRueckimportBlock,
  preisspiegelBlock,
  preisdatenbankUebernehmenBlock,
  // Lese-LV
  pdfKommentareBlock,
  hinweistabelleBlock,
  einarbeitenBlock,

  /* ------------------------------------------ more module blocks */
  // Grundlagen
  grundlagenregisterBlock,
  planAnsichtPdfBlock,
  ifcAnsichtBlock,
  vergabeterminplanBlock,
  // Vorlagen
  vorlagenbibliothekBlock,
  lvMorphBlock,
  // Mengen & Preise
  mengenAusPdfBlock,
  kostengruppenDin276Block,
  // Texte
  normverweiseBlock,
  lvQualitaetBlock,
  // Übergeordnet — the three are retired: not offered, not in a
  // new project; a project that has them keeps them, and they run as before.
  baustelleneinrichtungBlock,
  geruestBlock,
  stundenlohnBlock,
  /* --------------------------- Ein- und Ausgabe-Bausteine */
  // Like TouchDesigner's „Movie File In / Out“: one block per data kind that reads a file into the
  // net or writes one out of it, the format in its config. The specific readers stay (Liste,
  // IFC → Tabelle …); these fill the kinds that have none of their own. An Ausgabe writes only on „Schreiben“ and with the exporter
  // the rest of the app uses — never a second path, never in the background.
  // KA2.4: one „LV ausgeben“ in place of GAEB, PDF, Tabelle and Austausch schreiben, formats ticked.
  lvAusgebenBlock,
  berichtSchreibenBlock,
  preiseLesenBlock,
  modellLesenBlock,
  termineLesenBlock,
  // AVA-Datenaustausch. The dispatch and the re-import are store
  // actions; the block reports the sync status and the Prüfliste of its LV.
  avaAustauschBlock,
  // The „In“ and „Out“ of a workflow: placeable on every level (Strukturbausteine, KB1). IN loads the
  // files; what reaches OUT goes out.
  eingangBlock,
  ausgangBlock,
  // The AI blocks: no ports, never in the chain; they switch the chat on. They form the group
  // „KI (geplant)“ at the end of „Baustein einfügen“.
  kiWinzigBlock,
  kiLokalBlock,
  claudeMcpBlock,
  langdockBlock,
] as const;

export const AI_BLOCKS: readonly CatalogueBlockDefinition<AiBlockId>[] = [
  kiWinzigBlock,
  kiLokalBlock,
  claudeMcpBlock,
  langdockBlock,
];

export const OUTPUT_NODE = ausgangBlock;

export const WORKFLOW_NODES: readonly ShippedBlockDefinition<WorkflowNodeId>[] = [
  workflowBlock,
  eingangBlock,
  ausgangBlock,
];

export function workflowNode(id: string): BlockDefinition | undefined {
  return WORKFLOW_NODES.find((b) => b.id === id);
}
