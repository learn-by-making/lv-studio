import { readFileSync } from 'node:fs';
import { readBlock } from '@lv-studio/eigene-bausteine';
import { describe, expect, it } from 'vitest';
import { buildRunners, type RunnerContext } from '../runners.js';
import type { BlockBehaviour } from './behaviour.js';
import { BEHAVIOURS, behaviourOf, behaviourRunners } from './index.js';

/** The blocks whose record has `field`, with its value. */
function withField<K extends keyof BlockBehaviour>(field: K): Record<string, BlockBehaviour[K]> {
  return Object.fromEntries(
    Object.values(BEHAVIOURS)
      .filter((b) => b[field] !== undefined)
      .map((b) => [b.id, b[field]]),
  );
}

describe('the answers the behaviour records give', () => {
  it('names the workflow kind of the blocks no template holds', () => {
    expect(withField('kind')).toEqual({
      'modell-liste': 'planning',
      liste: 'planning',
      wandler: 'planning',
      'bim-pruefung': 'planning',
      modellvergleich: 'planning',
      'plan-ansicht-pdf': 'planning',
      'ifc-ansicht': 'planning',
      list2lv: 'quantities',
      mengenfaecher: 'quantities',
      mengencheck: 'quantities',
      'mengen-aus-pdf': 'quantities',
      'assign-quantities': 'quantities',
      qualitaetspruefung: 'lv-assembly',
      produktcheck: 'lv-assembly',
      preisspiegel: 'output',
      'preisdatenbank-uebernehmen': 'output',
    });
  });

  it('keeps an empty wiring list apart from none: those blocks are laid in unwired', () => {
    for (const id of ['grundlagenregister', 'plan-ansicht-pdf', 'vergabeterminplan']) {
      expect(behaviourOf(id)?.wireTo, id).toEqual([]);
      expect(behaviourOf(id)?.wireFrom, id).toBeUndefined();
    }
    expect(behaviourOf('liste')?.wireTo).toBeUndefined();
  });

  it('names the one slot, the three Fahrplan steps and the two flags', () => {
    // The Liste (KA2) has no slot: it reads its own file or the project's loaded list. Nor has
    // „Listen → Positionen“ since KA6, nor the Mengenfächer since B5.24: they read the Liste on their wire.
    // „Modell → Liste“ (KA2.3) reads the model loaded into the project, as the BIM block did.
    expect(withField('slot')).toEqual({
      'modell-liste': 'ifc',
    });
    expect(withField('step')).toEqual({
      lv: 'mengen',
      schaetzpreise: 'schaetzpreise',
      kostenabgleich: 'abgleich-kb',
    });
    expect(withField('appliesRuleValues')).toEqual({ flaechengewerke: true });
    expect(withField('takesOverarchingInputs')).toEqual({
      baustelleneinrichtung: true,
      geruest: true,
      stundenlohn: true,
    });
  });

  it('has no record for an own block, the Workflow node, an unknown id or an inherited name', () => {
    const none = ['eigen:daemmung@1', 'workflow', 'gibt-es-nicht', 'constructor', ''];
    for (const id of none) expect(behaviourOf(id), id).toBeUndefined();
    expect(behaviourOf('ausgang')).toBe(BEHAVIOURS.ausgang);
  });
});

describe('the runners in the behaviour records', () => {
  // Only the fields the runners read; building them reads none.
  const context = {} as RunnerContext;

  it('every built-in block that runs carries its runner in its record', () => {
    expect(Object.keys(behaviourRunners(context)).sort()).toEqual(
      [
        'assign-quantities',
        'flaechengewerke',
        'leistungsfaecher',
        'list2lv',
        'lv',
        'mengencheck',
        'mengenfaecher',
        'projektbeschreibung',
        'vorbemerkungen',
        // The model blocks.
        'bim-pruefung',
        'modellvergleich',
        'modell-liste',
        // The converters.
        'gaeb-tabelle',
        'lv-aus-pdf',
        'liste',
        'wandler',
        // The Eingabe- and Ausgabe-Bausteine.
        'modell-lesen',
        'preise-lesen',
        'lv-ausgeben',
        'bericht-schreiben',
        // Pläne, IFC-Ansicht, Qualität, Vorlagen, Übergeordnet.
        'grundlagenregister',
        'plan-ansicht-pdf',
        'mengen-aus-pdf',
        'ifc-ansicht',
        'lv-qualitaet',
        'normverweise',
        'vorlagenbibliothek',
        'lv-morph',
        'baustelleneinrichtung',
        'geruest',
        'stundenlohn',
        'kostengruppen-din276',
        'termine-lesen',
        'vergabeterminplan',
        // The module blocks: Produkte, LV-Vergleich, Kosten, Rückimport, Lese-LV.
        'herstellertexte-neutralisieren',
        'produktcheck',
        'lv-vergleich',
        // NE11.3: proposes Bezugspositionen as Befunde.
        'bezugspositionen',
        'uebernehmen-bewerten',
        'positionen-aus-datei',
        'schaetzpreise',
        'kostenabgleich',
        'ava-rueckimport',
        'preisspiegel',
        'preisdatenbank-uebernehmen',
        'pdf-kommentare',
        'hinweistabelle',
        'einarbeiten',
        // AVA-Datenaustausch.
        'ava-austausch',
      ].sort(),
    );
  });

  it('the runners of the own blocks on this machine join the built-in ones, under their own ids', () => {
    const read = readBlock(
      readFileSync(new URL('../../../../beispiele/eigene-bausteine/buero-muster.tueren-zu-lv-1.0.0.lvbaustein.json', import.meta.url), 'utf8'),
    );
    if (!read.ok) throw new Error(read.error);
    const state = () => ({ ownBlockLibrary: [read.block], ownBlocksProject: [] });
    const builtIn = Object.keys(buildRunners(context)).sort();
    const withOwn = Object.keys(buildRunners({ state } as unknown as RunnerContext)).sort();
    // IN reads the files of its plugs (KA3): its runner joins the blocks'.
    expect(builtIn).toEqual([...Object.keys(behaviourRunners(context)), 'eingang'].sort());
    expect(withOwn).toEqual([...builtIn, 'eigen:buero-muster.tueren-zu-lv@1.0.0'].sort());
  });
});
