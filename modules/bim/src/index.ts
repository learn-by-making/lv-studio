/**
 * The BIM module.
 *
 * It produces no LV positions of its own. It produces the *room list*, in the
 * same shape the surface-trades module already consumes from a spreadsheet —
 * which is the point: rooms from a model and rooms from Excel go through one
 * generator, one set of rules and one quantity breakdown. A separate "LV from
 * IFC" module would be a second code path to keep correct, and there is no
 * reason for one.
 *
 * Usage:
 *   const data = extractRoomData(ifcText, fileName);   // IFC → room data JSON
 *   const { rooms } = mapSpacesToRooms(data);          // room data → Room[]
 *   generate({ rooms, rules, prices, templates });     // the flaechen module
 *
 * The second half is the takeoff: `elementTypes` / `elementFields` /
 * `elementTable` turn any IFC type into a plain table with the columns the
 * planner picked, which „Listen → LV" then turns into positions.
 */
export * from './complete.js';
export * from './component-facts.js';
export * from './demo-model.js';
export * from './elements.js';
export * from './exact.js';
export * from './extract.js';
export * from './lvs.js';
export * from './manifest.js';
export * from './map.js';
export * from './plan.js';
export * from './properties.js';
export * from './relations.js';
export * from './spf.js';
export * from './types.js';
