import {
  hasQuantityAndPrice,
  DEFAULT_OZ_MASK,
  maskForOutline,
  longTextOf,
  type OutlineText,
  ozDepth,
  quantityMissing,
  type OzMask,
  type Position,
  qty3,
  quantityOf,
  round2,
  shortTextOf,
  splitOz,
  type Title,
  titleKeyDepth,
  unevenOutline,
  unevenOutlineSentence,
  missingTextRefs,
  TEXT_REF_MISSING,
  withResolvedTextRefs,
} from '@lv-studio/lv-model';
import { type BoqBody, boqTree, isHint, shortAndLongOf } from './boq-tree.js';
import {
  lineParagraphs,
  bkdn,
  descriptionXml,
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
 * `<p><span>`. Version 3.2 is written in the same shape.
 *
 * The outline (GL.6, decision 0070): one `BoQBkdn` of type `BoQLevel` per level the LV has (one to
 * four), then `Item`; no `Lot` — the top level is a level like the others and its `BoQCtgy` carries
 * the Gliederungspunkt's own name. Nested `BoQCtgy` to four levels; texts beside Gliederungspunkte
 * and at the start of the LV as `Remark` beside the `BoQCtgy` (`tgBoQBody`), a text between positions
 * (kind `text`) as `Remark` at its place in the `Itemlist` (`tgItemlist`, „Hinweistext“), in reading
 * order (`boq-tree.ts`). There is one kind of text (NE1b, 10.12.2026): what was the Vortext
 * (kind `dokument`) is a `text` and goes out as `Remark` too, never as an `Item`.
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
  /**
   * The OZ mask the positions' OZ are read with (position number, the check of each part). The
   * `BoQBkdn` entries follow the levels the LV has: one `BoQLevel` per level, then `Item`.
   */
  mask?: OzMask;
  /** The texts beside Gliederungspunkte (`Project.outlineTexts`), written as `Remark` (GL.6). */
  outlineTexts?: readonly OutlineText[];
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
  stored: readonly Position[],
  titles: readonly Title[],
  options: ExportOptions,
): ExportResult {
  // A reference in a text is written as the words it resolves to, the target's OZ now: the XSD has no
  // element for a reference inside a text (NE11.2, docs/open-questions-gaeb.md).
  const positions = withResolvedTextRefs(stored);
  const phase = options.phase;
  // Only X82 carries prices; X81 and X83 go out without (one code path for all three).
  const withPrices = phase === '82';
  const live = positions.filter((p) => !p.flags.isRemoved);
  const warnings: string[] = [];
  const gone = missingTextRefs(stored);
  if (gone.length > 0) {
    warnings.push(
      `${gone.length} Verweis(e) auf eine Bezugsposition, die nicht mehr im LV steht; im Text steht „${TEXT_REF_MISSING}“: ${gone.map((g) => g.position.oz).join(', ')}.`,
    );
  }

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

  // An LV deeper than the mask (Teil-LVs joined under Gliederungspunkte of their own, NE10) is read
  // with the levels it has: the OZ are not cut into the wrong parts. The levels written come from the LV.
  const given = options.mask ?? DEFAULT_OZ_MASK;
  const mask = maskForOutline(given, titles) ?? given;
  const tree = boqTree(live, titles, options.outlineTexts);
  if (tree.misplaced.length > 0) {
    warnings.push(
      `${tree.misplaced.length === 1 ? 'Ein Text steht' : `${tree.misplaced.length} Texte stehen`} neben Positionen (${[...new Set(tree.misplaced.map((t) => t.parent))].join(', ')}); in der Datei als Text vor der ersten Position.`,
    );
  }
  // Texts go out as `Remark` without OZ (GL.6, NE1b.2): the OZ checks and lengths are the items'.
  const items = live.filter((p) => !isHint(p));
  // The levels written (GL.6): every level a written Gliederungspunkt or a position stands on, each a
  // `BoQBkdn` of type `BoQLevel`; no `Lot` (the top level is a level like the others, decision 0070).
  const deepest = Math.max(0, ...live.map((p) => titleKeyDepth(p.title)));
  const levels = Math.max(deepest, tree.depth) || ozDepth(mask);
  const shallow = items.filter((p) => titleKeyDepth(p.title) < levels);
  // Positions on different levels (NE1b.3, 10.12.2026): warned in the one sentence the app says
  // everywhere, and the file is still written as the LV stands (schema-valid; FD S. 24).
  const uneven = unevenOutline({ titles, positions: live });
  if (uneven) warnings.push(unevenOutlineSentence(uneven));
  else if (shallow.length > 0) {
    warnings.push(
      `Positionen stehen nicht auf der untersten Ebene (${levels}); GAEB ordnet Positionen der untersten Gliederungsebene zu: ${shallow.map((p) => p.oz).join(', ')}.`,
    );
  }
  const parts = items.map((p) => splitOz(p.oz, mask));
  const invalid = items.filter((_p, i) => {
    const t = parts[i];
    return !t || !RNO_PART.test(t.position) || t.title.split('.').some((x) => !RNO_PART.test(x));
  });
  if (invalid.length > 0) {
    warnings.push(
      `OZ passt nicht zur OZ-Maske (${[...mask.headings.map((d) => '9'.repeat(d)), '9'.repeat(mask.position)].join('.')}) — die Datei ist so nicht schemagültig: ${invalid.map((p) => p.oz).join(', ')}.`,
    );
  }
  // A level's `Length`: its longest part among the positions' OZ and the written Gliederungspunkte.
  const headingParts = titles.map((t) => t.key.split('.'));
  const lengthOfLevel = (depth: number) =>
    Math.max(
      1,
      ...parts.map((t) => (t ? (t.title.split('.')[depth - 1]?.length ?? 0) : 0)),
      ...headingParts.filter((k) => k.length === depth).map((k) => (k.at(-1) as string).length),
    );
  const bkdnXml = [
    ...Array.from({ length: levels }, (_x, i) => bkdn('BoQLevel', lengthOfLevel(i + 1))),
    bkdn('Item', Math.max(1, ...parts.map((t) => t?.position.length ?? 0))),
  ].join('');

  // `xs:ID` values, unique in the file: a category with categories takes its number before them,
  // one with an item list after its items (the order of the files before GL.6, kept).
  let running = 0;
  const id = (prefix: string) => `${prefix}${++running}`;

  const itemXml = (position: Position, indent: string): string => {
    const number = splitOz(position.oz, mask)?.position ?? position.oz;
    const withQuantity = hasQuantityAndPrice(position) && !quantityMissing(position);
    const price =
      withPrices && hasQuantityAndPrice(position) && position.unitPrice != null
        ? `<UP>${position.unitPrice.toFixed(2)}</UP>${withQuantity ? `<IT>${round2(quantityOf(position) * position.unitPrice).toFixed(2)}</IT>` : ''}`
        : '';
    return [
      `${indent}<Item RNoPart="${escAttr(number)}" ID="${id('I')}">`,
      withQuantity ? `<Qty>${qty3(quantityOf(position))}</Qty>` : '',
      `<QU>${esc(normal(position.unit))}</QU>`,
      price,
      `<Description>${descriptionXml(shortTextOf(position), longTextFor(position, options))}</Description>`,
      '</Item>',
    ].join('');
  };
  // `tgRemark`: `ID` and a `Description` (required in 81, 82, 83, 86); no `RNoPart`.
  const remarkXml = (short: string, long: string, indent: string): string =>
    `${indent}<Remark ID="${id('R')}"><Description>${descriptionXml(short, long)}</Description></Remark>`;
  const textXml = (text: OutlineText, indent: string): string => {
    const { shortText, longText } = shortAndLongOf(text.text);
    return remarkXml(shortText, longText, indent);
  };

  const bodyXml = (body: BoqBody, depth: number): string[] => {
    const indent = ' '.repeat(depth + 1);
    if (body.kind === 'items') {
      return body.entries.map((e) =>
        e.kind === 'item'
          ? itemXml(e.position, indent)
          : e.kind === 'hint'
            ? remarkXml(shortTextOf(e.position), longTextOf(e.position), indent)
            : textXml(e.text, indent),
      );
    }
    return body.entries.flatMap((e) => (e.kind === 'remark' ? [textXml(e.text, indent)] : categoryXml(e.title, e.body, e.depth)));
  };
  const categoryXml = (title: Title, body: BoqBody, depth: number): string[] => {
    const indent = ' '.repeat(depth + 1);
    const open = (cid: string) =>
      `${indent}<BoQCtgy RNoPart="${escAttr(title.key.split('.').at(-1) ?? title.key)}" ID="${cid}"><LblTx>${lineParagraphs(title.name)}</LblTx><BoQBody>`;
    if (body.kind === 'items') {
      const inner = bodyXml(body, depth + 1);
      return [`${open(id('C'))}<Itemlist>`, ...inner, `${indent}</Itemlist></BoQBody></BoQCtgy>`];
    }
    const head = open(id('C'));
    return [head, ...bodyXml(body, depth + 1), `${indent}</BoQBody></BoQCtgy>`];
  };

  const name = shorten(options.projectName, 20, 'LV-Name (BoQInfo/Name)', warnings);
  const designation = shorten(options.projectName, 60, 'LV-Bezeichnung (BoQInfo/LblBoQ)', warnings);
  const program = esc(normal(options.programSystem ?? 'LV-Studio').slice(0, 60));
  const body = bodyXml(tree.body, 1);

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA${phase}/${options.version}">`,
    ` <GAEBInfo><Version>${options.version}</Version><VersDate>${VERS_DATE[options.version]}</VersDate><Date>${options.date ?? today()}</Date><ProgSystem>${program}</ProgSystem></GAEBInfo>`,
    ` <Award><DP>${phase}</DP><AwardInfo><Cur>EUR</Cur></AwardInfo><BoQ ID="BoQ1"><BoQInfo><Name>${esc(name)}</Name><LblBoQ>${esc(designation)}</LblBoQ><OutlCompl>AllTxt</OutlCompl>${bkdnXml}</BoQInfo><BoQBody>`,
    ...body,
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
