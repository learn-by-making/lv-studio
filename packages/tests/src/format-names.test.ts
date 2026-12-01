import { readFileSync } from 'node:fs';
import { GBN18_RENAMES, GBN18_WORK_STATE_RENAMES } from '@lv-studio/lv-model';
import { LVPROJEKT3_RENAMES } from '@lv-studio/stapel';
import { describe, expect, it } from 'vitest';

/**
 * The rename tables of the format step are written twice: as the maps `rename-batch.mjs` renamed the
 * code with (`scripts/rename/maps/format-*.json`), and as the tables the migration renames old files
 * with (`packages/lv-model/src/format-names.ts`). If they drift apart, the code reads a field the
 * migration never writes. This test keeps them the same.
 */

type Tables = Record<string, Record<string, string>>;

function typeMembers(map: string): Tables {
  const url = new URL(`../../../scripts/rename/maps/${map}`, import.meta.url);
  return (JSON.parse(readFileSync(url, 'utf8')) as { typeMembers: Tables }).typeMembers;
}

describe('the gbn/18 rename tables match the maps the code was renamed with', () => {
  it('GBN18_RENAMES is the typeMembers of format-lv-model.json', () => {
    expect(GBN18_RENAMES).toEqual(typeMembers('format-lv-model.json'));
  });

  it('GBN18_WORK_STATE_RENAMES is format-app-state.json, format-source-values.json and format-workflow-facts.json', () => {
    const app = typeMembers('format-app-state.json');
    const sourceValues = typeMembers('format-source-values.json');
    const facts = typeMembers('format-workflow-facts.json');
    const W = GBN18_WORK_STATE_RENAMES;
    expect(W.WorkState).toEqual(app.WorkState);
    expect(W.SavedFile).toEqual(app.SavedFile);
    expect(W.LvOptions).toEqual(app.LvOptions);
    // `ModuleFacts` in the map also holds the members of its inline `costCheck`, the table keeps them apart.
    const { zustand, zahl, ...moduleFacts } = app.ModuleFacts ?? {};
    expect(W.ModuleFacts).toEqual(moduleFacts);
    expect(W.CostCheck).toEqual({ zustand, zahl });
    expect(W.CostCheck).toEqual(facts.WorkflowFacts);
    expect(W.SourceValuesState).toEqual(sourceValues.SourceValuesState);
    expect(W.SourceValueChange).toEqual(sourceValues.SourceValueChange);
    expect(Object.keys(W).sort()).toEqual(
      ['WorkState', 'SavedFile', 'LvOptions', 'ModuleFacts', 'CostCheck', 'SourceValuesState', 'SourceValueChange'].sort(),
    );
  });
});

describe('the lvprojekt/3 rename table matches the map the code was renamed with', () => {
  it('LVPROJEKT3_RENAMES is the stored part of format-stapel.json', () => {
    const map = typeMembers('format-stapel.json');
    const R = LVPROJEKT3_RENAMES;
    // The map keeps the tools' members inside `ProjectStack` and an inflow's ends inside `Inflow`.
    expect(map.ProjectStack).toEqual({ ...R.ProjectStack, ...R.Tools });
    expect(map.Inflow).toEqual({ ...R.Inflow, ...R.InflowEnd });
    for (const name of ['ProcessPhase', 'Trade', 'Track', 'Step', 'Output', 'Note', 'TrackHint', 'HintScope', 'OpenItem', 'Snapshot', 'LogEntry'] as const) {
      expect(R[name], name).toEqual(map[name]);
    }
    expect(Object.keys(R)).toHaveLength(15);
  });
});
