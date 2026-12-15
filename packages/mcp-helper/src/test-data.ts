import { SCHEMA_VERSION } from '@lv-studio/lv-model';
import { exampleStack, type ProjectStack, serialize, setContent } from '@lv-studio/stapel';

/** A fictional position in the `.gbn` shape (gbn/23). */
function position(
  oz: string,
  short: string,
  long: string,
  quantity: number,
  unit: string,
  unitPrice: number | null,
) {
  return {
    key: `flaechen:${oz}`,
    oz,
    title: oz.split('.')[0],
    unit: unit,
    source: { shortText: short, longText: long, quantity: quantity },
    unitPrice: unitPrice,
    contributions: [],
    skipped: [],
    formula: 'Bodenfläche aus Raumliste',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    module: 'flaechen',
  };
}

/** The demo stack (Bürohaus Lindenhof) with a small Bodenbelag LV: two positions without long text. */
export function demoStack(now = '2026-10-02T09:00:00.000Z'): ProjectStack {
  const lv = {
    schemaVersion: SCHEMA_VERSION,
    name: 'Bürohaus Lindenhof — Bodenbelag',
    titles: [{ key: '01', name: 'Bodenbelagarbeiten' }],
    positions: [
      position(
        '01.0010',
        'Untergrund reinigen',
        'Untergrund von losen Teilen, Staub und Schmutz reinigen.',
        412.5,
        'm²',
        1.2,
      ),
      position('01.0020', 'Grundierung', '', 412.5, 'm²', null),
      position('01.0030', 'Linoleum 2,5 mm verlegen', '', 398.25, 'm²', 34.5),
    ],
  };
  return setContent(exampleStack(now), 'bodenbelag/lv-erstellung', lv, { now: now, who: 'a. muster' });
}

export function demoText(): string {
  return serialize(demoStack());
}
