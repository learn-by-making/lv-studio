import type { BlockDefinition } from './catalogue.js';

/**
 * Which Bausteine are in the Beta. `false` means „in Vorbereitung“: shown
 * italic and grey in the create dialog and the Übersicht, never offered for a new instance. A project
 * that has one keeps it and it runs as before (like a retired block, `retired.ts`). A block with
 * `available: false` is always `false` here — „noch nicht gebaut“ is „in Vorbereitung“ as well.
 *
 * One entry per catalogue block (`BLOCKS`); `beta.test.ts` fails when one is missing or extra. A
 * table of its own beside the catalogue, like `CLASSIFICATION`, so a block is ticked in or out
 * in one place. The 14 that run but have no surface in the frame are out, and so are the IFC blocks,
 * the AVA-Datenaustausch,
 * „In Preisdatenbank übernehmen“ and „Vergabeterminplan“: without their pages they show no result.
 */
export const BETA: Readonly<Record<string, boolean>> = {
  raumliste: true,
  tuerliste: true,
  einbauten: true,
  bim: false, // IFC kommt nach der Beta
  flaechengewerke: true,
  lv: true,
  mengencheck: true,
  qualitaetspruefung: false, // noch nicht gebaut
  produktcheck: true,
  aufmassvorlage: false, // läuft, im Rahmen ohne Oberfläche
  vorbemerkungen: true,
  projektbeschreibung: true,
  list2lv: true,
  mengenfaecher: true,
  leistungsfaecher: true,
  bauteilvorgaben: true,
  lvmorph: false, // noch nicht gebaut
  'eigene-regeln': true,
  'bim-pruefung': false, // IFC kommt nach der Beta
  informationsauswertung: false, // läuft, im Rahmen ohne Oberfläche
  modellvergleich: false, // läuft, im Rahmen ohne Oberfläche
  'gaeb-tabelle': true,
  'tabelle-gaeb': true,
  'ifc-tabelle': false, // läuft, im Rahmen ohne Oberfläche; IFC kommt nach der Beta
  'excel-tabelle': true,
  wandler: true,
  'kostenberechnung-lesen': true,
  herstellertexte: true,
  'leitfabrikat-liste': true,
  neutralisieren: false, // läuft, im Rahmen ohne Oberfläche
  'lv-vergleich': false, // läuft, im Rahmen ohne Oberfläche
  'uebernehmen-bewerten': false, // läuft, im Rahmen ohne Oberfläche
  'positionen-aus-datei': false, // läuft, im Rahmen ohne Oberfläche
  'assign-quantities': true,
  schaetzpreise: true,
  kostenabgleich: true,
  'ava-rueckimport': true,
  preisspiegel: true,
  'preisdatenbank-uebernehmen': false, // schreibt nur auf Klick auf der Seite Preisdatenbank, die nicht in der Beta ist
  'pdf-kommentare': true,
  hinweistabelle: true,
  einarbeiten: true,
  grundlagenregister: true,
  'plan-ansicht-pdf': true,
  'ifc-ansicht': false, // läuft, im Rahmen ohne Oberfläche; IFC kommt nach der Beta
  vergabeterminplan: false, // der Plan kommt erst über die Seite Terminplan ins Projekt, die nicht in der Beta ist
  vorlagenbibliothek: true,
  'lv-morph': false, // läuft, im Rahmen ohne Oberfläche
  'mengen-aus-pdf': true,
  'kostengruppen-din276': false, // läuft, im Rahmen ohne Oberfläche
  normverweise: false, // läuft, im Rahmen ohne Oberfläche
  'lv-qualitaet': true,
  baustelleneinrichtung: true, // ausgemustert: nicht angeboten, läuft in alten Projekten
  geruest: true, // ausgemustert: nicht angeboten, läuft in alten Projekten
  stundenlohn: true, // ausgemustert: nicht angeboten, läuft in alten Projekten
  'weitere-formate': true,
  'pdf-schreiben': true,
  'austausch-schreiben': true,
  'bericht-schreiben': true,
  'preise-lesen': false, // läuft, im Rahmen ohne Oberfläche
  'modell-lesen': false, // IFC kommt nach der Beta
  'termine-lesen': false, // läuft, im Rahmen ohne Oberfläche
  'ava-austausch': false, // AVA-Datenaustausch nicht in der Beta
  'ki-winzig': false, // noch nicht gebaut
  'ki-lokal': false, // noch nicht gebaut
  'claude-mcp': false, // noch nicht gebaut
  langdock: false, // noch nicht gebaut
  ausgang: true,
};

/** In the Beta: built, and ticked in `BETA`. An own block of the office (not in the table) is in. */
export function inBeta(def: Pick<BlockDefinition, 'id' | 'available'>): boolean {
  return def.available && (BETA[def.id] ?? true);
}

/** „In Vorbereitung“: not in the Beta — not offered for a new instance, a held one keeps running. */
export function inPreparation(def: Pick<BlockDefinition, 'id' | 'available'>): boolean {
  return !inBeta(def);
}

/**
 * The Beta's cut: what the app shows beyond the Bausteine. On, the app starts
 * in the frame without the first-start question, offers no other layout, and offers no Vergabe and no
 * Abrechnung in the plus; a project that has them opens and runs as before. Off, everything is
 * offered as before the cut: for the tests of the hidden parts and for after the Beta. The table
 * `BETA` above is not switched by it.
 */
const cut = { on: true };

/** Whether the Beta's cut is on. */
export function betaCutOn(): boolean {
  return cut.on;
}

/** Switch the cut (tests of the hidden parts; one place to lift it after the Beta). */
export function setBetaCut(on: boolean): void {
  cut.on = on;
}

/** Workflows (phases) not offered for a new instance in the Beta: Vergabe and Abrechnung. */
export const BETA_HIDDEN_PHASES: readonly string[] = ['vergabe', 'bau'];

/** Whether a Workflow of this phase may be offered for a new instance (always, with the cut off). */
export function phaseOffered(phase: string): boolean {
  return !cut.on || !BETA_HIDDEN_PHASES.includes(phase);
}
