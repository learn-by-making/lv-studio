import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHECK_MODEL_IFC } from './fixtures/check-model.js';
import { readIds } from './ids.js';
import { checkModelOf } from './model.js';
import { checkValue } from './check.js';

const FIXTURE = readFileSync(
  new URL('./fixtures/kulturspeicher-uebergabe.ids', import.meta.url),
  'utf8',
);

const wrap = (specs: string) => `<?xml version="1.0"?>
<ids:ids xmlns:ids="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <ids:info><ids:title>Test</ids:title></ids:info>
  <ids:specifications>${specs}</ids:specifications>
</ids:ids>`;

const spec = (applicability: string, requirements: string) =>
  `<ids:specification name="S" ifcVersion="IFC4"><ids:applicability>${applicability}</ids:applicability><ids:requirements>${requirements}</ids:requirements></ids:specification>`;

const DOOR =
  '<ids:entity><ids:name><ids:simpleValue>IFCDOOR</ids:simpleValue></ids:name></ids:entity>';

describe('IDS 1.0 subset', () => {
  it('reads the example file into rules, title and IFC version', () => {
    const { regelsatz: ruleSet, ifcVersionen: ifcVersions } = readIds(FIXTURE);
    expect(ruleSet.name).toBe('Kulturspeicher Kranhafen – Übergabe an LV');
    expect(ruleSet.herkunft).toBe('ids');
    expect(ifcVersions).toEqual(['IFC4']);
    expect(ruleSet.regeln.map((r) => r.parameter.vorlage)).toEqual([
      'werte',
      'eigenschaft',
      'werte',
      'klassifikation',
      'eigenschaft',
      'werte',
    ]);
  });

  it('reports every unsupported facet, and skips a specification it cannot select exactly', () => {
    const { nichtUnterstuetzt: notSupported, regelsatz: ruleSet } = readIds(FIXTURE);
    expect(
      notSupported.filter((n) => n.folge === 'spezifikation').map((n) => n.facette),
    ).toEqual(['entity']);
    expect(notSupported.find((n) => n.facette === 'partOf')?.folge).toBe('anforderung');
    expect(notSupported.some((n) => n.grund.includes('minOccurs'))).toBe(true);
    expect(ruleSet.regeln.some((r) => r.titel.startsWith('Wände'))).toBe(false);
  });

  it('maps cardinality: required with value → „fehlt", optional → „erlaubt", prohibited → „nicht vorhanden"', () => {
    const { regelsatz: ruleSet } = readIds(
      wrap(
        spec(
          DOOR,
          `<ids:property><ids:propertySet><ids:simpleValue>P</ids:simpleValue></ids:propertySet><ids:baseName><ids:simpleValue>A</ids:simpleValue></ids:baseName><ids:value><ids:simpleValue>x</ids:simpleValue></ids:value></ids:property>
           <ids:property cardinality="optional"><ids:propertySet><ids:simpleValue>P</ids:simpleValue></ids:propertySet><ids:baseName><ids:simpleValue>B</ids:simpleValue></ids:baseName><ids:value><ids:simpleValue>y</ids:simpleValue></ids:value></ids:property>
           <ids:property cardinality="prohibited"><ids:propertySet><ids:simpleValue>P</ids:simpleValue></ids:propertySet><ids:baseName><ids:simpleValue>C</ids:simpleValue></ids:baseName></ids:property>`,
        ),
      ),
    );
    expect(ruleSet.regeln.map((r) => r.parameter)).toEqual([
      {
        vorlage: 'werte',
        klassen: ['IFCDOOR'],
        feld: 'eig:P.A',
        bedingung: { art: 'liste', werte: ['x'] },
        fehlend: 'fehlt',
      },
      {
        vorlage: 'werte',
        klassen: ['IFCDOOR'],
        feld: 'eig:P.B',
        bedingung: { art: 'liste', werte: ['y'] },
        fehlend: 'erlaubt',
      },
      {
        vorlage: 'eigenschaft',
        klassen: ['IFCDOOR'],
        feld: 'eig:P.C',
        erwartung: 'nichtVorhanden',
      },
    ]);
  });

  it('reads bounds as a range and booleans as „ja"/„nein"', () => {
    const { regelsatz: ruleSet } = readIds(
      wrap(
        spec(
          DOOR,
          `<ids:property dataType="IFCBOOLEAN"><ids:propertySet><ids:simpleValue>Pset_DoorCommon</ids:simpleValue></ids:propertySet><ids:baseName><ids:simpleValue>IsExternal</ids:simpleValue></ids:baseName><ids:value><ids:simpleValue>false</ids:simpleValue></ids:value></ids:property>
           <ids:attribute><ids:name><ids:simpleValue>OverallWidth</ids:simpleValue></ids:name><ids:value><xs:restriction base="xs:double"><xs:minExclusive value="0.8"/><xs:maxInclusive value="2"/></xs:restriction></ids:value></ids:attribute>`,
        ),
      ),
    );
    expect(ruleSet.regeln[0]?.parameter).toMatchObject({
      bedingung: { art: 'liste', werte: ['nein'] },
    });
    expect(ruleSet.regeln[1]?.parameter).toMatchObject({
      feld: 'attr:OverallWidth',
      bedingung: {
        art: 'bereich',
        min: 0.8,
        max: 2,
        minInklusiv: false,
        maxInklusiv: true,
        einheit: '',
      },
    });
  });

  it('turns property applicability into a criterion for selectElements', () => {
    const { regelsatz: ruleSet } = readIds(
      wrap(
        spec(
          `${DOOR}<ids:property><ids:propertySet><ids:simpleValue>Pset_DoorCommon</ids:simpleValue></ids:propertySet><ids:baseName><ids:simpleValue>FireRating</ids:simpleValue></ids:baseName><ids:value><ids:simpleValue>T30</ids:simpleValue></ids:value></ids:property>`,
          '<ids:attribute><ids:name><ids:simpleValue>Tag</ids:simpleValue></ids:name></ids:attribute>',
        ),
      ),
    );
    expect(ruleSet.regeln[0]?.parameter).toMatchObject({
      auswahl: [{ field: 'pset:Pset_DoorCommon.FireRating', operator: 'ist', values: ['T30'] }],
    });
  });

  it('an attribute the reader does not name is reported, never guessed', () => {
    const { regelsatz: ruleSet, nichtUnterstuetzt: notSupported } = readIds(
      wrap(
        spec(
          DOOR,
          '<ids:attribute><ids:name><ids:simpleValue>LongName</ids:simpleValue></ids:name></ids:attribute>',
        ),
      ),
    );
    expect(ruleSet.regeln).toEqual([]);
    expect(notSupported[0]?.grund).toContain('LongName');
  });

  it('a pattern in the applicability skips the specification', () => {
    const { regelsatz: ruleSet, nichtUnterstuetzt: notSupported } = readIds(
      wrap(
        spec(
          '<ids:entity><ids:name><xs:restriction base="xs:string"><xs:pattern value="IFCDOOR|IFCWINDOW"/></xs:restriction></ids:name></ids:entity>',
          '<ids:attribute><ids:name><ids:simpleValue>Name</ids:simpleValue></ids:name></ids:attribute>',
        ),
      ),
    );
    expect(ruleSet.regeln).toEqual([]);
    expect(notSupported[0]?.folge).toBe('spezifikation');
  });

  it('runs against the model and finds the planted defects', () => {
    const report = checkValue(
      readIds(FIXTURE).regelsatz,
      checkModelOf(CHECK_MODEL_IFC, 'Pruefmuster.ifc'),
    );
    const lines = report.ergebnisse.map(
      (e) => `${e.regelId}:${e.element.name || e.element.globalId}:${e.befund}`,
    );
    expect(lines).toContain('TUER-01-1:T-E02:fehlt');
    expect(lines).toContain('TUER-01-3:T-E02:abweichend'); // ClearWidth 0,885 < 0,9
    expect(lines).toContain('RAUM-01-1:E.02:fehlt');
    expect(lines).not.toContain('TUER-01-4:T-E02:fehlt'); // classified via its type
  });

  it('refuses a file that is not IDS', () => {
    expect(() => readIds('<Markup/>')).toThrow(/Keine IDS-Datei/);
  });
});
