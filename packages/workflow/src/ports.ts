import type { BlockDefinition, PortKind } from './catalogue.js';
import type { Family } from './families.js';

/**
 * Every port kind belongs to one of the ten families: a wire carries the data of one family, and
 * between families only an Übersetzer leads. Every screen asks here, so a port has the same family,
 * colour and name everywhere. Every table is one kind, the Liste (`list`, KA2); every PDF and the
 * register of plans is one kind, the Dokument (`pdf`, KA3); a GAEB file is an LV (`lv`, KA3).
 */
export const PORT_FAMILY: Readonly<Record<PortKind, Family>> = {
  list: 'LIS',
  positions: 'POS',
  lv: 'LV',
  text: 'TXT',
  findings: 'BEF',
  prices: 'PRS',
  notes: 'HIN',
  model: 'BIM',
  pdf: 'PLN',
  termine: 'TRM',
};

/** The family of a port kind. */
export function portFamily(kind: PortKind): Family {
  return PORT_FAMILY[kind];
}

/** The port's own name, as a node shows it: „Liste", „Positionen" … */
export const PORT_NAME: Readonly<Record<PortKind, string>> = {
  list: 'Liste',
  positions: 'Positionen',
  lv: 'LV',
  text: 'Text',
  findings: 'Befunde',
  prices: 'Preise',
  notes: 'Hinweise',
  model: 'Modell',
  pdf: 'Dokument',
  termine: 'Termine',
};

/**
 * The five colours the Baukasten design draws ports in: Liste, Dokument, IFC, GAEB,
 * PDF. **Display only** — which ports connect is `connectionProblem()`'s decision on the port
 * kinds. Ten families would be ten colours nobody tells apart, so a family is drawn in
 * the colour of its data's shape: tables green, LV and positions blue, what people or checks write
 * as documents, the model and the plans in the colours of their files.
 */
export type PortFormat = 'liste' | 'dokument' | 'ifc' | 'gaeb' | 'pdf';

export const PORT_FORMATS: readonly PortFormat[] = ['liste', 'dokument', 'ifc', 'gaeb', 'pdf'];

export const PORT_FORMAT_LABEL: Readonly<Record<PortFormat, string>> = {
  liste: 'Liste',
  dokument: 'Dokument',
  ifc: 'IFC',
  gaeb: 'GAEB',
  pdf: 'PDF',
};

const FORMAT_OF_FAMILY: Readonly<Record<Family, PortFormat>> = {
  PLN: 'pdf',
  BIM: 'ifc',
  LIS: 'liste',
  POS: 'gaeb',
  TXT: 'dokument',
  LV: 'gaeb',
  PRS: 'liste',
  TRM: 'liste',
  HIN: 'dokument',
  BEF: 'liste',
};

/**
 * The display colour of a family: the colour of the data it outputs (Baukasten-Übersicht, decision
 * 4 — assumed). Always shown with the three letters, never alone.
 */
export function familyFormat(f: Family): PortFormat {
  return FORMAT_OF_FAMILY[f];
}

/** The display colour of a port kind, through its family. */
export function portFormat(kind: PortKind): PortFormat {
  return FORMAT_OF_FAMILY[portFamily(kind)];
}

/** „Liste", „GAEB" … for a port kind. */
export function portFormatLabel(kind: PortKind): string {
  return PORT_FORMAT_LABEL[portFormat(kind)];
}

/**
 * A file a block reads or writes at its edge. With `kind` it is a connectable port: a
 * wire of that kind feeds it, and without a wire the block reads the file it holds. Without `kind`
 * it is shown only — no block hands that file on yet. Connectable: the IFC model
 * (`model`), PDF (`pdf`), GAEB files (on `lv`), tables (`list`) and schedules (`termine`).
 */
export interface FilePort {
  /** What the file is: `IFC`, `X83`, `xlsx/csv`. */
  label: string;
  format: PortFormat;
  kind?: PortKind;
}

type WithPorts = Pick<BlockDefinition, 'inputs' | 'outputs' | 'files'>;

function fileKinds(ports: readonly FilePort[] | undefined): PortKind[] {
  return (ports ?? []).flatMap((p) => (p.kind ? [p.kind] : []));
}

/** Every kind a block can be fed: its inputs and its connectable file inputs. */
export function inputKinds(def: WithPorts): PortKind[] {
  return [...new Set([...def.inputs, ...fileKinds(def.files?.inputs)])];
}

/** Every kind a block hands on: its outputs and its connectable file outputs. */
export function outputKinds(def: WithPorts): PortKind[] {
  return [...new Set([...def.outputs, ...fileKinds(def.files?.outputs)])];
}

/** The kinds a wire from `source` into `target` can carry. */
export function sharedKinds(source: WithPorts, target: WithPorts): PortKind[] {
  const inbound = inputKinds(target);
  return outputKinds(source).filter((k) => inbound.includes(k));
}
