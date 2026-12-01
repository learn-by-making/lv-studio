import type { TakeoffTemplate, TemplateMeta } from './template.js';
import { ruleStamp, TEMPLATE_VERSION } from './template.js';

/**
 * What a module has to supply to get a template.
 *
 * Structural on purpose: this package must not depend on a module, or the
 * module contract stops being the only way in. `TakeoffBrief` from
 * `modules/flaechen` satisfies it without either side importing the other.
 */
export type TemplateSource = Pick<TakeoffTemplate, 'fields' | 'positions' | 'rules' | 'vocabulary'>;

export interface TemplateOptions {
  module: string;
  title: string;
  project?: string;
  /** Passed in, never read from the clock — so the same input renders the same file. */
  createdAt: string;
}

export function buildTemplate(source: TemplateSource, options: TemplateOptions): TakeoffTemplate {
  const meta: TemplateMeta = {
    version: TEMPLATE_VERSION,
    module: options.module,
    title: options.title,
    ...(options.project ? { project: options.project } : {}),
    createdAt: options.createdAt,
    ruleStamp: ruleStamp(source.rules),
    rulesConfirmed: source.rules.every((rule) => rule.confirmed),
  };
  return {
    meta,
    fields: [...source.fields],
    positions: [...source.positions],
    rules: [...source.rules],
    vocabulary: [...source.vocabulary],
  };
}

/** The files a template consists of, ready to write or download. */
export interface TemplateFile {
  name: string;
  /** What this file is for, shown next to the download. */
  purpose: string;
  mime: string;
  text: string;
}
