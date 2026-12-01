/**
 * The AI side as shared parts (0038, 0039, 0055): one proposal, the review list, the chat and
 * the command palette (Strg+K). The logic is `@lv-studio/app-state` (`ki.ts`); these parts only
 * draw it, in the layout's controls and words. Where a part sits — a sheet over the table, a
 * side panel, a dialog — and when it is shown at all (an AI block in a workflow) is the layout's.
 *
 * Chat lines and proposals carry data attributes (`data-ki-wer`, `data-ki-art`,
 * `data-vorschlag`) for the layout's CSS, never a class of their own.
 */
import {
  type Befehl,
  befehleFuer,
  type AiChatEntry,
  aiAdapter,
  aiAddressProblem,
  aiFileRead,
  aiFileNewRead,
  aiLiveSeparate,
  aiLiveConnect,
  aiLocalConfig,
  aiHuman,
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
import { useDesign } from './design.js';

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
    <ui.Section title={t.proposals} lead={t.proposalsLead} data={{ 'data-vorschlaege': '' }}>
      <ui.Row kind="aktionen">
        <span className={classes.strong}>{t.openN(open.length)}</span>
        <ui.Tick label={t.onlyOpen} on={onlyOpen} onSwitch={() => setOnlyOpen(!onlyOpen)} />
        <ui.Button onClick={() => services.chooseFile('.json', (f) => void aiFileRead(f).then(report))}>{t.chooseFile}</ui.Button>
        {file ? <ui.Button onClick={() => void aiFileNewRead().then(report)}>{t.readNew(file.name)}</ui.Button> : null}
      </ui.Row>
      <ui.Expand title={t.live}>
        <p className={`${classes.quiet} ${classes.small}`}>{t.liveLead}</p>
        <ui.Row kind="aktionen">
          <ui.Button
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
          <ui.Button onClick={() => void connect(address, token)}>{t.connect}</ui.Button>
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
  const { ui, texts, services, classes } = useDesign();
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
      <p className={`${classes.quiet} ${classes.small}`}>{t.adjustLead}</p>
      <ui.Row kind="aktionen">
        <ui.Input label={t.address} value={url} onChange={setUrl} wide />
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
 * The chat (0038): what the AI blocks of the stack allow, which model answers, every tool step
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
      <p className={`${classes.quiet} ${classes.small}`}>
        {z.text}
        <br />
        {place}
      </p>
      <AiLocalSetting />
      <div data-ki-chatlog="" aria-live="polite">
        {entries.length === 0 ? <p className={`${classes.quiet} ${classes.small}`}>{t.chatEmpty}</p> : null}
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
        <ui.Input label={t.input} value={text} onChange={setText} onEnter={send} wide />
        <ui.Button kind="haupt" onClick={send} disabled={running}>
          {t.send}
        </ui.Button>
      </ui.Row>
      <p className={`${classes.quiet} ${classes.small}`}>{t.guardrails}</p>
    </div>
  );
}

/* ---------------------------------------------------------------- Strg+K: the command palette */

type Field = { name: string; title: string; required: boolean };

function fields(b: Befehl): Field[] {
  const s = b.eingaben as { properties?: Record<string, { description?: string; title?: string }>; required?: string[] };
  return Object.entries(s.properties ?? {}).map(([name, p]) => ({ name, title: p.title ?? p.description ?? name, required: (s.required ?? []).includes(name) }));
}

/** A typed value: a number where it looks like one (decimal comma too), else the text. */
function valueFrom(v: string): unknown {
  const n = Number(v.replace(',', '.'));
  return /^-?\d+([.,]\d+)?$/.test(v.trim()) && !Number.isNaN(n) ? n : v;
}

/**
 * Every command a person may run, searchable; a command with inputs asks for them first. Runs
 * through the one door (`aufrufer: 'mensch'`), as the models do. The layout draws the dialog
 * around it and closes it with `onClose` (also on Esc inside).
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.ai;
  const execute = useExecute();
  const [q, setQ] = useState('');
  const [choice, setChoice] = useState<Befehl | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const list = befehleFuer('mensch').filter((b) => {
    const s = `${b.titel} ${b.beschreibung} ${b.stichwoerter.join(' ')}`.toLowerCase();
    return q.trim() === '' || q.toLowerCase().split(/\s+/).every((w) => s.includes(w));
  });
  const start = async (b: Befehl) => {
    const args: Record<string, unknown> = {};
    for (const f of fields(b)) {
      const v = values[f.name];
      if (v !== undefined && v !== '') args[f.name] = valueFrom(v);
    }
    if (await execute(aiHuman(b.id, args))) onClose();
  };
  const choose = (b: Befehl) => (fields(b).length === 0 ? void start(b) : setChoice(b));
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
          setChoice(null);
        }}
        onEnter={() => {
          if (!choice && list[0]) choose(list[0]);
        }}
        wide
        fokus
      />
      {choice ? (
        <div data-befehlspalette-form="">
          <div className={classes.strong}>{choice.titel}</div>
          <div className={`${classes.quiet} ${classes.small}`}>{choice.beschreibung}</div>
          {fields(choice).map((f) => (
            <ui.Input
              key={f.name}
              label={`${f.title}${f.required ? ' *' : ''}`}
              value={values[f.name] ?? ''}
              onChange={(s) => setValues((w) => ({ ...w, [f.name]: s }))}
              onEnter={() => void start(choice)}
              wide
            />
          ))}
          <ui.Row kind="aktionen">
            <ui.Button kind="haupt" onClick={() => void start(choice)}>
              {t.execute}
            </ui.Button>
            <ui.Button onClick={() => setChoice(null)}>{t.back}</ui.Button>
          </ui.Row>
        </div>
      ) : (
        <div data-befehlspalette-liste="">
          {list.length === 0 ? <p className={classes.quiet}>{t.noCommand}</p> : null}
          {list.slice(0, 40).map((b) => (
            <ui.Button key={b.id} label={b.titel} onClick={() => choose(b)} data={{ 'data-befehl': b.id }}>
              <span className={classes.strong}>{b.titel}</span> <span className={`${classes.quiet} ${classes.small}`}>· {t.classes[b.klasse] ?? b.klasse}</span>
              <br />
              <span className={`${classes.quiet} ${classes.small}`}>{b.beschreibung}</span>
            </ui.Button>
          ))}
        </div>
      )}
    </div>
  );
}
