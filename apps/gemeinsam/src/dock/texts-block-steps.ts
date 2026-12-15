/** The steps of a block's surface (KA6.5a): visible words German, keys English. */
export const TEXTS_BLOCK_STEPS = {
  /** The accessible name of the row of steps. */
  steps: 'Schritte des Bausteins',
  /** The accessible name of the switch of the arrangement. */
  arrangement: 'Anordnung der Schritte',
  /** Tooltip and accessible name of each sign of the switch (the switch has no visible word). */
  arts: {
    reiter: 'Tabs: ein Schritt, ganze Fläche',
    neben: 'Schritte nebeneinander',
    ueber: 'Schritte übereinander',
  },
  /** The tab of a step in „nebeneinander“ and „übereinander“: a click shows or hides it. */
  toggle: (step: string) => `„${step}“ zeigen oder ausblenden`,
  /** The line between two steps, and the line inside a step between its two halves. */
  divider: 'Grenze zwischen den Schritten verschieben',
  halves: (step: string) => `Grenze in „${step}“ verschieben`,
  /** The line between two windows of a step (`StepWindows`, B5.24). */
  windows: (left: string, right: string) => `Grenze zwischen „${left}“ und „${right}“ verschieben`,
  /** A step the block names that has no surface yet (a state). */
  noContent: 'noch keine Fläche',
};
