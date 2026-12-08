import { RULESET_MARKER } from '@lv-studio/core';
import { describe, expect, it } from 'vitest';
import { fileRouteOf, gaebImportAs, jsonRouteOf, listMappingOf, listTableOf, rowsOf, tableKindOf } from './route-file.js';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('fileRouteOf', () => {
  it('sends each file to where it belongs, by its name', () => {
    expect(fileRouteOf('Musterhaus.gbn')).toBe('project');
    expect(fileRouteOf('Musterhaus.lvstudio')).toBe('project');
    expect(fileRouteOf('regeln.JSON')).toBe('json');
    expect(fileRouteOf('modell.ifc')).toBe('bim');
    expect(fileRouteOf('angebot.x83')).toBe('gaeb');
    expect(fileRouteOf('alt.d83')).toBe('gaeb');
    expect(fileRouteOf('raeume.csv')).toBe('table');
    expect(fileRouteOf('raeume.xlsm')).toBe('table');
    expect(fileRouteOf('plan.pdf')).toBe('unknown');
  });

  it('reads a file as a building model when the planner says so, but a JSON file stays JSON', () => {
    expect(fileRouteOf('modell.txt', 'bim')).toBe('bim');
    expect(fileRouteOf('modell.json', 'bim')).toBe('json');
  });
});

describe('jsonRouteOf', () => {
  it('tells a rule set, a workflow file and a project apart', () => {
    expect(jsonRouteOf(`{"x": "${RULESET_MARKER}"}`)).toBe('ruleset');
    expect(jsonRouteOf('{"format": "lvstudio-workflow"}')).toBe('workflow');
    expect(jsonRouteOf('{"rooms": []}')).toBe('project');
  });
});

describe('gaebImportAs', () => {
  it('is the LV while the project has none, a template after', () => {
    expect(gaebImportAs(0)).toBe('lv');
    expect(gaebImportAs(3)).toBe('vorlage');
  });
});

describe('tableKindOf', () => {
  it('takes the planner’s choice, then guesses from the name', () => {
    expect(tableKindOf('egal.csv', 'einbauten', true)).toBe('einbauten');
    expect(tableKindOf('Tuerliste.csv', undefined, true)).toBe('tuerliste');
    expect(tableKindOf('Einbauten.xlsx', undefined, true)).toBe('einbauten');
    expect(tableKindOf('Raumbuch.csv', undefined, true)).toBe('raumliste');
    expect(tableKindOf('Fensterliste.csv', undefined, true)).toBe('liste');
  });

  it('makes a nameless table the first room list, and asks once there are rooms', () => {
    expect(tableKindOf('daten.csv', undefined, false)).toBe('raumliste');
    expect(tableKindOf('daten.csv', undefined, true)).toBe('ask');
  });
});

describe('list tables and their columns', () => {
  it('reads a CSV and proposes the door columns, each marked low', () => {
    const csv = 'Tür-Nr;Breite;Höhe;von;nach;Typ\nT01;0,885;2,01;R1;R2;Innen\n';
    expect(rowsOf('tueren.csv', bytes(csv))[0]).toEqual(['Tür-Nr', 'Breite', 'Höhe', 'von', 'nach', 'Typ']);
    const table = listTableOf('tueren.csv', bytes(csv));
    expect(listMappingOf('tuerliste', table.header)).toEqual([
      { column: 'Tür-Nr', field: 'id', confidence: 'low' },
      { column: 'Breite', field: 'width', confidence: 'low' },
      { column: 'Höhe', field: 'height', confidence: 'low' },
      { column: 'von', field: 'roomFrom', confidence: 'low' },
      { column: 'nach', field: 'roomTo', confidence: 'low' },
      { column: 'Typ', field: 'type', confidence: 'low' },
    ]);
  });

  it('reads a dropped door list with the words of the Türliste block, Wandstärke and Zarge included', () => {
    expect(listMappingOf('tuerliste', ['Tür-Nr', 'Wandstärke', 'Zarge'])).toEqual([
      { column: 'Tür-Nr', field: 'id', confidence: 'low' },
      { column: 'Wandstärke', field: 'wallThickness', confidence: 'low' },
      { column: 'Zarge', field: 'frame', confidence: 'low' },
    ]);
  });

  it('proposes the fixture columns and leaves an unknown one empty', () => {
    expect(listMappingOf('einbauten', ['Nr', 'Bezeichnung', 'Raum', 'Anzahl', 'Farbe'])).toEqual([
      { column: 'Nr', field: 'id', confidence: 'low' },
      { column: 'Bezeichnung', field: 'kind', confidence: 'low' },
      { column: 'Raum', field: 'room', confidence: 'low' },
      { column: 'Anzahl', field: 'count', confidence: 'low' },
      { column: 'Farbe', field: '', confidence: 'none' },
    ]);
  });
});
