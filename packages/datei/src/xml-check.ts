/**
 * A small XML well-formedness check for the parts this package writes:
 * one root, tags nested and closed, attributes quoted and unique, `&` only
 * as an entity, no characters XML 1.0 forbids. Not a validator (no schema);
 * it catches the mistakes that make Excel say „unreadable content".
 */

const NAME = /^[A-Za-z_:][A-Za-z0-9_:.-]*$/;
const ENTITY = /^&(amp|lt|gt|quot|apos|#[0-9]+|#x[0-9A-Fa-f]+);/;

function charError(text: string): string | null {
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if ((c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) || c === 0xfffe || c === 0xffff) {
      return `Zeichen U+${c.toString(16).padStart(4, '0')} an Stelle ${i}`;
    }
    if (text[i] === '&' && !ENTITY.test(text.slice(i, i + 12))) {
      return `„&" ohne Entity an Stelle ${i}`;
    }
  }
  return null;
}

/** `null` when the text is well-formed XML, else the first problem in German. */
export function xmlError(xml: string): string | null {
  let i = 0;
  const stack: string[] = [];
  let roots = 0;
  const n = xml.length;
  if (xml.startsWith('<?xml')) {
    const end = xml.indexOf('?>');
    if (end < 0) return 'XML-Deklaration nicht geschlossen';
    i = end + 2;
  }
  while (i < n) {
    if (xml[i] !== '<') {
      const end = xml.indexOf('<', i);
      const text = xml.slice(i, end < 0 ? n : end);
      if (stack.length === 0 && text.trim() !== '')
        return `Text außerhalb des Wurzelelements an Stelle ${i}`;
      const f = charError(text);
      if (f) return f;
      i = end < 0 ? n : end;
      continue;
    }
    if (xml.startsWith('<!--', i)) {
      const end = xml.indexOf('-->', i);
      if (end < 0) return 'Kommentar nicht geschlossen';
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', i)) {
      const end = xml.indexOf(']]>', i);
      if (end < 0) return 'CDATA nicht geschlossen';
      i = end + 3;
      continue;
    }
    // Scan the tag, respecting quotes.
    let j = i + 1;
    let quote: string | null = null;
    while (j < n) {
      const c = xml[j]!;
      if (quote) {
        if (c === quote) quote = null;
        else if (c === '<') return `„<" in einem Attributwert an Stelle ${j}`;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      j += 1;
    }
    if (j >= n) return `Tag an Stelle ${i} nicht geschlossen`;
    const content = xml.slice(i + 1, j);
    i = j + 1;
    if (content.startsWith('/')) {
      const name = content.slice(1).trim();
      const open = stack.pop();
      if (open !== name) return `</${name}> schließt ${open ? `<${open}>` : 'nichts'}`;
      continue;
    }
    const self = content.endsWith('/');
    const stem = self ? content.slice(0, -1) : content;
    const m = /^([^\s/>]+)([\s\S]*)$/.exec(stem);
    if (!m || !NAME.test(m[1]!)) return `Ungültiger Tag-Name „${m?.[1] ?? stem.slice(0, 20)}"`;
    const name = m[1]!;
    const attrs = m[2]!;
    const re = /\s+([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/y;
    const seen = new Set<string>();
    let k = 0;
    while (k < attrs.length) {
      if (/^\s*$/.test(attrs.slice(k))) break;
      re.lastIndex = k;
      const a = re.exec(attrs);
      if (!a)
        return `Attribut in <${name}> nicht in Anführungszeichen: „${attrs.slice(k, k + 30).trim()}"`;
      if (!NAME.test(a[1]!)) return `Ungültiger Attributname „${a[1]}" in <${name}>`;
      if (seen.has(a[1]!)) return `Attribut „${a[1]}" doppelt in <${name}>`;
      seen.add(a[1]!);
      const f = charError(a[3] ?? a[4] ?? '');
      if (f) return `${f} in <${name} ${a[1]}>`;
      k = re.lastIndex;
    }
    if (stack.length === 0) {
      roots += 1;
      if (roots > 1) return `Zweites Wurzelelement <${name}>`;
    }
    if (!self) stack.push(name);
  }
  if (stack.length > 0) return `<${stack[stack.length - 1]}> nicht geschlossen`;
  if (roots === 0) return 'Kein Wurzelelement';
  return null;
}
