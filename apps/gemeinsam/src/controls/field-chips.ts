/**
 * The parts of an editor with fields as chips (KA6.5, shared since NE11.4): the Positionsvorlage of
 * „Listen → Positionen“ and the wording of a Bezugsposition write their text with them. A field is a chip,
 * never a typed notation: text, a field and a unit are read back from the editor in order.
 */
import type { TemplatePart } from '@lv-studio/list-lv';

/** The parts of the editor, read back in order: text, a field (written out, NE13), a unit; a line break as text. */
export function partsOf(editor: HTMLElement): TemplatePart[] {
  const out: TemplatePart[] = [];
  const push = (s: string) => {
    if (s === '') return;
    const last = out.at(-1);
    if (typeof last === 'string') out[out.length - 1] = last + s;
    else out.push(s);
  };
  const walk = (node: Node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) push(child.nodeValue ?? '');
      else if (child instanceof HTMLElement) {
        const kind = child.getAttribute('data-pf-chip');
        const name = child.getAttribute('data-pf-column') ?? '';
        if (kind === 'field' && name) out.push({ field: name });
        else if (kind === 'written' && name) out.push({ field: name, writtenOut: true });
        else if (kind === 'unit' && name) out.push({ unit: name });
        else if (child.nodeName === 'BR') push('\n');
        else {
          if ((child.nodeName === 'DIV' || child.nodeName === 'P') && out.length > 0) push('\n');
          walk(child);
        }
      }
    }
  };
  walk(editor);
  return out;
}

/**
 * A chip of the editor: a field, a field written out by its column's Legende (`written`, NE13) or a
 * unit, not editable inside, deleted like a letter. The text editor
 * (NE12.3, `text-editor.tsx`) writes a field of the project with the same chip (its key as the column) and a
 * reference to a position as `ref` (its key).
 */
export function chipNode(kind: 'field' | 'written' | 'unit' | 'ref', column: string, label: string): HTMLElement {
  const chip = document.createElement('span');
  chip.setAttribute('data-pf-chip', kind);
  chip.setAttribute('data-pf-column', column);
  chip.setAttribute('contenteditable', 'false');
  chip.textContent = label;
  return chip;
}

/** Put a node (or text) at the caret of the editor, or over the marked words; at the end without a caret there. */
export function insertAtCaret(editor: HTMLElement, node: Node): void {
  const selection = window.getSelection();
  let range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
  if (!range || !editor.contains(range.commonAncestorContainer)) {
    range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
  }
  range.deleteContents();
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  selection?.removeAllRanges();
  selection?.addRange(range);
}
