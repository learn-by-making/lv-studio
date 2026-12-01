import type { Mailbox } from './mailbox.js';
import { RULES } from './rules.js';
import { escapeRegex } from './text.js';
import type { MailProposal } from './types.js';

/**
 * A plain-text report of the Postfach, for the file or for passing on.
 *
 * Mails carry personal data (names, addresses, signatures with phone
 * numbers). With `pseudonym: true` every sender is replaced by „Absender 1",
 * „Absender 2" … consistently, wherever the name or address turns up in the
 * report — in quoted evidence too — and any other mail address by „[Adresse]".
 * The project data itself is not pseudonymised: the planner needs to know who
 * answered. Nothing here leaves the machine; this is text the app may save.
 */

export interface ReportOptions {
  pseudonym?: boolean;
}

const KIND_TEXT: Record<MailProposal['art'], string> = {
  antwort: 'Antwort',
  'neuer-punkt': 'Neue Frage',
  notiz: 'Hinweis',
  'grundlage-neu': 'Neue Grundlage',
  'grundlage-fassung': 'Neue Fassung',
  'grundlage-ergaenzung': 'Ergänzung Grundlage',
  'nicht-zugeordnet': 'Nicht zugeordnet',
  unsortiert: 'Unsortiert',
};

const STATUS_TEXT = {
  vorgeschlagen: 'vorgeschlagen',
  uebernommen: 'übernommen',
  verworfen: 'verworfen',
} as const;

function content(v: MailProposal): string {
  switch (v.art) {
    case 'antwort':
      return `Punkt ${v.punktNr ?? v.punktId}: ${v.antwort}${v.konflikt ? ` [${v.konflikt}]` : ''}`;
    case 'neuer-punkt':
      return v.punkt.topic;
    case 'notiz':
      return `${v.gewerk}: ${v.notiz.text}`;
    case 'grundlage-neu':
      return `${v.grundlage.dateiname} → ${v.grundlage.art}${v.grundlage.plannummer ? ` ${v.grundlage.plannummer}` : ''}${v.grundlage.index ? ` Index ${v.grundlage.index}` : ''}`;
    case 'grundlage-fassung':
      return v.meldung;
    case 'grundlage-ergaenzung':
      return `${v.grundlageId}: ${v.ergaenzung.text}`;
    case 'nicht-zugeordnet':
      return `${v.text} — ${v.grund}`;
    case 'unsortiert':
      return `${v.text} — ${v.grund}`;
  }
}

/** Replace names and addresses of every sender by „Absender n"; other addresses by „[Adresse]". */
export function pseudonymiser(mailbox: Mailbox): (text: string) => string {
  const substitute: [RegExp, string][] = [];
  const number = new Map<string, number>();
  for (const m of mailbox.mails) {
    const a = m.von?.adresse.toLowerCase();
    if (!a) continue;
    if (!number.has(a)) number.set(a, number.size + 1);
    const label = `Absender ${number.get(a)}`;
    substitute.push([new RegExp(escapeRegex(a), 'gi'), label]);
    const name = m.von?.name?.trim();
    if (name && name.length > 2) {
      substitute.push([new RegExp(escapeRegex(name), 'gi'), label]);
      // „Sandvoss, Henrike" and „Henrike Sandvoss": the parts on their own too
      for (const part of name.split(/[\s,]+/).filter((t) => t.length > 3 && /^\p{Lu}/u.test(t))) {
        substitute.push([new RegExp(`(?<![\\p{L}])${escapeRegex(part)}(?![\\p{L}])`, 'gu'), label]);
      }
    }
  }
  // longer patterns first, so a full name is replaced before its parts
  substitute.sort((x, y) => y[0].source.length - x[0].source.length);
  return (text: string) => {
    let t = text;
    for (const [re, label] of substitute) t = t.replace(re, label);
    t = t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[Adresse]');
    // collapse „Absender 1 <Absender 1>"
    return t.replace(/(Absender \d+) <\1>/g, '$1');
  };
}

export function mailReport(mailbox: Mailbox, options: ReportOptions = {}): string {
  const p = options.pseudonym ? pseudonymiser(mailbox) : (t: string) => t;
  const lines: string[] = [];
  const all = mailbox.mails.flatMap((m) => m.vorschlaege);
  lines.push('Posteingang — Bericht');
  lines.push(
    `${mailbox.mails.length} E-Mails, ${mailbox.doppeltGezaehlt} Doppelte übersprungen, ${mailbox.unlesbar.length} nicht lesbar, ${all.length} Vorschläge (${all.filter((v) => v.status === 'vorgeschlagen').length} offen).`,
  );
  if (options.pseudonym) lines.push('Absender pseudonymisiert.');
  for (const m of mailbox.mails) {
    lines.push('');
    const from = m.von
      ? m.von.name
        ? `${m.von.name} <${m.von.adresse}>`
        : m.von.adresse
      : 'unbekannt';
    lines.push(p(`■ ${m.datum ?? 'ohne Datum'} · ${from} · „${m.betreff}" · ${m.status}`));
    for (const v of m.vorschlaege) {
      lines.push(p(`  - [${STATUS_TEXT[v.status]}] ${KIND_TEXT[v.art]}: ${content(v)}`));
      lines.push(
        p(
          `    Regel ${v.regel.id} (${RULES[v.regel.id as keyof typeof RULES] ?? v.regel.text}); Beleg: „${v.beleg.text.replace(/\s+/g, ' ').slice(0, 160)}"`,
        ),
      );
    }
  }
  if (mailbox.unlesbar.length > 0) {
    lines.push('');
    lines.push('Nicht lesbar:');
    for (const u of mailbox.unlesbar) lines.push(p(`  - ${u.name}: ${u.fehler}`));
  }
  return `${lines.join('\n')}\n`;
}
