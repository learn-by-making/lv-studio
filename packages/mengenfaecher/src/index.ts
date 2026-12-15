/**
 * Mengenfächer — one takeoff, several services.
 *
 * A wall is measured once and billed many times: its concrete in m³, its
 * formwork in m² over two faces that may be specified differently, its top and
 * bottom joints in m. „Listen → LV" turns a row into **one** quantity and has
 * no way of saying that; this does.
 *
 * It converts nothing on its own. Where a quantity has to be derived — m³ from
 * m² and a wall thickness that exists only inside „STB-Wand 25" — the factor is
 * **read out, shown, and confirmed by the planner**, once per distinct
 * designation rather than once per row. A list of three hundred walls has four
 * designations; four decisions a person can check beat three hundred a person
 * has to trust.
 *
 * Usage:
 *   const guesses = guessColumns(table);
 *   const mapping = mappingFrom(guesses);
 *   const factors = proposeFactors(valuesOfColumn(table, 'Bezeichnung'));
 *   generateQuantityFan(table, { mapping, derived: [...] });
 */
export * from './columns.js';
export * from './demo.js';
export * from './factors.js';
export * from './generate.js';
export * from './groups.js';
