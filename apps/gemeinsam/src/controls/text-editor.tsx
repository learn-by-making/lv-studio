/**
 * The text editor with fields (NE12.3): one shared part for every text that opens as a page (a text in the
 * LV, the Vorbemerkungen, the Projektbeschreibung). Our own small editor, no library (10.12.2026):
 * paragraphs, **bold**, bulleted and numbered lists (three levels), and named fields, as far as GAEB carries
 * them (`docs/open-questions-gaeb.md`, „Formatierter Text“).
 *
 * - A field is set by marking words (or placing the caret) and choosing it in „Feld einsetzen“; it is a chip
 *   (`field-chips.ts`, the same chip as the Positionsvorlage's), never a typed notation, and it always shows
 *   the project's value now. A field without a value is shown as missing in words („Auftraggeber fehlt“) and
 *   with a dashed line, never as empty text.
 * - Inside an LV text „Bezug einsetzen“ sets a reference to another position (NE11): a chip with the
 *   position's OZ now.
 * - Keys: Strg+B bold, Tab and Umschalt+Tab move a list item in and out (outside a list Tab leaves the
 *   editor), Enter on an empty list item ends the list, Strg+Z and Strg+Y undo and redo within the text.
 * - The outline (NF5c): numbered items carry their number at the text's depth („Gliederung“ 1 · 2 · 3, from
 *   `listLeads` of lv-model, the one authority), drawn anew after every change, so it renumbers itself.
 * - It fills the place it is given (NF5c, like the LV's table): one bar on top with every function in one
 *   line (the host's own, `actions`, at its end; undo and redo as signs), the page below rolls on its own.
 *   „als Datei ausgeben“ (Word, Text, Markdown) and „als Vorlage sichern“ show where the host offers them.
 *
 * The text is the stored string of `@lv-studio/lv-model` (`serializeText`): `onChange` gets it after every
 * change, `onCommit` when the editor is left. Like every shared part it writes no class, no colour and no
 * word of its own: `[data-rt]` with its bar `[data-rt-tools]` (buttons `[data-rt-tool]`, the depth
 * `[data-rt-depth]`, the host's part `[data-rt-actions]`, a sign `[data-rt-sign]`), a panel under it
 * `[data-rt-panel]` (`fields` | `refs` | `file` | `template`, its name field `[data-rt-template-name]`), the
 * page `[data-rt-editor]` (blocks `[data-rt-block]`, `[data-rt-level]`,
 * `[data-rt-lead]`; chips `[data-pf-chip]`, `[data-pf-missing]`) and the line about missing fields
 * `[data-rt-missing]`; the words come from the layout (`texts.textEditor`).
 */
import {
  kindOf,
  MAX_LIST_LEVEL,
  MAX_TEXT_OUTLINE_DEPTH,
  missingTextFields,
  outlineDepthOf,
  parseText,
  type Position,
  serializeText,
  type TextFields,
  textRefTarget,
} from '@lv-studio/lv-model';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDesign } from './design.js';
import { chipNode, insertAtCaret } from './field-chips.js';
import { Segments } from './kit.js';
import {
  blockElementOf,
  type ChipLooks,
  caretOffset,
  drawBlocks,
  markLeads,
  placeCaret,
  readBlocks,
  refreshChips,
} from './text-editor-dom.js';

/** A field the menu offers (`textFieldChoices()` of `@lv-studio/projekt`). */
export interface EditorFieldChoice {
  key: string;
  label: string;
  group: string;
}

export interface TextEditorProps {
  /** The stored text. A new value from outside (an undo of the store) is drawn anew. */
  value: string;
  /** The project's fields now, by key. */
  fields: TextFields;
  /** The fields „Feld einsetzen“ offers, in order. */
  choices: readonly EditorFieldChoice[];
  /** The LV: given, „Bezug einsetzen“ offers its positions (not the texts) and references show their OZ. */
  positions?: readonly Position[];
  /** The accessible name of the page. */
  label: string;
  /** Shown while the text is empty. */
  placeholder?: string;
  /** Focus the page when it is drawn. */
  autoFocus?: boolean;
  onChange: (text: string) => void;
  /** The editor is left (focus elsewhere): the place to write. */
  onCommit?: () => void;
  /** How many levels a numbered item's number shows (1–3, `outlineDepthOf`); without it the default. */
  outlineDepth?: number;
  /** Given: „Gliederung“ 1 · 2 · 3 in the bar sets the depth, the host keeps it. */
  onOutlineDepth?: (depth: number) => void;
  /** The host's own functions, at the end of the one bar (the state of a block's text, „Quelle übernehmen“ …). */
  actions?: ReactNode;
  /** Given: „als Datei ausgeben“ offers Word, Text and Markdown; the host writes the text as it stands. */
  onExport?: (format: TextFileFormat) => void;
  /** Given: „als Vorlage sichern“ asks a name (`templateName` first) and hands it to the host. */
  onSaveTemplate?: (title: string) => void;
  templateName?: string;
  /** Given: shown in the place of the page (kept, hidden), under the same bar (a block's source to edit). */
  instead?: ReactNode;
}

/** The files a text can be given out as (NF5c). */
export type TextFileFormat = 'docx' | 'txt' | 'md';
const FILE_FORMATS: readonly TextFileFormat[] = ['docx', 'txt', 'md'];

/** The two signs of the bar: plain lines in the colour of the words around them, hidden from a screen reader. */
function Sign({ d }: { d: readonly string[] }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      data-rt-sign=""
    >
      {d.map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}
const UNDO = ['M5 4 2.5 6.5 5 9', 'M2.5 6.5h7a3.5 3.5 0 0 1 0 7H7'];
const REDO = ['m11 4 2.5 2.5L11 9', 'M13.5 6.5h-7a3.5 3.5 0 0 0 0 7H9'];

interface Snapshot {
  text: string;
  caret: number | null;
}

/** Typing within this many milliseconds is one undo step. */
const TYPING_STEP_MS = 800;

export function TextEditor({
  value,
  fields,
  choices,
  positions,
  label,
  placeholder,
  autoFocus,
  onChange,
  onCommit,
  outlineDepth,
  onOutlineDepth,
  actions,
  onExport,
  onSaveTemplate,
  templateName,
  instead,
}: TextEditorProps) {
  const { texts, classes } = useDesign();
  const t = texts.textEditor;
  const depth = outlineDepthOf(outlineDepth);
  const page = useRef<HTMLDivElement>(null);
  const emitted = useRef(value);
  const history = useRef<{ steps: Snapshot[]; at: number; typedAt: number }>({
    steps: [{ text: value, caret: null }],
    at: 0,
    typedAt: 0,
  });
  const saved = useRef<Range | null>(null);
  const [panel, setPanel] = useState<'fields' | 'refs' | 'file' | 'template' | null>(null);
  const [title, setTitle] = useState(templateName ?? '');
  const [empty, setEmpty] = useState(value.trim() === '');
  const shownDepth = useRef(depth);
  shownDepth.current = depth;

  const looks = useMemo<ChipLooks>(
    () => ({
      field: (key) => {
        const f = fields[key];
        const name = f?.label ?? choices.find((c) => c.key === key)?.label ?? key;
        const v = (f?.value ?? '').trim();
        return v === ''
          ? { label: t.missing(name), missing: true, title: t.fieldMissingTip(name) }
          : { label: v, missing: false, title: t.fieldTip(name, v) };
      },
      ref: (key) => {
        const target = positions ? textRefTarget(key, positions) : null;
        return target
          ? {
              label: t.ref(target.oz),
              missing: false,
              title: t.refTip(target.oz, target.source.shortText),
            }
          : { label: t.refGone, missing: true, title: t.refGone };
      },
    }),
    [fields, choices, positions, t],
  );

  // Drawn from the stored text once, and again only when the text changes from outside.
  // biome-ignore lint/correctness/useExhaustiveDependencies: drawn anew only for a value this editor did not give
  useLayoutEffect(() => {
    const el = page.current;
    if (!el || (value === emitted.current && el.childNodes.length > 0)) return;
    drawBlocks(el, parseText(value), looks, shownDepth.current);
    emitted.current = value;
    const h = history.current;
    if (h.steps[h.at]?.text !== value) {
      h.steps = [...h.steps.slice(0, h.at + 1), { text: value, caret: null }];
      h.at = h.steps.length - 1;
    }
    setEmpty(value.trim() === '');
  }, [value]);

  // A field's value or a position's OZ changed: the chips show it at once.
  useEffect(() => {
    if (page.current) refreshChips(page.current, looks);
  }, [looks]);

  useEffect(() => {
    if (autoFocus) page.current?.focus();
  }, [autoFocus]);

  // Another depth of the outline: every number anew.
  useEffect(() => {
    if (page.current) markLeads(page.current, depth);
  }, [depth]);

  const emit = (typing: boolean) => {
    const el = page.current;
    if (!el) return;
    markLeads(el, shownDepth.current);
    const text = serializeText(readBlocks(el));
    setEmpty(text.trim() === '');
    if (text === emitted.current) return;
    emitted.current = text;
    const h = history.current;
    const now = Date.now();
    const snapshot = { text, caret: caretOffset(el) };
    if (typing && h.at === h.steps.length - 1 && h.at > 0 && now - h.typedAt < TYPING_STEP_MS)
      h.steps[h.at] = snapshot;
    else {
      h.steps = [...h.steps.slice(0, h.at + 1), snapshot];
      h.at = h.steps.length - 1;
    }
    h.typedAt = typing ? now : 0;
    onChange(text);
  };

  const restore = (step: number) => {
    const el = page.current;
    const h = history.current;
    const snapshot = h.steps[step];
    if (!el || !snapshot) return;
    h.at = step;
    h.typedAt = 0;
    drawBlocks(el, parseText(snapshot.text), looks, shownDepth.current);
    placeCaret(el, snapshot.caret ?? Number.MAX_SAFE_INTEGER);
    emitted.current = snapshot.text;
    setEmpty(snapshot.text.trim() === '');
    onChange(snapshot.text);
  };
  const undo = () => restore(history.current.at - 1);
  const redo = () => restore(history.current.at + 1);

  /** Focus the page and keep the caret or the marked words where they are (a focus may move them). */
  const focusKeeping = () => {
    const el = page.current;
    if (!el || el.ownerDocument.activeElement === el) return;
    const selection = el.ownerDocument.getSelection();
    const now = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
    const keep = now && el.contains(now.commonAncestorContainer) ? now : saved.current;
    el.focus();
    if (keep && selection) {
      selection.removeAllRanges();
      selection.addRange(keep);
    }
  };

  /** The blocks the caret or the marked words stand in. */
  const marked = (): HTMLElement[] => {
    const el = page.current;
    const selection = el?.ownerDocument.getSelection();
    if (!el) return [];
    // The marked words now, or where they were when the editor was left (a button reached by keys).
    const now = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const range = now && el.contains(now.commonAncestorContainer) ? now : saved.current;
    if (!range || !el.contains(range.commonAncestorContainer)) return [];
    const first = blockElementOf(
      el,
      range.startContainer === el
        ? (el.childNodes[range.startOffset] ?? null)
        : range.startContainer,
    );
    const last = blockElementOf(
      el,
      range.endContainer === el
        ? (el.childNodes[Math.max(0, range.endOffset - 1)] ?? null)
        : range.endContainer,
    );
    if (!first || !last) return [];
    const all = [...el.children] as HTMLElement[];
    return all.slice(all.indexOf(first), all.indexOf(last) + 1);
  };

  const toggleList = (list: 'ul' | 'ol') => {
    const el = page.current;
    if (!el) return;
    const blocks = marked();
    focusKeeping();
    if (blocks.length === 0) return;
    const all = blocks.every((b) => b.getAttribute('data-rt-block') === list);
    for (const b of blocks) {
      b.setAttribute('data-rt-block', all ? 'p' : list);
      if (all) b.removeAttribute('data-rt-level');
      else if (!b.hasAttribute('data-rt-level')) b.setAttribute('data-rt-level', '1');
    }
    emit(false);
  };

  /** Move the marked list items one level in (+1) or out (−1); out of level 1 is a paragraph. */
  const indent = (by: 1 | -1): boolean => {
    const blocks = marked().filter(
      (b) => b.getAttribute('data-rt-block') === 'ul' || b.getAttribute('data-rt-block') === 'ol',
    );
    if (blocks.length === 0) return false;
    for (const b of blocks) {
      const level = Number(b.getAttribute('data-rt-level') ?? 1) + by;
      if (level < 1) {
        b.setAttribute('data-rt-block', 'p');
        b.removeAttribute('data-rt-level');
      } else b.setAttribute('data-rt-level', String(Math.min(MAX_LIST_LEVEL, level)));
    }
    emit(false);
    return true;
  };

  const bold = () => {
    const el = page.current;
    if (!el) return;
    focusKeeping();
    const doc = el.ownerDocument;
    // The browser's own bold keeps the marked words and the caret; it is part of every browser we run in.
    if (typeof doc.execCommand === 'function') doc.execCommand('bold');
    emit(false);
  };

  const remember = () => {
    const el = page.current;
    const selection = el?.ownerDocument.getSelection();
    if (
      el &&
      selection &&
      selection.rangeCount > 0 &&
      el.contains(selection.getRangeAt(0).commonAncestorContainer)
    )
      saved.current = selection.getRangeAt(0).cloneRange();
  };

  const put = (kind: 'field' | 'ref', key: string) => {
    const el = page.current;
    if (!el) return;
    focusKeeping();
    const selection = el.ownerDocument.getSelection();
    if (saved.current && selection) {
      selection.removeAllRanges();
      selection.addRange(saved.current);
    }
    const look = kind === 'field' ? looks.field(key) : looks.ref(key);
    const node = chipNode(kind, key, look.label);
    node.title = look.title;
    if (look.missing) node.setAttribute('data-pf-missing', '');
    // A chip inside a list item or paragraph, never as a block of its own.
    if (el.childNodes.length === 0) drawBlocks(el, [], looks, shownDepth.current);
    insertAtCaret(el, node);
    setPanel(null);
    emit(false);
  };

  const missing = useMemo(() => missingTextFields(value, fields), [value, fields]);
  const refChoices = useMemo(
    () => (positions ?? []).filter((p) => !p.flags.isRemoved && !p.deleted && kindOf(p) !== 'text'),
    [positions],
  );
  const keep = (e: { preventDefault: () => void }) => e.preventDefault();
  const groups = [...new Set(choices.map((c) => c.group))];

  const toggle = (which: 'fields' | 'refs' | 'file' | 'template') =>
    setPanel(panel === which ? null : which);
  const depths = Array.from({ length: MAX_TEXT_OUTLINE_DEPTH }, (_, i) => String(i + 1));

  return (
    <div data-rt="">
      <div data-rt-tools="" role="toolbar" aria-label={t.tools}>
        {instead === undefined ? (
          <>
            <button
              type="button"
              data-kit-button="secondary"
              data-kit-size="small"
              data-rt-tool="undo"
              aria-label={t.undo}
              title={t.undoTip}
              onMouseDown={keep}
              onClick={undo}
            >
              <Sign d={UNDO} />
            </button>
            <button
              type="button"
              data-kit-button="secondary"
              data-kit-size="small"
              data-rt-tool="redo"
              aria-label={t.redo}
              title={t.redoTip}
              onMouseDown={keep}
              onClick={redo}
            >
              <Sign d={REDO} />
            </button>
            <button
              type="button"
              data-kit-button="secondary"
              data-kit-size="small"
              data-rt-tool="bold"
              title={t.boldTip}
              onMouseDown={keep}
              onClick={bold}
            >
              <b>{t.bold}</b>
            </button>
            <button
              type="button"
              data-kit-button="secondary"
              data-kit-size="small"
              data-rt-tool="ul"
              title={t.bulletsTip}
              onMouseDown={keep}
              onClick={() => toggleList('ul')}
            >
              {t.bullets}
            </button>
            <button
              type="button"
              data-kit-button="secondary"
              data-kit-size="small"
              data-rt-tool="ol"
              title={t.numbersTip}
              onMouseDown={keep}
              onClick={() => toggleList('ol')}
            >
              {t.numbers}
            </button>
            {onOutlineDepth ? (
              <span data-rt-depth="" title={t.depthTip}>
                <span className={classes.quiet}>{t.depth}</span>
                <Segments
                  label={t.depth}
                  value={String(depth)}
                  options={depths.map((d) => [d, d] as const)}
                  onChoose={(d) => onOutlineDepth(Number(d))}
                  each="data-rt-depth-choice"
                />
              </span>
            ) : null}
            <button
              type="button"
              data-kit-button="secondary"
              data-kit-size="small"
              data-rt-tool="field"
              aria-expanded={panel === 'fields'}
              title={t.insertFieldTip}
              onMouseDown={(e) => {
                keep(e);
                remember();
              }}
              onClick={() => toggle('fields')}
            >
              {t.insertField}
            </button>
            {positions ? (
              <button
                type="button"
                data-kit-button="secondary"
                data-kit-size="small"
                data-rt-tool="ref"
                aria-expanded={panel === 'refs'}
                title={t.insertRefTip}
                onMouseDown={(e) => {
                  keep(e);
                  remember();
                }}
                onClick={() => toggle('refs')}
              >
                {t.insertRef}
              </button>
            ) : null}
          </>
        ) : null}
        {onExport ? (
          <button
            type="button"
            data-kit-button="secondary"
            data-kit-size="small"
            data-rt-tool="file"
            aria-expanded={panel === 'file'}
            title={t.exportTip}
            onClick={() => toggle('file')}
          >
            {t.export}
          </button>
        ) : null}
        {onSaveTemplate ? (
          <button
            type="button"
            data-kit-button="secondary"
            data-kit-size="small"
            data-rt-tool="template"
            aria-expanded={panel === 'template'}
            title={t.templateTip}
            onClick={() => {
              if (panel !== 'template') setTitle(templateName ?? '');
              toggle('template');
            }}
          >
            {t.template}
          </button>
        ) : null}
        {actions ? <span data-rt-actions="">{actions}</span> : null}
      </div>
      {panel === 'file' && onExport ? (
        <div data-rt-panel="file" role="group" aria-label={t.export}>
          {FILE_FORMATS.map((f) => (
            <button
              key={f}
              type="button"
              data-kit-button="secondary"
              data-kit-size="small"
              data-rt-file={f}
              title={t.fileTip[f]}
              onClick={() => {
                setPanel(null);
                onExport(f);
              }}
            >
              {t.fileFormat[f]}
            </button>
          ))}
          <button type="button" data-kit-button="link" onClick={() => setPanel(null)}>
            {t.close}
          </button>
        </div>
      ) : null}
      {panel === 'template' && onSaveTemplate ? (
        <form
          data-rt-panel="template"
          aria-label={t.template}
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim() === '') return;
            setPanel(null);
            onSaveTemplate(title.trim());
          }}
        >
          <input
            data-rt-template-name=""
            aria-label={t.templateName}
            title={t.templateNameTip}
            value={title}
            placeholder={t.templateName}
            // biome-ignore lint/a11y/noAutofocus: the panel opens to ask this one name
            autoFocus
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setPanel(null);
              }
            }}
          />
          <button
            type="submit"
            data-kit-button="secondary"
            data-kit-size="small"
            disabled={title.trim() === ''}
          >
            {t.templateSave}
          </button>
          <button type="button" data-kit-button="link" onClick={() => setPanel(null)}>
            {t.close}
          </button>
        </form>
      ) : null}
      {panel === 'fields' ? (
        <div data-rt-panel="fields" role="group" aria-label={t.fieldsHead}>
          {groups.map((group) => (
            <span key={group} data-pf-chips="">
              <span className={classes.quiet}>{group}</span>
              {choices
                .filter((c) => c.group === group)
                .map((c) => {
                  const look = looks.field(c.key);
                  return (
                    <button
                      key={c.key}
                      type="button"
                      data-pf-chip="field"
                      data-pf-missing={look.missing ? '' : undefined}
                      title={look.title}
                      onMouseDown={keep}
                      onClick={() => put('field', c.key)}
                    >
                      {c.label}
                    </button>
                  );
                })}
            </span>
          ))}
          <button
            type="button"
            data-kit-button="link"
            onMouseDown={keep}
            onClick={() => setPanel(null)}
          >
            {t.close}
          </button>
        </div>
      ) : null}
      {panel === 'refs' ? (
        <div data-rt-panel="refs" role="group" aria-label={t.refsHead}>
          {refChoices.length === 0 ? <span className={classes.quiet}>{t.noRefs}</span> : null}
          {refChoices.map((p) => (
            <button
              key={p.key}
              type="button"
              data-pf-chip="ref"
              title={t.refTip(p.oz, p.source.shortText)}
              onMouseDown={keep}
              onClick={() => put('ref', p.key)}
            >
              {`${p.oz} ${p.overrides.shortText?.value ?? p.source.shortText}`.slice(0, 60)}
            </button>
          ))}
          <button
            type="button"
            data-kit-button="link"
            onMouseDown={keep}
            onClick={() => setPanel(null)}
          >
            {t.close}
          </button>
        </div>
      ) : null}
      <div
        ref={page}
        data-rt-editor=""
        hidden={instead !== undefined}
        data-rt-empty={empty ? '' : undefined}
        data-rt-placeholder={placeholder}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        contentEditable
        suppressContentEditableWarning
        spellCheck
        tabIndex={0}
        onInput={() => emit(true)}
        onBlur={() => {
          remember();
          onCommit?.();
        }}
        onKeyUp={remember}
        onMouseUp={remember}
        onBeforeInput={(e) => {
          const type = (e.nativeEvent as InputEvent).inputType;
          if (type === 'historyUndo' || type === 'historyRedo') {
            e.preventDefault();
            if (type === 'historyUndo') undo();
            else redo();
          }
        }}
        onKeyDown={(e) => {
          const ctrl = e.ctrlKey || e.metaKey;
          const key = e.key.toLowerCase();
          if (ctrl && key === 'b') {
            e.preventDefault();
            bold();
          } else if (ctrl && (key === 'z' || key === 'y')) {
            e.preventDefault();
            if (key === 'y' || e.shiftKey) redo();
            else undo();
          } else if (e.key === 'Tab' && !ctrl && !e.altKey) {
            // Inside a list Tab moves the item; elsewhere it leaves the editor as everywhere.
            if (indent(e.shiftKey ? -1 : 1)) e.preventDefault();
          } else if (e.key === 'Enter' && e.shiftKey) {
            // One kind of break: a new paragraph (GAEB's `br` is not offered).
            e.preventDefault();
            e.currentTarget.ownerDocument.execCommand?.('insertParagraph');
          } else if (e.key === 'Enter') {
            const [block] = marked();
            const list = block?.getAttribute('data-rt-block');
            if (
              block &&
              (list === 'ul' || list === 'ol') &&
              (block.textContent ?? '').trim() === '' &&
              !block.querySelector('[data-pf-chip]')
            ) {
              e.preventDefault();
              indent(-1);
            }
          }
        }}
        onPaste={(e) => {
          e.preventDefault();
          const text = e.clipboardData.getData('text/plain');
          const doc = e.currentTarget.ownerDocument;
          if (
            !(typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, text))
          )
            insertAtCaret(e.currentTarget, doc.createTextNode(text.replace(/\r?\n/g, ' ')));
          emit(false);
        }}
      />
      {instead}
      {missing.length > 0 && instead === undefined ? (
        <p data-rt-missing="" className={classes.quiet}>
          {t.missingLine(missing)}
        </p>
      ) : null}
    </div>
  );
}
