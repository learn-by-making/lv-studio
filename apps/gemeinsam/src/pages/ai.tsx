/**
 * The AI side as shared parts: one proposal, the review list, the chat and
 * the command palette (Strg+K). The logic is `@lv-studio/app-state` (`ki.ts`); these parts only
 * draw it, in the layout's controls and words. Where a part sits — a sheet over the table, a
 * side panel, a dialog — and when it is shown at all (an AI block in a workflow) is the layout's.
 *
 * Chat lines and proposals carry data attributes (`data-ki-wer`, `data-ki-art`,
 * `data-vorschlag`) for the layout's CSS, never a class of their own.
 */
import {
  type AiChatEntry,
  aiAdapter,
  aiAddressProblem,
  aiFileRead,
  aiFileNewRead,
  aiLiveSeparate,
  aiLiveConnect,
  aiLocalConfig,
  aiSend,
  openProposals,
  useAiChat,
  useAiState,
  useStore,
  useProposals,
  type Vorschlag,
  connectionFileRead,
  proposalDecide,
  proposalStale,
} from '@lv-studio/app-state';
import { AI_PATH_LABEL } from '@lv-studio/lv-model';
import { useEffect, useRef, useState } from 'react';
import { useDesign } from '../controls/design.js';

function valueText(w: unknown): string {
  if (w == null) return '—';
  if (typeof w === 'string') return w;
  if (typeof w === 'number') return w.toLocaleString('de-DE');
  return JSON.stringify(w);
}

/** A command result in the layout's toast; an input changed → the layout walks the workflow again. */
function useExecute() {
  const { services } = useDesign();
  return async (r: Promise<{ ok: boolean; neuRechnen: boolean } & ({ text: string } | { grund: string })>): Promise<boolean> => {
    const e = await r;
    services.reportMessage('text' in e ? e.text : e.grund);
    if (e.neuRechnen) await services.recalculate();
    return e.ok;
  };
}

/* ---------------------------------------------------------------- one proposal */

/**
 * One proposal: what, where, from whom, since when; veraltet when its target moved. Accept and
 * reject are a person's commands. `kompakt` (in an LV row) leaves the reason out.
 */
export function ProposalEntry({ v, compact = false, onToRow }: { v: Vorschlag; compact?: boolean; onToRow?: (v: Vorschlag) => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.ai;
  const execute = useExecute();
  const [reason, setReason] = useState('');
  const provenance = v.quelle.pfad === 'mensch' ? t.human : `${AI_PATH_LABEL[v.quelle.pfad] ?? v.quelle.pfad}${v.quelle.modell ? ` (${v.quelle.modell})` : ''}`;
  const old = proposalStale(v);
  return (
    <div data-vorschlag={v.status} data-veraltet={old ? '' : undefined}>
      <ui.Row kind="auswahl">
        <span className={classes.strong} data-ki-marke="">
          {t.marker}
        </span>
        <span className={classes.strong}>{v.befehl.replace(/^vorschlag_/, '').replace(/_/g, ' ')}</span>
        <span className={`${classes.count} ${classes.quiet}`}>
          {v.ziel.art} {v.ziel.ref}
          {v.ziel.spur ? ` · ${v.ziel.spur}` : ''}
        </span>
        <span className={`${classes.quiet} ${classes.small}`}>
          {provenance} · {v.am.slice(0, 16).replace('T', ' ')}
        </span>
        {old ? <span className={classes.strong}>{t.stale}</span> : null}
        <span className={v.status === 'offen' ? classes.strong : classes.quiet}>{t.status[v.status] ?? v.status}</span>
      </ui.Row>
      <div data-vorschlag-wert="">
        {v.bisher !== undefined ? (
          <span className={classes.before}>
            {t.soFar}: {v.bisher}
          </span>
        ) : null}
        {v.bisher !== undefined ? ' → ' : null}
        <span className={classes.after}>{valueText(v.wert)}</span>
      </div>
      {!compact && v.begruendung ? <div className={`${classes.quiet} ${classes.small}`}>{v.begruendung}</div> : null}
      {(v.hinweise ?? []).map((h) => (
        <div key={h} className={`${classes.small} ${classes.strong}`}>
          {h}
        </div>
      ))}
      {v.grund ? <div className={`${classes.small} ${classes.quiet}`}>{v.grund}</div> : null}
      {v.status === 'offen' ? (
        <ui.Row kind="aktionen">
          <ui.Button kind="haupt" onClick={() => void execute(proposalDecide(v, true))}>
            {t.accept}
          </ui.Button>
          <ui.Input label={t.reason} value={reason} onChange={setReason} />
          <ui.Button onClick={() => void execute(proposalDecide(v, false, reason))}>{t.reject}</ui.Button>
          {onToRow && (v.ziel.art === 'kurztext' || v.ziel.art === 'langtext') ? <ui.Button onClick={() => onToRow(v)}>{t.toRow}</ui.Button> : null}
        </ui.Row>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- the review list */

/**
 * Every proposal of this session: open ones first, decided ones below (hidden with „nur offene").
 * The helper's proposal file is read and re-read here; its live connection too.
 */
export function ProposalList({ onToRow }: { onToRow?: (v: Vorschlag) => void }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.ai;
  const list = useProposals((s) => s.list);
  const file = useAiChat((k) => k.file);
  const live = useAiChat((k) => k.live);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [address, setAddress] = useState('');
  const [token, setToken] = useState('');
  const open = openProposals(list);
  const decided = list.filter((v) => v.status !== 'offen');

  const report = (r: Awaited<ReturnType<typeof aiFileRead>> | null) => {
    if (!r) return;
    services.reportMessage(r.text);
    for (const a of r.abgewiesen.slice(0, 3)) services.reportMessage(`${t.dismissed}: ${JSON.stringify(a).slice(0, 140)}`);
  };
  const connect = async (url: string, tok: string) => {
    const problem = await aiLiveConnect(url, tok);
    if (problem) services.reportMessage(problem === 'nurLokal' ? t.onlyLocal : t.withSchema);
  };
  const liveText = !live ? '' : live.state === 'fehler' ? t.liveError(live.error ?? '') : t.liveState[live.state];

  return (
    <ui.Section title={t.proposals} data={{ 'data-vorschlaege': '' }}>
      <ui.Row kind="aktionen">
        <span className={classes.strong}>{t.openN(open.length)}</span>
        <ui.Tick label={t.onlyOpen} on={onlyOpen} onSwitch={() => setOnlyOpen(!onlyOpen)} />
        <ui.Button tip={t.chooseFileTip} onClick={() => services.chooseFile('.json', (f) => void aiFileRead(f).then(report))}>{t.chooseFile}</ui.Button>
        {file ? <ui.Button onClick={() => void aiFileNewRead().then(report)}>{t.readNew(file.name)}</ui.Button> : null}
      </ui.Row>
      <ui.Expand title={t.live}>
        <ui.Row kind="aktionen">
          <ui.Button
            tip={t.connectionFileTip}
            onClick={() =>
              services.chooseFile('.json', (f) =>
                void f.text().then((text) => {
                  const v = connectionFileRead(text);
                  if (!v) return services.reportMessage(t.connectionUnreadable);
                  setAddress(v.url);
                  setToken(v.token);
                  return connect(v.url, v.token);
                }),
              )
            }
          >
            {t.connectionFile}
          </ui.Button>
        </ui.Row>
        <ui.Row kind="aktionen">
          <ui.Input label={t.address} value={address} onChange={setAddress} wide />
          <ui.Input label={t.token} value={token} onChange={setToken} kind="passwort" />
          <ui.Button tip={t.connectTip} onClick={() => void connect(address, token)}>{t.connect}</ui.Button>
          {live ? (
            <>
              <span className={live.state === 'verbunden' ? classes.strong : classes.quiet} data-ki-live={live.state}>
                {liveText}
              </span>
              <ui.Button onClick={aiLiveSeparate}>{t.separate}</ui.Button>
            </>
          ) : null}
        </ui.Row>
      </ui.Expand>
      {open.length === 0 ? <p className={classes.quiet}>{t.no}</p> : null}
      {open.map((v) => (
        <ProposalEntry key={v.id} v={v} onToRow={onToRow} />
      ))}
      {!onlyOpen && decided.length > 0 ? (
        <>
          <ui.Subheading>{t.decidedN(decided.length)}</ui.Subheading>
          {decided.map((v) => (
            <ProposalEntry key={v.id} v={v} />
          ))}
        </>
      ) : null}
    </ui.Section>
  );
}

/* ---------------------------------------------------------------- the chat */

/** Address and model of the KI-lokal block — the only place Ollama is configured. */
function AiLocalSetting() {
  const { ui, texts, services } = useDesign();
  const t = texts.ai;
  const k = aiLocalConfig();
  const [url, setUrl] = useState(k.url);
  const [model, setModel] = useState(k.modell);
  if (!k.instanz) return null;
  const adopt = async () => {
    const problem = aiAddressProblem(url);
    if (problem) {
      services.reportMessage(problem === 'ohneSchema' ? t.withSchema : t.foreign);
      return;
    }
    if (k.instanz) useStore.getState().setBlockConfig(k.instanz, { url: url.trim(), modell: model.trim() || k.modell });
    services.reportMessage(t.saved);
    await services.recalculate();
  };
  return (
    <ui.Expand title={t.adjust}>
      <ui.Row kind="aktionen">
        <ui.Input tip={t.adjustTip} label={t.address} value={url} onChange={setUrl} wide />
        <ui.Input label={t.modelName} value={model} onChange={setModel} />
        <ui.Button onClick={() => void adopt()}>{t.save}</ui.Button>
      </ui.Row>
    </ui.Expand>
  );
}

function who(e: AiChatEntry, t: ReturnType<typeof useDesign>['texts']['ai']): string {
  if (e.who === 'planer') return t.who.planner;
  if (e.who === 'modell') return e.kind === 'abgewiesen' ? t.step.abgewiesen ?? t.who.model : t.who.model;
  return t.step[e.kind ?? 'modell'] ?? e.kind ?? '';
}

/**
 * The chat: what the AI blocks of the stack allow, which model answers, every tool step
 * and every refusal as it happens.
 */
export function AiChat() {
  const { ui, texts, classes } = useDesign();
  const t = texts.ai;
  const z = useAiState();
  const entries = useAiChat((k) => k.entries);
  const running = useAiChat((k) => k.laeuft);
  useStore((s) => s.workflow); // the adapter line follows the KI-lokal block's settings
  const [text, setText] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls on purpose whenever the chat grows or starts/stops working
  useEffect(() => {
    bottom.current?.scrollIntoView?.({ block: 'end' });
  }, [entries.length, running]);
  const k = aiLocalConfig();
  const a = aiAdapter();
  const problem = aiAddressProblem(k.url);
  const place =
    a.name !== 'mock' ? t.ollamaOn(k.url, k.modell) : k.url ? `${t.addressNotUsed(k.url)} · ${problem === 'ohneSchema' ? t.withSchema : t.foreign}` : t.mockOn;
  const send = () => {
    const s = text.trim();
    if (!s || running) return;
    setText('');
    void aiSend(s);
  };
  return (
    <div data-ki-chat="">
      <p className={`${classes.quiet} ${classes.small}`} title={a.name === 'mock' && !k.url ? t.mockTip : undefined}>
        {z.text}
        <br />
        {place}
      </p>
      <AiLocalSetting />
      <div data-ki-chatlog="" aria-live="polite">
        {entries.map((e, i) => (
          <div key={`${i}-${e.text.slice(0, 20)}`} data-ki-wer={e.who} data-ki-art={e.kind}>
            <span className={`${classes.small} ${e.who === 'planer' || e.kind === 'abgewiesen' ? classes.strong : classes.quiet}`} data-ki-wer-label="">
              {who(e, t)}
            </span>{' '}
            <span>
              {e.text}
              {e.abgebrochen ? ` (${t.aborted})` : ''}
            </span>
            {e.newProposals ? <div className={`${classes.small} ${classes.quiet}`}>{t.newProposals(e.newProposals)}</div> : null}
          </div>
        ))}
        {running ? <p className={`${classes.quiet} ${classes.small}`}>{t.thinks}</p> : null}
        <div ref={bottom} />
      </div>
      <ui.Row kind="aktionen" data={{ 'data-ki-eingabe': '' }}>
        <ui.Input label={t.input} value={text} onChange={setText} onEnter={send} placeholder={t.chatExample} wide />
        <ui.Button tip={t.guardrailsTip} kind="haupt" onClick={send} disabled={running}>
          {t.send}
        </ui.Button>
      </ui.Row>
    </div>
  );
}


/* ---------------------------------------------------------------- Strg+K: the command palette */

/**
 * One command as the palette shows it (NE17): its name „Gegenstand: Tätigkeit“, the key that runs it too
 * (in the layout's words, from the place that binds it), why it cannot run now (a word; null: it can),
 * and the one input it asks for first. The layout gives the list, in its order and its words; the palette
 * only searches and runs.
 */
export interface PaletteCommand {
  id: string;
  name: string;
  key?: string;
  why: string | null;
  ask?: string;
  run(input: string): void | Promise<void>;
}

/** Every word typed is in the command's name or key (case ignored): so a Gegenstand finds its Tätigkeiten and the other way round. */
export function paletteMatches(c: Pick<PaletteCommand, 'name' | 'key'>, query: string): boolean {
  const s = `${c.name} ${c.key ?? ''}`.toLocaleLowerCase('de');
  return query
    .trim()
    .toLocaleLowerCase('de')
    .split(/\s+/)
    .filter((w) => w !== '')
    .every((w) => s.includes(w));
}

/**
 * Every command of the layout, searchable, in the layout's order. A command that cannot run now stays in
 * its place with its reason in a word; chosen, it says the reason in the status line and runs nothing. A
 * command with an input asks for it first. Enter runs the first command found that can run. The palette
 * closes before a command runs, so what the command opens gets the focus.
 */
export function CommandPalette({ commands, onClose }: { commands: readonly PaletteCommand[]; onClose: () => void }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.ai;
  const [q, setQ] = useState('');
  const [asking, setAsking] = useState<PaletteCommand | null>(null);
  const [value, setValue] = useState('');
  const list = commands.filter((c) => paletteMatches(c, q));
  const run = (c: PaletteCommand, input: string) => {
    setAsking(null);
    onClose();
    void c.run(input);
  };
  const choose = (c: PaletteCommand) => {
    if (c.why) {
      services.reportMessage(t.cannotNow(c.name, c.why));
      return;
    }
    if (c.ask) {
      setAsking(c);
      setValue('');
      return;
    }
    run(c, '');
  };
  const answer = () => {
    if (asking && value.trim() !== '') run(asking, value.trim());
  };
  return (
    <div
      data-befehlspalette=""
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <ui.Input
        label={t.palette}
        placeholder={t.paletteSearch}
        value={q}
        onChange={(s) => {
          setQ(s);
          setAsking(null);
        }}
        onEnter={() => {
          const first = list.find((c) => c.why === null) ?? list[0];
          if (!asking && first) choose(first);
        }}
        wide
        fokus
      />
      {asking ? (
        <div data-befehlspalette-form="">
          <div className={classes.strong}>{asking.name}</div>
          <ui.Input label={asking.ask ?? ''} value={value} onChange={setValue} onEnter={answer} wide fokus />
          <ui.Row kind="aktionen">
            <ui.Button kind="haupt" disabled={value.trim() === ''} onClick={answer}>
              {t.execute}
            </ui.Button>
            <ui.Button onClick={() => setAsking(null)}>{t.back}</ui.Button>
          </ui.Row>
        </div>
      ) : (
        <div data-befehlspalette-liste="">
          {list.length === 0 ? <p className={classes.quiet}>{t.noCommand}</p> : null}
          {list.map((c) => (
            <ui.Button
              key={c.id}
              label={c.why ? `${c.name}, ${c.why}` : c.name}
              onClick={() => choose(c)}
              data={{ 'data-befehl': c.id, 'data-befehl-kann': c.why ? 'nein' : 'ja' }}
            >
              <span data-befehl-name="" className={c.why ? classes.quiet : classes.strong}>
                {c.name}
              </span>
              {c.why ? (
                <span data-befehl-grund="" className={`${classes.quiet} ${classes.small}`}>
                  {c.why}
                </span>
              ) : null}
              {c.key ? (
                <kbd data-befehl-taste="" className={classes.small}>
                  {c.key}
                </kbd>
              ) : null}
            </ui.Button>
          ))}
        </div>
      )}
    </div>
  );
}
