// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { priceLocks, setPrice } from '@lv-studio/core';
import { checkGaebStructure, exportGaebPriced, type GaebParty, importGaeb } from '@lv-studio/gaeb';
import { type Position, round2, shortTextOf, type Title } from '@lv-studio/lv-model';
import {
  type Bid,
  readAvaFile,
  readX84X86AsLv,
  quantityFrom,
  bidComparison,
  compare,
  apply,
} from '@lv-studio/rueckimport';
import { beforeAll, describe, expect, it } from 'vitest';
import { LINDENHOF_IDS } from './example-lindenhof.js';
import { loadExample } from './examples.js';
import { downloadFilesNow, resultContextNow } from './result-files.js';
import { useStore } from './store.js';

/**
 * The AVA round trip of 1.0: the LV goes
 * out as X83, bidders read it and send priced X84 back, LV-Studio reads them, builds the
 * Preisspiegel and the Wertung, takes the winner's prices into the LV (the award), writes the
 * contract as X86 and reads it back. At every step OZ, short text, quantity, unit, title structure
 * and price have to arrive unchanged, no position lost or doubled.
 *
 * Lindenhof (the 1.0 demo) with three simulated bidders; Nordtor with the five offers it ships.
 * With `GAEB_PROBE_OUT` the files are kept, with `GAEB_XSD_DIR` they are also checked against the
 * official XSD (`scripts/gaeb-xsd-pruefen.py`, as in `gaeb-files.test.ts`).
 */

const BEISPIELE = fileURLToPath(new NodeURL('../../../beispiele/', import.meta.url));
const SCRIPT = fileURLToPath(new NodeURL('../../../scripts/gaeb-xsd-pruefen.py', import.meta.url));
const WRITTEN = new Map<string, string>();

const party = (name: string, city: string): GaebParty => ({
  address: { name, street: 'Musterstraße 1', postCode: '12345', city },
  countryType: 'EEA',
});
const OWNER = party('Bauherr Lindenhof GmbH (fiktiv)', 'Musterstadt');
const SITE = { address: { name: 'Bürohaus Lindenhof', street: 'Lindenallee 5', postCode: '12345', city: 'Musterstadt' }, name: 'Bürohaus Lindenhof' };

/** What has to survive every step, per position, keyed by OZ. */
interface Fingerprint {
  shortText: string;
  quantity: number | null;
  unit: string;
  price: number | null;
}

function fingerprints(positions: readonly Position[]): Map<string, Fingerprint> {
  const out = new Map<string, Fingerprint>();
  for (const p of positions.filter((x) => !x.flags.isRemoved)) {
    expect(out.has(p.oz), `OZ ${p.oz} doppelt`).toBe(false);
    out.set(p.oz, { shortText: shortTextOf(p), quantity: quantityFrom(p), unit: p.unit, price: p.unitPrice });
  }
  return out;
}

const titlesOf = (titles: readonly Title[], positions: readonly Position[]) =>
  titles.filter((t) => positions.some((p) => p.title === t.key && !p.flags.isRemoved)).map((t) => `${t.key} ${t.name}`);

function checked(name: string, xml: string): string {
  expect(checkGaebStructure(xml).errors, name).toEqual([]);
  WRITTEN.set(name, xml);
  return xml;
}

/** A bidder: the X83 as the bidder's program reads it, every position priced, written as X84. */
function bid(x83: string, bidder: string, factor: number, ownPrices: Map<string, number | null>): string {
  const read = importGaeb(x83, 'LV.X83');
  const priced = read.positions.map((p, i) => ({ ...p, unitPrice: round2((ownPrices.get(p.oz) ?? 20 + i) * factor) }));
  return exportGaebPriced(priced, read.titles, {
    phase: '84',
    version: '3.3',
    projectName: read.projectName,
    bidder: party(bidder, 'Musterstadt'),
    programSystem: 'Bieterprogramm (Test)',
    date: '2026-11-20',
    bidDate: '2026-11-20',
  }).xml;
}

/**
 * The award: the winner's prices into the LV, as the app's „Übernehmen“ does (wendeAn + setPrice).
 * A price the planner set by hand comes back as a conflict, never overwritten silently; here the
 * planner takes the offer's price for each (the decision the AVA page asks for).
 */
function award(positions: readonly Position[], offer: Bid): Position[] {
  const comparison = compare(positions, offer.datei);
  const application = apply({ lvPositionen: positions, vergleich: comparison, jetzt: '2026-11-25T10:00:00Z', preisSperren: priceLocks(positions) });
  expect(application.nichtAngewendet).toEqual([]);
  expect(application.neuePositionen).toEqual([]);
  const changed = comparison.zeilen.filter((z) => z.ep.geaendert).length;
  expect(application.operationen.length + application.konflikte.length).toBe(changed);
  const prices = [
    ...application.operationen.map((op) => {
      expect(op.art).toBe('preis');
      return op.art === 'preis' ? { key: op.positionKey, wert: op.wert, grund: op.grund } : null;
    }),
    ...application.konflikte.map((k) => {
      expect(k.feld).toBe('unitPrice');
      return { key: k.positionKey, wert: k.dateiWert as number, grund: `Zuschlag an ${offer.bieter}` };
    }),
  ];
  let out = [...positions];
  for (const price of prices) {
    if (!price) continue;
    const p = out.find((x) => x.key === price.key) as Position;
    const r = setPrice(p, price.wert, price.grund, '2026-11-25T10:00:00Z');
    if ('fehler' in r) throw new Error(r.fehler);
    out = out.map((x) => (x.key === p.key ? r.position : x));
  }
  return out;
}

function afterAllFiles(): void {
  describe('the files of the round trip', () => {
    it('are kept and checked against the XSD when asked (GAEB_PROBE_OUT, GAEB_XSD_DIR)', () => {
      const keep = process.env.GAEB_PROBE_OUT;
      const xsd = process.env.GAEB_XSD_DIR;
      if (!keep && !xsd) return;
      const dir = keep ?? mkdtempSync(join(tmpdir(), 'lv-studio-ava-'));
      mkdirSync(dir, { recursive: true });
      for (const [name, xml] of WRITTEN) writeFileSync(join(dir, name), xml, 'utf8');
      if (!xsd) return;
      const run = spawnSync('python', [SCRIPT, xsd, join(dir, 'rundreise_*')], { encoding: 'utf8' });
      expect(run.stdout + run.stderr).not.toMatch(/UNGUELTIG|KEIN XML/);
      expect(run.status, run.stdout).toBe(0);
    });
  });
}

describe('AVA round trip — Lindenhof (X83 → three X84 → Preisspiegel → award → X86 → back)', () => {
  let own: { titles: readonly Title[]; positions: readonly Position[] };
  let x83: string;

  beforeAll(async () => {
    const lindenhof = join(BEISPIELE, 'lindenhof');
    const files: Record<string, Uint8Array> = {};
    for (const name of readdirSync(lindenhof)) {
      if (/\.(xlsx|x8[1-6]|ifc|csv)$/i.test(name)) files[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(lindenhof, name)));
    }
    await loadExample('lindenhof', files);
    // The LV to the bidders: X83, chosen at ⤓. Lindenhof has positions without quantity; they go
    // out without <Qty> after the warning, as for a planner who enters them in the AVA.
    const lv = downloadFilesNow(`wf-lv-assembly/${LINDENHOF_IDS.main}`, resultContextNow(), 'x83').find((z) => z.file.port === 'lv')?.file;
    if (!lv?.missingQuantity?.length) throw new Error('Lindenhof: Positionen ohne Menge erwartet');
    if (lv?.data?.kind !== 'lv') throw new Error('Lindenhof: kein Haupt-LV');
    own = { titles: lv.data.titles, positions: lv.data.positions };
    x83 = checked('rundreise_lindenhof_LV.X83', new TextDecoder().decode(lv.bytes));
    expect(useStore.getState().runReport?.ran.length).toBeGreaterThan(5);
  });

  it('runs the whole chain without losing, doubling or changing a position', () => {
    const start = fingerprints(own.positions);
    expect(start.size).toBeGreaterThan(10);
    const withoutPrice = (m: Map<string, Fingerprint>) => new Map([...m].map(([oz, f]) => [oz, { ...f, price: null }]));

    // 1. The bidder's program reads the X83: same OZ, texts, quantities (missing stays missing), units, titles.
    const atBidder = importGaeb(x83, 'LV.X83');
    expect(fingerprints(atBidder.positions)).toEqual(withoutPrice(start));
    expect(titlesOf(atBidder.titles, atBidder.positions)).toEqual(titlesOf(own.titles, own.positions));

    // 2. Three bidders send X84 back; LV-Studio reads them.
    const ownPrices = new Map([...start].map(([oz, f]) => [oz, f.price]));
    const bidders = [
      ['Bodenbau Nord (fiktiv)', 1.12],
      ['Belag & Boden Süd (fiktiv)', 0.97],
      ['Estrich West (fiktiv)', 1.05],
    ] as const;
    const offers: Bid[] = bidders.map(([name, factor], i) => {
      const file = `rundreise_lindenhof_Angebot_${i + 1}.X84`;
      const xml = checked(file, bid(x83, name, factor, ownPrices));
      const r = readAvaFile(xml, file);
      if (!r.ok) throw new Error(r.fehler);
      expect(r.datei.phase).toBe('84');
      expect(r.datei.positionen.map((p) => p.oz)).toEqual([...start.keys()]);
      for (const p of r.datei.positionen) expect(p.menge, p.oz).toBe(start.get(p.oz)?.quantity ?? null);
      // The comparison with the own LV: every position in both, nothing changed but the price.
      const v = compare(own.positions, r.datei);
      expect(v.zahlen).toMatchObject({ beide: start.size, nurDatei: 0, nurLv: 0, mengeGeaendert: 0, kurztextGeaendert: 0, langtextGeaendert: 0, einheitAbweichend: 0 });
      return { bieter: name, datei: r.datei };
    });

    // 3. Preisspiegel and Wertung: every bidder's price in its row, the cheapest first.
    const spiegel = bidComparison(own.positions, offers);
    expect(spiegel.zeilen.map((z) => z.oz)).toEqual([...start.keys()]);
    for (const z of spiegel.zeilen) {
      const base = ownPrices.get(z.oz);
      const i = [...start.keys()].indexOf(z.oz);
      expect(z.eps, z.oz).toEqual(bidders.map(([, f]) => round2((base ?? 20 + i) * f)));
      expect(z.hinweise.filter((h) => /Einheit/.test(h)), z.oz).toEqual([]);
    }
    const first = spiegel.wertung.zeilen[0];
    expect(first?.rang).toBe(1);
    expect(first?.bieter).toBe('Belag & Boden Süd (fiktiv)');
    expect(spiegel.wertung.zeilen.every((w) => w.ohnePreis === 0)).toBe(true);

    // 4. The award: the winner's prices into the own LV; nothing else changes.
    const winner = offers[first?.index ?? -1] as Bid;
    const awarded = award(own.positions, winner);
    const afterAward = fingerprints(awarded);
    for (const [oz, f] of afterAward) {
      const before = start.get(oz) as Fingerprint;
      const winnerPrice = winner.datei.positionen.find((p) => p.oz === oz)?.ep ?? null;
      expect({ ...f, price: null }, oz).toEqual({ ...before, price: null });
      expect(f.price, oz).toBe(winnerPrice);
    }

    // 5. The contract as X86, read back: everything as awarded, prices included.
    const x86 = checked(
      'rundreise_lindenhof_Auftrag.X86',
      exportGaebPriced(awarded, own.titles, {
        phase: '86',
        version: '3.3',
        projectName: 'Bürohaus Lindenhof',
        lotLabel: 'Bodenbelagarbeiten',
        owner: OWNER,
        contractor: party(winner.bieter, 'Musterstadt'),
        site: SITE,
        date: '2026-11-25',
      }).xml,
    );
    const back = readAvaFile(x86, 'Auftrag.X86');
    if (!back.ok) throw new Error(back.fehler);
    const v86 = compare(awarded, back.datei);
    expect(v86.zahlen).toMatchObject({ beide: start.size, nurDatei: 0, nurLv: 0, epGeaendert: 0, mengeGeaendert: 0, kurztextGeaendert: 0, langtextGeaendert: 0, einheitAbweichend: 0 });
    const asLv = readX84X86AsLv(x86, 'Auftrag.X86');
    expect(asLv?.phase).toBe('86');
    expect(fingerprints(asLv?.lv.positions ?? [])).toEqual(afterAward);
    expect(titlesOf(asLv?.lv.titles ?? [], asLv?.lv.positions ?? [])).toEqual(titlesOf(own.titles, own.positions));

    // 6. Re-import of the X86 into the awarded LV changes nothing.
    const again = apply({ lvPositionen: awarded, vergleich: v86, jetzt: '2026-11-26T10:00:00Z' });
    expect(again.operationen).toEqual([]);
    expect(again.konflikte).toEqual([]);
  });

  it('ships the three offers in beispiele/lindenhof as this chain writes them (13–15, demo step 8)', () => {
    const shipped = [
      ['13_Angebot_Bodenbau-Nord_Bodenbelag_Lindenhof.X84', 'rundreise_lindenhof_Angebot_1.X84'],
      ['14_Angebot_Belag-und-Boden-Sued_Bodenbelag_Lindenhof.X84', 'rundreise_lindenhof_Angebot_2.X84'],
      ['15_Angebot_Estrich-West_Bodenbelag_Lindenhof.X84', 'rundreise_lindenhof_Angebot_3.X84'],
    ] as const;
    for (const [file, written] of shipped) {
      const text = readFileSync(join(BEISPIELE, 'lindenhof', file), 'utf8');
      // The LV changed: write them anew with GAEB_PROBE_OUT and copy them over (LIESMICH.md, 13–15).
      expect(text, file).toBe(WRITTEN.get(written));
    }
  });
});

describe('AVA round trip — Nordtor (its X83 and the five offers it ships → award → X86 → back)', () => {
  const ordner = join(BEISPIELE, 'feuerwache-nordtor');
  const text = (name: string) => readFileSync(join(ordner, name), 'utf8');

  it('ranks the offers, awards the first and gets the X86 back unchanged', () => {
    const lv = importGaeb(text('01_LV_Trockenbau_Nordtor.X83'), '01_LV_Trockenbau_Nordtor.X83');
    const start = fingerprints(lv.positions);
    const offers: Bid[] = readdirSync(ordner)
      .filter((n) => /\.X84$/i.test(n))
      .map((n) => {
        const r = readAvaFile(text(n), n);
        if (!r.ok) throw new Error(r.fehler);
        return { bieter: n.replace(/^\d+_Angebot_|_Trockenbau.*$/g, ''), datei: r.datei };
      });
    expect(offers).toHaveLength(5);
    const spiegel = bidComparison(lv.positions, offers);
    expect(spiegel.zeilen.map((z) => z.oz)).toEqual([...start.keys()]);
    const first = spiegel.wertung.zeilen[0];
    expect(first?.rang).toBe(1);
    const winner = offers[first?.index ?? -1] as Bid;
    const awarded = award(lv.positions, winner);
    const afterAward = fingerprints(awarded);
    expect([...afterAward.keys()]).toEqual([...start.keys()]);
    for (const [oz, f] of afterAward) expect({ ...f, price: null }, oz).toEqual({ ...(start.get(oz) as Fingerprint), price: null });

    const x86 = checked(
      'rundreise_nordtor_Auftrag.X86',
      exportGaebPriced(awarded, lv.titles, {
        phase: '86',
        version: '3.3',
        projectName: lv.projectName,
        lotLabel: 'Trockenbauarbeiten',
        owner: party('Stadt Musterstadt (fiktiv)', 'Musterstadt'),
        contractor: party(winner.bieter, 'Musterstadt'),
        site: { address: { name: 'Feuerwache Nordtor', street: 'Nordtor 1', postCode: '12345', city: 'Musterstadt' } },
        date: '2026-11-25',
      }).xml,
    );
    const back = readAvaFile(x86, 'Auftrag.X86');
    if (!back.ok) throw new Error(back.fehler);
    const v = compare(awarded, back.datei);
    expect(v.zahlen).toMatchObject({ beide: start.size, nurDatei: 0, nurLv: 0, epGeaendert: 0, mengeGeaendert: 0, kurztextGeaendert: 0, langtextGeaendert: 0, einheitAbweichend: 0 });
    expect(fingerprints(readX84X86AsLv(x86, 'Auftrag.X86')?.lv.positions ?? [])).toEqual(afterAward);
  });
});

// Last, so that every file above is written before it runs.
afterAllFiles();
