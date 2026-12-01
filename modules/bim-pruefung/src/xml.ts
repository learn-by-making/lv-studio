/**
 * A small XML reader — enough for IDS and BCF, no DOM.
 *
 * Packages stay pure, so `DOMParser` is not available here. This reads
 * elements, attributes, text, CDATA and the five predefined entities plus
 * numeric character references; it skips the prolog, comments, processing
 * instructions and a DOCTYPE without internal subset. Namespaces are kept as
 * written and `local` strips the prefix, which is how both formats are
 * matched: `xs:restriction` and `restriction` in a default namespace mean the
 * same thing to a reader that only knows one schema per file.
 */

export interface XmlElement {
  /** As written, with prefix: `xs:enumeration`. */
  name: string;
  /** Without prefix: `enumeration`. */
  local: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  /** Concatenated direct text, entities decoded, not trimmed. */
  text: string;
}

export class XmlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XmlFehler';
  }
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9A-Fa-f]+|#\d+|[A-Za-z]+);/g, (whole, body: string) => {
    if (body.startsWith('#x')) return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
    if (body.startsWith('#')) return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
    return ENTITIES[body] ?? whole;
  });
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function localName(name: string): string {
  const colon = name.indexOf(':');
  return colon < 0 ? name : name.slice(colon + 1);
}

const ATTR = /([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;

export function parseXml(text: string): XmlElement {
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;
  let i = 0;

  while (i < text.length) {
    const lt = text.indexOf('<', i);
    const chunk = lt < 0 ? text.slice(i) : text.slice(i, lt);
    if (chunk !== '' && stack.length > 0) {
      (stack[stack.length - 1] as XmlElement).text += decodeEntities(chunk);
    }
    if (lt < 0) break;

    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      if (end < 0) throw new XmlError('Kommentar ohne Ende.');
      i = end + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9);
      if (end < 0) throw new XmlError('CDATA ohne Ende.');
      if (stack.length > 0) (stack[stack.length - 1] as XmlElement).text += text.slice(lt + 9, end);
      i = end + 3;
      continue;
    }
    if (text.startsWith('<?', lt)) {
      const end = text.indexOf('?>', lt + 2);
      if (end < 0) throw new XmlError('Verarbeitungsanweisung ohne Ende.');
      i = end + 2;
      continue;
    }
    if (text.startsWith('<!', lt)) {
      const end = text.indexOf('>', lt + 2);
      if (end < 0) throw new XmlError('Deklaration ohne Ende.');
      i = end + 1;
      continue;
    }

    // A tag. Find its end outside quoted attribute values.
    let j = lt + 1;
    let quote: string | null = null;
    while (j < text.length) {
      const c = text[j] as string;
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === '>') {
        break;
      }
      j += 1;
    }
    if (j >= text.length) throw new XmlError('Tag ohne Ende.');
    const inner = text.slice(lt + 1, j);
    i = j + 1;

    if (inner.startsWith('/')) {
      const name = inner.slice(1).trim();
      const open = stack.pop();
      if (!open || open.name !== name) {
        throw new XmlError(`Schließendes </${name}> passt nicht zu <${open?.name ?? '—'}>.`);
      }
      if (stack.length === 0) root = open;
      continue;
    }

    const selfClosing = inner.endsWith('/');
    const body = selfClosing ? inner.slice(0, -1) : inner;
    const nameMatch = /^([^\s/>]+)/.exec(body);
    if (!nameMatch) throw new XmlError('Tag ohne Namen.');
    const name = nameMatch[1] as string;
    const attrs: Record<string, string> = {};
    for (const match of body.slice(name.length).matchAll(ATTR)) {
      attrs[match[1] as string] = decodeEntities(match[3] ?? match[4] ?? '');
    }
    const element: XmlElement = { name, local: localName(name), attrs, children: [], text: '' };
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(element);
    else if (root) throw new XmlError('Mehr als ein Wurzelelement.');
    if (selfClosing) {
      if (!parent) root = element;
    } else {
      stack.push(element);
    }
  }

  if (stack.length > 0)
    throw new XmlError(`<${(stack[stack.length - 1] as XmlElement).name}> nicht geschlossen.`);
  if (!root) throw new XmlError('Kein XML-Element gefunden.');
  return root;
}

/** Direct children by local name. */
export function children(element: XmlElement | undefined, local: string): XmlElement[] {
  return element ? element.children.filter((child) => child.local === local) : [];
}

export function kind(element: XmlElement | undefined, local: string): XmlElement | undefined {
  return children(element, local)[0];
}
