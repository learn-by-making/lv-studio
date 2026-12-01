// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { chatLoop, execute, mockAdapter, PROPOSAL_FILE_FORMAT } from '@lv-studio/befehle';
import { shortTextOf } from '@lv-studio/lv-model';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  commandContext,
  useProposals,
  proposalFileRead,
  proposalFileText,
} from './befehle-adapter.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

let clock = 0;
beforeEach(() => {
  clock = 0;
  useStack.setState({
    stack: null,
    activeTrack: null,
    loaded: null,
    message: null,
    ifcPerTrack: {},
    now: () => `2026-10-22T10:00:${String(clock++).padStart(2, '0')}.000Z`,
  });
  useStore.getState().newProject();
  useProposals.getState().set([]);
});

const s = () => useStore.getState();
const first = () => s().project?.positions.find((p) => !p.flags.isRemoved && !p.quantityMissing);

describe('befehlsKontext over useStore / useStapel', () => {
  it('reads the demo LV and its calculation path through the commands', async () => {
    await s().startDemo();
    const ctx = commandContext();
    const lv = await execute('lv_lesen', {}, { aufrufer: 'ki-lokal', ctx });
    expect(lv.ok).toBe(true);
    const p = first();
    const a = await execute(
      'aufschluesselung_lesen',
      { oz: p?.oz },
      { aufrufer: 'claude-mcp', ctx },
    );
    expect(a.ok && (a.daten as { zeilen: unknown[] }).zeilen.length).toBeGreaterThan(0);
  });

  it('an AI cannot write a quantity in the real store', async () => {
    await s().startDemo();
    const p = first();
    const before = p?.source.quantity;
    const r = await execute(
      'menge_setzen',
      { oz: p?.oz, menge: 1, grund: 'KI meint' },
      { aufrufer: 'ki-lokal', ctx: commandContext() },
    );
    expect(r.ok).toBe(false);
    expect(
      s().project?.positions.find((x) => x.key === p?.key)?.overrides.quantity,
    ).toBeUndefined();
    expect(s().project?.positions.find((x) => x.key === p?.key)?.source.quantity).toBe(before);
  });

  it('a chat proposal waits in the review list; the planner accepts it as a manual value with reason', async () => {
    await s().startDemo();
    const p = first();
    const r = await chatLoop({
      adapter: mockAdapter({ modell: 'demo' }),
      ctx: commandContext(),
      nachricht: `Formulier den Kurztext von ${p?.oz} besser: „Kurz und klar"`,
    });
    expect(r.vorschlaege).toHaveLength(1);
    const v = useProposals.getState().list[0];
    expect(v?.status).toBe('offen');
    expect(shortTextOf(s().project?.positions.find((x) => x.key === p?.key) as never)).not.toBe(
      'Kurz und klar',
    );
    const ok = await execute(
      'vorschlag_annehmen',
      { id: v?.id },
      { aufrufer: 'mensch', ctx: commandContext() },
    );
    expect(ok.ok).toBe(true);
    const after = s().project?.positions.find((x) => x.key === p?.key);
    expect(after?.overrides.shortText?.value).toBe('Kurz und klar');
    expect(after?.overrides.shortText?.reason).toMatch(
      /^KI-Vorschlag von KI lokal \(demo\) übernommen/,
    );
    expect(useProposals.getState().list[0]?.status).toBe('angenommen');
  });

  it('an accepted rule value carries source „ki" and its provenance, unconfirmed', async () => {
    await s().startDemo();
    const key = Object.keys(s().settings.rules).find((k) => {
      const r = (
        s().settings.rules as Record<string, { value: number | null; confirmed: boolean }>
      )[k];
      return r && r.value !== null && !r.confirmed;
    }) as string;
    const v = await execute(
      'vorschlag_regelwert',
      {
        schluessel: key,
        wert: 0.25,
        fundstelle: 'Baubeschreibung S. 4',
        begruendung: 'steht dort',
      },
      { aufrufer: 'ki-lokal', modell: 'qwen', ctx: commandContext() },
    );
    expect(v.ok).toBe(true);
    const id = useProposals.getState().list[0]?.id;
    await execute('vorschlag_annehmen', { id }, { aufrufer: 'mensch', ctx: commandContext() });
    const rule = (
      s().settings.rules as Record<
        string,
        { value: number; source: string; confirmed: boolean; ki?: { pfad: string; modell: string } }
      >
    )[key];
    expect(rule).toMatchObject({
      value: 0.25,
      source: 'ki',
      confirmed: false,
      ki: { path: 'ki-lokal', model: 'qwen' },
    });
  });

  it('reads a proposal file from the MCP helper, refuses what an AI may not do, and writes the list back', async () => {
    await s().startDemo();
    const p = first();
    const file = JSON.stringify({
      format: PROPOSAL_FILE_FORMAT,
      projekt: { id: 'x', name: 'Lindenhof', datei: 'x.lvprojekt' },
      vorschlaege: [
        {
          befehl: 'vorschlag_kurztext',
          eingaben: { oz: p?.oz, text: 'Neu', begruendung: 'kürzer' },
          quelle: { pfad: 'claude-mcp', modell: '' },
          am: 'x',
          status: 'offen',
        },
        {
          befehl: 'menge_setzen',
          eingaben: { oz: p?.oz, menge: 0, grund: 'weg' },
          quelle: { pfad: 'claude-mcp', modell: '' },
          am: 'x',
          status: 'offen',
        },
      ],
    });
    const r = proposalFileRead(file);
    expect(r.vorschlaege).toHaveLength(1);
    expect(r.abgewiesen).toHaveLength(1);
    expect(useProposals.getState().list).toHaveLength(1);
    expect(JSON.parse(proposalFileText()).vorschlaege).toHaveLength(1);
  });

  it('logs the AI action in the project log when there is no stack', async () => {
    await s().startDemo();
    const p = first();
    await execute(
      'vorschlag_langtext',
      { oz: p?.oz, text: 'Ein neuer Langtext.', begruendung: 'klarer' },
      { aufrufer: 'ki-lokal', modell: 'demo', ctx: commandContext() },
    );
    expect(s().project?.log[0]?.text).toMatch(/^KI lokal \(demo\) hat vorgeschlagen: Langtext/);
  });
});
