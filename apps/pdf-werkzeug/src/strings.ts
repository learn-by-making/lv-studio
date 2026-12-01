/** Die Wörter des PDF-Werkzeugs. Unpersönlich (0014), deutsche Zahlen. */
export const T = {
  name: 'LV-Studio PDF',
  zeile: 'Pläne ansehen, messen, markieren — offline, nichts verlässt den Rechner.',
  oeffnen: 'PDF öffnen …',
  ueber: 'Über',
  nurSitzung: 'Markierungen bleiben nur in dieser Sitzung.',
  ziehen: 'Eine PDF-Datei hierher ziehen oder öffnen.',
  kleiner: 'Verkleinern',
  groesser: 'Vergrößern',
  einpassen: 'Breite einpassen',
  zoom: (p: number) => `${p} %`,
  seiten: (n: number) => (n === 1 ? '1 Seite' : `${n} Seiten`),
  seite: (n: number) => `Seite ${n}`,
  laedt: 'Lädt …',
  fehler: (name: string, grund: string) => `${name} lässt sich nicht öffnen: ${grund}`,
  keinPdf: (name: string) => `${name} ist keine PDF-Datei.`,
};
