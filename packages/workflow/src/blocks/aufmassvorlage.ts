import { defineBlock } from '../block-id.js';

export const aufmassvorlageBlock = defineBlock({
  id: 'aufmassvorlage',
  name: 'Messliste',
  description: 'Vorgeben, was gemessen werden muss',
  family: 'LIS',
  role: 'uebersetzer',
  code: 'AMV',
  help: {
    short: 'Vorgeben, was auf der Baustelle gemessen werden muss',
    long: 'Erzeugt eine Messliste mit Spalten aus den Positionen und den erlaubten Schreibweisen der Beläge. Die Datei trägt eine Kennung, damit sie ausgefüllt ohne Spaltenraten zurückkommt. Gemessen wird draußen, gerechnet hier.',
  },
  // A file goes out.
  stationGroup: {
    group: 'ausgabe',
    reason: 'Writes a template file for someone to fill in and send back; it has no ports.',
  },
  status: 'preparation', // läuft, im Rahmen ohne Oberfläche
  inputs: [],
  outputs: [],
  contains: [
    'Spalten aus den Positionen abgeleitet',
    'Anleitung zum Ausdrucken',
    'Erlaubte Schreibweisen der Beläge',
    'Rückimport ohne Spaltenraten',
  ],
});
