/**
 * Vorbemerkungen — the preliminary notes in front of the positions.
 *
 * Two kinds of block, and the difference matters more than anything else here.
 *
 * **Eigene Bausteine** are the office's text. growbyneed stores them, puts
 * placeholders in them and assembles them; it does not write them and ships
 * none. The wording of a preliminary note is a professional document somebody
 * is liable for, and inventing one would be the same mistake as inventing a
 * deduction threshold — except that a wrong sentence is harder to spot than a
 * wrong number.
 *
 * **Erzeugte Bausteine** are different, and they are the part worth having:
 * growbyneed writes them from what it actually knows about *this* project.
 * Which files the quantities came from (name and date). Which deduction
 * values were confirmed and which are still placeholders. How a quantity was
 * derived. What was skipped and why. Those are facts about this document, this
 * app is the only one that has them, and a bidder is entitled to read them.
 *
 * ### About DIN 18299
 *
 * ATV DIN 18299 section 0 is, in effect, a checklist of what a specification
 * should state — which is exactly the shape this module wants. It is not
 * shipped, for two reasons:
 *
 * 1. The **wording** of a standard is a protected work. Only numbers and
 *    citations travel in this app; the same rule as everywhere else.
 * 2. The **topic list** is a fact, and could travel — but it would have to be
 *    read out of the standard by somebody holding it. A list assembled from
 *    memory and labelled „nach DIN 18299" would be trusted as complete, and
 *    that is worse than no list at all.
 *
 * So `TopicCatalogue` is editable, ships without any DIN topics, and gives each
 * topic a field for the clause and the edition it comes from. Whoever has the
 * standard enters the topics once; from then on the catalogue travels between
 * offices like a rule set does.
 */

export type BlockOrigin = 'eigene' | 'erzeugt';

export interface TextBlock {
  id: string;
  /** Which topic of the checklist this answers. Empty while unassigned. */
  topic: string;
  title: string;
  /** The text, with `{Bauvorhaben}`-style placeholders. */
  text: string;
  origin: BlockOrigin;
  /** Off blocks stay in the library and out of the document. */
  active: boolean;
  /**
   * Where this block applies: `''` for the whole LV, otherwise a title key.
   *
   * A note about scaffolding belongs in front of the scaffolding title and
   * nowhere else, and a planner should not have to delete it from the others.
   */
  scope: string;
}

/**
 * One point a specification should say something about.
 *
 * `reference` and `edition` are the citation, never the wording — a topic may
 * come from a standard, and recording *which clause* is a fact while
 * reproducing the sentence is not.
 */
export interface Topic {
  key: string;
  label: string;
  /** What the point is about, in the office's own words. */
  note: string;
  /** e.g. `DIN 18299`. Empty when the topic is the office's own. */
  reference: string;
  /** e.g. `Abschnitt 0.1.1`. Only with a reference. */
  clause: string;
  /** e.g. `2019-09`. Thresholds and lists change between editions. */
  edition: string;
}

export type TopicCatalogue = Topic[];

/**
 * The topics growbyneed can justify on its own.
 *
 * Every one of these is about **what this program did**, which is why it can
 * ship them: how the quantities were arrived at is a statement about this
 * document, not a quotation from a standard. Anything beyond this — site
 * access, power supply, protective measures — is for the office to add, with
 * the clause it comes from.
 */
export function ownTopics(): TopicCatalogue {
  return [
    {
      key: 'mengenermittlung',
      label: 'Mengenermittlung',
      note: 'Woraus die Mengen stammen und wie sie gerechnet wurden.',
      reference: '',
      clause: '',
      edition: '',
    },
    {
      key: 'grundlagen',
      label: 'Grundlagen',
      note: 'Welche Unterlagen dem Leistungsverzeichnis zugrunde liegen.',
      reference: '',
      clause: '',
      edition: '',
    },
    {
      key: 'abzugsregeln',
      label: 'Abzüge und Übermessung',
      note: 'Welche Abzugsregeln angewandt wurden und welche offen sind.',
      reference: '',
      clause: '',
      edition: '',
    },
    {
      key: 'offenePunkte',
      label: 'Offene Punkte',
      note: 'Was beim Aufstellen nicht geklärt werden konnte.',
      reference: '',
      clause: '',
      edition: '',
    },
  ];
}

export function topicOf(catalogue: TopicCatalogue, key: string): Topic | undefined {
  return catalogue.find((topic) => topic.key === key);
}

/** Topics nothing answers yet. The checklist's whole purpose. */
export function unanswered(catalogue: TopicCatalogue, blocks: readonly TextBlock[]): Topic[] {
  const answered = new Set(blocks.filter((block) => block.active).map((block) => block.topic));
  return catalogue.filter((topic) => !answered.has(topic.key));
}

/** One sentence for the banner: how far the preliminary notes have got. */
export function notesSummary(catalogue: TopicCatalogue, blocks: readonly TextBlock[]): string {
  const active = blocks.filter((block) => block.active).length;
  const open = unanswered(catalogue, blocks).length;
  if (catalogue.length === 0) {
    return `${active} Baustein(e) · noch keine Checkliste — Punkte eintragen oder laden`;
  }
  return [
    `${active} Baustein(e)`,
    open === 0
      ? 'Checkliste vollständig beantwortet'
      : `${open} von ${catalogue.length} Punkten ohne Baustein`,
  ].join(' · ');
}

/** The citation of a topic, for the screen. Empty when it is the office's own. */
export function citationOf(topic: Topic): string {
  if (topic.reference === '') return '';
  return [topic.reference, topic.clause, topic.edition].filter((part) => part !== '').join(', ');
}
