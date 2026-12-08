import { type BlockId, isBuiltInBlockId, type Runners } from '@lv-studio/workflow';
import type { RunnerContext } from '../runners.js';
import type { BlockBehaviour, DefinedBehaviour } from './behaviour.js';
import { assignQuantitiesBehaviour } from './assign-quantities.js';
import { aufmassvorlageBehaviour } from './aufmassvorlage.js';
import { ausgangBehaviour } from './ausgang.js';
import { avaAustauschBehaviour } from './ava-austausch.js';
import { avaRueckimportBehaviour } from './ava-rueckimport.js';
import { baustelleneinrichtungBehaviour } from './baustelleneinrichtung.js';
import { bauteilvorgabenBehaviour } from './bauteilvorgaben.js';
import { berichtSchreibenBehaviour } from './bericht-schreiben.js';
import { bimPruefungBehaviour } from './bim-pruefung.js';
import { claudeMcpBehaviour } from './claude-mcp.js';
import { eigeneRegelnBehaviour } from './eigene-regeln.js';
import { einarbeitenBehaviour } from './einarbeiten.js';
import { eingangBehaviour } from './eingang.js';
import { flaechengewerkeBehaviour } from './flaechengewerke.js';
import { gaebTabelleBehaviour } from './gaeb-tabelle.js';
import { listeBehaviour } from './liste.js';
import { lvAusPdfBehaviour } from './lv-aus-pdf.js';
import { lvAusgebenBehaviour } from './lv-ausgeben.js';
import { geruestBehaviour } from './geruest.js';
import { grundlagenregisterBehaviour } from './grundlagenregister.js';
import { herstellertexteNeutralisierenBehaviour } from './herstellertexte-neutralisieren.js';
import { hinweistabelleBehaviour } from './hinweistabelle.js';
import { ifcAnsichtBehaviour } from './ifc-ansicht.js';
import { kiLokalBehaviour } from './ki-lokal.js';
import { kiWinzigBehaviour } from './ki-winzig.js';
import { kostenabgleichBehaviour } from './kostenabgleich.js';
import { kostengruppenDin276Behaviour } from './kostengruppen-din276.js';
import { langdockBehaviour } from './langdock.js';
import { leistungsfaecherBehaviour } from './leistungsfaecher.js';
import { list2lvBehaviour } from './list2lv.js';
import { lvBehaviour } from './lv.js';
import { lvMorphBehaviour } from './lv-morph.js';
import { lvQualitaetBehaviour } from './lv-qualitaet.js';
import { lvVergleichBehaviour } from './lv-vergleich.js';
import { lvmorphBehaviour } from './lvmorph.js';
import { mengenAusPdfBehaviour } from './mengen-aus-pdf.js';
import { mengencheckBehaviour } from './mengencheck.js';
import { mengenfaecherBehaviour } from './mengenfaecher.js';
import { positionsfaecherBehaviour } from './positionsfaecher.js';
import { modellLesenBehaviour } from './modell-lesen.js';
import { modellListeBehaviour } from './modell-liste.js';
import { modellvergleichBehaviour } from './modellvergleich.js';
import { normverweiseBehaviour } from './normverweise.js';
import { pdfKommentareBehaviour } from './pdf-kommentare.js';
import { planAnsichtPdfBehaviour } from './plan-ansicht-pdf.js';
import { positionenAusDateiBehaviour } from './positionen-aus-datei.js';
import { preisdatenbankUebernehmenBehaviour } from './preisdatenbank-uebernehmen.js';
import { preiseLesenBehaviour } from './preise-lesen.js';
import { preisspiegelBehaviour } from './preisspiegel.js';
import { produktcheckBehaviour } from './produktcheck.js';
import { projektbeschreibungBehaviour } from './projektbeschreibung.js';
import { qualitaetspruefungBehaviour } from './qualitaetspruefung.js';
import { schaetzpreiseBehaviour } from './schaetzpreise.js';
import { stundenlohnBehaviour } from './stundenlohn.js';
import { termineLesenBehaviour } from './termine-lesen.js';
import { uebernehmenBewertenBehaviour } from './uebernehmen-bewerten.js';
import { vergabeterminplanBehaviour } from './vergabeterminplan.js';
import { vorbemerkungenBehaviour } from './vorbemerkungen.js';
import { vorlagenbibliothekBehaviour } from './vorlagenbibliothek.js';
import { wandlerBehaviour } from './wandler.js';

export type { BlockBehaviour } from './behaviour.js';

/**
 * The behaviour of every built-in block, one file per block, named by its id. Typed by `BlockId`:
 * a block added to the engine without a behaviour file is a compile error, and so is a record
 * under another block's key.
 */
export const BEHAVIOURS: { readonly [Id in BlockId]: DefinedBehaviour<Id> } = {
  'assign-quantities': assignQuantitiesBehaviour,
  aufmassvorlage: aufmassvorlageBehaviour,
  ausgang: ausgangBehaviour,
  'ava-austausch': avaAustauschBehaviour,
  'ava-rueckimport': avaRueckimportBehaviour,
  baustelleneinrichtung: baustelleneinrichtungBehaviour,
  bauteilvorgaben: bauteilvorgabenBehaviour,
  'bericht-schreiben': berichtSchreibenBehaviour,
  'bim-pruefung': bimPruefungBehaviour,
  'claude-mcp': claudeMcpBehaviour,
  'eigene-regeln': eigeneRegelnBehaviour,
  einarbeiten: einarbeitenBehaviour,
  eingang: eingangBehaviour,
  flaechengewerke: flaechengewerkeBehaviour,
  'gaeb-tabelle': gaebTabelleBehaviour,
  liste: listeBehaviour,
  'lv-aus-pdf': lvAusPdfBehaviour,
  'lv-ausgeben': lvAusgebenBehaviour,
  geruest: geruestBehaviour,
  grundlagenregister: grundlagenregisterBehaviour,
  'herstellertexte-neutralisieren': herstellertexteNeutralisierenBehaviour,
  hinweistabelle: hinweistabelleBehaviour,
  'ifc-ansicht': ifcAnsichtBehaviour,
  'ki-lokal': kiLokalBehaviour,
  'ki-winzig': kiWinzigBehaviour,
  kostenabgleich: kostenabgleichBehaviour,
  'kostengruppen-din276': kostengruppenDin276Behaviour,
  langdock: langdockBehaviour,
  leistungsfaecher: leistungsfaecherBehaviour,
  list2lv: list2lvBehaviour,
  lv: lvBehaviour,
  'lv-morph': lvMorphBehaviour,
  'lv-qualitaet': lvQualitaetBehaviour,
  'lv-vergleich': lvVergleichBehaviour,
  lvmorph: lvmorphBehaviour,
  'mengen-aus-pdf': mengenAusPdfBehaviour,
  mengencheck: mengencheckBehaviour,
  mengenfaecher: mengenfaecherBehaviour,
  positionsfaecher: positionsfaecherBehaviour,
  'modell-lesen': modellLesenBehaviour,
  'modell-liste': modellListeBehaviour,
  modellvergleich: modellvergleichBehaviour,
  normverweise: normverweiseBehaviour,
  'pdf-kommentare': pdfKommentareBehaviour,
  'plan-ansicht-pdf': planAnsichtPdfBehaviour,
  'positionen-aus-datei': positionenAusDateiBehaviour,
  'preisdatenbank-uebernehmen': preisdatenbankUebernehmenBehaviour,
  'preise-lesen': preiseLesenBehaviour,
  preisspiegel: preisspiegelBehaviour,
  produktcheck: produktcheckBehaviour,
  projektbeschreibung: projektbeschreibungBehaviour,
  qualitaetspruefung: qualitaetspruefungBehaviour,
  schaetzpreise: schaetzpreiseBehaviour,
  stundenlohn: stundenlohnBehaviour,
  'termine-lesen': termineLesenBehaviour,
  'uebernehmen-bewerten': uebernehmenBewertenBehaviour,
  vergabeterminplan: vergabeterminplanBehaviour,
  vorbemerkungen: vorbemerkungenBehaviour,
  vorlagenbibliothek: vorlagenbibliothekBehaviour,
  wandler: wandlerBehaviour,
};

/**
 * The behaviour of a block by its definition id from stored data; `undefined` for an own block,
 * the Workflow node and its IN, a block this build does not know, or a name an object inherits.
 */
export function behaviourOf(definition: string): BlockBehaviour | undefined {
  return isBuiltInBlockId(definition) ? BEHAVIOURS[definition] : undefined;
}

/** The runner of every block whose record has one, built over the run's context, by block id. */
export function behaviourRunners(context: RunnerContext): Runners {
  return Object.fromEntries(
    Object.values(BEHAVIOURS).flatMap((record: DefinedBehaviour) =>
      record.runner ? [[record.id, record.runner(context)]] : [],
    ),
  );
}
