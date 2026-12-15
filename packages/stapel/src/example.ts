import { acknowledge, publish } from './flow.js';
import { addHint, addNote } from './items.js';
import { createStack, setSteps } from './stack.js';
import type { ProjectStack, Step, StepState } from './types.js';

/**
 * A fictional demo stack („Bürohaus Lindenhof“) in the state the prototypes
 * show: Grundlagen done, a new room list published that the LV-Erstellung has
 * not caught up with, open steps in the Bodenbelag LV. For the apps' demo and
 * for screenshots; built only from the package's own functions (`lvprojekt/4`:
 * one LV-Erstellung per Gewerk, its workflows are nodes in its graph).
 */
export function exampleStack(now = '2026-10-02T09:00:00.000Z'): ProjectStack {
  const w = { now: now, who: 'a. muster' };
  const st = (...p: [string, string, StepState, string?][]): Step[] =>
    p.map(([id, label, state, count]) => ({ id, label, state: state, ...(count ? { count: count } : {}) }));
  let s = createStack({
    name: 'Bürohaus Lindenhof',
    template: '2d',
    trades: [
      { name: 'Bodenbelag', lotNr: '01', costGroup: '352' },
      { name: 'Maler', lotNr: '02', costGroup: '345' },
      { name: 'Trockenbau', lotNr: '03', costGroup: '342' },
    ],
    now: now,
    who: 'a. muster',
  });
  s = setSteps(
    s,
    'grundlagen',
    st(
      ['plaene', 'Pläne', 'erledigt'],
      ['raumliste', 'Raumliste', 'erledigt'],
      ['kostenberechnung', 'Kostenberechnung', 'erledigt'],
    ),
    w,
  );
  s = publish(s, {
    track: 'grundlagen',
    output: 'raeume',
    occasion: 'Raumliste Stand 02.10.',
    checksum: 'demo-1',
    at: now,
  });
  s = publish(s, {
    track: 'grundlagen',
    output: 'kostenrahmen',
    occasion: 'Kostenberechnung KG 352',
    checksum: 'demo-kb',
    at: now,
  });
  for (const g of ['bodenbelag', 'maler', 'trockenbau']) {
    s = acknowledge(s, { track: `${g}/lv-erstellung`, at: now, who: 'a. muster' });
  }
  s = setSteps(
    s,
    'bodenbelag/lv-erstellung',
    st(
      ['quellen', 'Quellen', 'erledigt', '2 von 2'],
      ['quellwerte', 'Quellwerte', 'offen', '3 zu bestätigen'],
      ['mengen', 'Mengen', 'offen', '1 Konflikt'],
      ['schaetzpreise', 'Schätzpreise', 'erledigt'],
      ['abgleich-kb', 'Abgleich KB', 'wartet'],
    ),
    w,
  );
  s = setSteps(
    s,
    'maler/lv-erstellung',
    st(['quellen', 'Quellen', 'fehlt', '0 von 2'], ['mengen', 'Mengen', 'wartet']),
    w,
  );
  s = publish(s, {
    track: 'grundlagen',
    output: 'raeume',
    occasion: 'Raumliste Stand 14.10.: 2 neu, 5 geändert',
    checksum: 'demo-2',
    at: '2026-10-14T15:00:00.000Z',
  });
  s = addNote(
    s,
    'bodenbelag/lv-erstellung',
    {
      text: 'Raum 2.06 Werkstatt: Kautschuk oder Industrieboden? Bauherr fragen.',
      kind: 'frage',
      oz: '1.01.0020',
      by: 'a. muster',
    },
    w,
  );
  s = addNote(
    s,
    'bodenbelag/lv-erstellung',
    { text: 'Farbbemusterung Linoleum vor oder nach der Vergabe?', kind: 'frage', by: 'm. weber' },
    w,
  );
  s = addNote(
    s,
    'bodenbelag/lv-erstellung',
    { text: 'Wird das Fassadengerüst vom Rohbau gestellt und übernommen?', kind: 'frage' },
    w,
  );
  s = addHint(
    s,
    {
      text: 'Positionen mit Einbauort führen. Rückfragen der Bieter lassen sich so eindeutig einem Raum zuordnen.',
      scope: 'alle',
      provenance: 'modul',
      author: 'modul',
    },
    w,
  );
  s = addHint(
    s,
    {
      text: 'Mengen aus IFC sind Nettomengen. Verschnitt gehört in den Einheitspreis, nicht in die Menge.',
      scope: { phase: 'lv-erstellung' },
      provenance: 'modul',
      author: 'modul',
    },
    w,
  );
  s = addHint(
    s,
    {
      text: 'Eigener Standard: Sockel nur bei Belagwechsel getrennt ausschreiben, sonst als Zulage.',
      scope: { track: 'bodenbelag/lv-erstellung' },
      provenance: 'eigene',
      author: 'büro',
    },
    w,
  );
  return s;
}
