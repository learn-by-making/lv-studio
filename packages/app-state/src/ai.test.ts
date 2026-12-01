// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import type { CommandProposal } from '@lv-studio/befehle';
import { shortTextOf } from '@lv-studio/lv-model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  aiAddressProblem,
  aiLiveProblem,
  aiLiveSeparate,
  aiLiveConnect,
  aiHuman,
  openProposalsFor,
  useAiChat,
  connectionFileRead,
  proposalStale,
} from './ai.js';
import { useStore } from './store.js';

const proposal = (v: Partial<CommandProposal>): CommandProposal =>
  ({ id: 'v1', status: 'offen', ziel: { art: 'kurztext', ref: '01.0010' }, hinweise: [], ...v }) as CommandProposal;

beforeEach(() => {
  useStore.getState().newProject();
  useAiChat.setState({ entries: [], verlauf: [], laeuft: false, file: null, live: null });
});

afterEach(() => {
  aiLiveSeparate();
  vi.unstubAllGlobals();
});

describe('AI logic shared by every layout (0038, 0039)', () => {
  it('an Ollama address needs its scheme and must be this machine or the office; none means the mock', () => {
    expect(aiAddressProblem('')).toBeNull();
    expect(aiAddressProblem('127.0.0.1:11434')).toBe('ohneSchema');
    expect(aiAddressProblem('localhost:11434')).toBe('ohneSchema');
    expect(aiAddressProblem('http://127.0.0.1:11434')).toBeNull();
    expect(aiAddressProblem('https://ki.example.com')).toBe('fremd');
  });

  it('the live connection takes only the loopback address with scheme and port', () => {
    expect(aiLiveProblem('http://127.0.0.1:47011')).toBeNull();
    expect(aiLiveProblem('http://localhost:47011/')).toBeNull();
    expect(aiLiveProblem('127.0.0.1:47011')).toBe('ohneSchema');
    expect(aiLiveProblem('http://192.168.0.5:47011')).toBe('nurLokal');
    expect(aiLiveProblem('https://127.0.0.1:47011')).toBe('nurLokal');
  });

  it('reads the helper connection file (url or adresse, token), nothing else', () => {
    expect(connectionFileRead('{"url":"http://127.0.0.1:1","token":"t"}')).toEqual({ url: 'http://127.0.0.1:1', token: 't' });
    expect(connectionFileRead('{"adresse":"http://127.0.0.1:1","token":"t"}')).toEqual({ url: 'http://127.0.0.1:1', token: 't' });
    expect(connectionFileRead('{"url":"http://127.0.0.1:1"}')).toBeNull();
    expect(connectionFileRead('kein json')).toBeNull();
  });

  it('listens to the helper\'s named event „vorschlag" (Reiter listened to unnamed messages and heard nothing)', async () => {
    const sources: { url: string; arten: string[] }[] = [];
    class WrongSource {
      onerror: (() => void) | null = null;
      arten: string[] = [];
      constructor(public url: string) {
        sources.push(this);
      }
      addEventListener(kind: string) {
        this.arten.push(kind);
      }
      close() {}
    }
    vi.stubGlobal('EventSource', WrongSource);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ format: 'lvstudio-vorschlaege/1', projekt: { id: '', name: '', datei: '' }, vorschlaege: [] })));
    vi.stubGlobal('fetch', fetchMock);
    expect(await aiLiveConnect('http://127.0.0.1:47011/', 'geheim')).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:47011/vorschlaege?token=geheim');
    expect(sources[0]?.url).toBe('http://127.0.0.1:47011/ereignisse?token=geheim');
    expect(sources[0]?.arten).toContain('vorschlag');
    expect(useAiChat.getState().live).toEqual({ url: 'http://127.0.0.1:47011', state: 'verbunden' });
    // a refused address does not even ask
    expect(await aiLiveConnect('http://10.0.0.1:47011', 'geheim')).toBe('nurLokal');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a failed connection says why, as a state', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 401 })));
    await aiLiveConnect('http://127.0.0.1:47011', 'falsch');
    expect(useAiChat.getState().live).toEqual({ url: 'http://127.0.0.1:47011', state: 'fehler', error: 'HTTP 401' });
  });

  it('veraltet: a hint from the reader, or the target text moved since the proposal', () => {
    useStore.getState().addManualPosition();
    const p = useStore.getState().project?.positions[0];
    if (!p) throw new Error('keine Position');
    const now = shortTextOf(p);
    expect(proposalStale(proposal({ ziel: { art: 'kurztext', ref: p.oz }, bisher: now }))).toBe(false);
    expect(proposalStale(proposal({ ziel: { art: 'kurztext', ref: p.oz }, bisher: 'ein älterer Text' }))).toBe(true);
    expect(proposalStale(proposal({ hinweise: ['veraltet: Projekt geändert'] }))).toBe(true);
    expect(proposalStale(proposal({}))).toBe(false);
  });

  it('open text proposals per OZ for the row', () => {
    const list = [
      proposal({ id: 'a' }),
      proposal({ id: 'b', status: 'abgelehnt' }),
      proposal({ id: 'c', ziel: { art: 'regelwert', ref: '01.0010' } }),
      proposal({ id: 'd', ziel: { art: 'langtext', ref: '01.0020' } }),
    ];
    expect(openProposalsFor('01.0010', list).map((v) => v.id)).toEqual(['a']);
  });

  it('a human command says whether the LV has to be walked again', async () => {
    const r = await aiHuman('vorschlag_annehmen', { id: 'gibt-es-nicht' });
    expect(r.ok).toBe(false);
    expect(r.neuRechnen).toBe(false);
  });
});
