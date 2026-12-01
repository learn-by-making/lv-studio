import {
  hasQuantityAndPrice,
  DEFAULT_OZ_MASK,
  longTextOf,
  ozHasLot,
  ozTitleDepth,
  quantityMissing,
  type OzMask,
  type Position,
  parentTitleKey,
  qty3,
  quantityOf,
  round2,
  shortTextOf,
  splitOz,
  type Title,
} from '@lv-studio/lv-model';
import {
  paragraphs,
  bkdn,
  esc,
  escAttr,
  type GaebVersion,
  today,
  shorten,
  normal,
  QU_MAX,
  RNO_PART,
  VERS_DATE,
} from './xml-parts.js';

/**
 * GAEB DA XML export.
 *
 * Checked against the official schema **GAEB DA XML 3.3 (2021-05)**: the GAEB
 * XSD files are kept outside the repository (`docs/was-geprueft-ist.md` says how
 * to run the check). The structure
 * follows the XSD, not memory: `GAEBInfo` with `VersDate` and `Date`; `BoQ`,
 * `BoQCtgy` and `Item` with the required `ID`; `BoQInfo` with `Name` (≤ 20),
 * `LblBoQ` (≤ 60), `OutlCompl` and one `BoQBkdn` per OZ level; every text as
 * `<p><span>`. Version 3.2 is written in the same shape, but there is no 3.2
 * schema here to check it against. No AVA has opened these files yet — a
 * schema-valid file is not yet a file an AVA reads the way we mean it.
 *
 * What the three phases are for:
 *  - X81 (DP 81) is the Leistungsbeschreibung: the LV without prices, before
 *    it becomes a call for bids. Same file as X83 apart from namespace and DP —
 *    checked against `GAEB_DA_XML_81_3.3_2021-05.xsd` on 2026-11-05. The 81
 *    schema would allow more (prices, totals), which we do not write.
 *  - X83 (DP 83) hands the LV over without prices — the normal way into AVA software.
 *  - X82 (DP 82) is a cost estimate *with* unit prices, which is how an
 *    estimated price gets into the AVA software at all. A position with
 *    quantity and price also carries its total `<IT>` (quantity × UP, to the
 *    cent, as in X84/X86) — the 82 schema has it right after `<UP>`
 *    (checked against `GAEB_DA_XML_82_3.3_2021-05.xsd` on 2026-11-08).
 */

export type { GaebVersion } from './xml-parts.js';
export type GaebPhase = '81' | '82' | '83';

export interface ExportOptions {
  projectName: string;
  phase: GaebPhase;
  version: GaebVersion;
  /** Label of the single lot that brackets the titles. */
  lotLabel?: string;
  /**
   * The OZ mask: its levels decide the `BoQBkdn` entries and the nesting
   * (Lot, Titel, Untertitel). Default: Los.Titel.Position.
   */
  mask?: OzMask;
  /** Append the contributing room numbers as the last line of the long text. */
  includeSourceReferences?: boolean;
  /** Program name written into GAEBInfo. */
  programSystem?: string;
  /** `GAEBInfo/Date`, `YYYY-MM-DD`. Default: today. */
  date?: string;
}

export interface ExportResult {
  xml: string;
  /** Positions actually written, after removing "entfallen" ones. */
  positionCount: number;
  warnings: string[];
}

function longTextFor(position: Position, options: ExportOptions): string {
  const text = longTextOf(position);
  if (!options.includeSourceReferences || position.contributions.length === 0) return text;
  const rooms = position.contributions.map((c) => c.roomId).join(', ');
  return `${text}\nQuelle: Räume ${rooms}.`;
}

/**
 * Build the XML.
 *
 * Removed ("entfallen") positions are not exported — they exist in the project
 * so their OZ and history survive, but sending a zero-quantity position to a
 * bidder would be a mistake. A position whose quantity is missing goes out
 * **without** `<Qty>` (the schema allows it) and is reported — never as 0.
 */
export function exportGaeb(
  positions: readonly Position[],
  titles: readonly Title[],
  options: ExportOptions,
): ExportResult {
  const phase = options.phase;
  // Only X82 carries prices; X81 and X83 go out without (one code path for all three).
  const withPrices = phase === '82';
  const live = positions.filter((p) => !p.flags.isRemoved);
  const warnings: string[] = [];

  if (withPrices) {
    const unpriced = live.filter((p) => hasQuantityAndPrice(p) && p.unitPrice == null);
    if (unpriced.length > 0) {
      warnings.push(
        `${unpriced.length} Position(en) ohne Einheitspreis werden ohne <UP> exportiert.`,
      );
    }
  }
  const openConflicts = live.filter((p) => Object.keys(p.conflicts).length > 0);
  if (openConflicts.length > 0) {
    warnings.push(`${openConflicts.length} Position(en) mit offenem Konflikt.`);
  }
  const withoutQuantity = live.filter((p) => quantityMissing(p));
  if (withoutQuantity.length > 0) {
    warnings.push(
      `${withoutQuantity.length} Position(en) ohne Menge werden ohne <Qty> exportiert: ${withoutQuantity.map((p) => p.oz).join(', ')}.`,
    );
  }
  const longUnit = live.filter((p) => p.unit.length > QU_MAX);
  if (longUnit.length > 0) {
    warnings.push(
      `Einheit länger als ${QU_MAX} Zeichen (GAEB erlaubt ${QU_MAX}) — die Datei ist so nicht schemagültig: ${longUnit.map((p) => `${p.oz} „${p.unit}“`).join(', ')}.`,
    );
  }

  const mask = options.mask ?? DEFAULT_OZ_MASK;
  const hasLot = ozHasLot(mask);
  const parts = live.map((p) => splitOz(p.oz, mask));
  const lot = parts.find((t) => t)?.lot ?? '1';
  const invalid = live.filter((p, i) => {
    const t = parts[i];
    return !t || !RNO_PART.test(t.position) || t.title.split('.').some((x) => !RNO_PART.test(x));
  });
  if (invalid.length > 0) {
    warnings.push(
      `OZ passt nicht zur OZ-Maske (${[hasLot ? 'Los' : '', 'Titel', ozTitleDepth(mask) > 1 ? 'Untertitel' : '', 'Position'].filter(Boolean).join('.')}) — die Datei ist so nicht schemagültig: ${invalid.map((p) => p.oz).join(', ')}.`,
    );
  }
  const lengthOfTitleLevel = (depth: number) =>
    Math.max(1, ...parts.map((t) => (t ? (t.title.split('.')[depth - 1]?.length ?? 0) : 0)));
  const bkdnXml = [
    hasLot ? bkdn('Lot', Math.max(1, ...parts.map((t) => t?.lot?.length ?? 0))) : '',
    ...Array.from({ length: ozTitleDepth(mask) }, (_x, i) => bkdn('BoQLevel', lengthOfTitleLevel(i + 1))),
    bkdn('Item', Math.max(1, ...parts.map((t) => t?.position.length ?? 0))),
  ].join('');

  // `xs:ID` values, unique in the file, in document order.
  let running = 0;
  const id = (prefix: string) => `${prefix}${++running}`;

  const itemXml = (position: Position): string => {
    const number = splitOz(position.oz, mask)?.position ?? position.oz;
    const withQuantity = hasQuantityAndPrice(position) && !quantityMissing(position);
    const price =
      withPrices && hasQuantityAndPrice(position) && position.unitPrice != null
        ? `<UP>${position.unitPrice.toFixed(2)}</UP>${withQuantity ? `<IT>${round2(quantityOf(position) * position.unitPrice).toFixed(2)}</IT>` : ''}`
        : '';
    const long = longTextFor(position, options);
    const short = `<OutlineText><OutlTxt><TextOutlTxt>${paragraphs(shortTextOf(position))}</TextOutlTxt></OutlTxt></OutlineText>`;
    // `tgDescription` is CompleteText (DetailTxt + OutlineText) or OutlineText alone.
    const text =
      long.trim() === ''
        ? short
        : `<CompleteText><DetailTxt><Text>${paragraphs(long)}</Text></DetailTxt>${short}</CompleteText>`;
    return [
      `    <Item RNoPart="${escAttr(number)}" ID="${id('I')}">`,
      withQuantity ? `<Qty>${qty3(quantityOf(position))}</Qty>` : '',
      `<QU>${esc(normal(position.unit))}</QU>`,
      price,
      `<Description>${text}</Description>`,
      '</Item>',
    ].join('');
  };

  // A title is written when it or a title below it holds a live position; a title with
  // Untertitel holds those and no items (`BoQBody` is either categories or an item list).
  const holdsItems = (key: string) => live.some((p) => p.title === key || p.title.startsWith(`${key}.`));
  const usedTitles = titles.filter((t) => holdsItems(t.key));
  const titleXml = (title: Title): string => {
    const own = title.key.split('.').at(-1) ?? title.key;
    const children = usedTitles.filter((t) => parentTitleKey(t.key) === title.key);
    const body =
      children.length > 0
        ? children.map(titleXml).join('\n')
        : `<Itemlist>\n${live
            .filter((p) => p.title === title.key)
            .map(itemXml)
            .join('\n')}\n   </Itemlist>`;
    return [
      `   <BoQCtgy RNoPart="${escAttr(own)}" ID="${id('C')}"><LblTx>${paragraphs(title.name)}</LblTx><BoQBody>${body}</BoQBody></BoQCtgy>`,
    ].join('\n');
  };

  const name = shorten(options.projectName, 20, 'LV-Name (BoQInfo/Name)', warnings);
  const designation = shorten(options.projectName, 60, 'LV-Bezeichnung (BoQInfo/LblBoQ)', warnings);
  const lotXml = hasLot
    ? `  <BoQCtgy RNoPart="${escAttr(lot)}" ID="${id('C')}"><LblTx>${paragraphs(options.lotLabel ?? 'Ausbau – Flächengewerke')}</LblTx><BoQBody>`
    : '';
  const program = esc(normal(options.programSystem ?? 'LV-Studio').slice(0, 60));

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA${phase}/${options.version}">`,
    ` <GAEBInfo><Version>${options.version}</Version><VersDate>${VERS_DATE[options.version]}</VersDate><Date>${options.date ?? today()}</Date><ProgSystem>${program}</ProgSystem></GAEBInfo>`,
    ` <Award><DP>${phase}</DP><AwardInfo><Cur>EUR</Cur></AwardInfo><BoQ ID="BoQ1"><BoQInfo><Name>${esc(name)}</Name><LblBoQ>${esc(designation)}</LblBoQ><OutlCompl>AllTxt</OutlCompl>${bkdnXml}</BoQInfo><BoQBody>`,
    lotXml,
    ...usedTitles.filter((t) => parentTitleKey(t.key) === null).map(titleXml),
    hasLot ? '  </BoQBody></BoQCtgy>' : '',
    ' </BoQBody></BoQ></Award>',
    '</GAEB>',
    '',
  ].join('\n');

  return { xml, positionCount: live.length, warnings };
}

/** Suggested file name, e.g. `Buerohaus_Lindenhof_LV.X83` (`….X81`, `….X82`). */
export function gaebFileName(projectName: string, phase: GaebPhase): string {
  const base = projectName.trim().replace(/[^\wäöüÄÖÜß-]+/g, '_') || 'LV';
  return `${base}_LV.X${phase}`;
}
