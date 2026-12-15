/**
 * The text editor's page in the browser and the text model (NE12.3): blocks of `@lv-studio/lv-model`
 * (`parseText`, `serializeText`) drawn as elements, and read back from what the planner typed.
 *
 * A block is a `div[data-rt-block]` (`p`, `ul`, `ol`) with `data-rt-level` (1–3) and the lead a list item
 * shows (`data-rt-lead`: „•“ or its number at the text's outline depth, `listLeads`). Bold is a `b` (also
 * what the browser's own bold writes: `strong`, `font-weight`). A field and a reference are the chips of `field-chips.ts` (`field` with the field's
 * key, `ref` with the position's key): one mechanism for fields, never a typed notation.
 */
import {
  listLeads,
  MAX_LIST_LEVEL,
  OUTLINE_DEPTH_DEFAULT,
  type TextBlock,
  type TextRun,
} from '@lv-studio/lv-model';
import { chipNode } from './field-chips.js';

/** How a chip looks now: its words, whether its value is missing, its tooltip. */
export interface ChipLook {
  label: string;
  missing: boolean;
  title: string;
}

export interface ChipLooks {
  field: (key: string) => ChipLook;
  ref: (key: string) => ChipLook;
}

function chip(kind: 'field' | 'ref', key: string, look: ChipLook): HTMLElement {
  const node = chipNode(kind, key, look.label);
  node.title = look.title;
  if (look.missing) node.setAttribute('data-pf-missing', '');
  return node;
}

/** One block as an element. An empty block holds a `br`, so the caret can stand in it. */
export function blockNode(block: TextBlock, looks: ChipLooks): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-rt-block', block.list ?? 'p');
  if (block.list) el.setAttribute('data-rt-level', String(block.level));
  for (const run of block.runs) {
    const node =
      'text' in run
        ? document.createTextNode(run.text)
        : 'field' in run
          ? chip('field', run.field, looks.field(run.field))
          : chip('ref', run.ref, looks.ref(run.ref));
    if (run.bold) {
      const b = document.createElement('b');
      b.append(node);
      el.append(b);
    } else el.append(node);
  }
  if (block.runs.length === 0) el.append(document.createElement('br'));
  return el;
}

/** Draw the blocks into the editor (its whole content), with the leads of the list items at the outline's depth. */
export function drawBlocks(
  root: HTMLElement,
  blocks: readonly TextBlock[],
  looks: ChipLooks,
  depth: number = OUTLINE_DEPTH_DEFAULT,
): void {
  const shown = blocks.length > 0 ? blocks : [{ list: null, level: 1, runs: [] }];
  root.replaceChildren(...shown.map((b) => blockNode(b, looks)));
  markLeads(root, depth);
}

/** Bring every chip to how it looks now (a field's value changed in the project: it shows at once). */
export function refreshChips(root: HTMLElement, looks: ChipLooks): void {
  for (const node of root.querySelectorAll<HTMLElement>(
    '[data-pf-chip="field"], [data-pf-chip="ref"]',
  )) {
    const key = node.getAttribute('data-pf-column') ?? '';
    const look = node.getAttribute('data-pf-chip') === 'ref' ? looks.ref(key) : looks.field(key);
    if (node.textContent !== look.label) node.textContent = look.label;
    node.title = look.title;
    if (look.missing) node.setAttribute('data-pf-missing', '');
    else node.removeAttribute('data-pf-missing');
  }
}

const BLOCK_TAGS = new Set(['DIV', 'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'PRE']);

function isBold(el: HTMLElement): boolean {
  if (el.tagName === 'B' || el.tagName === 'STRONG') return true;
  const w = el.style?.fontWeight ?? '';
  return w === 'bold' || w === 'bolder' || Number(w) >= 600;
}

function levelOf(el: Element | null): number {
  const n = Number(el?.getAttribute('data-rt-level') ?? 1);
  return Number.isFinite(n) ? Math.min(MAX_LIST_LEVEL, Math.max(1, Math.round(n))) : 1;
}

function listOf(el: Element | null): 'ul' | 'ol' | null {
  const kind = el?.getAttribute('data-rt-block');
  return kind === 'ul' || kind === 'ol' ? kind : null;
}

/**
 * The blocks of what stands in the editor. Every block element is a block (a nested one, as a browser
 * sometimes writes after Enter, too, with its own kind or else its parent's); text outside a block is a
 * paragraph; a `br` is no content.
 */
export function readBlocks(root: HTMLElement): TextBlock[] {
  const blocks: TextBlock[] = [];
  let current: TextBlock | null = null;
  const start = (from: Element | null, parent: Element | null) => {
    const own = from?.hasAttribute('data-rt-block') ? from : parent;
    const list = listOf(own);
    current = { list, level: list ? levelOf(own) : 1, runs: [] };
    blocks.push(current);
    return current;
  };
  const push = (run: TextRun) => {
    const block = current ?? start(null, null);
    const last = block.runs.at(-1);
    if ('text' in run && last && 'text' in last && (last.bold === true) === (run.bold === true)) {
      last.text += run.text;
      return;
    }
    block.runs.push(run);
  };
  const walk = (node: Node, bold: boolean, owner: Element | null) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) {
        const text = (child.nodeValue ?? '').replace(/[\r\n]+/g, ' ').replace(/​/g, '');
        if (text !== '') push(bold ? { text, bold: true } : { text });
        continue;
      }
      if (!(child instanceof HTMLElement)) continue;
      const kind = child.getAttribute('data-pf-chip');
      const key = child.getAttribute('data-pf-column') ?? '';
      if ((kind === 'field' || kind === 'ref') && key !== '') {
        const run: TextRun = kind === 'field' ? { field: key } : { ref: key };
        push(bold ? { ...run, bold: true } : run);
        continue;
      }
      if (child.tagName === 'BR') continue;
      if (BLOCK_TAGS.has(child.tagName)) {
        start(child, owner);
        walk(child, bold || isBold(child), child.hasAttribute('data-rt-block') ? child : owner);
        current = null;
        continue;
      }
      walk(child, bold || isBold(child), owner);
    }
  };
  for (const child of [...root.childNodes]) {
    if (child instanceof HTMLElement && BLOCK_TAGS.has(child.tagName)) {
      start(child, null);
      walk(child, isBold(child), child);
      current = null;
    } else {
      const wrapper = document.createElement('span');
      wrapper.append(child.cloneNode(true));
      walk(wrapper, false, null);
    }
  }
  return blocks;
}

/** The top-level block element a node stands in, or null. */
export function blockElementOf(root: HTMLElement, node: Node | null): HTMLElement | null {
  let at: Node | null = node;
  while (at && at.parentNode !== root) at = at.parentNode;
  return at instanceof HTMLElement ? at : null;
}

/**
 * The leads of the list items as `data-rt-lead` („•“, or the number at the outline's `depth`: „1.“, „1.2.“),
 * asked of the one authority (`listLeads` of `@lv-studio/lv-model`) for the blocks as they stand now: called
 * after every change, so an item inserted, moved or changed renumbers the whole text.
 */
export function markLeads(root: HTMLElement, depth: number = OUTLINE_DEPTH_DEFAULT): void {
  const all = [...root.children];
  for (const el of all) {
    if (listOf(el)) continue;
    if (!el.hasAttribute('data-rt-block')) el.setAttribute('data-rt-block', 'p');
    el.removeAttribute('data-rt-level');
  }
  const leads = listLeads(
    all.map((el) => {
      const list = listOf(el);
      return { list, level: list ? levelOf(el) : 1 };
    }),
    depth,
  );
  all.forEach((el, i) => {
    const lead = leads[i];
    if (lead) el.setAttribute('data-rt-lead', lead);
    else el.removeAttribute('data-rt-lead');
  });
}

/** How many characters stand before the caret in the editor (a chip counts as its words); null without one. */
export function caretOffset(root: HTMLElement): number | null {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.endContainer)) return null;
  const before = root.ownerDocument.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.endContainer, range.endOffset);
  return before.toString().length;
}

/** Put the caret after `offset` characters (at the end when the text is shorter). */
export function placeCaret(root: HTMLElement, offset: number): void {
  const doc = root.ownerDocument;
  const selection = doc.getSelection();
  if (!selection) return;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let left = offset;
  let node = walker.nextNode();
  const range = doc.createRange();
  while (node) {
    const length = node.nodeValue?.length ?? 0;
    if (left <= length) {
      range.setStart(node, left);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
    left -= length;
    node = walker.nextNode();
  }
  range.selectNodeContents(root);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}
