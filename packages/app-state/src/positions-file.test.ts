// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { setOverride, unlockField } from '@lv-studio/core';
import type { Project } from '@lv-studio/lv-model';
import { POSITIONS_FILE_FORMAT } from '@lv-studio/module-api';
import { beforeEach, describe, expect, it } from 'vitest';
import { blockInsert } from './kette.js';
import { useStore } from './store.js';

/**
 * „Positionen aus Datei" (0054): an outside tool's file goes through the one path — block,
 * chain, merge — and the manual layer behaves as for every module.
 */

const s = () => useStore.getState();

const row = (elementId: string, quantity: number) => ({
  subjectKind: 'bauteil',
  roomId: elementId,
  roomName: 'Luftkanal 800 x 400',
  storey: '1.OG',
  floorArea: null,
  perimeter: null,
  height: null,
  effectiveHeight: null,
  base: quantity,
  deduction: 0,
  quantity: quantity,
  elementId,
  bauabschnitt: 'BA1',
});

function file(quantity: number, extra: unknown[] = []) {
  return {
    name: 'Buerohaus_Los6.positionen.json',
    inhalt: JSON.stringify({
      format: POSITIONS_FILE_FORMAT,
      werkzeug: { name: 'bauablauf-4d' },
      titel: [{ key: '01', name: 'Luftverteilung' }],
      positionen: [
        {
          key: 'kanal',
          titleKey: '01',
          positionNumber: '0010',
          lot: '6',
          unit: 'm',
          shortText: 'Luftkanal 800 x 400 mm',
          quantity: quantity,
          contributions: [row('GUID-A', quantity / 2), row('GUID-B', quantity / 2)],
        },
        ...extra,
      ],
    }),
  };
}

const channel = () => s().project?.positions.find((p) => p.key === 'extern:bauablauf-4d:kanal');

beforeEach(() => {
  s().newProject();
});

describe('Positionen aus Datei (0054)', () => {
  it('takes the positions in through the chain: lot 6 OZ, component rows, a log line', async () => {
    const r = await s().positionsFileRead(file(20));
    if (!r.ok) throw new Error(r.grund);
    expect(r.text).toMatch(/1 Positionen von bauablauf-4d/);
    expect(channel()).toMatchObject({ oz: '6.01.0010', unit: 'm', source: { quantity: 20 } });
    expect(channel()?.contributions.map((c) => c.elementId)).toEqual(['GUID-A', 'GUID-B']);
    expect(
      s()
        .project?.log.map((l) => l.text)
        .join(' '),
    ).toMatch(/Positionsdatei gelesen: Buerohaus_Los6/);
    expect(s().moduleResults.positionsdateien[0]?.[0]).toMatchObject({
      werkzeug: 'bauablauf-4d',
      positionen: 1,
    });
  });

  it('keeps a manual quantity when the file changes, and records the conflict', async () => {
    await s().positionsFileRead(file(20));
    const p = channel();
    if (!p) throw new Error('keine Position');
    const { position } = setOverride(
      unlockField(p, 'quantity'),
      'quantity',
      22,
      'Aufmaß',
      '2026-10-28T12:00:00.000Z',
      1,
    );
    const project = s().project as Project;
    useStore.setState({
      project: {
        ...project,
        positions: project.positions.map((x) => (x.key === p.key ? position : x)),
      },
    });
    // The tool sends a new version of the same file.
    await s().positionsFileRead(file(24));
    expect(channel()?.overrides.quantity?.value).toBe(22);
    expect(channel()?.conflicts.quantity).toBeDefined();
  });

  it('names a broken position and takes the others; refuses a file that is not one', async () => {
    const r = await s().positionsFileRead(
      file(20, [{ key: 'kaputt', titleKey: '01', positionNumber: 'x', quantity: 1 }]),
    );
    expect(r.ok && r.text).toMatch(/1 nicht übernommen/);
    expect(r.ok && r.meldungen?.join(' ')).toMatch(/Nr\. 2 \(kaputt\)/);
    const no = await s().positionsFileRead({
      name: 'x.json',
      inhalt: '{"format":"anders"}',
    });
    expect(no).toMatchObject({ ok: false });
    expect(!no.ok && no.grund).toMatch(/keine Positionsdatei/);
  });
});

describe('Kostengruppe je Position (0054)', () => {
  it('a proposal is not the KG; taking it over makes it the planner’s; a set KG is kept', async () => {
    await s().positionsFileRead(
      file(20, [
        {
          key: 'rohr',
          titleKey: '01',
          positionNumber: '0020',
          lot: '6',
          unit: 'm',
          shortText: 'Luftkanal rund DN 200',
          quantity: 5,
        },
      ]),
    );
    s().costGroupKeywordsSet([{ stichwort: 'Luftkanal', kg: '431' }]);
    const r = blockInsert(s().workflow, 'kostengruppen-din276');
    useStore.setState({ workflow: r.workflow });
    await s().generateLv();
    const channelKey = 'extern:bauablauf-4d:kanal';
    const pipeKey = 'extern:bauablauf-4d:rohr';
    expect(s().costGroupPerPosition()).toEqual({ [channelKey]: null, [pipeKey]: null });

    expect(s().costGroupForPositionSet(pipeKey, '43')).toMatchObject({ ok: false });
    expect(s().costGroupForPositionSet(pipeKey, '432').ok).toBe(true);
    const u = s().costGroupProposalsAdopt();
    expect(u).toMatchObject({ ok: true, keys: [channelKey] });
    expect(u.ok && u.text).toMatch(/1 Kostengruppen-Vorschläge übernommen, 1 eigene/);
    expect(s().costGroupPerPosition()).toEqual({
      [channelKey]: { kg: '431', ebene: 'position' },
      [pipeKey]: { kg: '432', ebene: 'position' },
    });
    expect(s().costsAssignment.find((e) => e.schluessel === channelKey)?.grund).toBe(
      'Vorschlag übernommen (Stichwort)',
    );
    expect(s().project?.log.map((l) => l.text)).toContain('Kostengruppe 432 an 6.01.0020 gesetzt.');
    expect(s().costGroupForPositionSet(pipeKey, null).ok).toBe(true);
    expect(s().costGroupPerPosition()[pipeKey]).toBeNull();
  });
});

describe('Kostengruppen-Regeln je Bauteil (0054)', () => {
  const EXAMPLE = readFileSync(
    fileURLToPath(
      new NodeURL(
        '../../../beispiele/KG-Regeln_Beispiel_bauablauf-4d.kgregeln.json',
        import.meta.url,
      ),
    ),
    'utf-8',
  );
  const component = (id: string, features: Record<string, string>) => ({
    ...row(id, 1),
    merkmale: features,
  });

  it('reads the example rules marked as such; proposals from the components say so', async () => {
    const r = s().costGroupRulesRead({ name: 'Beispiel.kgregeln.json', content: EXAMPLE });
    expect(r).toMatchObject({
      ok: true,
      text: expect.stringMatching(/47 Kostengruppen-Regeln .*Beispiel/),
    });
    expect(r.ok && r.meldungen).toEqual([]);
    await s().positionsFileRead({
      name: 'Fassade.positionen.json',
      inhalt: JSON.stringify({
        format: POSITIONS_FILE_FORMAT,
        werkzeug: { name: 'bauablauf-4d' },
        positionen: [
          {
            key: 'paneel',
            titleKey: '01',
            positionNumber: '0010',
            unit: 'St',
            shortText: 'Fassadenpaneel',
            quantity: 2,
            contributions: [
              component('P1', { IfcKlasse: 'IfcPlate', PredefinedType: 'CURTAIN_PANEL' }),
              component('P2', { IfcKlasse: 'IfcPlate', PredefinedType: 'CURTAIN_PANEL' }),
            ],
          },
          {
            key: 'wand',
            titleKey: '01',
            positionNumber: '0020',
            unit: 'm²',
            shortText: 'Wand',
            quantity: 1,
            contributions: [component('W1', { IfcKlasse: 'IfcWall', LoadBearing: 'ja' })],
          },
        ],
      }),
    });
    useStore.setState({ workflow: blockInsert(s().workflow, 'kostengruppen-din276').workflow });
    await s().generateLv();
    const v = s().moduleResults.kostengruppen[0]?.ergebnis.vorschlaege;
    const panel = v?.eintraege.find((e) => e.schluessel === 'extern:bauablauf-4d:paneel');
    expect(panel?.kg).toBe('337');
    expect(panel?.grund).toMatch(/2 Bauteil\(e\).*Beispielregeln, vom Planer zu prüfen/);
    // The wall says nothing about outside/inside: no KG, and why.
    expect(v?.bauteilOffen.map((o) => o.text).join(' ')).toMatch(/außen\/innen fehlt im Modell/);
    // Confirming the example makes it the planner's.
    expect(s().costGroupRulesConfirm().ok).toBe(true);
    await s().generateLv();
    expect(
      s().moduleResults.kostengruppen[0]?.ergebnis.vorschlaege.eintraege.find(
        (e) => e.schluessel === 'extern:bauablauf-4d:paneel',
      )?.grund,
    ).toMatch(/Regeln des Planers/);
    const file = s().costGroupRulesFile();
    expect(file?.name).toMatch(/\.kgregeln\.json$/);
    expect(JSON.parse(file?.content ?? '{}')).toMatchObject({ beispiel: false });
  });

  it('refuses a file that is no rule file', () => {
    expect(s().costGroupRulesRead({ name: 'x.json', content: '{}' })).toMatchObject({ ok: false });
  });
});
