import { type BlockId, isBuiltInBlockId } from '@lv-studio/workflow';
import type { BlockSurface, DefinedSurface } from './surface.js';
import { assignQuantitiesSurface } from './assign-quantities.js';
import { aufmassvorlageSurface } from './aufmassvorlage.js';
import { ausgangSurface } from './ausgang.js';
import { avaAustauschSurface } from './ava-austausch.js';
import { avaRueckimportSurface } from './ava-rueckimport.js';
import { baustelleneinrichtungSurface } from './baustelleneinrichtung.js';
import { bauteilvorgabenSurface } from './bauteilvorgaben.js';
import { berichtSchreibenSurface } from './bericht-schreiben.js';
import { bimPruefungSurface } from './bim-pruefung.js';
import { claudeMcpSurface } from './claude-mcp.js';
import { eigeneRegelnSurface } from './eigene-regeln.js';
import { einarbeitenSurface } from './einarbeiten.js';
import { eingangSurface } from './eingang.js';
import { flaechengewerkeSurface } from './flaechengewerke.js';
import { gaebTabelleSurface } from './gaeb-tabelle.js';
import { listeSurface } from './liste.js';
import { lvAusPdfSurface } from './lv-aus-pdf.js';
import { lvAusgebenSurface } from './lv-ausgeben.js';
import { geruestSurface } from './geruest.js';
import { grundlagenregisterSurface } from './grundlagenregister.js';
import { herstellertexteNeutralisierenSurface } from './herstellertexte-neutralisieren.js';
import { hinweistabelleSurface } from './hinweistabelle.js';
import { ifcAnsichtSurface } from './ifc-ansicht.js';
import { kiLokalSurface } from './ki-lokal.js';
import { kiWinzigSurface } from './ki-winzig.js';
import { kostenabgleichSurface } from './kostenabgleich.js';
import { kostengruppenDin276Surface } from './kostengruppen-din276.js';
import { langdockSurface } from './langdock.js';
import { leistungsfaecherSurface } from './leistungsfaecher.js';
import { list2lvSurface } from './list2lv.js';
import { lvSurface } from './lv.js';
import { lvMorphSurface } from './lv-morph.js';
import { lvQualitaetSurface } from './lv-qualitaet.js';
import { lvVergleichSurface } from './lv-vergleich.js';
import { lvmorphSurface } from './lvmorph.js';
import { mengenAusPdfSurface } from './mengen-aus-pdf.js';
import { mengencheckSurface } from './mengencheck.js';
import { mengenfaecherSurface } from './mengenfaecher.js';
import { positionsfaecherSurface } from './positionsfaecher.js';
import { modellLesenSurface } from './modell-lesen.js';
import { modellListeSurface } from './modell-liste.js';
import { modellvergleichSurface } from './modellvergleich.js';
import { normverweiseSurface } from './normverweise.js';
import { pdfKommentareSurface } from './pdf-kommentare.js';
import { planAnsichtPdfSurface } from './plan-ansicht-pdf.js';
import { positionenAusDateiSurface } from './positionen-aus-datei.js';
import { preisdatenbankUebernehmenSurface } from './preisdatenbank-uebernehmen.js';
import { preiseLesenSurface } from './preise-lesen.js';
import { preisspiegelSurface } from './preisspiegel.js';
import { produktcheckSurface } from './produktcheck.js';
import { projektbeschreibungSurface } from './projektbeschreibung.js';
import { qualitaetspruefungSurface } from './qualitaetspruefung.js';
import { schaetzpreiseSurface } from './schaetzpreise.js';
import { stundenlohnSurface } from './stundenlohn.js';
import { termineLesenSurface } from './termine-lesen.js';
import { uebernehmenBewertenSurface } from './uebernehmen-bewerten.js';
import { vergabeterminplanSurface } from './vergabeterminplan.js';
import { vorbemerkungenSurface } from './vorbemerkungen.js';
import { vorlagenbibliothekSurface } from './vorlagenbibliothek.js';
import { wandlerSurface } from './wandler.js';

export type { BlockSurface } from './surface.js';

/**
 * The surface of every built-in block, one file per block, named by its id. Typed by `BlockId`: a
 * block added to the engine without a surface file is a compile error, and so is a record under
 * another block's key.
 */
export const SURFACES: { readonly [Id in BlockId]: DefinedSurface<Id> } = {
  'assign-quantities': assignQuantitiesSurface,
  aufmassvorlage: aufmassvorlageSurface,
  ausgang: ausgangSurface,
  'ava-austausch': avaAustauschSurface,
  'ava-rueckimport': avaRueckimportSurface,
  baustelleneinrichtung: baustelleneinrichtungSurface,
  bauteilvorgaben: bauteilvorgabenSurface,
  'bericht-schreiben': berichtSchreibenSurface,
  'bim-pruefung': bimPruefungSurface,
  'claude-mcp': claudeMcpSurface,
  'eigene-regeln': eigeneRegelnSurface,
  einarbeiten: einarbeitenSurface,
  eingang: eingangSurface,
  flaechengewerke: flaechengewerkeSurface,
  'gaeb-tabelle': gaebTabelleSurface,
  liste: listeSurface,
  'lv-aus-pdf': lvAusPdfSurface,
  'lv-ausgeben': lvAusgebenSurface,
  geruest: geruestSurface,
  grundlagenregister: grundlagenregisterSurface,
  'herstellertexte-neutralisieren': herstellertexteNeutralisierenSurface,
  hinweistabelle: hinweistabelleSurface,
  'ifc-ansicht': ifcAnsichtSurface,
  'ki-lokal': kiLokalSurface,
  'ki-winzig': kiWinzigSurface,
  kostenabgleich: kostenabgleichSurface,
  'kostengruppen-din276': kostengruppenDin276Surface,
  langdock: langdockSurface,
  leistungsfaecher: leistungsfaecherSurface,
  list2lv: list2lvSurface,
  lv: lvSurface,
  'lv-morph': lvMorphSurface,
  'lv-qualitaet': lvQualitaetSurface,
  'lv-vergleich': lvVergleichSurface,
  lvmorph: lvmorphSurface,
  'mengen-aus-pdf': mengenAusPdfSurface,
  mengencheck: mengencheckSurface,
  mengenfaecher: mengenfaecherSurface,
  positionsfaecher: positionsfaecherSurface,
  'modell-lesen': modellLesenSurface,
  'modell-liste': modellListeSurface,
  modellvergleich: modellvergleichSurface,
  normverweise: normverweiseSurface,
  'pdf-kommentare': pdfKommentareSurface,
  'plan-ansicht-pdf': planAnsichtPdfSurface,
  'positionen-aus-datei': positionenAusDateiSurface,
  'preisdatenbank-uebernehmen': preisdatenbankUebernehmenSurface,
  'preise-lesen': preiseLesenSurface,
  preisspiegel: preisspiegelSurface,
  produktcheck: produktcheckSurface,
  projektbeschreibung: projektbeschreibungSurface,
  qualitaetspruefung: qualitaetspruefungSurface,
  schaetzpreise: schaetzpreiseSurface,
  stundenlohn: stundenlohnSurface,
  'termine-lesen': termineLesenSurface,
  'uebernehmen-bewerten': uebernehmenBewertenSurface,
  vergabeterminplan: vergabeterminplanSurface,
  vorbemerkungen: vorbemerkungenSurface,
  vorlagenbibliothek: vorlagenbibliothekSurface,
  wandler: wandlerSurface,
};

/**
 * The surface of a block by its definition id from stored data; `undefined` for an own block, the
 * Workflow node and its IN, a block this build does not know, or a name an object inherits.
 */
export function surfaceOf(definition: string): BlockSurface | undefined {
  return isBuiltInBlockId(definition) ? SURFACES[definition] : undefined;
}
