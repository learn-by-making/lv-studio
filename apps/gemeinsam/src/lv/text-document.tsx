/**
 * A text opened as a document (GL.5): the whole text of a text beside Gliederungspunkte (`OutlineText`),
 * or of a text between positions (a position of kind `text`), in the middle as a page, edited there with the
 * text editor (NE12.3, `pages/text-editor.tsx`): paragraphs, bold, lists, fields of the project and references
 * to positions as chips. A reference shows its OZ now as a chip (the mark `⟦OZ⟧` of the simple editor is not
 * used here). The first line of a text between positions is its Kurztext and carries no formatting.
 *
 * What is typed is written when the page is left („Zur Tabelle“, Escape) or the field loses the focus,
 * and only when it changed: one log line and one undo step each time (`editOutlineText`, or for a
 * text between positions `setPositionText`, its first line the Kurztext). An undo while the page is open
 * shows the text as it is again, unless something is typed that is not written yet. A text that is gone
 * (deleted, undone) says so.
 *
 * Like every shared part it writes no class, no colour and no word of its own: `section[data-lv-text-document]`
 * (`text` beside Gliederungspunkte | `between` positions) with its head `[data-lv-text-document-head]` (the kind
 * `[data-lv-text-document-kind]`, where it stands `[data-lv-text-document-where]`, the button
 * `[data-lv-text-document-back]`), the sheet `[data-lv-text-document-page]` with the editor (no note under it, NF8a:
 * when it is written is the tooltip of „Zur Tabelle“); a text that is gone `[data-lv-text-document-gone]`. The words come from the
 * layout.
 *
 * NF5h: „als Datei ausgeben“ and „als Vorlage sichern“ as on the page of a Hauptbaustein of texts
 * (`pages/block-text.tsx`): the text as it stands now, written first, goes out as a file (`textFileOut`), named
 * by the text's subject (`words.subject`: the OZ of a text between positions, where a text beside
 * Gliederungspunkte stands; in the file's name only the OZ or the place, `words.fileSubject`, NF5i), or into
 * the own library as a Textbaustein (`textTemplateSave`). The depth of the
 * outline is not offered here: an LV text has no place to keep it yet, its numbers show one level.
 */
import { type LvResult, textFileOut, useStore } from '@lv-studio/app-state';
import { normalizeText, outlineTextWhere, textOfPosition } from '@lv-studio/core';
import { textFieldChoices, textFieldsOf } from '@lv-studio/projekt';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { TextEditor } from '../controls/text-editor.js';

/** What is open: a text beside Gliederungspunkte (its id) or a text between positions (the position's key). */
export type TextDocumentTarget = { kind: 'text'; id: string } | { kind: 'position'; key: string };

export interface TextDocumentWords {
  /** The word in the head: a text beside Gliederungspunkte, a text between positions (both „Text“, NE1b.1). */
  kinds: { text: string; between: string };
  /** Where a text between positions stands („Position 1.01.0015 in Gliederungspunkt 1.01 Boden“). */
  at: (oz: string, title: string) => string;
  /** The field's accessible name, with the kind. */
  field: (kind: string) => string;
  /** The empty field's placeholder: an empty text is said, never a blank that looks like nothing. */
  empty: string;
  /** Back to the table (writes what changed), and its tooltip. */
  back: string;
  backTip: string;
  /** The text is gone (deleted, or undone). */
  gone: string;
  /**
   * What the text is called as a Vorlage and in the file it goes out as: a text between positions by its OZ
   * (`at`), a text beside Gliederungspunkte by where it stands (`at`, „vor Gliederungspunkt 2 Ausbau“).
   */
  subject: (kind: 'text' | 'between', at: string) => string;
  /**
   * What stands for the text in the name of its file (NF5i): the OZ alone, or the place alone, without a word
   * before it; the file name pattern adds the kind („…_01.02.0030_Text.docx“).
   */
  fileSubject: (kind: 'text' | 'between', at: string) => string;
}

type Shown = { kind: 'text' | 'between'; text: string; where: string; subject: string; fileSubject: string };

/** The text a target names as the store has it now; null when it is gone. */
function shownOf(
  project: ReturnType<typeof useStore.getState>['project'],
  target: TextDocumentTarget,
  words: TextDocumentWords,
): Shown | null {
  if (!project) return null;
  if (target.kind === 'text') {
    const t = project.outlineTexts?.find((x) => x.id === target.id);
    if (!t) return null;
    const where = outlineTextWhere(project, t.id) ?? '';
    return { kind: 'text', text: t.text, where, subject: words.subject('text', where), fileSubject: words.fileSubject('text', where) };
  }
  const p = project.positions.find((x) => x.key === target.key && !x.flags.isRemoved);
  if (!p) return null;
  const title = project.titles.find((t) => t.key === p.title);
  return {
    kind: 'between',
    text: textOfPosition(p),
    where: words.at(p.oz, `${p.title} ${title?.name ?? ''}`.trim()),
    subject: words.subject('between', p.oz),
    fileSubject: words.fileSubject('between', p.oz),
  };
}

export function TextDocument({
  target,
  words,
  onClose,
  say,
}: {
  target: TextDocumentTarget;
  words: TextDocumentWords;
  /** Leave the page (back to the table); what changed is written before. */
  onClose: () => void;
  /** The status line: what was written (with „Rückgängig“), or why not. */
  say: (r: LvResult) => void;
}) {
  const { classes, services } = useDesign();
  const project = useStore((s) => s.project);
  const shown = useMemo(() => shownOf(project, target, words), [project, target, words]);
  const [value, setValue] = useState(shown?.text ?? '');
  const stored = useRef(shown?.text ?? '');
  const info = project?.info;
  const name = project?.name ?? '';
  const fields = useMemo(() => textFieldsOf(info ?? {}, name), [info, name]);
  const choices = useMemo(() => textFieldChoices(), []);

  // The store changed the text (an undo, a redo): show it, unless something typed is not written yet.
  useEffect(() => {
    if (!shown || shown.text === stored.current) return;
    setValue((now) => (normalizeText(now) === stored.current ? shown.text : now));
    stored.current = shown.text;
  }, [shown]);

  const write = () => {
    if (!shown || normalizeText(value) === shown.text || normalizeText(value) === stored.current)
      return;
    const store = useStore.getState();
    const r =
      target.kind === 'text'
        ? store.editOutlineText(target.id, value)
        : store.setPositionText(target.key, value);
    if (r.ok) stored.current = normalizeText(value);
    say(r);
  };
  const leave = () => {
    write();
    onClose();
  };

  if (!shown) {
    return (
      <section data-lv-text-document="" aria-label={words.gone}>
        <div data-lv-text-document-head="">
          <span data-lv-text-document-gone="">{words.gone}</span>
          <button
            type="button"
            data-kit-button="secondary"
            data-lv-text-document-back=""
            title={words.backTip}
            onClick={onClose}
          >
            {words.back}
          </button>
        </div>
      </section>
    );
  }
  const kind = words.kinds[shown.kind];
  return (
    <section
      data-lv-text-document={shown.kind}
      aria-label={`${kind} ${shown.where}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          leave();
        }
      }}
    >
      <div data-lv-text-document-head="">
        <span data-lv-text-document-kind="" className={classes.strong}>
          {kind}
        </span>
        <span data-lv-text-document-where="" className={classes.quiet}>
          {shown.where}
        </span>
        <button
          type="button"
          data-kit-button="secondary"
          data-lv-text-document-back=""
          title={words.backTip}
          onClick={leave}
        >
          {words.back}
        </button>
      </div>
      <div data-lv-text-document-page="">
        <TextEditor
          value={value}
          fields={fields}
          choices={choices}
          positions={project?.positions ?? []}
          label={words.field(kind)}
          placeholder={words.empty}
          autoFocus
          onChange={setValue}
          onCommit={write}
          onExport={(format) => {
            write();
            void textFileOut({ text: normalizeText(value), name: shown.subject, fileSubject: shown.fileSubject, format }).then((r) =>
              services.reportMessage(r.ok ? r.text : r.reason),
            );
          }}
          onSaveTemplate={(title) => {
            const r = useStore.getState().textTemplateSave(normalizeText(value), title);
            services.reportMessage(r.ok ? r.text : r.grund);
          }}
          templateName={shown.subject}
        />
      </div>
    </section>
  );
}
