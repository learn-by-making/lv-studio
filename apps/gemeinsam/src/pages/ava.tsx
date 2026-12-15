/**
 * AVA-Austausch and the edited LV from the AVA as shared parts: what went
 * to which AVA, what came back, and where each position stands between the two.
 *
 * - `AvaHeader`: a broken log, and the sync status of the open LV in one line.
 * - `AvaDispatch`: profile, phase, version, Anlass, the Prüfliste in words *before* sending, the
 *   ZIP, the Ablage, the round-trip self test, a dispatch recorded afterwards.
 * - `AvaChanges`: the LV now against the last dispatch.
 * - `AvaReturn`: read a returned file, its Bezug (and „von Hand zuordnen"), the choice of
 *   prices/quantities/texts per file, the one apply path, the state per position.
 * - `AvaEdited`: the three-way review Basis · AVA · LV-Studio; only ticked proposals are
 *   applied, as one undo step; a deletion is never pre-ticked.
 * - `AvaProfile`, `AvaProtocol`: profiles with append-only experiences; the exchange log.
 *
 * Every value is a selector or action of the `ava/` store; nothing here compares anything itself.
 * Where the parts sit — one page (Stapel) or tabs (Reiter) — is the layout's.
 */
import { type AvaDispatchInput, downloadBytes, missingQuantities, missingQuantityList, useStack, useStore } from '@lv-studio/app-state';
import { type FilingEntry, type FilingPlan, filingAsZip, filingPath, planFiling } from '@lv-studio/ablage';
import {
  type AvaComparison,
  OUTPUT_WORD,
  AVA_PROGRAMS,
  type AvaPhase,
  type AvaProgramProfile,
  type AvaProgram,
  type AvaProposal as AvaVorschlagTyp,
  EXPORTER_VERSIONS,
  LEADING_WORD,
  LEADING_SYSTEMS,
  type LeadingSystem,
  type Checklist,
  type RoundTrip,
  WRITABLE_PHASES,
  type WritablePhase,
  SYNC_STATUS,
  SYNC_WORD,
  effectiveReference,
  ROWS_WORD,
} from '@lv-studio/ava-austausch';
import { type ReactNode, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { comparisonQuestions, AssignmentProposals } from './assignment.js';

type Version = (typeof EXPORTER_VERSIONS)[number];
const st = () => useStore.getState();

/** Re-render on every change of the project or the stack: the `ava/` selectors read both. */
function useAvaState(): void {
  useStore((s) => s.project);
  useStack((s) => s.stack);
}

const date = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
};

async function fileInput(f: File): Promise<{ name: string; inhalt: Uint8Array }> {
  return { name: f.name, inhalt: new Uint8Array(await f.arrayBuffer()) };
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Lines of small text (messages, limits, hints). */
function Rows({ rows, strong = false }: { rows: readonly string[]; strong?: boolean }) {
  const { classes } = useDesign();
  return (
    <>
      {rows.map((z) => (
        <div key={z} className={`${classes.small} ${strong ? classes.strong : classes.quiet}`}>
          {z}
        </div>
      ))}
    </>
  );
}

/** A sign and a word: status is never colour alone. */
function OutputWord({ a }: { a: keyof typeof OUTPUT_WORD }) {
  const { classes } = useDesign();
  const w = OUTPUT_WORD[a];
  return (
    <span className={a === 'konflikt' ? classes.strong : undefined} title={w.erklaerung} data-ausgang={a}>
      <span aria-hidden="true">{w.zeichen}</span> {w.kurz}
    </span>
  );
}

/* ---------------------------------------------------------------- head */

/** A broken log, and the sync status of the open LV; `onInLv` jumps to the table. */
export function AvaHeader({ onInLv }: { onInLv?: () => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.ava;
  useAvaState();
  const error = st().avaError();
  const status = st().avaSynchronstatus();
  return (
    <>
      {error ? <ui.Hint kind="meldung">{error}</ui.Hint> : null}
      {status ? (
        <ui.Row kind="aktionen" data={{ 'data-syncsumme': '' }}>
          <span className={classes.strong}>{status.zusammenfassung}</span>
          <span>
            {SYNC_STATUS.filter((k) => status.zahlen[k] > 0)
              .map((k) => `${SYNC_WORD[k].zeichen} ${status.zahlen[k]} ${SYNC_WORD[k].kurz}`)
              .join(' · ')}
          </span>
          {onInLv ? <ui.Button onClick={onInLv}>{t.inLv}</ui.Button> : null}
        </ui.Row>
      ) : null}
    </>
  );
}

/* ---------------------------------------------------------------- Versand */

function ChecklistView({ p }: { p: Checklist }) {
  const { texts, classes } = useDesign();
  const t = texts.ava;
  return (
    <div data-pruefliste="">
      <p className={p.blockiert ? classes.strong : classes.small}>{p.zusammenfassung}</p>
      {p.punkte.map((x) => (
        <div key={x.id} data-punkt={x.id} data-zustand={x.zustand}>
          <span className={x.zustand === 'auffaellig' ? classes.strong : x.zustand === 'ok' ? undefined : classes.quiet}>{x.wort}</span>{' '}
          <span className={classes.strong}>{x.titel}</span>{' '}
          <span className={classes.small}>
            {x.text}
            {x.oz.length ? (
              <span className={`${classes.quiet} ${classes.count}`}>
                {' '}
                · {x.oz.slice(0, 8).join(', ')}
                {x.oz.length > 8 ? ' …' : ''}
              </span>
            ) : null}
          </span>
        </div>
      ))}
      {p.blockiert ? <p className={`${classes.small} ${classes.strong}`}>{t.paused(p.gruende.join(' · '))}</p> : null}
      {/* The sentence about the GAEB file once: it is a point of the list already. */}
      {p.punkte.some((x) => x.text === p.hinweis) ? null : <p className={`${classes.small} ${classes.strong}`}>{p.hinweis}</p>}
    </div>
  );
}

function RoundTripView({ r }: { r: RoundTrip }) {
  const { classes } = useDesign();
  return (
    <div data-rundreise="">
      <p className={classes.strong}>{r.zusammenfassung}</p>
      {r.verluste.slice(0, 30).map((v, i) => (
        <div key={`${i}-${v.text}`} className={classes.small}>
          {v.art}
          {v.oz ? ` ${v.oz}` : ''}: {v.text}
        </div>
      ))}
      <Rows rows={[...r.grenzen, ...r.leserHinweise]} />
      <p className={`${classes.small} ${classes.strong}`}>{r.hinweis}</p>
    </div>
  );
}

/** Into the Ablage tool: a new Fassung with its manifest, downloaded as a ZIP with folders. */
async function file(entries: FilingEntry[], reportMessage: (t: string) => void, texts: { filed: (n: number) => string; nothingToFile: string }) {
  const stack = useStack.getState().stack;
  if (!stack || entries.length === 0) return reportMessage(texts.nothingToFile);
  const prev = (stack.tools.filing as { manifest?: FilingPlan['manifest'] } | undefined)?.manifest ?? null;
  const plan = await planFiling(prev, entries, { projekt: stack.name, jetzt: new Date().toISOString(), protokoll: stack.log });
  const z = filingAsZip(plan);
  downloadBytes(z.dateiname, z.daten, 'application/zip');
  useStack.getState().aendere((s) => ({ ...s, tools: { ...s.tools, filing: { manifest: plan.manifest } } }));
  reportMessage([texts.filed(plan.vorgaenge.length), ...z.hinweise].join(' · '));
}

export function AvaDispatch() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.ava;
  useAvaState();
  const profile = st().avaProfile();
  const [profileId, setProfileId] = useState<string>(profile[0]?.id ?? '');
  const [phase, setPhase] = useState<WritablePhase>('X83');
  const chosenProfile = profile.find((p) => p.id === profileId);
  const [version, setVersion] = useState<Version | ''>('');
  const [occasion, setOccasion] = useState('');
  const [recipient, setRecipient] = useState('');
  const [running, setRunning] = useState(false);
  const [round, setRound] = useState<RoundTrip | null>(null);
  // Positions without quantity stop the dispatch unless overridden for this one.
  const [allowMissing, setAllowMissing] = useState(false);
  const missing = missingQuantities(useStore((s) => s.project?.positions) ?? []);
  const [result, setResult] = useState<Extract<Awaited<ReturnType<ReturnType<typeof st>['avaVersenden']>>, { ok: true }> | null>(null);
  const v: Version | undefined = version || chosenProfile?.gaebVersion || undefined;
  let pl: Checklist | null = null;
  try {
    pl = st().avaChecklist(phase, profileId || null);
  } catch {
    pl = null;
  }
  const send = async () => {
    const e: AvaDispatchInput = {
      phase,
      anlass: occasion.trim(),
      profilId: profileId || null,
      ...(v ? { gaebVersion: v } : {}),
      ...(recipient.trim() ? { empfaenger: recipient.trim() } : {}),
      ...(missing.length > 0 && allowMissing ? { allowMissingQuantity: true } : {}),
    };
    setRunning(true);
    const r = await st().avaVersenden(e);
    setRunning(false);
    if (!r.ok) return services.reportMessage(r.grund);
    setAllowMissing(false);
    downloadBytes(r.paket.name, r.paket.bytes, 'application/zip');
    setResult(r);
    await services.recalculate();
  };
  return (
    <ui.Section title={t.dispatchTitle} data={{ 'data-versand': '' }}>
      <ui.Row kind="auswahl">
        <ui.Choice
          label={t.chosenProfile}
          name="ava-profil"
          list
          value={profileId}
          options={[{ value: '', label: t.noProfile }, ...profile.map((p) => ({ value: p.id, label: p.programm && p.programm !== p.name ? `${p.name} (${p.programm})` : p.name }))]}
          onChoice={setProfileId}
        />
        <ui.Choice label={t.phase} name="ava-phase" list value={phase} options={WRITABLE_PHASES.map((p) => ({ value: p, label: p }))} onChoice={setPhase} />
        <ui.Choice
          label={t.version}
          name="ava-version"
          list
          value={version}
          options={[{ value: '' as const, label: chosenProfile?.gaebVersion ? t.fromProfile(chosenProfile.gaebVersion) : t.choose }, ...EXPORTER_VERSIONS.map((x) => ({ value: x, label: `GAEB DA XML ${x}` }))]}
          onChoice={setVersion}
        />
      </ui.Row>
      <ui.Row kind="auswahl">
        <ui.Input label={t.occasion} placeholder={t.occasionExample} value={occasion} onChange={setOccasion} wide />
        <ui.Input label={t.recipient} value={recipient} onChange={setRecipient} />
      </ui.Row>
      <ui.Subheading>{t.checklist}</ui.Subheading>
      {pl ? (
        <ChecklistView p={pl} />
      ) : (
        <p className={classes.quiet} title={t.noLvTip}>
          {t.noLv}
        </p>
      )}
      {missing.length > 0 ? (
        <div data-missing-quantity={missing.length}>
          <p className={classes.warning}>▲ {t.missingQuantity(missingQuantityList(missing))}</p>
          <ui.Tick tip={t.allowMissingQuantityTip} label={t.allowMissingQuantity} on={allowMissing} onSwitch={() => setAllowMissing(!allowMissing)} />
        </div>
      ) : null}
      <ui.Row kind="aktionen">
        {/* A control's explanation is its tooltip (NF8b). */}
        <ui.Button
          tip={t.sendTip}
          kind="haupt"
          disabled={running || !pl || pl.blockiert || !occasion.trim() || (missing.length > 0 && !allowMissing)}
          onClick={() => void send()}
        >
          {running ? t.sendsCurrent : t.send}
        </ui.Button>
        <ui.Button tip={t.roundTripTip} onClick={() => setRound(st().avaRundreise(phase === 'X82' ? '82' : '83', v))}>{t.roundTrip}</ui.Button>
        <ui.Button
          onClick={() =>
            services.chooseFile('.x83,.x82,.X83,.X82,.xml', (f) =>
              void fileInput(f)
                .then((d) => st().avaDispatchAddLater(d, { occasion: occasion.trim() || t.supplementedOccasion, profilId: profileId || null, ...(recipient.trim() ? { empfaenger: recipient.trim() } : {}) }))
                .then((r) => services.reportMessage(r.ok ? t.supplementedText(r.vorgang.datei) : r.grund)),
            )
          }
        >
          {t.supplement}
        </ui.Button>
      </ui.Row>
      {result ? (
        <div data-versandt="">
          <p className={classes.strong}>{t.dispatched(result.vorgang.nr, result.vorgang.datei)}</p>
          <Rows rows={[...result.meldungen, ...(result.begleitAusgelassen.length ? [t.omitted(result.begleitAusgelassen.join(' · '))] : [])]} />
          <ui.Row kind="aktionen">
            <ui.Button onClick={() => downloadBytes(result.paket.name, result.paket.bytes, 'application/zip')}>{t.loadBundle(result.paket.name)}</ui.Button>
            <ui.Button onClick={() => void file(result.ablage, services.reportMessage, t)}>{t.file(result.ablage.length)}</ui.Button>
          </ui.Row>
          <Rows rows={result.ablage.map((e) => filingPath(e))} />
          <p className={classes.small}>{result.rundreise.zusammenfassung}</p>
        </div>
      ) : null}
      {round ? (
        <>
          <ui.Subheading>{t.roundTrip}</ui.Subheading>
          <RoundTripView r={round} />
        </>
      ) : null}
    </ui.Section>
  );
}

/* ---------------------------------------------------------------- Änderungen seit Versand */

export function AvaChanges() {
  const { ui, texts, classes } = useDesign();
  const t = texts.ava;
  useAvaState();
  const a = st().avaAenderungen();
  if (!a)
    return (
      <ui.Section title={t.parts.aenderungen} data={{ 'data-aenderungen': '' }}>
        <p className={classes.quiet} title={t.noDispatchTip}>
          {t.noDispatch}
        </p>
      </ui.Section>
    );
  const rows = [...a.neu, ...a.geaendert, ...a.entfallen];
  return (
    <ui.Section title={t.parts.aenderungen} lead={t.changesLead(a.versand ? t.againstDispatch(a.versand.datei, date(a.versand.am), a.versand.phase) : t.noDispatch, a.zusammenfassung)} data={{ 'data-aenderungen': '' }}>
      {rows.length ? (
        <ui.Table
          max={200}
          columns={[
            { key: 'art', label: '' },
            { key: 'oz', label: t.columns.oz },
            { key: 'kurztext', label: t.columns.shortText },
            { key: 'felder', label: '' },
          ]}
          rows={rows.map((x) => ({
            key: `${x.art}-${x.oz}`,
            cells: {
              art: <span className={classes.strong}>{t.kind[x.art] ?? x.art}</span>,
              oz: <span className={classes.count}>{x.oz}</span>,
              kurztext: x.kurztext,
              felder: <span className={classes.quiet}>{x.felder.map((f) => `${f}: ${x.vorher[f] ?? '—'} → ${x.nachher[f] ?? '—'}`).join(' · ')}</span>,
            },
          }))}
        />
      ) : null}
    </ui.Section>
  );
}

/* ---------------------------------------------------------------- Rücklauf */

export function AvaReturn({ onInLv }: { onInLv?: () => void }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.ava;
  useAvaState();
  const processes = st().avaProcesses();
  const protocol = st().avaProtocolNow();
  const imports = processes.filter((v) => v.richtung === 'ein');
  const exports = processes.filter((v) => v.richtung === 'aus');
  const [choice, setChoice] = useState<Record<string, { preise: boolean; mengen: boolean; texte: boolean }>>({});
  const [manual, setManual] = useState<Record<string, { exportId: string; reason: string }>>({});
  const [result, setResult] = useState<Record<string, string>>({});
  const sync = st().avaSynchronstatus();
  return (
    <ui.Section title={t.returnTitle} data={{ 'data-ruecklauf': '' }}>
      <ui.Row kind="aktionen">
        <ui.Button
          tip={t.readReturnTip}
          kind="haupt"
          onClick={() =>
            services.chooseFile('.x82,.x84,.x86,.X82,.X84,.X86,.xml', (f) =>
              void fileInput(f)
                .then((d) => st().avaFeedbackRead(d))
                .then((r) => services.reportMessage(r.ok ? [t.read(r.vorgang.datei), ...r.meldungen].join(' · ') : r.grund)),
            )
          }
        >
          {t.readReturn}
        </ui.Button>
      </ui.Row>
      {imports.length === 0 ? (
        <p className={classes.quiet} title={t.noReturnTip}>
          {t.noReturn}
        </p>
      ) : null}
      {imports.map((v) => {
        const w = choice[v.id] ?? { preise: true, mengen: false, texte: false };
        const b = (protocol ? effectiveReference(protocol, v.id) : null) ?? v.bezug ?? null;
        const ex = exports.find((e) => e.id === b?.exportId);
        const h = manual[v.id] ?? { exportId: '', reason: '' };
        const rm = v.rueckmeldung;
        return (
          <div key={v.id} data-import={v.id}>
            <ui.Subheading>
              {v.phase} · {v.datei} · {date(v.am)}
            </ui.Subheading>
            <p className={classes.small}>
              <span className={classes.strong}>{t.reference}: </span>
              {ex ? `${ex.datei} (${date(ex.am)})` : t.withoutReference}
              {b ? (
                <>
                  {' · '}
                  <span className={b.sicherheit === 'eindeutig' || b.sicherheit === 'von Hand' ? undefined : classes.strong}>{b.sicherheit}</span>
                  <span className={classes.quiet}> — {b.grund}</span>
                </>
              ) : null}
            </p>
            {rm ? <p className={`${classes.small} ${classes.quiet}`}>{t.backNumbers(rm.werte.length, rm.werte.filter((x) => x.felder.length > 0).length, rm.nurInDatei.length, rm.nurImLv.length)}</p> : null}
            <ui.Row kind="aktionen">
              <ui.Choice
                label={t.fromManual}
                name={`ava-bezug-${v.id}`}
                list
                value={h.exportId}
                options={[{ value: '', label: `${t.fromManual} …` }, ...exports.map((e) => ({ value: e.id, label: `${e.datei} (${date(e.am)})` })), { value: '-', label: t.withoutDispatch }]}
                onChoice={(x) => setManual({ ...manual, [v.id]: { ...h, exportId: x } })}
              />
              <ui.Input label={t.reason} value={h.reason} onChange={(x) => setManual({ ...manual, [v.id]: { ...h, reason: x } })} />
              <ui.Button
                disabled={!h.exportId || !h.reason.trim()}
                onClick={() => {
                  const r = st().avaReferenceSet(v.id, h.exportId === '-' ? null : h.exportId, h.reason.trim());
                  services.reportMessage(r.ok ? r.text : r.grund);
                  if (r.ok) setManual({ ...manual, [v.id]: { exportId: '', reason: '' } });
                }}
              >
                {t.assign}
              </ui.Button>
            </ui.Row>
            <ui.Row kind="aktionen">
              <span className={classes.quiet}>{t.adopt}:</span>
              {(['preise', 'mengen', 'texte'] as const).map((k) => (
                <ui.Tick key={k} label={t.field[k]} on={w[k]} onSwitch={() => setChoice({ ...choice, [v.id]: { ...w, [k]: !w[k] } })} />
              ))}
              <ui.Button
                tip={t.applyTip}
                kind="haupt"
                onClick={async () => {
                  const r = await st().avaFeedbackApply(v.id, { options: w });
                  setResult({ ...result, [v.id]: `${r.text}${r.konflikte.length ? ` · ${t.conflicts(r.konflikte.length)}` : ''}` });
                  await services.recalculate();
                }}
              >
                {t.apply}
              </ui.Button>
            </ui.Row>
            {result[v.id] ? (
              <ui.Row kind="aktionen">
                <span className={`${classes.small} ${classes.strong}`}>{result[v.id]}</span>
                {onInLv ? <ui.Button onClick={onInLv}>{t.inLv}</ui.Button> : null}
              </ui.Row>
            ) : null}
            <Rows rows={(protocol?.anwendungen ?? []).filter((a) => a.importId === v.id).map((a) => `${t.applied(date(a.am), a.angewendet, a.konflikte)} · ${a.wer}: ${a.text}`)} />
          </div>
        );
      })}
      {sync && imports.length ? (
        <>
          <ui.Subheading>{t.perPosition}</ui.Subheading>
          <ui.Table
            data={{ 'data-synczeilen': '' }}
            columns={[
              { key: 'oz', label: t.columns.oz },
              { key: 'kurztext', label: t.columns.shortText },
              { key: 'stand', label: t.columns.state },
              { key: 'werte', label: t.columns.values },
            ]}
            rows={sync.zeilen.map((z) => ({
              key: z.positionKey,
              cells: {
                oz: <span className={classes.count}>{z.oz}</span>,
                kurztext: z.kurztext,
                stand: (
                  <span className={z.status === 'konflikt' ? classes.strong : undefined} title={SYNC_WORD[z.status].erklaerung}>
                    <span aria-hidden="true">{SYNC_WORD[z.status].zeichen}</span> {SYNC_WORD[z.status].wort}
                  </span>
                ),
                werte: (
                  <span className={classes.quiet}>
                    {z.felder.map((f) => `${f.feld}: LV ${f.lv} · AVA ${f.ava}${f.sperre ? ` (${f.sperre.grund})` : ''}`).join(' · ')}
                    {z.grund ? ` ${z.grund}` : ''}
                  </span>
                ),
              },
            }))}
          />
        </>
      ) : null}
    </ui.Section>
  );
}

/* ---------------------------------------------------------------- Bearbeitetes LV aus der AVA */

/** Read the shipped example of an LV the AVA worked on (Nordtor, fictional); the record id, or null. */
export async function readAvaExample(files: Record<string, Uint8Array>, reportMessage: (t: string) => void, read: (d: string) => string): Promise<string | null> {
  const entry = Object.entries(files).find(([n]) => /08_LV_aus_AVA/.test(n));
  if (!entry) return null;
  const [path, content] = entry;
  const r = await st().avaEditedLvRead({ name: path.split('/').at(-1) ?? path, inhalt: content });
  if (!r.ok) {
    reportMessage(r.grund);
    return null;
  }
  reportMessage([read(r.vorgang.datei), ...r.meldungen].join(' · '));
  return r.vorgang.id;
}

function AvaProposal({ v, on, set, all }: { v: AvaVorschlagTyp; on: boolean; set: (id: string, on: boolean) => void; all: Map<string, AvaVorschlagTyp> }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.ava;
  const what =
    v.art === 'wert' && v.feld
      ? `${v.oz} · ${v.feld}: ${v.lvWert || '—'} → ${v.avaWert || '—'}`
      : `${t.proposalKind[v.art] ?? v.art} ${v.oz}${v.ozNeu ? ` → ${v.ozNeu}` : ''}${v.neu ? `: ${v.neu.oz} ${v.neu.kurztext}` : ''}${v.titel ? `: ${v.titel.name}` : ''}`;
  const label = `${v.bestaetigen ? `${t.confirmRemove}: ` : ''}${what}`;
  return (
    <div data-ava-vorschlag={v.id} data-art={v.art}>
      {v.uebernehmbar ? <ui.Tick label={label} on={on} onSwitch={() => set(v.id, !on)} /> : <span className={classes.quiet}>{label}</span>}
      <div className={`${classes.small} ${classes.quiet}`}>
        {v.uebernehmbar ? v.vorauswahlGrund : <span className={classes.strong}>{v.nichtUebernehmbar}</span>}
        {v.grund && v.grund !== v.vorauswahlGrund ? ` · ${v.grund}` : ''}
      </div>
      {v.neu?.artHinweis ? (
        <div className={`${classes.small} ${classes.quiet}`} data-arthinweis="">
          {v.neu.artHinweis}
        </div>
      ) : null}
      {v.braucht.length ? (
        <ui.Row kind="aktionen">
          <span className={classes.small}>{t.needs}</span>
          {v.braucht.map((b) => (
            <ui.Button key={b} onClick={() => set(b, true)}>
              {all.get(b)?.titel?.name ?? all.get(b)?.oz ?? b}
            </ui.Button>
          ))}
        </ui.Row>
      ) : null}
    </div>
  );
}

function Check({ a }: { a: AvaComparison }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.ava;
  const sp = t.fieldColumns;
  // A deletion is never pre-ticked, whatever the pre-selection says.
  const [choice, setChoice] = useState<Record<string, boolean>>(() => Object.fromEntries(a.vorschlaege.map((v) => [v.id, v.vorauswahl && v.uebernehmbar && !v.bestaetigen])));
  const [allRows, setAllRows] = useState(false);
  const [after, setAfter] = useState<{ text: string; rejected: { vorschlag: string; grund: string }[]; messages: string[] } | null>(null);
  const all = new Map(a.vorschlaege.map((v) => [v.id, v]));
  const set = (id: string, on: boolean) => setChoice((w) => ({ ...w, [id]: on }));
  const chosen = a.vorschlaege.filter((v) => choice[v.id] && v.uebernehmbar).map((v) => v.id);
  const rows = a.zeilen.filter((z) => allRows || z.ausgang !== 'unveraendert' || z.art !== 'beide' || z.vorschlaege.length > 0);
  const proposal = (id: string) => {
    const v = all.get(id);
    return v ? <AvaProposal key={id} v={v} on={choice[id] === true} set={set} all={all} /> : null;
  };
  return (
    <div data-abgleich="">
      <p className={classes.strong}>{a.basis.text}</p>
      <p className={classes.small}>{a.fuehrend.text}</p>
      <p className={classes.small}>{a.zusammenfassung}</p>
      {a.titel.length > 0 ? (
        <>
          <ui.Subheading>{t.titleRows}</ui.Subheading>
          {a.titel.map((x) => (
            <div key={x.id} data-titelzeile={x.art}>
              <ui.Row kind="auswahl">
                <span className={classes.count}>{x.key}</span>
                <span>{x.name.ava?.anzeige ?? x.name.lv?.anzeige ?? x.name.basis?.anzeige ?? ''}</span>
                <span className={`${classes.quiet} ${classes.small}`}>{ROWS_WORD[x.art]}</span>
                <OutputWord a={x.name.ausgang} />
              </ui.Row>
              <Rows rows={x.hinweise} />
              {x.vorschlag ? proposal(x.vorschlag) : null}
            </div>
          ))}
        </>
      ) : null}
      <ui.Subheading>{t.positions}</ui.Subheading>
      <ui.Tick label={t.alsoUnchanged(a.zahlen.unveraendert)} on={allRows} onSwitch={() => setAllRows(!allRows)} />
      {rows.map((z) => {
        const fields = z.felder.filter((f) => f.ausgang !== 'unveraendert');
        // A new position's kind hint already stands on its proposal; once is enough.
        const hints = z.hinweise.filter((h) => !z.vorschlaege.some((id) => all.get(id)?.neu?.artHinweis === h));
        return (
          <div key={z.id} data-zeile={z.art} data-ausgang={z.ausgang}>
            <ui.Row kind="auswahl">
              <span className={`${classes.count} ${classes.strong}`}>{z.oz.lv ?? z.oz.ava ?? z.oz.basis}</span>
              <span>{z.kurztext}</span>
              <span className={`${classes.quiet} ${classes.small}`}>{ROWS_WORD[z.art]}</span>
              <OutputWord a={z.ausgang} />
            </ui.Row>
            {z.zuordnung ? <Rows rows={[t.assignment(z.zuordnung.grund)]} /> : null}
            {z.erzeugt ? (
              <div className={`${classes.small} ${classes.quiet}`} title={t.generatedTip}>
                {t.generated}
              </div>
            ) : null}
            {fields.length > 0 ? (
              <ui.Table
                columns={[
                  { key: 'feld', label: sp.field },
                  { key: 'basis', label: sp.base },
                  { key: 'ava', label: sp.ava },
                  { key: 'lv', label: sp.lv },
                  { key: 'ergebnis', label: sp.result },
                  { key: 'grund', label: sp.reason },
                ]}
                rows={fields.map((f) => ({
                  key: f.feld,
                  cells: {
                    feld: f.feld,
                    basis: f.basis?.anzeige ?? '—',
                    ava: f.ava?.anzeige ?? '—',
                    lv: f.lv?.anzeige ?? '—',
                    ergebnis: <OutputWord a={f.ausgang} />,
                    grund: <span className={`${classes.quiet} ${classes.small}`}>{f.grund}</span>,
                  },
                }))}
              />
            ) : null}
            {hints.map((h) => (
              <div key={h} className={`${classes.small} ${classes.quiet}`} data-hinweis="">
                {h}
              </div>
            ))}
            {z.vorschlaege.map(proposal)}
          </div>
        );
      })}
      {a.ozZuordnung.length > 0 ? (
        <>
          <ui.Subheading>{t.ozAssignment}</ui.Subheading>
          <ui.Table
            columns={[
              { key: 'alt', label: t.ozColumns.old },
              { key: 'neu', label: t.ozColumns.fresh },
              { key: 'lv', label: t.ozColumns.lv },
              { key: 'kurztext', label: t.ozColumns.shortText },
              { key: 'grund', label: t.ozColumns.reason },
            ]}
            rows={a.ozZuordnung.map((o) => ({
              key: `${o.alt}-${o.neu}`,
              cells: {
                alt: <span className={classes.count}>{o.alt}</span>,
                neu: <span className={`${classes.count} ${classes.strong}`}>{o.neu}</span>,
                lv: <span className={classes.count}>{o.lv ?? '—'}</span>,
                kurztext: o.kurztext,
                grund: <span className={classes.small}>{o.grund}</span>,
              },
            }))}
          />
        </>
      ) : null}
      <ui.Expand title={t.limits(a.grenzen.length)}>
        <Rows rows={a.grenzen} />
      </ui.Expand>
      <p className={`${classes.small} ${classes.strong}`}>{a.hinweis}</p>
      <ui.Row kind="aktionen">
        <ui.Button
          tip={t.adoptNTip}
          kind="haupt"
          disabled={!a.importId}
          onClick={async () => {
            if (!a.importId) return;
            const r = st().avaComparisonApply(a.importId, chosen);
            if (!r.ok) return services.reportMessage(r.grund);
            setAfter({ text: r.text, rejected: r.abgelehnt, messages: r.meldungen });
            services.reportMessage(r.text);
            await services.recalculate();
          }}
        >
          {t.adoptN(chosen.length)}
        </ui.Button>
      </ui.Row>
      {after ? (
        <div data-nachher="">
          <p className={classes.strong}>{after.text}</p>
          {after.rejected.map((x) => (
            <div key={x.vorschlag} className={classes.small}>
              <span className={classes.strong}>{t.notApplied}</span> {all.get(x.vorschlag)?.oz ?? x.vorschlag}: {x.grund}
            </div>
          ))}
          <Rows rows={after.messages} />
        </div>
      ) : null}
    </div>
  );
}

export function AvaEdited({ start = null }: { start?: string | null }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.ava;
  useAvaState();
  // A confirmed pair changes the comparison: re-read it when the answers change.
  useStore((s) => s.assignments);
  const edited = st()
    .avaProcesses()
    .filter((v) => v.richtung === 'ein' && v.bearbeitet === true)
    .sort((x, y) => x.nr - y.nr);
  const [importId, setImportId] = useState<string | null>(start);
  const id = importId && edited.some((v) => v.id === importId) ? importId : (edited.at(-1)?.id ?? null);
  const leading = st().avaLeading();
  const r = id ? st().avaComparison(id) : null;
  const read = async (f: File) => {
    const e = await st().avaEditedLvRead(await fileInput(f));
    if (!e.ok) return services.reportMessage(e.grund);
    services.reportMessage([t.read(e.vorgang.datei), ...e.meldungen].join(' · '));
    setImportId(e.vorgang.id);
  };
  return (
    <ui.Section title={t.parts.bearbeitet} data={{ 'data-bearbeitet': '' }}>
      <ui.Row kind="aktionen">
        <ui.Button tip={t.readEditedTip} kind="haupt" onClick={() => services.chooseFile('.x83,.x82,.x84,.x86,.X83,.X82,.X84,.X86,.xml', (f) => void read(f))}>
          {t.readEdited}
        </ui.Button>
        <ui.Button
          onClick={() =>
            void readAvaExample(services.exampleFiles(), services.reportMessage, t.read).then((fresh) => {
              if (fresh) setImportId(fresh);
            })
          }
        >
          {t.example}
        </ui.Button>
        {edited.length > 1 ? (
          <ui.Choice label={t.which} name="ava-bearbeitet" list value={id ?? ''} options={edited.map((v) => ({ value: v.id, label: `${v.datei} (${date(v.am)})` }))} onChoice={setImportId} />
        ) : null}
      </ui.Row>
      {leading ? (
        <ui.Row kind="auswahl">
          <span className={classes.quiet}>{t.leading}</span>
          <ui.Choice<LeadingSystem>
            label={t.leading}
            name="ava-fuehrend"
            value={leading.setting}
            options={LEADING_SYSTEMS.map((f) => ({ value: f, label: LEADING_WORD[f] }))}
            onChoice={(f) => {
              const x = st().avaLeadingSet(f);
              services.reportMessage(x.ok ? x.text : x.grund);
            }}
          />
        </ui.Row>
      ) : null}
      {r && !r.ok ? <ui.Hint kind="meldung">{r.grund}</ui.Hint> : null}
      {/* A new file or a new leading system starts the ticks from the pre-selection again. */}
      {r?.ok ? <AssignmentProposals questions={comparisonQuestions(r.abgleich)} showSource={false} /> : null}
      {r?.ok ? <Check key={`${r.abgleich.importId ?? 'ohne'}-${leading?.setting ?? ''}`} a={r.abgleich} /> : !id ? (
        <p className={classes.quiet} title={t.editedNoneTip}>
          {t.editedNone}
        </p>
      ) : null}
    </ui.Section>
  );
}

/* ---------------------------------------------------------------- Profile */

function ProfileCard({ p }: { p: AvaProgramProfile }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.ava;
  const [notes, setNotes] = useState(p.notizen);
  const [experience, setExperience] = useState({ text: '', programmVersion: '' });
  const save = (fresh: AvaProgramProfile) => {
    const r = st().avaProfilSet(fresh);
    services.reportMessage(r.ok ? r.text : r.grund);
  };
  const es = t.experienceColumns;
  return (
    <div data-profil={p.id}>
      <ui.Subheading>
        {p.name} · {p.programm}
      </ui.Subheading>
      <p className={`${classes.quiet} ${classes.small}`}>{[p.gaebVersion ? `GAEB ${p.gaebVersion}` : t.withoutVersion, p.phasen.join(', ')].filter(Boolean).join(' · ')}</p>
      <ui.Row kind="auswahl">
        <ui.Choice
          label={`${t.version} ${p.name}`}
          name={`ava-profil-version-${p.id}`}
          list
          value={p.gaebVersion ?? ''}
          options={[{ value: '', label: t.withoutVersion }, ...EXPORTER_VERSIONS.map((x) => ({ value: x, label: `GAEB ${x}` }))]}
          onChoice={(x) => save({ ...p, gaebVersion: (x || null) as Version | null })}
        />
        <ui.Input label={`${t.notes} ${p.name}`} placeholder={t.notes} value={notes} onChange={setNotes} onDone={() => notes !== p.notizen && save({ ...p, notizen: notes })} wide />
      </ui.Row>
      {p.erfahrungen.length ? (
        <ui.Table
          columns={[
            { key: 'am', label: es.at },
            { key: 'wer', label: es.who },
            { key: 'text', label: es.text },
            { key: 'fassung', label: es.version },
          ]}
          rows={p.erfahrungen.map((e) => ({
            key: e.id,
            cells: { am: date(e.am), wer: e.wer, text: e.text, fassung: <span className={classes.quiet}>{[e.phase, e.gaebVersion, e.programmVersion].filter(Boolean).join(' · ')}</span> },
          }))}
        />
      ) : null}
      <ui.Row kind="aktionen">
        <ui.Input label={t.experience} placeholder={t.experiencePlace} value={experience.text} onChange={(x) => setExperience({ ...experience, text: x })} wide />
        <ui.Input label={t.programVersion} value={experience.programmVersion} onChange={(x) => setExperience({ ...experience, programmVersion: x })} />
        <ui.Button
          tip={t.experienceEnterTip}
          disabled={!experience.text.trim()}
          onClick={() => {
            const r = st().avaExperienceEnter(p.id, { text: experience.text.trim(), ...(experience.programmVersion.trim() ? { programmVersion: experience.programmVersion.trim() } : {}) });
            services.reportMessage(r.ok ? r.text : r.grund);
            if (r.ok) setExperience({ text: '', programmVersion: '' });
          }}
        >
          {t.experienceEnter}
        </ui.Button>
      </ui.Row>
    </div>
  );
}

export function AvaProfile() {
  const { ui, texts, services } = useDesign();
  const t = texts.ava;
  useAvaState();
  const profile = st().avaProfile();
  const empty = { name: '', programm: 'andere' as AvaProgram, gaebVersion: '' as Version | '', notizen: '' };
  const [fresh, setNew] = useState(empty);
  return (
    <ui.Section title={t.profileTitle} data={{ 'data-profile': '' }}>
      {profile.map((p) => (
        <ProfileCard key={`${p.id}-${p.notizen}`} p={p} />
      ))}
      <ui.Subheading>{t.createProfile}</ui.Subheading>
      <ui.Row kind="aktionen">
        <ui.Input label={t.profileName} value={fresh.name} onChange={(x) => setNew({ ...fresh, name: x })} />
        <ui.Choice label={t.program} name="ava-neu-programm" list value={fresh.programm} options={AVA_PROGRAMS.map((p) => ({ value: p, label: p }))} onChoice={(x) => setNew({ ...fresh, programm: x })} />
        <ui.Choice
          label={t.version}
          name="ava-neu-version"
          list
          value={fresh.gaebVersion}
          options={[{ value: '' as const, label: t.withoutVersion }, ...EXPORTER_VERSIONS.map((x) => ({ value: x, label: `GAEB ${x}` }))]}
          onChoice={(x) => setNew({ ...fresh, gaebVersion: x })}
        />
        <ui.Input label={t.notes} value={fresh.notizen} onChange={(x) => setNew({ ...fresh, notizen: x })} wide />
        <ui.Button
          disabled={!fresh.name.trim()}
          onClick={() => {
            const phases: AvaPhase[] = ['X83', 'X84', 'X86'];
            const r = st().avaProfilSet({ id: slug(fresh.name), name: fresh.name.trim(), programm: fresh.programm, gaebVersion: fresh.gaebVersion || null, phasen: phases, ozMaske: null, notizen: fresh.notizen, erfahrungen: [] });
            services.reportMessage(r.ok ? r.text : r.grund);
            if (r.ok) setNew(empty);
          }}
        >
          {t.createProfile}
        </ui.Button>
      </ui.Row>
      <ui.Row kind="aktionen">
        <ui.Button
          onClick={() => {
            const d = st().avaProfileFile();
            if (d) downloadBytes(d.name, d.text, 'application/json');
            else services.reportMessage(t.noProfiles);
          }}
        >
          {t.saveProfile}
        </ui.Button>
        <ui.Button
          onClick={() =>
            services.chooseFile('.json', (f) =>
              void f.text().then((text) => {
                const r = st().avaProfileRead(text);
                services.reportMessage(r.ok ? r.text : r.grund);
              }),
            )
          }
        >
          {t.readProfile}
        </ui.Button>
      </ui.Row>
    </ui.Section>
  );
}

/* ---------------------------------------------------------------- Protokoll */

export function AvaProtocol() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.ava;
  const sp = t.protocolColumns;
  useAvaState();
  const [all, setAll] = useState(false);
  const v = st().avaProcesses(all);
  const blocked = st().avaProtocolNow()?.einstellungen.prueflisteBlockiert ?? false;
  const cell = (x: ReactNode) => x ?? '—';
  return (
    <ui.Section title={t.protocolTitle} data={{ 'data-protokoll': '' }}>
      <ui.Row kind="aktionen">
        <ui.Tick label={t.allTrades} on={all} onSwitch={() => setAll(!all)} />
        <ui.Button onClick={() => downloadBytes(all ? 'AVA-Austauschprotokoll_Projekt.csv' : 'AVA-Austauschprotokoll.csv', st().avaProtocolCsvText(all), 'text/csv;charset=utf-8')}>{t.csv}</ui.Button>
        <ui.Tick
          label={t.block}
          on={blocked}
          onSwitch={() => {
            const r = st().avaSettingsSet({ prueflisteBlockiert: !blocked });
            services.reportMessage(r.ok ? r.text : r.grund);
          }}
        />
      </ui.Row>
      {v.length === 0 ? (
        <p className={classes.quiet}>{t.empty}</p>
      ) : (
        <ui.Table
          data={{ 'data-avaprotokoll': '' }}
          columns={[
            { key: 'nr', label: sp.number, count: true },
            { key: 'richtung', label: sp.direction },
            { key: 'datei', label: sp.file },
            { key: 'phase', label: sp.phase },
            { key: 'am', label: sp.at },
            { key: 'wer', label: sp.who },
            { key: 'programm', label: sp.program },
            { key: 'anlass', label: sp.occasion },
            { key: 'empfaenger', label: sp.recipient },
            { key: 'gewerk', label: sp.trade },
            { key: 'bezug', label: sp.reference },
          ]}
          rows={v.map((x) => ({
            key: x.id,
            cells: {
              nr: x.nr,
              richtung: x.richtung === 'aus' ? t.out : t.in,
              datei: (
                <>
                  {x.datei}
                  {x.nachgetragen ? <span className={`${classes.quiet} ${classes.small}`}> · {t.supplemented}</span> : null}
                </>
              ),
              phase: `${x.phase}${x.gaebVersion ? ` · ${x.gaebVersion}` : ''}`,
              am: date(x.am),
              wer: x.wer,
              programm: cell(x.programm),
              anlass: x.anlass,
              empfaenger: cell(x.empfaenger),
              gewerk: cell(x.gewerk),
              bezug: x.bezug ? <span className={classes.quiet}>{`${x.bezug.exportId ? `${sp.number} ${v.find((e) => e.id === x.bezug?.exportId)?.nr ?? '?'}` : '—'} (${x.bezug.sicherheit})`}</span> : '',
            },
          }))}
        />
      )}
    </ui.Section>
  );
}

/** The parts in order, for a layout that shows them as tabs. */
export const AVA_PARTS = ['versand', 'aenderungen', 'ruecklauf', 'bearbeitet', 'profile', 'protokoll'] as const;
export type AvaPart = (typeof AVA_PARTS)[number];

/** One part by key (Reiter's tabs); Stapel shows them all in this order. */
export function AvaPartView({ part, onInLv, editedStart }: { part: AvaPart; onInLv?: () => void; editedStart?: string | null }) {
  switch (part) {
    case 'versand':
      return <AvaDispatch />;
    case 'aenderungen':
      return <AvaChanges />;
    case 'ruecklauf':
      return <AvaReturn onInLv={onInLv} />;
    case 'bearbeitet':
      return <AvaEdited start={editedStart ?? null} />;
    case 'profile':
      return <AvaProfile />;
    default:
      return <AvaProtocol />;
  }
}
