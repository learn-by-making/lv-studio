import { elementTypes, readElements } from './elements.js';
import type { SpfModel } from './spf.js';

/**
 * What a Kostengruppen rule may ask about one model component (0054): its class, its
 * `PredefinedType`, and the two `Pset_*Common` flags DIN 276 groups turn on — outside or inside
 * (`IsExternal`), load-bearing or not (`LoadBearing`).
 *
 * Read, never inferred: a wall without `IsExternal` is `aussen: null`, not „innen" — which side of
 * the façade a wall sits on is a fact of the model or of nobody. „unbekannt" (`.U.`) is `null` too.
 * The element's own value wins over its type object's (`readElements` merges them so).
 */
export interface ComponentFacts {
  elementId: string;
  /** Upper case, as the file writes it: `IFCWALL`. */
  ifcKlasse: string;
  predefinedType: string | null;
  aussen: boolean | null;
  tragend: boolean | null;
}

const IS_EXTERNAL = /^pset:Pset_\w*Common\.IsExternal$/;
const IS_LOAD_BEARING = /^pset:Pset_\w*Common\.LoadBearing$/;

function yesNo(values: Map<string, string>, pattern: RegExp): boolean | null {
  for (const [key, value] of values) {
    if (!pattern.test(key)) continue;
    if (value === 'ja') return true;
    if (value === 'nein') return false;
    return null;
  }
  return null;
}

/** Facts of every component with a GlobalId, by GlobalId. Pure. */
export function componentFacts(model: SpfModel): Map<string, ComponentFacts> {
  const out = new Map<string, ComponentFacts>();
  for (const { type } of elementTypes(model)) {
    for (const e of readElements(model, type)) {
      const elementId = e.values.get('attr:GlobalId');
      if (!elementId) continue;
      const predefined = e.values.get('attr:PredefinedType');
      out.set(elementId, {
        elementId,
        ifcKlasse: type,
        predefinedType: predefined && predefined !== '' ? predefined.replace(/^\.|\.$/g, '') : null,
        aussen: yesNo(e.values, IS_EXTERNAL),
        tragend: yesNo(e.values, IS_LOAD_BEARING),
      });
    }
  }
  return out;
}
