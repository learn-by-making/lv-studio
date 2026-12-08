// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import type { FoundationsRegister, RegisterEntry } from '@lv-studio/plaene';
import { beforeEach, describe, expect, it } from 'vitest';
import { useStack } from '../stack-store.js';
import { useStore } from '../store.js';

const FOLDER = fileURLToPath(
  new NodeURL('../../../../beispiele/kulturspeicher-kranhafen/post/', import.meta.url),
);
const MAILS = readdirSync(FOLDER)
  .filter((n) => n.endsWith('.eml'))
  .sort()
  .map((name) => ({ name, inhalt: new Uint8Array(readFileSync(join(FOLDER, name))) }));

const s = () => useStore.getState();
const sp = () => useStack.getState();

function entry(id: string, name: string, planKind: RegisterEntry['planart']): RegisterEntry {
  return {
    id,
    name,
    planart: planKind,
    stand: '2026-10-05',
    eingang: '2026-10-05',
    fassung: 1,
    pruefsumme: null,
    bytes: null,
    quelle: name,
    massstab: null,
    planverfasser: null,
    plannummer: null,
    index: null,
    plannummerHerkunft: null,
    pruefvermerk: null,
    verwendetVon: [],
    status: 'aktuell',
    ueberholtDurch: null,
    pfad: null,
  };
}

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null });
  useStore.setState({ postFiles: {} });
  sp().newProject('bim', 'Kulturspeicher Kranhafen', [
    'Bodenbelag',
    'Maler',
    'Trockenbau',
    'Türen',
  ]);
});

describe('Post im Projekt', () => {
  it('reads the folder into werkzeuge.post: 9 mails, 1 duplicate, no bytes in the stack', async () => {
    const r = await s().postFilesRead(MAILS);
    expect(r.ok).toBe(true);
    const p = s().mailboxNow();
    expect(p?.mails).toHaveLength(9);
    expect(p?.doppeltGezaehlt).toBe(1);
    expect(JSON.stringify(sp().stack?.tools.mailbox)).not.toContain('"roh"');
    expect(sp().stack?.log.at(-1)?.what ?? '').toContain('Post gelesen');
    // Again: nothing new.
    const second = await s().postFilesRead(MAILS);
    expect(second.ok && second.keys).toEqual([]);
  });

  it('evaluates against the stack: without open points the answers stay unassigned, nothing is applied', async () => {
    await s().postFilesRead(MAILS);
    const itemsBefore = sp().stack?.openItems.length;
    const r = s().postEvaluate();
    expect(r.ok).toBe(true);
    expect(r.ok && r.meldungen?.some((m) => m.includes('keine offenen Punkte'))).toBe(true);
    expect(s().postProposals({ art: 'antwort' })).toHaveLength(0);
    expect(s().postProposals({ art: 'nicht-zugeordnet' }).length).toBeGreaterThan(0);
    expect(s().postProposals({ art: 'neuer-punkt' }).length).toBeGreaterThan(0);
    expect(sp().stack?.openItems.length).toBe(itemsBefore);
  });

  it('adopting a question adds an open point; a note goes into the Gewerk’s Spur; unsortiert is refused', async () => {
    await s().postFilesRead(MAILS);
    s().postEvaluate();
    const question = s().postProposals({ art: 'neuer-punkt' })[0];
    const r = await s().postProposalDecide(question?.id as string, 'uebernehmen');
    expect(r.ok).toBe(true);
    expect(sp().stack?.openItems.at(-1)?.source).toBe(
      question?.art === 'neuer-punkt' ? question.punkt.source : '',
    );
    expect(
      s()
        .postProposals({ status: 'uebernommen' })
        .map((v) => v.id),
    ).toEqual([question?.id]);
    // Deciding twice is refused.
    expect((await s().postProposalDecide(question?.id as string, 'verwerfen')).ok).toBe(false);

    const note = s()
      .postProposals({ art: 'notiz', status: 'vorgeschlagen' })
      .find((v) => v.art === 'notiz' && v.spur !== null);
    expect(note).toBeDefined();
    const n = await s().postProposalDecide(note?.id as string, 'uebernehmen');
    expect(n.ok).toBe(true);
    const track = sp().stack?.tracks.find((x) => note?.art === 'notiz' && x.id === note.spur);
    expect(track?.notes.at(-1)?.text).toContain('aus E-Mail');

    const unsorted = s().postProposals({ art: 'unsortiert' })[0];
    expect((await s().postProposalDecide(unsorted?.id as string, 'uebernehmen')).ok).toBe(
      false,
    );
    expect((await s().postProposalDecide(unsorted?.id as string, 'verwerfen')).ok).toBe(
      true,
    );
  });

  it('an addition to a known Grundlage goes through the register action, beside the entry', async () => {
    const register: FoundationsRegister = {
      eintraege: [
        entry('g-raumbuch', '03_Raumbuch_Kranhafen.xlsx', 'Raumbuch'),
        entry('g-kosten', '05_Kostenberechnung_Kranhafen.xlsx', 'Kostenberechnung'),
      ],
    };
    sp().aendere((st) => ({ ...st, tools: { ...st.tools, register } }));
    const calls: { id: string; text: string }[] = [];
    const before = (s() as unknown as Record<string, unknown>).registerAdd;
    useStore.setState({
      registerAdd: (id: string, e: { text: string }) => {
        calls.push({ id, text: e.text });
        return { ok: true, keys: [id], text: 'ergänzt' };
      },
    } as never);
    try {
      await s().postFilesRead(MAILS);
      s().postEvaluate();
      const result = s().postProposals({ art: 'grundlage-ergaenzung' });
      expect(result.length).toBeGreaterThan(0);
      const r = await s().postProposalDecide(result[0]?.id as string, 'uebernehmen');
      expect(r.ok).toBe(true);
      expect(calls).toHaveLength(1);
      expect(s().postProposals({ status: 'uebernommen' })).toHaveLength(1);
    } finally {
      useStore.setState({ registerAdd: before } as never);
    }
  });

  it('files a mail under 83_Korrespondenz through the Ablage and ignores a mail only on request', async () => {
    await s().postFilesRead(MAILS);
    const mail = s().mailboxNow()?.mails[0];
    const a = await s().postFiling(mail?.schluessel as string);
    expect(a.ok).toBe(true);
    if (a.ok) {
      expect(a.entries[0]?.pfad).toMatch(/^83_Korrespondenz\/2026-10-\d\d_.+\/Nachricht\.eml$/);
    }
    expect(s().postMailIgnorieren(mail?.schluessel as string, true).ok).toBe(true);
    expect(s().mailboxNow()?.mails[0]?.status).toBe('ignoriert');
    // Without the session bytes the mail cannot be filed again.
    useStore.setState({ postFiles: {} });
    const b = await s().postFiling(mail?.schluessel as string);
    expect(b.ok).toBe(false);
  });

  it('without a stack there is no Post', async () => {
    useStack.setState({ stack: null });
    expect((await s().postFilesRead(MAILS)).ok).toBe(false);
    expect(s().mailboxNow()).toBeNull();
  });
});
