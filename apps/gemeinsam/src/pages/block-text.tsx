/**
 * The page of a Hauptbaustein of texts (NE12.5: Vorbemerkungen, Projektbeschreibung): its content is its text,
 * in the text editor (`text-editor.tsx`), as the LV block's page is its grid (the named exception of the rule
 * for block pages, `block-rule.test.tsx`). The text is kept by the block's report id (`blockTextNow`,
 * `Project.blockTexts`), never by kind; what the planner writes is never overwritten by a run.
 *
 * NF5c: the editor fills the page as the LV's table does, no box inside the page. Its one bar carries every
 * function in one line; at its end, where the text stands as a word (aus der Quelle, von Hand, Quelle geändert;
 * the sentence in its tooltip), „Quelle übernehmen“ and „Meinen Text behalten“ where they apply, and „Quelle“,
 * which shows the source itself to edit (the Vorbemerkungen's blocks, the Projektangaben; a moved source first
 * as it reads now) in the place of the text. The depth of the outline is kept in the block's config
 * (`blockTextDepth`); „als Datei ausgeben“ writes the text as it stands (`textFileOut`), „als Vorlage sichern“
 * keeps it in the own library (`textTemplateSave`).
 *
 * Like every shared part it writes no class, no colour and no word of its own: `section[data-block-text]` with
 * `[data-block-text-state]` (`quelle` | `von-hand` | `quelle-geaendert`), the button `[data-block-text-source-toggle]`
 * (`aria-pressed`), `[data-block-text-page]` and, in its place, `[data-block-text-source]` with
 * `[data-block-text-new]`.
 */
import { blockTextNow, textFileOut, useStore } from '@lv-studio/app-state';
import { plainText } from '@lv-studio/lv-model';
import { textFieldChoices, textFieldsOf } from '@lv-studio/projekt';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { TextEditor } from '../controls/text-editor.js';

export function BlockTextPage({ block, source }: { block: string; source: ReactNode }) {
  const { texts, classes, services } = useDesign();
  const t = texts.blockText;
  const project = useStore((s) => s.project);
  const workflow = useStore((s) => s.workflow);
  const notes = useStore((s) => s.notes);
  const now = useMemo(
    () => blockTextNow({ project, workflow, notes }, block),
    [project, workflow, notes, block],
  );
  const stored = now?.state.text ?? '';
  const [value, setValue] = useState(stored);
  const [showSource, setShowSource] = useState(false);
  const latest = useRef({ value, stored });
  latest.current = { value, stored };
  const info = project?.info;
  const name = project?.name ?? '';
  const fields = useMemo(() => textFieldsOf(info ?? {}, name), [info, name]);
  const choices = useMemo(() => textFieldChoices(), []);

  // The text changed in the store (the source taken, the source moved while nothing is typed): show it.
  useEffect(() => setValue(stored), [stored]);

  const write = (text: string) => {
    if (text === latest.current.stored) return;
    const r = useStore.getState().blockTextWrite(block, text);
    if (r.ok) services.reportMessage(r.text);
  };
  // Leaving the page writes what was typed, as leaving the editor does.
  // biome-ignore lint/correctness/useExhaustiveDependencies: written once, when the page goes
  useEffect(() => () => write(latest.current.value), []);

  if (!now) return <p className={classes.quiet}>{t.notHere}</p>;
  const label = t.names[now.definition] ?? now.definition;
  const kind = now.state.kind;
  const say = (r: { ok: true; text: string } | { ok: false; reason: string }) =>
    services.reportMessage(r.ok ? r.text : r.reason);
  const actions = (
    <>
      <span
        data-block-text-state={kind}
        className={classes.strong}
        title={`${t.state[kind]} ${t.note}`}
      >
        {t.stateWord[kind]}
      </span>
      {kind !== 'quelle' ? (
        <button
          type="button"
          data-kit-button="secondary"
          data-kit-size="small"
          title={t.takeTip}
          onClick={() => say(useStore.getState().blockTextTakeSource(block))}
        >
          {t.take}
        </button>
      ) : null}
      {kind === 'quelle-geaendert' ? (
        <button
          type="button"
          data-kit-button="secondary"
          data-kit-size="small"
          title={t.keepTip}
          onClick={() => say(useStore.getState().blockTextKeep(block))}
        >
          {t.keep}
        </button>
      ) : null}
      <button
        type="button"
        data-kit-button="secondary"
        data-kit-size="small"
        data-block-text-source-toggle=""
        aria-pressed={showSource}
        title={t.sourceHead[now.definition] ?? label}
        onClick={() => {
          write(latest.current.value);
          setShowSource(!showSource);
        }}
      >
        {t.source}
      </button>
    </>
  );
  return (
    <section data-block-text={now.definition} aria-label={label}>
      <div data-block-text-page="">
        <TextEditor
          value={value}
          fields={fields}
          choices={choices}
          label={t.field(label)}
          placeholder={t.empty}
          onChange={setValue}
          onCommit={() => write(latest.current.value)}
          outlineDepth={now.outlineDepth}
          onOutlineDepth={(depth) => say(useStore.getState().blockTextDepth(block, depth))}
          onExport={(format) => {
            write(latest.current.value);
            void textFileOut({
              text: latest.current.value,
              name: label,
              format,
              outlineDepth: now.outlineDepth,
            }).then(say);
          }}
          onSaveTemplate={(title) => {
            const r = useStore.getState().textTemplateSave(latest.current.value, title);
            services.reportMessage(r.ok ? r.text : r.grund);
          }}
          templateName={label}
          actions={actions}
          instead={
            showSource ? (
              <div
                data-block-text-source=""
                role="region"
                aria-label={t.sourceHead[now.definition] ?? label}
              >
                {now.state.kind === 'quelle-geaendert' ? (
                  <details data-block-text-new="" open>
                    <summary>{t.newSource}</summary>
                    <p className={classes.quiet}>
                      {plainText(now.state.source, { fields, outlineDepth: now.outlineDepth })}
                    </p>
                  </details>
                ) : null}
                {source}
              </div>
            ) : undefined
          }
        />
      </div>
    </section>
  );
}
