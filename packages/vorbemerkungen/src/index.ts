/**
 * Vorbemerkungen — the preliminary notes in front of the positions.
 *
 * growbyneed stores, assembles and fills in the office's text blocks; it ships
 * none of its own, because the wording of a preliminary note is a professional
 * document somebody is liable for.
 *
 * What it does write are the blocks about **its own work**: which files the
 * quantities came from (name and date), which deduction values were applied
 * and which were left open, how the numbers were derived, what was skipped and
 * why. Nobody else has those facts, and a bidder is entitled to them.
 */
export * from './blocks.js';
export * from './demo.js';
export * from './generated.js';
export * from './render.js';
