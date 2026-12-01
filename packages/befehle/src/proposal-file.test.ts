import { describe, expect, it } from 'vitest';
import { execute } from './dispatcher.js';
import { testContext } from './test-data.js';
import type { CommandProposal } from './types.js';
import {
  PROPOSAL_FILE_FORMAT,
  PROPOSAL_FILE_SCHEMA,
  readProposals,
  writeProposalFile,
} from './proposal-file.js';

const PROJECT = { id: 'lindenhof', name: 'Bürohaus Lindenhof', datei: 'Lindenhof.lvprojekt' };

function entry(
  command: string,
  inputs: Record<string, unknown>,
  extra: Record<string, unknown> = {},
) {
  return {
    befehl: command,
    eingaben: inputs,
    quelle: { pfad: 'claude-mcp', modell: '' },
    am: '2026-10-22T10:00:00.000Z',
    status: 'offen',
    ...extra,
  };
}

function file(proposals: unknown[]): string {
  return JSON.stringify({ format: PROPOSAL_FILE_FORMAT, projekt: PROJECT, vorschlaege: proposals });
}

const SHORT_LIMIT = { oz: '01.0010', text: 'Linoleum 2,5 mm inkl. Untergrund', begruendung: 'kürzer' };

describe('proposal file lvstudio-vorschlaege/1: untrusted input, checked again', () => {
  it('reads valid proposals as open ones for the review list', () => {
    const r = readProposals(file([entry('vorschlag_kurztext', SHORT_LIMIT)]), {
      lesen: testContext().lesen,
    });
    expect(r.ok).toBe(true);
    expect(r.projekt).toBe('Bürohaus Lindenhof');
    expect(r.vorschlaege).toHaveLength(1);
    expect(r.vorschlaege[0]).toMatchObject({
      status: 'offen',
      quelle: { pfad: 'claude-mcp' },
      ziel: { ref: '01.0010' },
    });
    expect(r.text).toBe('1 Vorschläge zur Prüfung');
  });

  it('refuses a file with the wrong marker or broken JSON as a whole', () => {
    const read = testContext().lesen;
    expect(readProposals('{', { lesen: read }).ok).toBe(false);
    expect(
      readProposals(JSON.stringify({ format: 'gbn/8', vorschlaege: [] }), { lesen: read }).grund,
    ).toMatch(/keine Vorschlagsdatei/);
  });

  it('refuses an entry that asks for something an AI may not do, and reports it', () => {
    const r = readProposals(
      file([
        entry('menge_setzen', { oz: '01.0010', menge: 0, grund: 'Claude meint' }),
        entry('exportieren', { format: 'x83' }),
        entry('vorschlag_kurztext', SHORT_LIMIT),
      ]),
      { lesen: testContext().lesen },
    );
    expect(r.vorschlaege).toHaveLength(1);
    expect(r.abgewiesen.map((a) => a.nr)).toEqual([1, 2]);
    expect(r.abgewiesen[0]?.grund).toMatch(/nur für Menschen/);
    expect(r.text).toBe('1 Vorschläge zur Prüfung · 2 abgewiesen');
  });

  it('refuses a decided status, a person as source, a read command and a claim that does not match its inputs', () => {
    const r = readProposals(
      file([
        entry('vorschlag_kurztext', SHORT_LIMIT, { status: 'angenommen' }),
        entry('vorschlag_kurztext', SHORT_LIMIT, { quelle: { pfad: 'mensch', modell: '' } }),
        entry('lv_lesen', {}),
        entry('vorschlag_kurztext', SHORT_LIMIT, { wert: 'etwas anderes' }),
        entry('vorschlag_kurztext', { oz: '99.9999', text: 'x', begruendung: 'gibt es nicht' }),
      ]),
      { lesen: testContext().lesen },
    );
    expect(r.vorschlaege).toHaveLength(0);
    expect(r.abgewiesen.map((a) => a.grund)).toEqual([
      expect.stringMatching(/annehmen und ablehnen kann nur der Planer/),
      expect.stringMatching(/Ohne gültige Quelle/),
      expect.stringMatching(/erzeugt keinen Vorschlag/),
      expect.stringMatching(/Wert passt nicht/),
      expect.stringMatching(/Keine Position 99\.9999/),
    ]);
  });

  it('dedupes within the file and against the review list', () => {
    const ctx = testContext();
    const firstOnly = readProposals(
      file([entry('vorschlag_kurztext', SHORT_LIMIT), entry('vorschlag_kurztext', SHORT_LIMIT)]),
      { lesen: ctx.lesen },
    );
    expect(firstOnly.vorschlaege).toHaveLength(1);
    expect(firstOnly.doppelt).toBe(1);
    const again = readProposals(file([entry('vorschlag_kurztext', SHORT_LIMIT)]), {
      lesen: ctx.lesen,
      vorhandene: firstOnly.vorschlaege,
    });
    expect(again.vorschlaege).toHaveLength(0);
    expect(again.doppelt).toBe(1);
  });

  it('round-trips what a live call proposed: write, read, same id', async () => {
    const ctx = testContext();
    await execute('vorschlag_kurztext', SHORT_LIMIT, { aufrufer: 'claude-mcp', ctx });
    const text = writeProposalFile(PROJECT, ctx.vorschlaege.liste());
    const r = readProposals(text, { lesen: testContext().lesen });
    expect(r.vorschlaege.map((v: CommandProposal) => v.id)).toEqual(
      ctx.vorschlaege.liste().map((v) => v.id),
    );
  });

  it('marks a proposal whose row moved on as veraltet', async () => {
    const ctx = testContext();
    await execute('vorschlag_kurztext', SHORT_LIMIT, { aufrufer: 'claude-mcp', ctx });
    const text = writeProposalFile(PROJECT, ctx.vorschlaege.liste());
    const later = testContext();
    const p = later.lesen.position('01.0010');
    if (p) p.kurztext = 'Linoleumbelag 2,5 mm';
    const r = readProposals(text, { lesen: later.lesen });
    expect(r.vorschlaege[0]?.hinweise).toContain(
      'veraltet: der Wert hat sich seit dem Vorschlag geändert',
    );
  });

  it('exports a JSON Schema whose marker and status are fixed', () => {
    expect(PROPOSAL_FILE_SCHEMA.properties.format.const).toBe('lvstudio-vorschlaege/1');
    expect(PROPOSAL_FILE_SCHEMA.properties.vorschlaege.items.properties.status.const).toBe(
      'offen',
    );
    expect(PROPOSAL_FILE_SCHEMA.properties.vorschlaege.items.required).toContain('eingaben');
  });
});
