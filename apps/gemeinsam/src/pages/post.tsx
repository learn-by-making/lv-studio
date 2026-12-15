/**
 * The Post tool as a shared part: mails into the project's Postfach,
 * evaluated into proposals, each decided by the planner. Applying goes only through
 * `postVorschlagEntscheiden` — the store applies, then marks. Answers that contradict,
 * „nicht zugeordnet" and „unsortiert" stay the planner's to write by hand, so they have no
 * „übernehmen". The mails themselves stay in this session.
 */
import { downloadBytes, useStack, useStore } from '@lv-studio/app-state';
import type { MailProposal } from '@lv-studio/post';
import { useState } from 'react';
import { useDesign } from '../controls/design.js';
import type { TEXTS_POST } from './texts-post.js';

type Result = { ok: true; text: string; messages?: readonly string[] } | { ok: false; grund: string };

/** „14.10.2026 10:12" from an ISO date; a dash when there is none. */
export function postDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}` : iso;
}

/** Where a proposal lands once taken: a group of the list. */
const TARGET: Record<MailProposal['art'], 'punkte' | 'hinweise' | 'grundlagen' | 'unsortiert'> = {
  antwort: 'punkte',
  'neuer-punkt': 'punkte',
  'nicht-zugeordnet': 'punkte',
  notiz: 'hinweise',
  'grundlage-neu': 'grundlagen',
  'grundlage-fassung': 'grundlagen',
  'grundlage-ergaenzung': 'grundlagen',
  unsortiert: 'unsortiert',
};

function content(v: MailProposal, t: typeof TEXTS_POST): string {
  switch (v.art) {
    case 'antwort':
      return t.answer(v.punktNr ?? v.punktId, v.antwort);
    case 'neuer-punkt':
      return t.newItem(v.punkt.topic, v.punkt.oz);
    case 'notiz':
      return t.note(v.gewerk, v.notiz.text);
    case 'grundlage-neu':
      return t.foundationNew(v.grundlage.name, v.grundlage.plannummer, v.grundlage.index);
    case 'grundlage-fassung':
      return v.meldung;
    case 'grundlage-ergaenzung':
      return t.supplement(v.ergaenzung.text);
    default:
      return `${v.grund} ${v.text}`;
  }
}

function severalFiles(accept: string, onFiles: (files: File[]) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.multiple = true;
  input.onchange = () => {
    const files = [...(input.files ?? [])];
    if (files.length) onFiles(files);
  };
  input.click();
}

interface TrackOption {
  value: string;
  label: string;
}

function ProposalRow({ v, tracks, report }: { v: MailProposal; tracks: readonly TrackOption[]; report: (r: Result | Promise<Result>) => Promise<void> }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.post;
  const [track, setTrack] = useState('');
  const onlyManual = v.art === 'nicht-zugeordnet' || v.art === 'unsortiert' || (v.art === 'antwort' && v.konflikt !== undefined);
  const needsTrack = v.art === 'notiz' && !v.spur;
  const status = t.vstatus[v.status] ?? v.status;
  return (
    <div data-postvorschlag={v.id} data-vorschlag={v.status}>
      <ui.Row kind="auswahl">
        <span className={classes.strong} data-ki-marke="">
          {t.marker}
        </span>
        <span className={classes.strong}>{t.kind[v.art] ?? v.art}</span>
        <span className={`${classes.quiet} ${classes.small}`}>
          {v.absender} · {postDate(v.am)} · {v.regel.text}
        </span>
        <span className={v.status === 'vorgeschlagen' ? classes.strong : classes.quiet}>
          {v.entschieden ? t.decidedAt(status, postDate(v.entschieden.am)) : status}
        </span>
      </ui.Row>
      <div data-vorschlag-wert="">{content(v, t)}</div>
      <div className={`${classes.quiet} ${classes.small}`} title={v.beleg.text}>
        „{v.beleg.text.length > 160 ? `${v.beleg.text.slice(0, 160)} …` : v.beleg.text}"
      </div>
      {v.art === 'antwort' && v.konflikt ? <div className={`${classes.small} ${classes.strong}`}>{v.konflikt}</div> : null}
      {v.status === 'vorgeschlagen' ? (
        <ui.Row kind="aktionen">
          {needsTrack ? (
            <ui.Choice label={t.track} name={`post-spur-${v.id}`} list value={track} options={[{ value: '', label: t.chooseTrack }, ...tracks]} onChoice={setTrack} />
          ) : null}
          {onlyManual ? (
            <span className={classes.quiet}>{t.fromManual}</span>
          ) : (
            <ui.Button
              kind="haupt"
              disabled={needsTrack && !track}
              onClick={() => void report(useStore.getState().postProposalDecide(v.id, 'uebernehmen', needsTrack && track ? { track: track } : undefined))}
            >
              {t.adopt}
            </ui.Button>
          )}
          <ui.Button onClick={() => void report(useStore.getState().postProposalDecide(v.id, 'verwerfen'))}>{t.discard}</ui.Button>
        </ui.Row>
      ) : null}
    </div>
  );
}

export function PostTool() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.post;
  const stack = useStack((s) => s.stack);
  useStore((s) => s.postFiles);
  const [, fresh] = useState(0);
  const [filter, setFilter] = useState<'offen' | 'alle'>('offen');
  const [filing, setFiling] = useState<Record<string, string[]>>({});
  const s = useStore.getState();
  const fach = s.mailboxNow();
  if (!stack || !fach)
    return (
      <ui.Section title={t.title} data={{ 'data-post': '' }}>
        <p className={classes.quiet}>{t.withoutProject}</p>
      </ui.Section>
    );

  const report = async (r: Result | Promise<Result>) => {
    const e = await r;
    if (e.ok) {
      services.reportMessage(e.text);
      for (const m of e.messages ?? []) services.reportMessage(m);
    } else services.reportMessage(e.grund);
    fresh((x) => x + 1);
  };
  const read = (files: File[]) =>
    void report(
      (async () => s.postFilesRead(await Promise.all(files.map(async (f) => ({ name: f.name, inhalt: new Uint8Array(await f.arrayBuffer()) })))))(),
    );
  const downloadReport = (hidden: boolean) => downloadBytes(hidden ? 'postbericht.txt' : 'postbericht-mit-absendern.txt', s.postReportText(hidden), 'text/plain');

  const tradeName = (id: string) => stack.trades.find((g) => g.id === id)?.name ?? id;
  const trackFor = (v: MailProposal): TrackOption[] =>
    stack.tracks
      .filter((x) => v.art !== 'notiz' || !v.gewerk || !x.trade || tradeName(x.trade).toLowerCase() === v.gewerk.toLowerCase())
      .map((x) => ({ value: x.id, label: x.trade ? `${tradeName(x.trade)} · ${x.phase}` : x.id }));

  const all = s.postProposals();
  const shown = filter === 'offen' ? all.filter((v) => v.status === 'vorgeschlagen') : all;
  const groups = (['punkte', 'hinweise', 'grundlagen', 'unsortiert'] as const).map((g) => ({
    g,
    alle: all.filter((v) => TARGET[v.art] === g),
    list: shown.filter((v) => TARGET[v.art] === g),
  }));

  return (
    <ui.Section title={t.title} data={{ 'data-post': '' }}>
      <ui.Row kind="aktionen">
        <ui.Button tip={t.readTip} kind="haupt" onClick={() => severalFiles('.eml,.msg', read)}>
          {t.read}
        </ui.Button>
        <ui.Button onClick={() => void report(s.postEvaluate())}>{t.evaluate}</ui.Button>
        <ui.Button onClick={() => downloadReport(true)}>{t.report}</ui.Button>
        <ui.Button onClick={() => downloadReport(false)}>{t.reportOpen}</ui.Button>
      </ui.Row>
      {fach.mails.length === 0 ? (
        <p className={classes.quiet}>{t.empty}</p>
      ) : (
        <>
          <ui.Row kind="auswahl">
            <ui.Choice
              label={t.filter}
              name="post-filter"
              value={filter}
              options={[
                { value: 'offen', label: t.filterChoice.open },
                { value: 'alle', label: t.filterChoice.all },
              ]}
              onChoice={setFilter}
            />
          </ui.Row>
          {shown.length === 0 ? <p className={classes.quiet}>{t.noOpen}</p> : null}
          {groups.map(({ g, alle: inGruppe, list }) =>
            list.length === 0 ? null : (
              <div key={g} data-postgruppe={g}>
                <ui.Subheading>
                  {t.group[g]} <span className={`${classes.quiet} ${classes.small}`}>{t.openOf(inGruppe.filter((v) => v.status === 'vorgeschlagen').length, inGruppe.length)}</span>
                </ui.Subheading>
                {list.map((v) => (
                  <ProposalRow key={v.id} v={v} tracks={trackFor(v)} report={report} />
                ))}
              </div>
            ),
          )}
          <ui.Subheading>{t.mailbox(fach.mails.length, fach.doppeltGezaehlt)}</ui.Subheading>
          <ui.Table
            data={{ 'data-postfach': '' }}
            columns={[
              { key: 'datum', label: t.columns.date },
              { key: 'betreff', label: t.columns.subject },
              { key: 'von', label: t.columns.from },
              { key: 'stand', label: t.columns.state },
              { key: 'aktion', label: t.columns.action },
            ]}
            rows={fach.mails.map((m) => ({
              key: m.schluessel,
              cells: {
                datum: <span className={classes.count}>{postDate(m.datum)}</span>,
                betreff: (
                  <span className={m.status === 'ignoriert' ? classes.quiet : classes.strong} data-postmail={m.status}>
                    {m.betreff || t.withoutSubject}
                    {m.anhaenge.length ? <span className={`${classes.quiet} ${classes.small}`}> · {t.attachments(m.anhaenge.map((a) => a.dateiname).join(', '))}</span> : null}
                    {filing[m.schluessel] ? <div className={`${classes.quiet} ${classes.small} ${classes.count}`}>{filing[m.schluessel]?.join(' · ')}</div> : null}
                  </span>
                ),
                von: m.von ? (m.von.name ?? m.von.adresse) : '—',
                stand: (
                  <span className={classes.small}>
                    {t.status[m.status] ?? m.status} · {t.proposalsN(m.vorschlaege.length)}
                  </span>
                ),
                aktion: (
                  <ui.Row kind="aktionen">
                    <ui.Button onClick={() => void report(s.postMailIgnorieren(m.schluessel, m.status !== 'ignoriert'))}>
                      {m.status === 'ignoriert' ? t.againOn : t.ignore}
                    </ui.Button>
                    <ui.Button
                      onClick={async () => {
                        const r = await s.postFiling(m.schluessel);
                        if (!r.ok) return services.reportMessage(r.reason);
                        setFiling((a) => ({ ...a, [m.schluessel]: r.entries.map((e) => e.pfad) }));
                      }}
                    >
                      {t.filing}
                    </ui.Button>
                  </ui.Row>
                ),
              },
            }))}
          />
        </>
      )}
    </ui.Section>
  );
}
