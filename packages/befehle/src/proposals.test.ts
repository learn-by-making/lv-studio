import { describe, expect, it } from 'vitest';
import { execute } from './dispatcher.js';
import { classificationProblem } from './guardrails.js';
import { COMMANDS, mcpTools } from './register.js';
import { checkSchema } from './schema.js';
import { testContext } from './test-data.js';
import type { CommandProposal } from './types.js';

type Ctx = ReturnType<typeof testContext>;
const ai = (ctx: Ctx) => ({ aufrufer: 'ki-lokal' as const, ctx, modell: 'llama3.2' });
const human = (ctx: Ctx) => ({ aufrufer: 'mensch' as const, ctx });

async function propose(
  ctx: Ctx,
  command: string,
  args: Record<string, unknown>,
): Promise<CommandProposal> {
  const r = await execute(command, args, ai(ctx));
  if (!r.ok) throw new Error(r.grund);
  const v = r.vorschlaege?.[0];
  if (!v) throw new Error('kein Vorschlag');
  return v;
}

function rule(ctx: Ctx, key: string, value: number | null) {
  const r = ctx.daten.lvs['bodenbelag/mengen']?.regelwerte?.find((x) => x.schluessel === key);
  if (r) r.wert = value;
}

describe('the registry', () => {
  it('has at least 40 commands with unique, MCP-valid ids', () => {
    expect(COMMANDS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(COMMANDS.map((b) => b.id)).size).toBe(COMMANDS.length);
    for (const b of COMMANDS) expect(b.id).toMatch(/^[a-z][a-z0-9_]*$/);
  });

  it('declares every command consistently with the guard-rail table', () => {
    expect(COMMANDS.map(classificationProblem).filter(Boolean)).toEqual([]);
  });

  it('describes every command in German, with an object input schema and keywords', () => {
    for (const b of COMMANDS) {
      expect(b.beschreibung.length, b.id).toBeGreaterThan(20);
      expect(b.eingaben.type, b.id).toBe('object');
      expect(b.stichwoerter.length, b.id).toBeGreaterThan(0);
    }
  });

  it('exports MCP tools for Claude: reading and proposing, never changing', () => {
    const nameList = mcpTools().map((t) => t.name);
    expect(nameList).toContain('vorschlag_kurztext');
    expect(nameList).toContain('lv_lesen');
    for (const id of ['menge_setzen', 'exportieren', 'vorschlag_annehmen', 'positionen_loeschen']) {
      expect(nameList).not.toContain(id);
    }
    expect(mcpTools().every((t) => t.inputSchema.type === 'object')).toBe(true);
  });

  it('covers the four kinds the brief names: read, navigate, propose, human-only', () => {
    const k = (commandClass: string) => COMMANDS.filter((b) => b.klasse === commandClass).length;
    expect(k('lesen')).toBeGreaterThanOrEqual(20);
    expect(k('vorschlagen')).toBeGreaterThanOrEqual(10);
    expect(k('aendern')).toBeGreaterThanOrEqual(12);
  });
});

describe('KI-Vorschlag: a proposal is an unconfirmed value with source „ki"', () => {
  it('lands open with path, model and time, logged as the AI action, the LV untouched', async () => {
    const ctx = testContext();
    const v = await propose(ctx, 'vorschlag_kurztext', {
      oz: '01.0010',
      text: 'Linoleum 2,5 mm inkl. Untergrund',
      begruendung: 'kürzer',
    });
    expect(v).toMatchObject({
      status: 'offen',
      quelle: { pfad: 'ki-lokal', modell: 'llama3.2' },
      ziel: { art: 'kurztext', ref: '01.0010', spur: 'bodenbelag/mengen' },
    });
    expect(v.am).toMatch(/^2026-10-22T/);
    expect(v.bisher).toBe('Bodenbelag Linoleum 2,5 mm einschließlich Untergrundvorbereitung');
    expect(v.projektStand).toBe('2026-10-22T08:00:00.000Z');
    expect(ctx.lesen.position('01.0010')?.kurztext).toBe(v.bisher);
    expect(ctx.protokollEintraege[0]?.was).toMatch(
      /^KI lokal \(llama3\.2\) hat vorgeschlagen: Kurztext 01\.0010/,
    );
  });

  it('accepting is a human command: the text becomes a manual value with the AI named in the reason', async () => {
    const ctx = testContext();
    const v = await propose(ctx, 'vorschlag_kurztext', {
      oz: '01.0010',
      text: 'Linoleum 2,5 mm inkl. Untergrund',
      begruendung: 'kürzer',
    });
    const r = await execute('vorschlag_annehmen', { id: v.id }, human(ctx));
    expect(r.ok).toBe(true);
    expect(ctx.lesen.position('01.0010')).toMatchObject({
      kurztext: 'Linoleum 2,5 mm inkl. Untergrund',
      manuell: ['kurztext'],
    });
    expect(ctx.vorschlaege.liste()[0]?.status).toBe('angenommen');
    expect(
      ctx.protokollEintraege.some((e) =>
        e.was.includes('KI-Vorschlag von KI lokal (llama3.2) übernommen: kürzer'),
      ),
    ).toBe(true);
    const twice = await execute('vorschlag_annehmen', { id: v.id }, human(ctx));
    expect(twice.ok).toBe(false);
  });

  it('rejecting keeps the proposal with its reason', async () => {
    const ctx = testContext();
    const v = await propose(ctx, 'vorschlag_langtext', {
      oz: '01.0020',
      text: 'Sockelleiste aus Holz, 60 mm hoch.',
      begruendung: 'klarer',
    });
    await execute('vorschlag_ablehnen', { id: v.id, grund: 'Wortlaut des Büros' }, human(ctx));
    expect(ctx.vorschlaege.liste()[0]).toMatchObject({
      status: 'abgelehnt',
      grund: 'Wortlaut des Büros',
    });
    expect(ctx.lesen.position('01.0020')?.langtext).not.toMatch(/60 mm hoch/);
  });

  it('the same proposal twice is one proposal (stable id)', async () => {
    const ctx = testContext();
    const args = { oz: '01.0010', text: 'Linoleum 2,5 mm', begruendung: 'kurz' };
    const a = await propose(ctx, 'vorschlag_kurztext', args);
    const r = await execute('vorschlag_kurztext', args, ai(ctx));
    expect(r.ok).toBe(false);
    expect(a.id).toMatch(/^v-[0-9a-f]{8}$/);
    expect(ctx.vorschlaege.liste()).toHaveLength(1);
  });

  it('flags a number that changed instead of hiding it', async () => {
    const ctx = testContext();
    const v = await propose(ctx, 'vorschlag_kurztext', {
      oz: '01.0020',
      text: 'Sockelleiste Holz, Höhe 80 mm',
      begruendung: 'x y z',
    });
    expect(v.hinweise?.join(' ')).toMatch(/60 nicht mehr im Text.*neue Zahl 80/);
  });

  it('a proposal for another Spur names that Spur', async () => {
    const ctx = testContext();
    const v = await propose(ctx, 'vorschlag_kurztext', {
      oz: '01.0010',
      spur: 'maler/mengen',
      text: 'Dispersionsanstrich, 2-fach',
      begruendung: 'kurz',
    });
    expect(v.ziel.spur).toBe('maler/mengen');
    await execute('vorschlag_annehmen', { id: v.id }, human(ctx));
    expect(ctx.lesen.position('01.0010', 'maler/mengen')?.kurztext).toBe(
      'Dispersionsanstrich, 2-fach',
    );
    expect(ctx.lesen.position('01.0010')?.kurztext).toMatch(/^Bodenbelag Linoleum/);
  });
});

describe('Kurztext auf GAEB-Länge: the length is a rule value', () => {
  it('is refused while the rule is empty — the GAEB limit is an open question', async () => {
    const r = await execute(
      'vorschlag_kurztext_kuerzen',
      { oz: '01.0010', text: 'Linoleum 2,5 mm', begruendung: 'kürzen' },
      ai(testContext()),
    );
    expect(r).toMatchObject({ ok: false, art: 'abgelehnt' });
    if (!r.ok) expect(r.grund).toMatch(/Kurztext höchstens" ist leer/);
  });

  it('with a set limit: too long is refused, a lost number is refused, a good one passes', async () => {
    const ctx = testContext();
    rule(ctx, 'kurztextMaxLaenge', 30);
    const long = await execute(
      'vorschlag_kurztext_kuerzen',
      {
        oz: '01.0010',
        text: 'Bodenbelag Linoleum 2,5 mm einschl. Untergrund',
        begruendung: 'kürzen',
      },
      ai(ctx),
    );
    expect(long.ok).toBe(false);
    const number = await execute(
      'vorschlag_kurztext_kuerzen',
      { oz: '01.0010', text: 'Bodenbelag Linoleum', begruendung: 'kürzen' },
      ai(ctx),
    );
    expect(number.ok).toBe(false);
    if (!number.ok) expect(number.grund).toMatch(/2,5 verloren/);
    const good = await execute(
      'vorschlag_kurztext_kuerzen',
      { oz: '01.0010', text: 'Linoleum 2,5 mm inkl. Untergr.', begruendung: 'kürzen' },
      ai(ctx),
    );
    expect(good.ok).toBe(true);
  });
});

describe('the other proposal kinds keep their own rules', () => {
  it('a rule value needs a citation, and accepting it writes source „ki" with provenance', async () => {
    const ctx = testContext();
    const without = await execute(
      'vorschlag_regelwert',
      { schluessel: 'floorOpeningMinArea', wert: 0.5, begruendung: 'üblich' },
      ai(ctx),
    );
    expect(without).toMatchObject({ ok: false, art: 'eingabe' });
    const v = await propose(ctx, 'vorschlag_regelwert', {
      schluessel: 'floorOpeningMinArea',
      wert: 0.5,
      fundstelle: 'Baubeschreibung S. 4',
      begruendung: 'steht dort',
    });
    expect(v.bisher).toBe('0.1');
    await execute('vorschlag_annehmen', { id: v.id }, human(ctx));
    expect(
      ctx.lesen.regelwerte().find((r) => r.schluessel === 'floorOpeningMinArea'),
    ).toMatchObject({ wert: 0.5, quelle: 'ki', bestaetigt: false });
  });

  it('a confirmed rule value is not proposed over', async () => {
    const r = await execute(
      'vorschlag_regelwert',
      { schluessel: 'skirtingDoorWidth', wert: 1, fundstelle: 'Plan A-101', begruendung: 'x y' },
      ai(testContext()),
    );
    expect(r.ok).toBe(false);
  });

  it('a finding needs evidence and says „auffällig", never „falsch"', async () => {
    const ctx = testContext();
    const without = await execute(
      'vorschlag_befund',
      { oz: '01.0020', text: 'Sockel zu lang', belege: [], begruendung: 'x y' },
      ai(ctx),
    );
    expect(without).toMatchObject({ ok: false, art: 'eingabe' });
    const wrong = await execute(
      'vorschlag_befund',
      {
        oz: '01.0020',
        text: 'Die Menge ist falsch',
        belege: [{ label: 'Verhältnis', wert: '1,4' }],
        begruendung: 'x y',
      },
      ai(ctx),
    );
    expect(wrong.ok).toBe(false);
    const good = await execute(
      'vorschlag_befund',
      {
        oz: '01.0020',
        text: 'Sockel auffällig lang',
        belege: [{ label: 'Verhältnis', wert: '1,4' }],
        begruendung: 'x y',
      },
      ai(ctx),
    );
    expect(good.ok).toBe(true);
  });

  it('a vocabulary entry never contains a number', async () => {
    const r = await execute(
      'vorschlag_vokabel',
      { von: 'm2', nach: 'm²', begruendung: 'Schreibweise' },
      ai(testContext()),
    );
    expect(r.ok).toBe(false);
    const ok = await execute(
      'vorschlag_vokabel',
      { von: 'Kalkzementputz', nach: 'Kalkgipsputz', begruendung: 'Büro' },
      ai(testContext()),
    );
    expect(ok.ok).toBe(true);
  });

  it('a column mapping must name real columns and real fields, each field once', async () => {
    const ctx = testContext();
    const reason = 'Synonyme';
    const r1 = await execute(
      'vorschlag_spaltenzuordnung',
      { zuordnung: { Raumnummer: 'number' }, begruendung: reason },
      ai(ctx),
    );
    expect(r1.ok).toBe(false);
    const r2 = await execute(
      'vorschlag_spaltenzuordnung',
      { zuordnung: { 'Raum-Nr.': 'raumnr' }, begruendung: reason },
      ai(ctx),
    );
    expect(r2.ok).toBe(false);
    const r3 = await execute(
      'vorschlag_spaltenzuordnung',
      { zuordnung: { 'Raum-Nr.': 'number', Raumbezeichnung: 'number' }, begruendung: reason },
      ai(ctx),
    );
    expect(r3.ok).toBe(false);
    const v = await propose(ctx, 'vorschlag_spaltenzuordnung', {
      zuordnung: { 'Raum-Nr.': 'number', Bemerkung: '' },
      begruendung: reason,
    });
    await execute('vorschlag_annehmen', { id: v.id }, human(ctx));
    expect(ctx.lesen.importSpalten()?.zuordnung).toEqual({ 'Raum-Nr.': 'number', Bemerkung: '' });
  });

  it('an answer to an open point is entered only on acceptance', async () => {
    const ctx = testContext();
    const v = await propose(ctx, 'vorschlag_punkt_antwort', {
      punkt: '4',
      antwort: 'Naturstein nach Bemusterung',
      begruendung: 'Mail m1',
    });
    expect(ctx.lesen.offenePunkte()[0]?.antwort).toBeNull();
    await execute('vorschlag_annehmen', { id: v.id }, human(ctx));
    expect(ctx.lesen.offenePunkte()[0]?.antwort).toBe('Naturstein nach Bemusterung');
    const resolved = await execute(
      'vorschlag_punkt_antwort',
      { punkt: '5', antwort: 'x', begruendung: 'x y' },
      ai(ctx),
    );
    expect(resolved.ok).toBe(false);
  });

  it('sorting and classifying a mail are proposals; acceptance without a project path says so', async () => {
    const ctx = testContext();
    const v = await propose(ctx, 'vorschlag_einordnung', {
      eingang: 'm1',
      art: 'frage',
      begruendung: 'Fragezeichen',
    });
    const z = await execute(
      'vorschlag_zuordnung',
      { eingang: 'm1', spur: 'gibt-es-nicht', begruendung: 'x y' },
      ai(ctx),
    );
    expect(z.ok).toBe(false);
    const r = await execute('vorschlag_annehmen', { id: v.id }, human(ctx));
    expect(r.ok && r.text).toMatch(/noch keinen Weg ins Projekt/);
  });

  it('every proposal command validates its own example input schema-wise', () => {
    for (const b of COMMANDS.filter((x) => x.klasse === 'vorschlagen')) {
      expect(checkSchema(b.eingaben, {}).length, b.id).toBeGreaterThan(0);
    }
  });
});
