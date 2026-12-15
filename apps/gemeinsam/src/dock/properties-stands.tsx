/**
 * The sections „Datei“ and „Versionen“ of the window „Eigenschaften“:
 * the version (in the code a Stand) of each input a Baustein reads, and going back to an older one on
 * purpose. The view always shows the newest version; an older one is never a row
 * on screen elsewhere.
 *
 * Each name stands once: the Baustein's at the top of the window, the file's in
 * „Datei“. The source's name is shown only when the Baustein reads more than one (then it tells them
 * apart), and a row of „Versionen“ names its file only where it differs from the current file.
 *
 * Everything it says comes from the store (`standsOf`, `sourcesOfBlock`, `compareStandsOf`,
 * `lastStand`) and from the pure display helper (`standComparisonView`); the actions are the store's
 * (`activateStand`, `removeStand`, `setStandContentDate`). The setting lock „Dateien“ is
 * deliberately not wired in: loading and going back between files is open to every user.
 *
 * Like every shared part it writes no class of its own and no colour: the layouts draw it by
 * `data-properties-file-stand`, `data-properties-stands`, `data-stand-source`, `data-stand` (with
 * `data-stand-current`, `data-stand-stored`), `data-stand-actions`, `data-stand-comparison` and the
 * marks inside it. Where the version's file lies in the project folder and its state come from the
 * shared `StandFolderMark`.
 */
import {
  compareStandsOf,
  defaultKeyColumns,
  keyColumnChoices,
  type RowLabel,
  type Shown,
  sourcesOfBlock,
  standComparisonView,
  standsOf,
  standsWithFirst,
  useStore,
} from '@lv-studio/app-state';
import { type SourceRef, type SourceStand, sameSource } from '@lv-studio/lv-model';
import { type ReactNode, useMemo, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { ConfirmButton, Draft } from '../controls/parts.js';
import { StandFolderMark } from '../project-folder.js';

const numberOf = (s: Pick<SourceStand, 'id'>): number => {
  const m = /^stand-(\d+)$/.exec(s.id);
  return m ? Number(m[1]) : 0;
};
const keyOf = (source: SourceRef): string => JSON.stringify(source);

function useWords() {
  return useDesign().texts.properties.stands;
}

/** A fact the Stand does not have: the word, never an empty cell, 0 or today. */
function NotRecorded() {
  const { classes } = useDesign();
  const w = useWords();
  return (
    <span className={classes.quiet} data-properties-missing="">
      {w.notRecorded}
    </span>
  );
}

/** The source as the planner calls it; only when the Baustein reads more than one (`shown`). */
function SourceName({ source, shown }: { source: SourceRef; shown: boolean }) {
  const { classes } = useDesign();
  const w = useWords();
  if (!shown) return null;
  return (
    <p className={classes.strong} data-stand-source-name="">
      {w.source(source.kind, source.kind === 'bausteindatei' ? source.file : undefined)}
    </p>
  );
}

/** Whether a source without Stände has data (it then gets Stand 1 on the next load), as the store says. */
function useHasData(source: SourceRef, stands: readonly SourceStand[]): boolean {
  const project = useStore((s) => s.project);
  return useMemo(() => {
    if (stands.length > 0 || !project) return false;
    if (source.kind === 'bausteindatei') return true;
    return standsWithFirst(useStore.getState(), source).some((s) => sameSource(s.source, source));
  }, [project, source, stands.length]);
}

/** One source in „Datei“: the facts of its active Stand. */
function FileOfSource({ source, several }: { source: SourceRef; several: boolean }) {
  const { ui, classes } = useDesign();
  const w = useWords();
  const project = useStore((s) => s.project);
  const lastStand = useStore((s) => s.lastStand);
  const stands = standsOf(project, source);
  const hasData = useHasData(source, stands);
  const [refusal, setRefusal] = useState<string | null>(null);
  const active = stands.find((s) => s.active);
  const newest = stands[0];
  const same = lastStand && lastStand.outcome === 'same' && sameSource(lastStand.source, source) && lastStand.standId === active?.id ? lastStand.text : null;
  const fact = (value: ReactNode | null | undefined) => (value === null || value === undefined ? <NotRecorded /> : value);
  return (
    <div data-stand-source={keyOf(source)}>
      <SourceName source={source} shown={several} />
      {!active ? (
        <p className={classes.quiet} data-stand-none="" title={hasData ? w.noStandYetTip : undefined}>
          {hasData ? w.noStandYet : w.nothingLoaded}
        </p>
      ) : (
        <>
          {newest && newest.id !== active.id ? (
            <p data-stand-older-active="">{w.olderActive}</p>
          ) : null}
          <dl>
            <dt>{w.fileName}</dt>
            <dd data-stand-fact="fileName">{fact(active.fileName)}</dd>
            <dt>{w.loadedAt}</dt>
            <dd data-stand-fact="loadedAt">{fact(active.loadedAt ? w.time(active.loadedAt) : null)}</dd>
            <dt>{w.contentDate}</dt>
            <dd data-stand-fact="contentDate">
              <Draft
                key={active.id}
                label={w.contentDateField}
                value={active.contentDate ?? ''}
                date
                set={(v) => {
                  const text = v.trim();
                  const r = useStore.getState().setStandContentDate(active.id, text === '' ? undefined : text);
                  setRefusal(r.ok ? null : r.grund);
                }}
              />
              {active.contentDate ? null : <NotRecorded />}
            </dd>
            <dt>{w.size}</dt>
            <dd data-stand-fact="size">{fact(active.size === undefined ? null : w.bytes(active.size))}</dd>
            <dt>{w.checksum}</dt>
            <dd data-stand-fact="checksum">
              {fact(
                active.checksum ? (
                  // Shortened on screen; the full value is the abbreviation's title.
                  <abbr title={w.checksumFull(active.checksum)} data-stand-checksum={active.checksum}>
                    {w.checksumShort(active.checksum)}
                  </abbr>
                ) : null,
              )}
            </dd>
          </dl>
          {refusal ? (
            <p className={classes.warning} data-stand-refused="">
              {refusal}
            </p>
          ) : null}
        </>
      )}
      {same ? (
        <ui.Hint kind="meldung" data={{ 'data-stand-same-load': '' }}>
          {same}
        </ui.Hint>
      ) : null}
    </div>
  );
}

/** The comparison of one older Stand with the active one. */
function Comparison({ older, current }: { older: SourceStand; current: SourceStand }) {
  const { ui, classes } = useDesign();
  const w = useWords();
  const project = useStore((s) => s.project);
  const preset = defaultKeyColumns(current)[0] ?? '';
  const [chosen, setChosen] = useState<string | null>(null);
  const key = chosen ?? preset;
  const choices = keyColumnChoices(older.table, current.table);
  const options = [
    { value: '', label: w.noKey },
    ...(key !== '' && !choices.includes(key) ? [key] : []).concat(choices).map((c) => ({ value: c, label: c })),
  ];
  const result = compareStandsOf(project, older.id, current.id, key === '' ? [] : [key]);
  // The file name only where it differs from the current one's: the current file is named in „Datei“.
  const describe = (s: SourceStand) =>
    w.described(
      w.standName(numberOf(s)),
      s.active ? w.current : null,
      s.id === current.id || s.fileName === current.fileName ? null : (s.fileName ?? w.fileNameMissing),
      s.loadedAt ? w.time(s.loadedAt) : w.notRecorded,
    );
  const head = (
    <>
      <ui.Subheading>{w.compareHead}</ui.Subheading>
      <p data-stand-compared="">{w.compared(describe(older), describe(current))}</p>
    </>
  );
  if (!result?.ok) {
    return (
      <div data-stand-comparison="">
        {head}
        <p className={classes.quiet} title={older.table ? w.noCompareCurrentTip : w.noCompareTip}>
          {w.noCompare}
        </p>
      </div>
    );
  }
  const v = standComparisonView(result.diff);
  const missing = [...v.missingKeyColumns.before.map(() => w.olderStand), ...v.missingKeyColumns.after.map(() => w.currentStand)];
  const label = (r: RowLabel) => (r.label === '' ? w.emptyRow : r.label);
  const list = <T extends RowLabel>(mark: string, title: string, part: Shown<T>, row: (r: T) => ReactNode) =>
    part.shown.length === 0 ? null : (
      <div data-stand-diff={mark}>
        <ui.Subheading>{title}</ui.Subheading>
        <ul>
          {part.shown.map((r, i) => (
            <li key={i}>{row(r)}</li>
          ))}
        </ul>
        {part.more > 0 ? (
          <p className={classes.quiet} data-stand-more="">
            {w.more(part.more)}
          </p>
        ) : null}
      </div>
    );
  return (
    <div data-stand-comparison="" data-keyed={v.keyed ? 'ja' : 'nein'}>
      {head}
      <ui.Choice label={w.keyColumn} name={`stand-key-${older.id}`} value={key} options={options} onChoice={(c) => setChosen(c)} list />
      {!v.keyed ? (
        <p data-stand-without-key="" title={w.withoutKeyTip}>
          {missing.length > 0 ? w.keyMissing(v.keyColumns.map(w.quoted).join(', '), missing.join(' und ')) : w.withoutKey}
        </p>
      ) : null}
      <p data-stand-counts="">
        {[
          w.count(w.countAdded, v.counts.added),
          w.count(w.countRemoved, v.counts.removed),
          ...(v.keyed ? [w.count(w.countChanged, v.counts.changed)] : []),
          w.count(w.countUnchanged, v.counts.unchanged),
        ].join(' · ')}
      </p>
      {v.columns.added.length > 0 ? <p data-stand-columns="added">{w.columnsAdded(v.columns.added.map(w.quoted).join(', '))}</p> : null}
      {v.columns.removed.length > 0 ? <p data-stand-columns="removed">{w.columnsRemoved(v.columns.removed.map(w.quoted).join(', '))}</p> : null}
      {v.same ? (
        <p className={classes.strong} data-stand-same="">
          {w.noDifferences}
        </p>
      ) : null}
      {list('changed', w.changedHead, v.changed, (r) => (
        <>
          <span className={classes.strong}>{label(r)}</span>
          <ul>
            {r.cells.map((c) => (
              <li key={c.column} data-stand-cell={c.column}>
                {`${c.column}: `}
                <span className={classes.before} data-stand-before="">
                  {`${w.before} ${c.before === '' ? w.empty : w.quoted(c.before)}`}
                </span>
                {', '}
                <span className={classes.after} data-stand-after="">
                  {`${w.after} ${c.after === '' ? w.empty : w.quoted(c.after)}`}
                </span>
              </li>
            ))}
          </ul>
        </>
      ))}
      {list('added', w.addedHead, v.added, label)}
      {list('removed', w.removedHead, v.removed, label)}
      {list('unkeyed', w.unkeyedHead, v.unkeyed, (r) => `${label(r)} (${w.side[r.side]}): ${w.reason[r.reason]}`)}
    </div>
  );
}

/** One source in „Versionen“: its versions newest first, the actions per older one, the comparison. */
function StandsOfSource({ source, several }: { source: SourceRef; several: boolean }) {
  const { ui, classes, services } = useDesign();
  const w = useWords();
  const project = useStore((s) => s.project);
  const stands = standsOf(project, source);
  const hasData = useHasData(source, stands);
  const active = stands.find((s) => s.active);
  const [comparing, setComparing] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ id: string; text: string } | null>(null);
  const older = comparing ? stands.find((s) => s.id === comparing && !s.active) : undefined;
  const back = async (stand: SourceStand) => {
    setRefused(null);
    const r = await useStore.getState().activateStand(source, stand.id);
    if (!r.ok) setRefused({ id: stand.id, text: r.grund });
    else {
      // Going back runs only the blocks that read the source (`activateStand`); the rest is „nicht aktuell“.
      setComparing(null);
      services.reportMessage(r.text);
    }
  };
  const remove = (stand: SourceStand) => {
    const r = useStore.getState().removeStand(stand.id);
    if (!r.ok) setRefused({ id: stand.id, text: r.grund });
    else if (comparing === stand.id) setComparing(null);
  };
  return (
    <div data-stand-source={keyOf(source)}>
      <SourceName source={source} shown={several} />
      {stands.length === 0 ? (
        <p className={classes.quiet} data-stand-none="" title={hasData ? w.noStandYetTip : undefined}>
          {hasData ? w.noStandYet : w.nothingLoaded}
        </p>
      ) : (
        <ul>
          {stands.map((s) => {
            const n = numberOf(s);
            const facts = [
              w.loaded(s.loadedAt ? w.time(s.loadedAt) : w.notRecorded),
              ...(s.contentDate ? [w.contentOf(w.day(s.contentDate))] : []),
              // The file is named in „Datei“; a row names its own only where it differs.
              ...(active && (s.id === active.id || s.fileName === active.fileName) ? [] : [s.fileName ?? w.fileNameMissing]),
              s.table ? w.stored : w.notStored,
            ];
            return (
              <li key={s.id} data-stand={s.id} data-stand-current={s.active ? '' : undefined} data-stand-stored={s.table ? 'ja' : 'nein'}>
                <span className={classes.strong}>{w.standName(n)}</span>
                {s.active ? (
                  <>
                    {' · '}
                    <span className={classes.strong} data-stand-mark="">
                      {w.current}
                    </span>
                  </>
                ) : null}
                {` · ${facts.join(' · ')}`}
                <StandFolderMark stand={s} />
                {s.active ? null : (
                  <ui.Row kind="aktionen" data={{ 'data-stand-actions': s.id }}>
                    {s.table && active?.table ? (
                      <ui.Button kind="link" label={w.compareLabel(n)} pressed={comparing === s.id} onClick={() => setComparing(comparing === s.id ? null : s.id)} data={{ 'data-stand-compare': s.id }}>
                        {w.compare}
                      </ui.Button>
                    ) : (
                      <span className={classes.quiet} data-stand-no-compare="" title={s.table ? w.noCompareCurrentTip : w.noCompareTip}>
                        {w.noCompare}
                      </span>
                    )}
                    <ConfirmButton label={w.goBackLabel(n)} question={w.goBackQuestion} onYes={() => void back(s)} data={{ 'data-stand-back': s.id }}>
                      {w.goBack}
                    </ConfirmButton>
                    <ConfirmButton name={w.removeLabel(n)} label={w.removeLabel(n)} question={w.removeQuestion} onYes={() => remove(s)} data={{ 'data-stand-remove': s.id }}>
                      {w.removeSign}
                    </ConfirmButton>
                  </ui.Row>
                )}
                {refused?.id === s.id ? (
                  <p className={classes.warning} data-stand-refused="">
                    {refused.text}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {stands.length === 1 ? (
        <p className={classes.quiet} data-stand-no-earlier="">
          {w.noEarlier}
        </p>
      ) : null}
      {older && active ? <Comparison key={older.id} older={older} current={active} /> : null}
    </div>
  );
}

/**
 * „Datei“ and „Versionen“ for the Baustein with report id `rid` on the open track. Nothing for a
 * Baustein that reads no input.
 */
export function StandSections({ rid }: { rid: string }) {
  const w = useWords();
  const { ui } = useDesign();
  const workflow = useStore((s) => s.workflow);
  const blockFiles = useStore((s) => s.blockFiles);
  const sources = useMemo(() => sourcesOfBlock(workflow, rid, blockFiles), [workflow, rid, blockFiles]);
  if (sources.length === 0) return null;
  return (
    <>
      <section data-properties-file-stand="" aria-label={w.fileHead}>
        <ui.Subheading>{w.fileHead}</ui.Subheading>
        {sources.map((s) => (
          <FileOfSource key={keyOf(s)} source={s} several={sources.length > 1} />
        ))}
      </section>
      <section data-properties-stands="" aria-label={w.standsHead}>
        <ui.Subheading>{w.standsHead}</ui.Subheading>
        {sources.map((s) => (
          <StandsOfSource key={keyOf(s)} source={s} several={sources.length > 1} />
        ))}
      </section>
    </>
  );
}
