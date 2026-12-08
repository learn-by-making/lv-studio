import { defineBlock } from '../block-id.js';

export const positionsfaecherBlock = defineBlock({
  id: 'positionsfaecher',
  name: 'Positionsfächer',
  description:
    'Spalte für Spalte entscheiden, wie aus den Zeilen einer Liste Positionen werden, mit Zulage und Positionsvorlage — noch nicht gebaut',
  family: 'POS',
  role: 'uebersetzer',
  code: 'PFA',
  help: {
    short: 'Geplant: aus den Zeilen einer Liste Positionen machen, Spalte für Spalte',
    long: 'Geplant, noch nicht gebaut: Der Planer entscheidet Spalte für Spalte, wie aus den Zeilen einer Liste Positionen werden, mit Zulage und einer Positionsvorlage, und sieht sofort, wie viele Positionen entstehen. Der Baustein lässt sich schon planen und verbinden, läuft aber nicht und liefert nichts.',
  },
  // Postponed (KA6, maintainer 08.12.2026): in Beta 2 a planned, greyed block.
  status: 'planned', // noch nicht gebaut
  inputs: ['list'],
  outputs: ['positions'],
  contains: [
    'Je Spalte der Liste: wird sie zur Position, zur Zulage, zu einem Platzhalter im Text oder bleibt sie weg',
    'Zulage mit eigener Menge und Bezug auf die Grundposition',
    'Positionsvorlage aus der Vorlagenbibliothek der eigenen Einstellungen',
    'Noch nicht gebaut: läuft nicht, liefert nichts',
  ],
});
