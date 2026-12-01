/**
 * HTML → plain text without a DOM.
 *
 * Enough for mail bodies: block elements become line breaks, list items keep
 * their number („2. …") so a numbered answer stays numbered, `<blockquote>`
 * becomes `> ` lines so the quote separation sees it, entities are decoded.
 * Scripts, styles and the head are dropped. Nothing is fetched.
 */

const NAMED: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  auml: 'ä',
  ouml: 'ö',
  uuml: 'ü',
  Auml: 'Ä',
  Ouml: 'Ö',
  Uuml: 'Ü',
  szlig: 'ß',
  euro: '€',
  ndash: '–',
  mdash: '—',
  bdquo: '„',
  ldquo: '“',
  rdquo: '”',
  sbquo: '‚',
  lsquo: '‘',
  rsquo: '’',
  hellip: '…',
  shy: '',
  copy: '©',
  reg: '®',
  deg: '°',
  sup2: '²',
  sup3: '³',
  middot: '·',
  times: '×',
  eacute: 'é',
  egrave: 'è',
  agrave: 'à',
  laquo: '«',
  raquo: '»',
  zwnj: '',
  zwj: '',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]*);/g, (whole, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
      if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff) return whole;
      return n === 0xa0 ? ' ' : String.fromCodePoint(n);
    }
    return NAMED[e] ?? whole;
  });
}

const BLOCK = new Set([
  'p',
  'div',
  'tr',
  'table',
  'ul',
  'ol',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'pre',
  'hr',
  'section',
  'article',
  'header',
  'footer',
  'address',
  'center',
]);

interface MailList {
  nummeriert: boolean;
  zaehler: number;
}

export function htmlToText(html: string): string {
  const clean = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<head[\s>][\s\S]*?<\/head>/gi, '')
    .replace(/<(script|style|title|xml)[\s>][\s\S]*?<\/\1>/gi, '');
  const lines: { tiefe: number; text: string }[] = [];
  let current = '';
  let depth = 0;
  let lineDepth = 0;
  let pre = 0;
  const lists: MailList[] = [];
  const lineBreak = () => {
    lines.push({ tiefe: lineDepth, text: current });
    current = '';
    lineDepth = depth;
  };
  const soft = () => {
    if (current.trim() !== '') lineBreak();
    else lineDepth = depth;
  };
  const token = /<\/?([A-Za-z][A-Za-z0-9:-]*)([^>]*)>|([^<]+)|(<)/g;
  for (const m of clean.matchAll(token)) {
    if (m[3] !== undefined || m[4] !== undefined) {
      let text = decodeEntities(m[3] ?? '<');
      if (pre === 0) text = text.replace(/\s+/g, ' ');
      if (pre === 0 && current === '') text = text.replace(/^ +/, '');
      if (pre > 0) {
        const pieces = text.split(/\r?\n/);
        for (const [i, t] of pieces.entries()) {
          if (i > 0) lineBreak();
          current += t;
        }
      } else {
        if (current === '') lineDepth = depth;
        current += text;
      }
      continue;
    }
    const whole = m[0];
    const name = (m[1] ?? '').toLowerCase();
    const closing = whole.startsWith('</');
    if (name === 'br') {
      lineBreak();
      continue;
    }
    if (name === 'blockquote') {
      soft();
      depth = closing ? Math.max(0, depth - 1) : depth + 1;
      lineDepth = depth;
      continue;
    }
    if (name === 'pre') pre = closing ? Math.max(0, pre - 1) : pre + 1;
    if (name === 'ol' || name === 'ul') {
      soft();
      if (closing) lists.pop();
      else {
        const start = /\bstart\s*=\s*["']?(\d+)/i.exec(m[2] ?? '');
        lists.push({ nummeriert: name === 'ol', zaehler: start ? Number(start[1]) - 1 : 0 });
      }
      continue;
    }
    if (name === 'li') {
      soft();
      if (!closing) {
        const list = lists[lists.length - 1];
        if (list?.nummeriert) {
          list.zaehler += 1;
          current = `${list.zaehler}. `;
        } else current = '- ';
        lineDepth = depth;
      }
      continue;
    }
    if (name === 'td' || name === 'th') {
      if (closing) current += '\t';
      continue;
    }
    if (BLOCK.has(name)) {
      soft();
      if (name === 'p' && closing) lineBreak();
    }
  }
  if (current !== '') lineBreak();
  const text = lines
    .map((z) =>
      `${'> '.repeat(z.tiefe)}${z.text.replace(/\t+$/, '').replace(/ +$/, '')}`.replace(
        /^(> )+$/,
        (q) => q.trimEnd(),
      ),
    )
    .join('\n');
  return text.replace(/\n{3,}/g, '\n\n').trim();
}
