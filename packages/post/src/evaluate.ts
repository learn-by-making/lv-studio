import {
  detectKind,
  foundationsReference,
  candidatesForFile,
  readFileName,
  compareIndex,
  compareState,
} from './foundations.js';
import { addressText } from './mime/header.js';
import { RULES, type RuleId, type MailRuleSet, ruleOn, DEFAULT_RULES } from './rules.js';
import { germanDate, extensionOfName, wholeWord, type Chunk, sentences, wordStart } from './text.js';
import type {
  MailEvidence,
  FoundationStock,
  FoundationProposal,
  Mail,
  Meldung,
  MailOpenItem,
  MailProposal,
  MailSnapshot,
} from './types.js';
import { type Section, isForward, splitQuote } from './quote.js';

/**
 * The sorting: one mail → proposals (decision 0036).
 *
 * Order of precedence inside the new text of a mail, per block (paragraph or
 * list item): an answer to a point wins over everything; otherwise, per
 * sentence, a question, then an addition to a known Grundlage, then a note for
 * a Gewerk; what is left is listed as unsortiert. Attachments are looked at
 * on their own. Quoted text is never evaluated (see `zitat.ts`).
 */

export interface EvaluationContext {
  offenePunkte: readonly MailOpenItem[];
  zwischenstaende: readonly MailSnapshot[];
  /** Mails the app sent with a Zwischenstand (for replies in that thread). */
  versandt?: readonly { messageId: string; zwischenstand: string }[];
  /** Gewerke of the project; `spur` is where a note for it goes (null = the planner chooses). */
  gewerke: readonly { name: string; spur?: string | null }[];
  /** The Grundlagenregister (packages/plaene), mapped onto `GrundlageBestand`. */
  grundlagen: readonly FoundationStock[];
}

export const EMPTY_CONTEXT: EvaluationContext = {
  offenePunkte: [],
  zwischenstaende: [],
  gewerke: [],
  grundlagen: [],
};

export interface MailSnapshotReference {
  id: string;
  name: string;
  weg: 'faden' | 'betreff' | 'zitat';
}

export interface Evaluation {
  vorschlaege: MailProposal[];
  zwischenstand: MailSnapshotReference | null;
  bericht: Meldung[];
}

interface Block extends Chunk {
  art: 'neu' | 'weitergeleitet';
  /** The quoted line just above (for inline answers). */
  davorZitat: string | null;
}

const HEADER_ROW = /^\s*\*?(Von|An|Cc|Gesendet|Betreff|Datum|From|To|Sent|Subject|Date)\s*:/i;
const MARKER =
  /^\s*(?:(?:zu\s+)?(?:punkte?|pkt\.?)\s*\d+|zu\s+\d{1,3}\s*[:.)]|\d{1,3}[.)]\s+\S|(?:oz\s*|pos\.?\s*)?\d{1,3}(?:\.\d{1,4}){1,4}\s*[:–-])/i;
const FORM_OF_ADDRESS =
  /^(hallo|guten (tag|morgen|abend)|sehr geehrte[rs]?|liebe[rs]?|hi|moin|servus)\b[^.!?]{0,60}[,!]?$/i;
const THANKS = /^(vielen )?dank(e)?( (schön|ihnen|euch|im voraus|für [^.]{0,40}))?[.!]?$/i;
const STOREY_BY_NUMBER =
  /^(OG|EG|UG|DG|Obergeschoss|Untergeschoss|Etage|Stock|BA|Bauabschnitt)\b/i;

function blocke(text: string, sections: readonly Section[]): Block[] {
  const out: Block[] = [];
  for (const [ai, a] of sections.entries()) {
    if (a.art !== 'neu' && a.art !== 'weitergeleitet') continue;
    const previousValue = sections[ai - 1];
    let beforeQuote: string | null = null;
    if (previousValue?.art === 'zitat') {
      const lines = previousValue.text
        .split('\n')
        .map((z) => z.replace(/^\s*(>\s?)+/, '').trim())
        .filter((z) => z !== '');
      beforeQuote = [...lines.slice(-6)].reverse().find((z) => MARKER.test(z)) ?? null;
    }
    let start = -1;
    let end = -1;
    let firstOne = true;
    const close = () => {
      if (start < 0) return;
      out.push({
        text: text.slice(start, end),
        von: start,
        bis: end,
        art: a.art as 'neu' | 'weitergeleitet',
        davorZitat: firstOne ? beforeQuote : null,
      });
      firstOne = false;
      start = -1;
    };
    let pos = a.von;
    for (const line of text.slice(a.von, a.bis).split('\n')) {
      const from = pos;
      const until = pos + line.length;
      pos = until + 1;
      const empty = line.trim() === '' || (a.art === 'weitergeleitet' && HEADER_ROW.test(line));
      if (empty) {
        close();
        continue;
      }
      if (MARKER.test(line)) close();
      if (start < 0) start = from + (line.length - line.trimStart().length);
      end = until;
    }
    close();
  }
  return out;
}

interface Reference {
  weg: 'nr' | 'liste' | 'oz' | 'inline';
  nrs: number[];
  oz?: string;
  /** Characters of the block that belong to the marker. */
  marker: number;
}

function referenceOf(
  text: string,
  context: EvaluationContext,
): (Omit<Reference, 'weg'> & { weg: Exclude<Reference['weg'], 'inline'> }) | null {
  const no =
    /^\s*(?:zu\s+|bzgl\.?\s+|bezüglich\s+|betreffend\s+)?(?:punkte?|pkt\.?)\s*(\d{1,3})((?:\s*(?:,|und|u\.|&|\+|\/|sowie)\s*\d{1,3})*)\s*[:.)\-–]?\s*/i.exec(
      text,
    );
  if (no) {
    const further = [...(no[2] ?? '').matchAll(/\d{1,3}/g)].map((m) => Number(m[0]));
    return { weg: 'nr', nrs: [Number(no[1]), ...further], marker: no[0].length };
  }
  const to = /^\s*zu\s+(\d{1,3})\s*[:.)]\s*/i.exec(text);
  if (to) return { weg: 'nr', nrs: [Number(to[1])], marker: to[0].length };
  const oz = /^\s*(?:oz\s*|pos\.?\s*)?(\d{1,3}(?:\.\d{1,4}){1,4})\s*[:–-]\s*/i.exec(text);
  if (oz?.[1] && context.offenePunkte.some((p) => p.oz === oz[1])) {
    return { weg: 'oz', nrs: [], oz: oz[1], marker: oz[0].length };
  }
  const list = /^\s*(\d{1,3})[.)]\s+/.exec(text);
  if (list && !STOREY_BY_NUMBER.test(text.slice(list[0].length))) {
    return { weg: 'liste', nrs: [Number(list[1])], marker: list[0].length };
  }
  const anywhere =
    /(?<![\p{L}])(?:zu|bzgl\.?|bezüglich|betreffend|wegen)\s+(?:punkt|pkt\.?)\s*(\d{1,3})(?!\s*(?:,|und|&|\+|\/)\s*\d)/iu.exec(
      text,
    );
  if (anywhere) return { weg: 'nr', nrs: [Number(anywhere[1])], marker: 0 };
  return null;
}

function snapshotSearch(
  mail: Mail,
  quote: string,
  context: EvaluationContext,
  report: Meldung[],
): MailSnapshotReference | null {
  const refs = new Set([mail.inReplyTo, ...mail.references].filter((x): x is string => !!x));
  const fromThread = (context.versandt ?? []).filter((v) => refs.has(v.messageId));
  const ids = [...new Set(fromThread.map((v) => v.zwischenstand))];
  const snap = (id: string) => context.zwischenstaende.find((z) => z.id === id);
  if (ids.length === 1 && ids[0] && snap(ids[0])) {
    const z = snap(ids[0]) as MailSnapshot;
    return { id: z.id, name: z.name, weg: 'faden' };
  }
  if (ids.length > 1)
    report.push({
      art: 'unklar',
      text: `Der E-Mail-Verlauf enthält mehrere Zwischenstände (${ids.join(', ')}); keiner gewählt.`,
    });
  const names = (text: string) =>
    context.zwischenstaende.filter((z) => {
      const i = text.toLowerCase().indexOf(z.name.toLowerCase());
      if (i < 0) return false;
      const afterwards = text[i + z.name.length] ?? '';
      return !/[\p{L}\p{N}]/u.test(afterwards);
    });
  for (const [gone, text] of [
    ['betreff', mail.betreff],
    ['zitat', quote],
  ] as const) {
    const hits = names(text);
    // „Zwischenstand 2" and „Zwischenstand 2 (Bauherr)" both match: the longest name is meant.
    const longest = [...hits].sort((a, b) => b.name.length - a.name.length);
    const firstOne = longest[0];
    if (!firstOne) continue;
    const other = longest.filter(
      (z) => !firstOne.name.toLowerCase().includes(z.name.toLowerCase()),
    );
    if (other.length > 0) {
      report.push({
        art: 'unklar',
        text: `${gone === 'betreff' ? 'Betreff' : 'Zitat'} nennt mehrere Zwischenstände (${hits.map((z) => z.name).join(', ')}); keiner gewählt.`,
      });
      return null;
    }
    return { id: firstOne.id, name: firstOne.name, weg: gone };
  }
  return null;
}

/** „aus E-Mail von Name am 14.10.2026" */
export function sourceText(mail: Mail, forwarded = false): string {
  const who = mail.von?.name ?? mail.von?.adresse ?? 'unbekannt';
  const atTime = germanDate(mail.datum);
  const base = `aus E-Mail von ${who}${atTime ? ` am ${atTime}` : ' (ohne Datum)'}`;
  return forwarded ? `${base}, weitergeleiteter Teil` : base;
}

/** Evaluate one mail. Pure; the same input gives the same proposals. */
export function valuesFrom(
  mail: Mail,
  keyText: string,
  context: EvaluationContext = EMPTY_CONTEXT,
  rules: MailRuleSet = DEFAULT_RULES,
): Evaluation {
  const report: Meldung[] = [];
  const proposals: MailProposal[] = [];
  const sender = addressText(mail.von);
  const base = (rule: RuleId, evidence: MailEvidence, onward = false) => ({
    id: `${keyText}#${proposals.length + 1}`,
    mail: keyText,
    status: 'vorgeschlagen' as const,
    regel: { id: rule, text: RULES[rule] },
    beleg: evidence,
    absender: sender,
    am: mail.datum,
    quelle: sourceText(mail, onward),
  });
  const textEvidence = (s: Chunk): MailEvidence => ({
    teil: 'text',
    von: s.von,
    bis: s.bis,
    text: mail.text.slice(s.von, s.bis),
  });

  if (mail.rundschreiben && ruleOn(rules, 'rundschreiben')) {
    proposals.push({
      ...base('rundschreiben', {
        teil: 'betreff',
        von: 0,
        bis: mail.betreff.length,
        text: mail.betreff,
      }),
      art: 'unsortiert',
      text: mail.betreff,
      grund: `Rundschreiben (${mail.rundschreiben}), nicht ausgewertet.`,
    });
    return { vorschlaege: proposals, zwischenstand: null, bericht: report };
  }

  const splitting = splitQuote(mail.text, { weiterleitung: isForward(mail.betreff) });
  const snap = snapshotSearch(mail, splitting.zitat, context, report);
  const snapObject = snap ? context.zwischenstaende.find((z) => z.id === snap.id) : undefined;
  const namesOpenItems = rules.zwischenstandWoerter.some(
    (w) => wordStart(w).test(mail.betreff) || wordStart(w).test(splitting.zitat),
  );

  /* ---------- attachments first: their proposals can take text evidence ---------- */
  const versions: Extract<MailProposal, { art: 'grundlage-fassung' }>[] = [];
  for (const a of mail.anhaenge) {
    const evidence: MailEvidence = {
      teil: 'anhang',
      von: 0,
      bis: a.dateiname.length,
      text: a.dateiname,
      anhang: a.dateiname,
    };
    if (a.inline) {
      report.push({ art: 'info', text: `Eingebettetes Bild „${a.dateiname}" nicht ausgewertet.` });
      continue;
    }
    const rule = ruleOn(rules, 'grundlage-anhang') ? detectKind(a.dateiname, rules) : null;
    if (!rule) {
      proposals.push({
        ...base('rest', evidence),
        art: 'unsortiert',
        text: `Anhang ${a.dateiname}`,
        grund: 'Anhang nicht als Grundlage erkannt.',
      });
      continue;
    }
    const details = readFileName(a.dateiname, rules);
    const source = sourceText(mail);
    const candidates = candidatesForFile(rule.art, details, context.grundlagen);
    const proposal = (name: string): FoundationProposal => {
      const g: FoundationProposal = {
        art: rule.art,
        unterart: rule.unterart,
        name,
        quelle: source,
        dateiname: a.dateiname,
        endung: extensionOfName(a.dateiname),
      };
      if (details.plannummer) g.plannummer = details.plannummer;
      if (details.index) g.index = details.index;
      if (details.stand) g.stand = details.stand;
      return g;
    };
    if (candidates.length === 0) {
      proposals.push({
        ...base('grundlage-anhang', evidence),
        art: 'grundlage-neu',
        grundlage: proposal(details.name),
      });
      continue;
    }
    const sameNumber = details.plannummer
      ? candidates.filter((g) => g.plannummer?.toUpperCase() === details.plannummer)
      : [];
    let target: FoundationStock | undefined;
    if (sameNumber.length > 0) {
      // Several entries with one plan number are its Fassungen: compare with the highest index.
      target = [...sameNumber].sort((x, y) =>
        compareIndex(x.index, y.index) === 'neuer-index' ? -1 : 1,
      )[0];
    } else if (candidates.length === 1) {
      target = candidates[0];
    }
    if (!target) {
      proposals.push({
        ...base('grundlage-anhang', evidence),
        art: 'nicht-zugeordnet',
        bezug: 'grundlage',
        grund: `Anhang passt zu ${candidates.length} Einträgen im Grundlagenregister (${candidates.map((g) => g.name).join(', ')}); bitte zuordnen oder als neue Grundlage anlegen.`,
        kandidaten: candidates.map((g) => g.id),
        text: a.dateiname,
      });
      continue;
    }
    const comparison =
      details.plannummer && target.plannummer
        ? compareIndex(details.index, target.index)
        : compareState(details.stand, target.stand);
    const what = target.plannummer ? `${target.plannummer} (${target.name})` : target.name;
    const message = {
      'neuer-index': `Neuer Index ${details.index} zu ${what}: alter Stand Index ${target.index} überholt — Workflows, die ihn verwenden, nachziehen.`,
      'gleicher-index': `Gleicher Index ${details.index} wie im Register zu ${what}: dieselbe Fassung oder ohne Indexwechsel geändert — prüfen.`,
      'aelterer-index': `Index ${details.index} ist älter als Index ${target.index} im Register zu ${what} — nicht als neue Fassung vorschlagen, prüfen.`,
      'neuerer-stand': `Neuer Stand ${germanDate(details.stand ?? null)} zu ${what}: alter Stand ${germanDate(target.stand ?? null)} überholt — Workflows, die ihn verwenden, nachziehen.`,
      'gleicher-stand': `Gleicher Stand ${germanDate(details.stand ?? null)} wie im Register zu ${what} — prüfen, ob die Datei sich unterscheidet.`,
      'aelterer-stand': `Stand ${germanDate(details.stand ?? null)} ist älter als ${germanDate(target.stand ?? null)} im Register zu ${what} — prüfen.`,
      unbekannt: `Mögliche neue Fassung zu ${what}; ${details.plannummer ? 'Index' : 'Stand'} nicht vergleichbar (Datei: ${details.index ?? details.stand ?? 'ohne Angabe'}, Register: ${target.index ?? target.stand ?? 'ohne Angabe'}) — prüfen.`,
    }[comparison];
    const f: Extract<MailProposal, { art: 'grundlage-fassung' }> = {
      ...base('grundlage-anhang', evidence),
      art: 'grundlage-fassung',
      grundlageId: target.id,
      grundlage: proposal(target.name),
      vergleich: comparison,
      meldung: message,
    };
    proposals.push(f);
    versions.push(f);
  }

  /* ---------- the new text ---------- */
  for (const block of blocke(mail.text, splitting.abschnitte)) {
    const onward = block.art === 'weitergeleitet';
    // 1. answers to open points
    let v: Reference | null = referenceOf(block.text, context);
    if (!v && block.davorZitat && ruleOn(rules, 'punkt-inline')) {
      const inQuote = referenceOf(block.davorZitat, context);
      if (inQuote && (inQuote.weg !== 'liste' || snapObject))
        v = { ...inQuote, weg: 'inline', marker: 0 };
    }
    const ruleFor: Record<Reference['weg'], RuleId> = {
      nr: 'punkt-nr',
      liste: 'punkt-liste',
      oz: 'punkt-oz',
      inline: 'punkt-inline',
    };
    if (v && v.weg === 'liste' && !snapObject) {
      if (namesOpenItems && ruleOn(rules, 'punkt-liste')) {
        proposals.push({
          ...base('punkt-liste', textEvidence(block), onward),
          art: 'nicht-zugeordnet',
          bezug: 'zwischenstand',
          grund:
            'Nummerierte Antwort auf offene Punkte, aber kein Zwischenstand erkannt (Betreff, Zitat oder Verlauf) — Nummer nicht zugeordnet.',
          kandidaten: [],
          text: block.text.trim(),
        });
        continue;
      }
      v = null;
    }
    if (v && ruleOn(rules, ruleFor[v.weg])) {
      const answer = block.text.slice(v.marker).replace(/\s+/g, ' ').trim();
      const b = base(ruleFor[v.weg], textEvidence(block), onward);
      if (v.nrs.length > 1) {
        proposals.push({
          ...b,
          art: 'nicht-zugeordnet',
          bezug: 'punkt',
          grund: `Antwort nennt mehrere Punkte (${v.nrs.join(', ')}) — nicht zugeordnet, bitte aufteilen.`,
          kandidaten: v.nrs.flatMap((n) =>
            context.offenePunkte.filter((p) => p.nr === n).map((p) => p.id),
          ),
          text: answer,
        });
        continue;
      }
      let candidates: MailOpenItem[];
      let how: string;
      if (v.weg === 'oz' || (v.weg === 'inline' && v.oz)) {
        candidates = context.offenePunkte.filter((p) => p.oz === v?.oz);
        how = `OZ ${v.oz}`;
      } else {
        const n = v.nrs[0];
        how = `Punkt ${n}`;
        if (snapObject) {
          const inSnap = snapObject.items.filter((p) => p.nr === n);
          candidates = inSnap.flatMap((p) => context.offenePunkte.filter((q) => q.id === p.id));
          if (inSnap.length === 1 && candidates.length === 0) {
            proposals.push({
              ...b,
              art: 'nicht-zugeordnet',
              bezug: 'punkt',
              grund: `${how} aus ${snapObject.name} ist nicht mehr in der Liste der offenen Punkte.`,
              kandidaten: [],
              text: answer,
            });
            continue;
          }
          if (inSnap.length === 0) how = `Punkt ${n} (nicht in ${snapObject.name})`;
        } else {
          candidates = context.offenePunkte.filter((p) => p.nr === n);
        }
      }
      if (candidates.length !== 1) {
        proposals.push({
          ...b,
          art: 'nicht-zugeordnet',
          bezug: 'punkt',
          grund:
            candidates.length === 0
              ? `Kein offener Punkt zu ${how}.`
              : `${how} gehört zu ${candidates.length} Punkten — nicht zugeordnet.`,
          kandidaten: candidates.map((p) => p.id),
          text: answer,
        });
        continue;
      }
      const p = candidates[0] as MailOpenItem;
      if (!answer) {
        proposals.push({
          ...b,
          art: 'nicht-zugeordnet',
          bezug: 'punkt',
          grund: `${how} ohne Antworttext.`,
          kandidaten: [p.id],
          text: block.text.trim(),
        });
        continue;
      }
      const a: Extract<MailProposal, { art: 'antwort' }> = {
        ...b,
        art: 'antwort',
        punktId: p.id,
        antwort: answer,
        weg: v.weg,
      };
      if (p.nr !== undefined) a.punktNr = p.nr;
      if (snapObject) a.zwischenstand = snapObject.id;
      if (p.answer && p.answer.trim() !== answer)
        a.konflikt = `Punkt ${p.nr ?? p.id} hat bereits eine andere Antwort: „${p.answer}". Wird nicht ersetzt; bitte entscheiden.`;
      proposals.push(a);
      continue;
    }

    // 2. sentence by sentence
    let rest: Chunk[] = [];
    const restClose = () => {
      const firstOne = rest[0];
      const lastOne = rest[rest.length - 1];
      if (firstOne && lastOne) {
        const s = {
          text: mail.text.slice(firstOne.von, lastOne.bis),
          von: firstOne.von,
          bis: lastOne.bis,
        };
        proposals.push({
          ...base('rest', textEvidence(s), onward),
          art: 'unsortiert',
          text: s.text.replace(/\s+/g, ' ').trim(),
          grund: 'Keine Regel trifft zu.',
        });
      }
      rest = [];
    };
    for (const sentence of sentences(block.text, block.von)) {
      const t = sentence.text;
      if (FORM_OF_ADDRESS.test(t) || THANKS.test(t)) continue;
      // An introduction („Zu Ihren Punkten:") or a lone name line says nothing to sort.
      const intro = /:$/.test(t) && t.length < 50;
      const short = t.split(/\s+/).length < 3 && !/\?/.test(t);
      const trades = ruleOn(rules, 'gewerk-stichwort')
        ? context.gewerke.filter((g) =>
            [g.name, ...(rules.gewerkStichworte[g.name] ?? [])].some((w) => wordStart(w).test(t)),
          )
        : [];
      // a) question
      const question =
        /\?["“”»)]*$/.test(t) ||
        rules.fragenWoerter.some((w) => t.toLowerCase().includes(w.toLowerCase()));
      if (question && ruleOn(rules, 'frage')) {
        restClose();
        const track = trades.length === 1 ? (trades[0]?.spur ?? null) : null;
        const atTime = germanDate(mail.datum);
        proposals.push({
          ...base('frage', textEvidence(sentence), onward),
          art: 'neuer-punkt',
          punkt: {
            kind: 'frage',
            topic: t,
            track: track,
            by: `${mail.von?.name ?? mail.von?.adresse ?? 'unbekannt'} (E-Mail${atTime ? ` ${atTime}` : ''})`,
            // stable across re-evaluation: the mail and where the sentence starts
            source: `post:${keyText}@${sentence.von}`,
          },
        });
        continue;
      }
      // b) a restated index of an attached plan joins that proposal's evidence
      const idx = /(?<![\p{L}])index\s+([a-z0-9]{1,2})(?![\p{L}\p{N}])/iu.exec(t);
      const toAttachment = idx
        ? versions.find((f) => f.grundlage.index === idx[1]?.toLowerCase())
        : undefined;
      const change = rules.aenderungsWoerter.some((w) => wholeWord(w).test(t));
      if (toAttachment && change && !/(?<![\p{L}])(achtung|geändert)/iu.test(t)) {
        restClose();
        toAttachment.textBelege = [...(toAttachment.textBelege ?? []), textEvidence(sentence)];
        continue;
      }
      // c) addition to a known Grundlage
      if (change && ruleOn(rules, 'grundlage-text')) {
        const reference = foundationsReference(t, context.grundlagen, rules);
        if (reference && reference.ids.length === 1 && reference.ids[0]) {
          restClose();
          proposals.push({
            ...base('grundlage-text', textEvidence(sentence), onward),
            art: 'grundlage-ergaenzung',
            grundlageId: reference.ids[0],
            ergaenzung: {
              text: t,
              quelle: `${sourceText(mail, onward)} (erkannt an: ${reference.warum.join(', ')})`,
              am: mail.datum,
            },
          });
          continue;
        }
        if (reference && reference.ids.length > 1) {
          restClose();
          proposals.push({
            ...base('grundlage-text', textEvidence(sentence), onward),
            art: 'nicht-zugeordnet',
            bezug: 'grundlage',
            grund: `Aussage passt zu ${reference.ids.length} Grundlagen gleich gut (${reference.warum.join(', ')}) — nicht zugeordnet.`,
            kandidaten: reference.ids,
            text: t,
          });
          continue;
        }
      }
      // d) note for a Gewerk
      if (trades.length > 0) {
        restClose();
        for (const g of trades) {
          proposals.push({
            ...base('gewerk-stichwort', textEvidence(sentence), onward),
            art: 'notiz',
            gewerk: g.name,
            spur: g.spur ?? null,
            notiz: {
              text: `${t} — ${sourceText(mail, onward)}`,
              by: mail.von?.name ?? mail.von?.adresse ?? 'unbekannt',
              origin: 'planer',
              kind: 'notiz',
            },
          });
        }
        continue;
      }
      if (!intro && !short) rest.push(sentence);
    }
    restClose();
  }
  return { vorschlaege: proposals, zwischenstand: snap, bericht: report };
}
