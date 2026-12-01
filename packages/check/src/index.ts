/**
 * Quantity checks.
 *
 * It reports and it never changes. A check that could also move a number would
 * make „the check ran and the quantity is different" a sentence nobody can
 * resolve — the same reason selection lives in the BIM module and evaluation in
 * the list module, and the same reason a trade module may not write the LV.
 *
 * Usage:
 *   const result = runChecks({ positions, rules });   // → Finding[]
 *
 * Its counterpart is the derivation of several billable quantities from one
 * measured component, which *does* change numbers and therefore belongs
 * somewhere else. The ratios both of them lean on are the same ratios; sharing
 * them is a matter of one ruleset, not of one module.
 */
export * from './checks.js';
export * from './finding.js';
export * from './rules.js';
export * from './structure.js';
