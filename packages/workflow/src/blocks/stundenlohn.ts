import { defineBlock } from '../block-id.js';

export const stundenlohnBlock = defineBlock({
  id: 'stundenlohn',
  name: 'Planungs- und Stundenlohnleistungen',
  description:
    'Stundenlohnarbeiten je Qualifikation, Planungsleistungen, Zulagen, Material nach Nachweis',
  family: 'POS',
  role: 'uebersetzer',
  code: 'STL',
  help: {
    short: 'Wird nicht mehr angeboten: Stundenlohn ist eine normale Position',
    long: 'Wird nicht mehr angeboten: Stundenlohnarbeiten sind normale Positionen, von Hand oder aus einer Positionsdatei an IN. Ein Projekt, das den Baustein hat, behält ihn; er legt weiter Stundenlohn je Qualifikation an. Leere Werte bleiben leer.',
  },
  status: 'retired', // ausgemustert: nicht angeboten, läuft in alten Projekten
  retiredReason:
    'Stundenlohnarbeiten sind normale Positionen: sie kommen wie jede andere Position ins LV, von Hand oder aus einer Positionsdatei an IN.',
  phase: 'uebergeordnet',
  inputs: [],
  outputs: ['positions'],
  contains: ['Stunden starten leer = Menge fehlt', 'Zuschlag nur als Langtextzeile'],
});
