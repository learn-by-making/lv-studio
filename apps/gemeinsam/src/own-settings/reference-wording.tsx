/**
 * The own setting „Wortlaut einer Bezugsposition“ (NE11.4): how „Übernehmen“ on the page of „Bezugspositionen
 * finden“ writes a position's long text. An editor with fields as chips, the parts of the Positionsvorlage
 * (`field-chips.ts`): the OZ of the Bezugsposition and the difference are fields set by marking and choosing,
 * never typed. Kept in this browser (`useReferenceWording`), for every project.
 */
import { REFERENCE_FIELDS, referencePreviewFor, useReferenceWording } from '@lv-studio/app-state';
import type { TemplatePart } from '@lv-studio/list-lv';
import { useLayoutEffect, useRef, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { chipNode, insertAtCaret, partsOf } from '../controls/field-chips.js';

const FIELDS = [REFERENCE_FIELDS.oz, REFERENCE_FIELDS.difference] as const;

export function ReferenceWordingSetting() {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.referencePositions.wording;
  const wording = useReferenceWording((s) => s.wording);
  const editor = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<TemplatePart[]>(wording);
  const [drawn, setDrawn] = useState(0);
  const label = (field: string) => t.fields[field] ?? field;

  // The editor is drawn from the wording once per `drawn`; after that it is the editor's.
  // biome-ignore lint/correctness/useExhaustiveDependencies: drawn anew only on purpose (reset), never over what is being typed
  useLayoutEffect(() => {
    const el = editor.current;
    if (!el) return;
    const parts = useReferenceWording.getState().wording;
    el.replaceChildren(
      ...parts.map((part) =>
        typeof part === 'string' ? document.createTextNode(part) : 'field' in part ? chipNode('field', part.field, label(part.field)) : document.createTextNode(''),
      ),
    );
    setDraft(parts);
  }, [drawn]);

  const changed = () => {
    if (editor.current) setDraft(partsOf(editor.current));
  };
  const put = (node: Node) => {
    const el = editor.current;
    if (!el) return;
    el.focus();
    insertAtCaret(el, node);
    changed();
  };
  const save = () => {
    const problem = useReferenceWording.getState().setWording(draft);
    services.reportMessage(problem ?? t.saved);
  };
  const example = referencePreviewFor({ targetOz: '1.01.0010', difference: 'Eiche statt Buche' }, draft);

  return (
    <div data-eigene-einstellung="bezugswortlaut">
      <ui.Subheading>{t.title}</ui.Subheading>
      <div data-pf-writer="">
        <div data-pf-fields="" role="group" aria-label={t.insert}>
          <span className={classes.quiet}>{t.insert}</span>
          {FIELDS.map((field) => (
            <span key={field} data-pf-chips="">
              <button
                type="button"
                data-pf-chip="field"
                title={t.fieldTip(label(field))}
                // Keep the caret in the editor: the field goes where it stands, or over the marked words.
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => put(chipNode('field', field, label(field)))}
              >
                {label(field)}
              </button>
            </span>
          ))}
        </div>
        <div
          ref={editor}
          data-pf-editor=""
          data-bezug-wording=""
          role="textbox"
          aria-label={t.editor}
          contentEditable
          suppressContentEditableWarning
          spellCheck={false}
          tabIndex={0}
          onInput={changed}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault();
          }}
          onPaste={(e) => {
            e.preventDefault();
            put(document.createTextNode(e.clipboardData.getData('text/plain')));
          }}
        />
        <p className={`${classes.quiet} ${classes.small}`} data-bezug-wording-example="">
          {t.preview(example)}
        </p>
      </div>
      <ui.Row kind="aktionen">
        <ui.Button kind="haupt" onClick={save} data={{ 'data-bezug-wording-save': '' }}>
          {t.save}
        </ui.Button>
        <ui.Button
          kind="link"
          onClick={() => {
            useReferenceWording.getState().resetWording();
            setDrawn((n) => n + 1);
          }}
        >
          {t.reset}
        </ui.Button>
      </ui.Row>
    </div>
  );
}
