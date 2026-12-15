import {
  hasQuantityAndPrice,
  longTextOf,
  type OutlineText,
  type Position,
  qty3,
  quantityMissing,
  quantityOf,
  round2,
  shortTextOf,
  type Title,
  titleKeyDepth,
  missingTextRefs,
  TEXT_REF_MISSING,
  withResolvedTextRefs,
} from '@lv-studio/lv-model';
import { type BoqBody, boqTree, isHint, shortAndLongOf } from './boq-tree.js';
import type { ExportResult } from './export.js';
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
 * GAEB DA XML with prices for the award phases: X84 (Angebotsabgabe, what a bidder sends back) and
 * X86 (Auftragserteilung, the contract LV after the award). Written against the XSD 3.3 (2021-05,
 * `GAEB_DA_XML_84_3.3_2021-05.xsd` and `…_86_…`) and checked with it like X81–X83
 * (`docs/was-geprueft-ist.md`).
 *
 * What the two schemas ask for beyond X83, and what is written:
 *  - X84: `Award/CTR` (the bidder, with a structured address and `CntryType`) is required, every
 *    `BoQCtgy` carries `Totals`. An X84 `Item` has **no** `QU` and only a long text — the
 *    bidder returns prices, not the LV (FD33 S. 78: `Qty`, `QU` and `Description` may be left out
 *    only in X84). So it is written with `Qty`, `UP` and `IT`, no texts; the name goes into
 *    `PrjInfo/NamePrj`, since X84's `BoQInfo` has no `LblBoQ`.
 *  - X86: `OWN` (client), `CTR` (contractor) and `CnstSite` (the site's address) are required; the
 *    items are those of X83 plus `UP` and `IT`, every `BoQCtgy` carries `Totals`.
 *
 * A position without a unit price goes out without `UP` and `IT` and is reported, never as 0.
 * Removed positions are not written, as in `exportGaeb`. The outline is X83's (GL.6, `boq-tree.ts`):
 * one `BoQLevel` per level, nested `BoQCtgy`, each with the `Totals` of what stands below it.
 */

/** A structured address (`tgAddress`): the four fields the schema requires. */
export interface GaebAddress {
  /** `Name1`, at most 40 characters. */
  name: string;
  street: string;
  postCode: string;
  city: string;
}

/** A party of the award (`OWN`, `CTR`): its address and whether it sits in the EEA (`CntryType`). */
export interface GaebParty {
  address: GaebAddress;
  countryType: 'EEA' | 'Other';
}

interface PricedCommon {
  projectName: string;
  version: GaebVersion;
  /** Texts beside Gliederungspunkte, written in X86 as `Remark` like X83 (GL.6); X84 carries none. */
  outlineTexts?: readonly OutlineText[];
  programSystem?: string;
  /** `GAEBInfo/Date`, `YYYY-MM-DD`. Default: today. */
  date?: string;
  /** `AwardInfo/BidDate`, `YYYY-MM-DD`. */
  bidDate?: string;
}

export type PricedExportOptions = PricedCommon &
  (
    | { phase: '84'; bidder: GaebParty }
    | {
        phase: '86';
        owner: GaebParty;
        contractor: GaebParty;
        /** `CnstSite`: the site's address and, optionally, its name (≤ 60). */
        site: { address: GaebAddress; name?: string };
      }
  );

function addressXml(a: GaebAddress, warnings: string[], who: string): string {
  const field = (v: string, max: number, label: string, tag: string) =>
    `<${tag}>${esc(shorten(v, max, `${who} ${label}`, warnings))}</${tag}>`;
  return [
    '<Address>',
    field(a.name, 40, 'Name', 'Name1'),
    field(a.street, 40, 'Straße', 'Street'),
    field(a.postCode, 20, 'PLZ', 'PCode'),
    field(a.city, 40, 'Ort', 'City'),
    '</Address>',
  ].join('');
}

function partyXml(tag: 'OWN' | 'CTR', p: GaebParty, warnings: string[], who: string): string {
  return `<${tag}>${addressXml(p.address, warnings, who)}<CntryType>${p.countryType}</CntryType></${tag}>`;
}

const money = (v: number) => v.toFixed(2);

/** The item total as the file states it: quantity × unit price, rounded to cents. */
function itemTotal(p: Position): number | null {
  if (p.unitPrice == null || !hasQuantityAndPrice(p) || quantityMissing(p)) return null;
  return round2(quantityOf(p) * p.unitPrice);
}

export function exportGaebPriced(
  stored: readonly Position[],
  titles: readonly Title[],
  options: PricedExportOptions,
): ExportResult {
  // A reference in a text is written as the words it resolves to, the target's OZ now: the XSD has no
  // element for a reference inside a text (NE11.2, docs/open-questions-gaeb.md).
  const positions = withResolvedTextRefs(stored);
  const phase = options.phase;
  const is84 = phase === '84';
  const live = positions.filter((p) => !p.flags.isRemoved);
  const warnings: string[] = [];
  const gone = missingTextRefs(stored);
  if (gone.length > 0) {
    warnings.push(
      `${gone.length} Verweis(e) auf eine Bezugsposition, die nicht mehr im LV steht; im Text steht „${TEXT_REF_MISSING}“: ${gone.map((g) => g.position.oz).join(', ')}.`,
    );
  }

  const withoutPrice = live.filter((p) => hasQuantityAndPrice(p) && p.unitPrice == null);
  if (withoutPrice.length > 0) {
    warnings.push(
      `${withoutPrice.length} Position(en) ohne Einheitspreis werden ohne <UP> und <IT> geschrieben: ${withoutPrice.map((p) => p.oz).join(', ')}.`,
    );
  }
  const withoutQuantity = live.filter((p) => quantityMissing(p));
  if (withoutQuantity.length > 0) {
    warnings.push(
      `${withoutQuantity.length} Position(en) ohne Menge werden ohne <Qty> und <IT> geschrieben: ${withoutQuantity.map((p) => p.oz).join(', ')}.`,
    );
  }
  if (!is84) {
    const long = live.filter((p) => p.unit.length > QU_MAX);
    if (long.length > 0) {
      warnings.push(
        `Einheit länger als ${QU_MAX} Zeichen (GAEB erlaubt ${QU_MAX}) — die Datei ist so nicht schemagültig: ${long.map((p) => `${p.oz} „${p.unit}“`).join(', ')}.`,
      );
    }
  }

  // The outline as X83 writes it (GL.6): nested `BoQCtgy`, one `BoQLevel` per level, no `Lot`. X84
  // carries no texts (its items have none); X86 writes the texts as `Remark` like X83.
  const tree = boqTree(live, titles, is84 ? undefined : options.outlineTexts);
  const items = live.filter((p) => !isHint(p));
  const parts = items.map((p) => p.oz.trim().split('.'));
  const invalid = items.filter((p, i) => {
    const t = parts[i] as string[];
    return t.length !== titleKeyDepth(p.title) + 1 || t.some((x) => !RNO_PART.test(x));
  });
  if (invalid.length > 0) {
    warnings.push(
      `OZ passt nicht zu ihrem Gliederungspunkt — die Datei ist so nicht schemagültig: ${invalid.map((p) => p.oz).join(', ')}.`,
    );
  }
  const levels = Math.max(1, tree.depth, ...live.map((p) => titleKeyDepth(p.title)));
  const lengthOf = (depth: number) =>
    Math.max(
      1,
      ...parts.filter((t) => t.length > depth).map((t) => (t[depth - 1] as string).length),
      ...titles.map((t) => t.key.split('.')).filter((k) => k.length === depth).map((k) => (k.at(-1) as string).length),
    );

  let running = 0;
  const id = (prefix: string) => `${prefix}${++running}`;
  const totals = (sum: number) => `<Totals><Total>${money(sum)}</Total></Totals>`;

  const itemXml = (p: Position, indent: string): string => {
    const number = p.oz.trim().split('.').at(-1) ?? p.oz;
    const withQuantity = hasQuantityAndPrice(p) && !quantityMissing(p);
    const it = itemTotal(p);
    const price = p.unitPrice != null && hasQuantityAndPrice(p) ? `<UP>${money(p.unitPrice)}</UP>` : '';
    return [
      `${indent}<Item RNoPart="${escAttr(number)}" ID="${id('I')}">`,
      withQuantity ? `<Qty>${qty3(quantityOf(p))}</Qty>` : '',
      is84 ? '' : `<QU>${esc(normal(p.unit))}</QU>`,
      price,
      it === null ? '' : `<IT>${money(it)}</IT>`,
      is84 ? '' : `<Description>${descriptionXml(shortTextOf(p), longTextOf(p))}</Description>`,
      '</Item>',
    ].join('');
  };
  const remarkXml = (short: string, long: string, indent: string): string =>
    `${indent}<Remark ID="${id('R')}"><Description>${descriptionXml(short, long)}</Description></Remark>`;
  const sumOf = (body: BoqBody): number =>
    round2(
      body.kind === 'items'
        ? body.entries.reduce((s, e) => s + (e.kind === 'item' ? (itemTotal(e.position) ?? 0) : 0), 0)
        : body.entries.reduce((s, e) => s + (e.kind === 'category' ? sumOf(e.body) : 0), 0),
    );

  const bodyXml = (body: BoqBody, depth: number): string[] => {
    const indent = ' '.repeat(depth + 1);
    if (body.kind === 'items') {
      return body.entries.flatMap((e) => {
        if (e.kind === 'item') return [itemXml(e.position, indent)];
        // X84 returns prices, not texts: a Hinweistext has no place there.
        if (is84) return [];
        if (e.kind === 'hint') return [remarkXml(shortTextOf(e.position), longTextOf(e.position), indent)];
        const t = shortAndLongOf(e.text.text);
        return [remarkXml(t.shortText, t.longText, indent)];
      });
    }
    return body.entries.flatMap((e) => {
      if (e.kind === 'category') return categoryXml(e.title, e.body, e.depth);
      const t = shortAndLongOf(e.text.text);
      return [remarkXml(t.shortText, t.longText, indent)];
    });
  };
  const categoryXml = (title: Title, body: BoqBody, depth: number): string[] => {
    const indent = ' '.repeat(depth + 1);
    const label = is84 ? '' : `<LblTx>${lineParagraphs(title.name)}</LblTx>`;
    // Since gbn/23 a key is the whole path (`1.01`): the category writes its own part.
    const head = `${indent}<BoQCtgy RNoPart="${escAttr(title.key.split('.').at(-1) ?? title.key)}" ID="${id('C')}">${label}<BoQBody>`;
    const sum = totals(sumOf(body));
    if (body.kind === 'items') return [`${head}<Itemlist>`, ...bodyXml(body, depth + 1), `${indent}</Itemlist></BoQBody>${sum}</BoQCtgy>`];
    return [head, ...bodyXml(body, depth + 1), `${indent}</BoQBody>${sum}</BoQCtgy>`];
  };

  const name = shorten(options.projectName, 20, 'LV-Name (BoQInfo/Name)', warnings);
  const body = bodyXml(tree.body, 1);
  const program = esc(normal(options.programSystem ?? 'LV-Studio').slice(0, 60));
  const bkdns = [
    ...Array.from({ length: levels }, (_x, i) => bkdn('BoQLevel', lengthOf(i + 1))),
    bkdn('Item', Math.max(1, ...parts.map((t) => (t.at(-1) as string).length))),
  ].join('');
  const bidDate = options.bidDate ? `<BidDate>${options.bidDate}</BidDate>` : '';

  let head: string;
  if (options.phase === '84') {
    const prj = shorten(options.projectName, 60, 'Projektname (PrjInfo/NamePrj)', warnings);
    head = [
      ` <PrjInfo><NamePrj>${esc(prj)}</NamePrj></PrjInfo>`,
      ` <Award><DP>84</DP><AwardInfo><Cur>EUR</Cur>${bidDate}</AwardInfo>${partyXml('CTR', options.bidder, warnings, 'Bieter')}`,
      `<BoQ ID="BoQ1"><BoQInfo><Name>${esc(name)}</Name>${bkdns}</BoQInfo><BoQBody>`,
    ].join('\n');
  } else {
    const designation = shorten(options.projectName, 60, 'LV-Bezeichnung (BoQInfo/LblBoQ)', warnings);
    const siteName = options.site.name
      ? `<CnstSiteName>${esc(shorten(options.site.name, 60, 'Baustelle (CnstSiteName)', warnings))}</CnstSiteName>`
      : '';
    head = [
      ` <Award><DP>86</DP><AwardInfo><Cur>EUR</Cur>${bidDate}</AwardInfo>`,
      partyXml('OWN', options.owner, warnings, 'Auftraggeber'),
      partyXml('CTR', options.contractor, warnings, 'Auftragnehmer'),
      `<CnstSite>${addressXml(options.site.address, warnings, 'Baustelle')}${siteName}</CnstSite>`,
      `<BoQ ID="BoQ1"><BoQInfo><Name>${esc(name)}</Name><LblBoQ>${esc(designation)}</LblBoQ><OutlCompl>AllTxt</OutlCompl>${bkdns}</BoQInfo><BoQBody>`,
    ].join('\n');
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA${phase}/${options.version}">`,
    ` <GAEBInfo><Version>${options.version}</Version><VersDate>${VERS_DATE[options.version]}</VersDate><Date>${options.date ?? today()}</Date><ProgSystem>${program}</ProgSystem></GAEBInfo>`,
    head,
    ...body,
    ' </BoQBody></BoQ></Award>',
    '</GAEB>',
    '',
  ].join('\n');

  return { xml, positionCount: live.length, warnings };
}

/** Suggested file name, e.g. `Buerohaus_Lindenhof_Angebot.X84`, `…_Auftrag.X86`. */
export function gaebPricedFileName(projectName: string, phase: '84' | '86'): string {
  const base = projectName.trim().replace(/[^\wäöüÄÖÜß-]+/g, '_') || 'LV';
  return `${base}_${phase === '84' ? 'Angebot' : 'Auftrag'}.X${phase}`;
}
