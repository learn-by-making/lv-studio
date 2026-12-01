/**
 * Leistungsfächer — the services that follow from no quantity.
 *
 * A bill of quantities is not only what was measured. Site set-up, shop
 * drawings, daywork, scaffolding: positions every tender needs and no room list
 * produces. And underneath them a distinction that decides money:
 *
 * | | |
 * |---|---|
 * | **Nebenleistung** | included in the unit price. **Never its own position.** |
 * | **Besondere Leistung** | billed separately — if it is wanted, as a position. |
 * | **Standardposition** | neither; simply a position most tenders carry. |
 *
 * **A Nebenleistung tendered as a position is paid twice** — once inside every
 * unit price that already covers it, and once on its own. That is the mistake
 * this module exists to make impossible, which is why a `neben` service leaves
 * on the text port and has no path to a position at all. Not a rule written in
 * a comment: `generateServices` cannot produce one.
 *
 * ### What is not shipped
 *
 * **Which services are Nebenleistungen and which are Besondere Leistungen is
 * VOB/C** — section 4.1 and 4.2 of each ATV, different per trade. Those lists
 * are not recalled from memory here, for the same reason the DIN 18299 topic
 * list is not: a list that looks complete and is not gets trusted. Every entry
 * carries `reference`, `clause` and `edition` so whoever has the ATV enters it
 * once, and the catalogue then travels between offices like a rule set.
 *
 * The **wording** of a position text is the office's. What ships is structure
 * and a demo library that says it is fictional.
 */

export const serviceKinds = ['neben', 'besonders', 'standard'] as const;
export type ServiceKind = (typeof serviceKinds)[number];

export const KIND_LABEL: Record<ServiceKind, string> = {
  neben: 'Nebenleistung',
  besonders: 'Besondere Leistung',
  standard: 'Standardposition',
};

export const KIND_NOTE: Record<ServiceKind, string> = {
  neben:
    'Im Einheitspreis enthalten. Wird aufgeführt, nie als eigene Position ausgeschrieben — sonst wird sie zweimal bezahlt.',
  besonders: 'Gesondert zu vergüten. Wird eine Position, wenn du sie ausschreiben willst.',
  standard:
    'Eine Position, die fast jedes LV trägt — Baustelleneinrichtung, Werkplanung, Stundenlohn.',
};

/** One way of writing a service, between which the planner picks. */
export interface ServiceOption {
  key: string;
  label: string;
  /** The text this option gives the position. */
  text: string;
  /** Some options change the unit, e.g. pauschal versus je Monat. */
  unit?: string;
}

export interface Service {
  id: string;
  kind: ServiceKind;
  /** Short text of the position, or the heading in the notes. */
  title: string;
  /** Long text. The office's wording. */
  text: string;
  /** Billing unit. Ignored for `neben`, which is never billed on its own. */
  unit: string;
  /**
   * Quantity for the position.
   *
   * `null` means nobody has said yet — and then **no position is made**, with
   * the reason. „Stundenlohnarbeiten Facharbeiter" needs an estimate from the
   * planner; 0 would be a position nobody can bid on and 1 would be a number
   * this code invented.
   */
  quantity: number | null;
  options: ServiceOption[];
  /** Which option is chosen. Empty while the planner writes their own text. */
  chosen: string;
  /** In the document. Off means: in the library, for another project. */
  active: boolean;
  /** Citation of the ATV this came from. Never its wording. */
  reference: string;
  clause: string;
  edition: string;
}

export function serviceOf(services: readonly Service[], id: string): Service | undefined {
  return services.find((service) => service.id === id);
}

/** Apply an option: it decides the text, and sometimes the unit. */
export function chooseOption(service: Service, key: string): Service {
  const option = service.options.find((entry) => entry.key === key);
  if (!option) return { ...service, chosen: '' };
  return {
    ...service,
    chosen: key,
    text: option.text,
    unit: option.unit ?? service.unit,
  };
}

/**
 * Writing the text yourself clears the option.
 *
 * Otherwise the screen would show „Pauschal" next to a text that is no longer
 * the pauschal one, and the planner would be reading a label that lies.
 */
export function writeText(service: Service, text: string): Service {
  return { ...service, text, chosen: '' };
}

/** The citation, for the screen. Empty when the office wrote the entry itself. */
export function citationOf(service: Service): string {
  if (service.reference === '') return '';
  return [service.reference, service.clause, service.edition]
    .filter((part) => part !== '')
    .join(', ');
}

export interface ServiceCounts {
  neben: number;
  besonders: number;
  standard: number;
  /** Active services that would be positions but have no quantity. */
  withoutQuantity: number;
}

export function countServices(services: readonly Service[]): ServiceCounts {
  const active = services.filter((service) => service.active);
  return {
    neben: active.filter((service) => service.kind === 'neben').length,
    besonders: active.filter((service) => service.kind === 'besonders').length,
    standard: active.filter((service) => service.kind === 'standard').length,
    withoutQuantity: active.filter(
      (service) => service.kind !== 'neben' && service.quantity == null,
    ).length,
  };
}

export function servicesSummary(services: readonly Service[]): string {
  const counts = countServices(services);
  if (services.length === 0) return 'Noch keine Leistungen im Katalog.';
  return [
    `${counts.standard + counts.besonders} Position(en)`,
    `${counts.neben} Nebenleistung(en) in den Vorbemerkungen`,
    counts.withoutQuantity > 0 ? `${counts.withoutQuantity} ohne Menge` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
