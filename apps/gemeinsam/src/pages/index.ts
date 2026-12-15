/**
 * The workflow pages the frame uses by name; the rest it reaches through the page catalogue in
 * `../pages.tsx`. Only what an app imports today is listed, so a new name here is a deliberate
 * widening of what the folder offers.
 */
export { CommandPalette, type PaletteCommand } from './ai.js';
export { ItemPanel } from './items.js';
export { LoadedStands, type LoadedStandsWords } from './loaded-stands.js';
export { PlanStudioLayers, PlanStudioProperties, studioPlanDesk, studioProgramName, usePlanShown } from './plan-page.js';
export { ConverterStudioProperties, studioConverterDesk, useConverterShown } from './converter.js';
export { IfcElementProperties } from './ifc-view.js';
