/**
 * The module blocks of round 3 (decision 0040), gathered once so the store,
 * the runner registry, `modulErgebnisse` and the Arbeitsstand each spread one
 * thing. The areas themselves live in the files beside this one.
 */
import type { Runners } from '@lv-studio/workflow';
import type { ModuleContext } from '../runners-module.js';
import type { StoreState } from '../store.js';
import {
  type IfcViewResults,
  type IfcViewState,
  ifcViewActions,
  ifcViewResultsOf,
  ifcViewLoad,
  ifcViewRunners,
  ifcViewSave,
  EMPTY_IFC_VIEW_RESULTS,
} from './ifc-view.js';
import {
  EMPTY_PLANS_RESULTS,
  type PlansResults,
  type PlansState,
  plansActions,
  plansResultsOf,
  plansLoad,
  plansRunners,
  plansSave,
} from './plans.js';
import {
  EMPTY_POST_RESULTS,
  type PostResults,
  type PostState,
  postActions,
  postResultsOf,
  postLoad,
  postRunners,
  postSave,
} from './post.js';
import {
  EMPTY_PRODUCT_MATRIX_RESULTS,
  type ProductMatrixResults,
  type ProductMatrixState,
  productMatrixActions,
  productMatrixResultsOf,
  productMatrixLoad,
  productMatrixRunners,
  productMatrixSave,
} from './product-matrix.js';
import {
  EMPTY_QUALITY_RESULTS,
  type QualityResults,
  type QualityState,
  qualityActions,
  qualityResultsOf,
  qualityLoad,
  qualityRunners,
  qualitySave,
} from './quality.js';
import type { ResultValues, Read, SetState } from './typen.js';
import {
  EMPTY_OVERARCHING_RESULTS,
  type OverarchingResults,
  type OverarchingState,
  overarchingActions,
  overarchingResultsOf,
  overarchingLoad,
  overarchingRunners,
  overarchingSave,
} from './overarching.js';
import {
  EMPTY_TEMPLATES_RESULTS,
  type TemplatesResults,
  type TemplatesState,
  templatesActions,
  templatesResultsOf,
  templatesLoad,
  templatesRunners,
  templatesSave,
} from './templates.js';

export interface M3State
  extends PlansState,
    IfcViewState,
    QualityState,
    TemplatesState,
    OverarchingState,
    ProductMatrixState,
    PostState {}

export function m3Actions(set: SetState, get: Read): M3State {
  return {
    ...plansActions(set, get),
    ...ifcViewActions(set, get),
    ...qualityActions(set, get),
    ...templatesActions(set, get),
    ...overarchingActions(set, get),
    ...productMatrixActions(set, get),
    ...postActions(set, get),
  };
}

export function m3Runners(context: ModuleContext): Runners {
  return {
    ...plansRunners(context),
    ...ifcViewRunners(context),
    ...qualityRunners(context),
    ...templatesRunners(context),
    ...overarchingRunners(context),
    ...productMatrixRunners(context),
    ...postRunners(context),
  };
}

export interface M3Results
  extends PlansResults,
    IfcViewResults,
    QualityResults,
    TemplatesResults,
    OverarchingResults,
    ProductMatrixResults,
    PostResults {}

export const EMPTY_M3_RESULTS: M3Results = {
  ...EMPTY_PLANS_RESULTS,
  ...EMPTY_IFC_VIEW_RESULTS,
  ...EMPTY_QUALITY_RESULTS,
  ...EMPTY_TEMPLATES_RESULTS,
  ...EMPTY_OVERARCHING_RESULTS,
  ...EMPTY_PRODUCT_MATRIX_RESULTS,
  ...EMPTY_POST_RESULTS,
};

export function m3ResultsOf(values: ResultValues): M3Results {
  return {
    ...plansResultsOf(values),
    ...ifcViewResultsOf(values),
    ...qualityResultsOf(values),
    ...templatesResultsOf(values),
    ...overarchingResultsOf(values),
    ...productMatrixResultsOf(values),
    ...postResultsOf(values),
  };
}

/** `arbeitsstand.m3`: one entry per area that has something to keep. */
export type M3WorkState = Partial<
  Record<
    'plaene' | 'ifcAnsicht' | 'qualitaet' | 'vorlagen' | 'uebergeordnet' | 'produktmatrix' | 'post',
    unknown
  >
>;

export function m3Save(s: StoreState): M3WorkState | undefined {
  const parts: M3WorkState = {
    plaene: plansSave(s),
    ifcAnsicht: ifcViewSave(s),
    qualitaet: qualitySave(s),
    vorlagen: templatesSave(s),
    uebergeordnet: overarchingSave(s),
    produktmatrix: productMatrixSave(s),
    post: postSave(s),
  };
  const there = Object.entries(parts).filter(([, v]) => v !== undefined);
  return there.length > 0 ? (Object.fromEntries(there) as M3WorkState) : undefined;
}

export function m3Load(a: M3WorkState | undefined): Partial<StoreState> {
  const m = a ?? {};
  return {
    ...plansLoad(m.plaene),
    ...ifcViewLoad(m.ifcAnsicht),
    ...qualityLoad(m.qualitaet),
    ...templatesLoad(m.vorlagen),
    ...overarchingLoad(m.uebergeordnet),
    ...productMatrixLoad(m.produktmatrix),
    ...postLoad(m.post),
  };
}

export * from './ifc-view.js';
export * from './plans.js';
export * from './post.js';
export * from './product-matrix.js';
export * from './quality.js';
export type { ExampleHelp, ResultValues, StackAccess } from './typen.js';
export { tagged } from './typen.js';
export * from './overarching.js';
export * from './templates.js';
