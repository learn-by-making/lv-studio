import type {
  MailAnswerRow,
  FoundationProposal,
  MailNoteInput,
  MailItemInput,
  MailProposal,
} from './types.js';

/**
 * Adopted proposals → the input shapes of the packages that own the data.
 *
 * This package never applies anything. After the planner adopted a proposal
 * (`entscheide(…, 'uebernommen')`), the app passes these to
 * `importAnswers` / `addItem` / `addNote` in `@lv-studio/stapel` and
 * to the Grundlagenregister in `@lv-studio/plaene`. Only `uebernommen`
 * proposals are converted.
 */

type MailKind<A extends MailProposal['art']> = Extract<MailProposal, { art: A }>;

const adopted = <A extends MailProposal['art']>(v: readonly MailProposal[], kindValue: A): MailKind<A>[] =>
  v.filter((x): x is MailKind<A> => x.art === kindValue && x.status === 'uebernommen');

export interface AnswerHandover {
  zeilen: MailAnswerRow[];
  /** Adopted answers left out, with the reason (an existing different answer). */
  zurueck: { vorschlag: string; grund: string }[];
}

/**
 * Answers as rows for `importAnswers` (matched by id there). An answer
 * to a point that already has a different one is **not** passed: that is two
 * statements disagreeing, and the planner writes the answer by hand.
 */
export function asAnswerRows(proposals: readonly MailProposal[]): AnswerHandover {
  const lines: MailAnswerRow[] = [];
  const back: AnswerHandover['zurueck'] = [];
  for (const v of adopted(proposals, 'antwort')) {
    if (v.konflikt) {
      back.push({ vorschlag: v.id, grund: v.konflikt });
      continue;
    }
    lines.push({ row: lines.length + 1, id: v.punktId, answer: `${v.antwort} (${v.quelle})` });
  }
  return { zeilen: lines, zurueck: back };
}

/** New questions for `addItem` / `collectItems` (de-duplicated there by `quelle`). */
export function asItemInputs(proposals: readonly MailProposal[]): MailItemInput[] {
  return adopted(proposals, 'neuer-punkt').map((v) => ({ ...v.punkt }));
}

/** Notes for `addNotiz(stapel, spur, eingabe)`; `spur: null` means the planner has not chosen one yet. */
export function asNoteInputs(
  proposals: readonly MailProposal[],
): { spur: string | null; gewerk: string; eingabe: MailNoteInput }[] {
  return adopted(proposals, 'notiz').map((v) => ({
    spur: v.spur,
    gewerk: v.gewerk,
    eingabe: { ...v.notiz },
  }));
}

export type FoundationsChange =
  | { art: 'neu'; vorschlag: string; grundlage: FoundationProposal }
  | {
      art: 'fassung';
      vorschlag: string;
      grundlageId: string;
      grundlage: FoundationProposal;
      vergleich: MailKind<'grundlage-fassung'>['vergleich'];
      meldung: string;
    }
  | {
      art: 'ergaenzung';
      vorschlag: string;
      grundlageId: string;
      text: string;
      quelle: string;
      am: string | null;
    };

/**
 * Changes for the Grundlagenregister. A new Fassung with a higher index or a
 * newer Stand carries the „überholt" message the app turns into nachziehen;
 * an Ergänzung is added beside the entry's data and never replaces it.
 */
export function asFoundationsChanges(proposals: readonly MailProposal[]): FoundationsChange[] {
  const out: FoundationsChange[] = [];
  for (const v of proposals) {
    if (v.status !== 'uebernommen') continue;
    if (v.art === 'grundlage-neu')
      out.push({ art: 'neu', vorschlag: v.id, grundlage: v.grundlage });
    else if (v.art === 'grundlage-fassung')
      out.push({
        art: 'fassung',
        vorschlag: v.id,
        grundlageId: v.grundlageId,
        grundlage: v.grundlage,
        vergleich: v.vergleich,
        meldung: v.meldung,
      });
    else if (v.art === 'grundlage-ergaenzung')
      out.push({
        art: 'ergaenzung',
        vorschlag: v.id,
        grundlageId: v.grundlageId,
        text: v.ergaenzung.text,
        quelle: v.ergaenzung.quelle,
        am: v.ergaenzung.am,
      });
  }
  return out;
}
