import { readOz } from '@lv-studio/lv-model';
import { definitionsByObject } from './extract.js';
import { type SpfModel, str } from './spf.js';

/**
 * The property sets an outside tool writes to tie model components to LV positions — agreed
 * with `bauablauf-4d` (docs/bauablauf-4d-anschluss.md). The prefix `LVS_` keeps
 * them apart from buildingSMART's `Pset_`; the names are fixed here and nowhere else.
 *
 * | Set | Properties | On |
 * |---|---|---|
 * | `LVS_Bauteil` | Bauteilschluessel, Geschoss, Bauabschnitt, Seite, Schnitt | any element |
 * | `LVS_Zuordnung` | OZ (`;`-separated) | any element: the positions it feeds |
 * | `LVS_Raum` | Geschoss, Bauabschnitt, BelagBoden, Wand, Decke, Sockel, Nutzungsart | IfcSpace |
 *
 * Read, never written: which position a component feeds is the outside tool's statement, and
 * this module reports it as such. An OZ that is not `Los.Titel.Position` is kept out of the
 * index **and named** — dropped silently, a component would just look unassigned.
 */
export const LVS_PSETS = {
  bauteil: 'LVS_Bauteil',
  zuordnung: 'LVS_Zuordnung',
  raum: 'LVS_Raum',
} as const;

export const LVS_COMPONENT_FIELDS = [
  'Bauteilschluessel',
  'Geschoss',
  'Bauabschnitt',
  'Seite',
  'Schnitt',
] as const;
export const LVS_ASSIGNMENT_OZ = 'OZ' as const;
export const LVS_ROOM_FIELDS = [
  'Geschoss',
  'Bauabschnitt',
  'BelagBoden',
  'Wand',
  'Decke',
  'Sockel',
  'Nutzungsart',
] as const;

/** The field keys as `elementFields()` names them: `pset:LVS_Zuordnung.OZ`. */
export const LVS_FIELD = {
  oz: `pset:${LVS_PSETS.zuordnung}.${LVS_ASSIGNMENT_OZ}`,
  bauabschnitt: `pset:${LVS_PSETS.bauteil}.Bauabschnitt`,
} as const;

export interface LvsElement {
  /** STEP id. */
  id: number;
  globalId: string;
  /** Upper case, as the file writes it. */
  type: string;
  name: string;
  /** Readable OZ from `LVS_Zuordnung.OZ`, in the order written, without repeats. */
  oz: string[];
  /** `LVS_Bauteil` (on an IfcSpace: `LVS_Raum`) as written, empty values left out. */
  features: Record<string, string>;
}

export interface LvsAssignment {
  /** Every element that carries an LVS_ set. */
  elements: LvsElement[];
  /** OZ → GlobalIds of the elements that feed it, in file order. */
  byOz: Map<string, string[]>;
  /** What could not be read, in words: a malformed OZ, an element without a GlobalId. */
  problems: string[];
}

/** Read the `LVS_` sets of a model: which components feed which positions. Pure. */
export function lvsAssignment(model: SpfModel): LvsAssignment {
  const { properties } = definitionsByObject(model, 1);
  const elements: LvsElement[] = [];
  const byOz = new Map<string, string[]>();
  const problems: string[] = [];

  for (const [id, props] of properties) {
    const lvsSets = Object.entries(props).filter(([k]) => k.startsWith('LVS_'));
    if (lvsSets.length === 0) continue;
    const entity = model.entities.get(id);
    if (!entity) continue;
    const globalId = str(entity.attributes[0]).trim();
    const name = str(entity.attributes[2]).trim();
    const featureSet = entity.type === 'IFCSPACE' ? LVS_PSETS.raum : LVS_PSETS.bauteil;
    const features: Record<string, string> = {};
    for (const [key, value] of lvsSets) {
      const [set, ...rest] = key.split('.');
      if (set !== featureSet || value.trim() === '') continue;
      features[rest.join('.')] = value.trim();
    }

    const rawOz = props[`${LVS_PSETS.zuordnung}.${LVS_ASSIGNMENT_OZ}`] ?? '';
    const oz: string[] = [];
    for (const part of rawOz.split(';').map((t) => t.trim())) {
      if (part === '') continue;
      if (!readOz(part)) {
        problems.push(
          `${name || globalId || `#${id}`}: OZ „${part}“ in ${LVS_PSETS.zuordnung}.${LVS_ASSIGNMENT_OZ} ist keine OZ (ein bis vier Gliederungsebenen und die Position) — nicht zugeordnet.`,
        );
        continue;
      }
      if (!oz.includes(part)) oz.push(part);
    }
    if (oz.length > 0 && globalId === '') {
      problems.push(
        `#${id} ${name}: hat ${LVS_PSETS.zuordnung}.${LVS_ASSIGNMENT_OZ}, aber keine GlobalId — nicht zugeordnet.`,
      );
    } else {
      for (const o of oz) byOz.set(o, [...(byOz.get(o) ?? []), globalId]);
    }
    elements.push({ id, globalId, type: entity.type, name, oz, features });
  }

  elements.sort((a, b) => a.id - b.id);
  return { elements, byOz, problems };
}
