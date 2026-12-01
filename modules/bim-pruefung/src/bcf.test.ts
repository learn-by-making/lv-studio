import { readZipStored, writeZip, writeZipCompressed } from '@lv-studio/datei';
import { describe, expect, it } from 'vitest';
import { bcfExport, readBcfStatus, readBcfStatusAsync, topicGuid } from './bcf.js';
import { CHECK_MODEL_IFC } from './fixtures/check-model.js';
import { sha1, uuidV5 } from './guid.js';
import { checkModelOf } from './model.js';
import { checkValue, setFindingStatus } from './check.js';
import { exampleRuleSets, type RuleSet } from './rule-set.js';
import { kind, children, parseXml } from './xml.js';

const [, floor] = exampleRuleSets() as [RuleSet, RuleSet];
const report = () => checkValue(floor, checkModelOf(CHECK_MODEL_IFC, 'Pruefmuster.ifc'));
const OPT = { autor: 'pruefung@example.org', datum: '2026-10-21T10:00:00Z' };
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('hashes', () => {
  it('SHA-1 and UUID v5 match their reference values', () => {
    const hex = [...sha1(new TextEncoder().encode('abc'))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    expect(hex).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(uuidV5('www.example.com', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe(
      '2ed6657d-e927-568b-95e1-2665a8aea6a2',
    );
  });
});

describe('BCF 2.1 export', () => {
  it('writes bcf.version and one folder per topic with markup and viewpoint', () => {
    const selection = report().ergebnisse.filter((e) => e.befund === 'doppelt');
    const { datei: file, themen: topics } = bcfExport(selection, OPT);
    const files = Object.entries(readZipStored(file)).map(([path, data]) => ({
      pfad: path,
      daten: data,
    }));
    expect(files.map((f) => f.pfad)).toEqual([
      'bcf.version',
      ...topics.flatMap((t) => [`${t.guid}/markup.bcf`, `${t.guid}/viewpoint.bcfv`]),
    ]);
    expect(parseXml(text(files[0]?.daten as Uint8Array)).attrs.VersionId).toBe('2.1');

    const markup = parseXml(text(files[1]?.daten as Uint8Array));
    const topic = kind(markup, 'Topic');
    expect(topic?.attrs.Guid).toBe(topics[0]?.guid);
    expect(topic?.attrs.TopicStatus).toBe('Open');
    expect(kind(topic, 'Title')?.text).toContain('Raumnummer E.02');
    expect(kind(topic, 'Priority')?.text).toBe('Critical');
    expect(kind(topic, 'CreationDate')?.text).toBe(OPT.datum);
    expect(kind(topic, 'CreationAuthor')?.text).toBe(OPT.autor);
    expect(kind(kind(markup, 'Comment'), 'Comment')?.text).toContain(
      'GlobalId: 1KSK000000000000000E02',
    );

    const vp = parseXml(text(files[2]?.daten as Uint8Array));
    const components = kind(vp, 'Components');
    // The finding's element and the other room with the same number.
    expect(children(kind(components, 'Selection'), 'Component').map((c) => c.attrs.IfcGuid)).toEqual([
      '1KSK000000000000000E02',
      '1KSK000000000000000E03',
    ]);
    expect(kind(components, 'Visibility')?.attrs.DefaultVisibility).toBe('true');
  });

  it('is deterministic: the same findings give the same bytes and GUIDs', () => {
    const a = bcfExport(report().ergebnisse, OPT);
    const b = bcfExport(report().ergebnisse, OPT);
    expect(a.datei).toEqual(b.datei);
    expect(a.themen[0]?.guid).toBe(topicGuid(report().ergebnisse[0]?.schluessel ?? ''));
  });

  it('round-trips statuses, and takes a foreign comment as the reason', () => {
    const results = report().ergebnisse;
    const [first, second] = results as [
      (typeof results)[number],
      (typeof results)[number],
    ];
    const book = setFindingStatus(
      setFindingStatus({}, first, 'akzeptiert', OPT.datum, 'Lager bleibt ohne Belag'),
      second,
      'erledigt',
      OPT.datum,
    );
    const { datei: file, themen: topics } = bcfExport([first, second], { ...OPT, status: book });

    // Another tool adds a comment to the second topic.
    const files = Object.entries(readZipStored(file)).map(([name, data]) => {
      if (name !== `${topics[1]?.guid}/markup.bcf`) return { name, daten: data };
      const xml = text(data).replace(
        '</Markup>',
        '  <Comment Guid="11111111-2222-4333-8444-555555555555"><Date>2026-10-22T09:00:00Z</Date><Author>tga@example.org</Author><Comment>Im Modell korrigiert.</Comment></Comment>\n</Markup>',
      );
      return { name, daten: new TextEncoder().encode(xml) };
    });
    const back = readBcfStatus(writeZip(files), results);
    expect(back.status[first.schluessel]).toMatchObject({ status: 'akzeptiert' });
    expect(back.status[second.schluessel]).toMatchObject({
      status: 'erledigt',
      grund: 'Im Modell korrigiert.',
      zeit: '2026-10-22T09:00:00Z',
    });
    expect(back.unbekannt).toEqual([]);
  });

  it('a topic that matches no finding is listed', () => {
    const { datei: file } = bcfExport(report().ergebnisse.slice(0, 1), OPT);
    const back = readBcfStatus(file, []);
    expect(back.unbekannt).toHaveLength(1);
    expect(back.status).toEqual({});
  });

  it('escapes XML in titles and comments', () => {
    const [first] = report().ergebnisse;
    const odd = { ...(first as NonNullable<typeof first>), text: 'A < B & "C"' };
    const { datei: file } = bcfExport([odd], OPT);
    const markup = Object.values(readZipStored(file))[1] as Uint8Array;
    expect(kind(kind(parseXml(text(markup)), 'Topic'), 'Title')?.text).toContain('A < B & "C"');
  });

  it('a compressed BCF from another tool: reported synchronously, read asynchronously', async () => {
    const results = report().ergebnisse.slice(0, 2);
    const { datei: file } = bcfExport(results, OPT);
    const packed = await writeZipCompressed(
      Object.entries(readZipStored(file)).map(([name, data]) => ({ name, daten: data })),
    );
    expect(readBcfStatus(packed, results).probleme[0]).toContain('komprimiert');
    const back = await readBcfStatusAsync(packed, results);
    expect(Object.keys(back.status)).toEqual(results.map((e) => e.schluessel));
  });
});
