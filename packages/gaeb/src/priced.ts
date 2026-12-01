import {
  hasQuantityAndPrice,
  longTextOf,
  type OzParts,
  type Position,
  parseOz,
  qty3,
  quantityMissing,
  quantityOf,
  round2,
  shortTextOf,
  type Title,
} from '@lv-studio/lv-model';
import type { ExportResult } from './export.js';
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
 * Removed positions are not written, as in `exportGaeb`.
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
  lotLabel?: string;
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
  positions: readonly Position[],
  titles: readonly Title[],
  options: PricedExportOptions,
): ExportResult {
  const phase = options.phase;
  const is84 = phase === '84';
  const live = positions.filter((p) => !p.flags.isRemoved);
  const warnings: string[] = [];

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

  const parts = live.map((p) => parseOz(p.oz));
  const lot = parts[0]?.lot ?? '1';
  const invalid = live.filter((_p, i) => {
    const t = parts[i];
    return !t || !RNO_PART.test(t.position) || !RNO_PART.test(t.title);
  });
  if (invalid.length > 0) {
    warnings.push(
      `OZ nicht in der Form Los.Titel.Position — die Datei ist so nicht schemagültig: ${invalid.map((p) => p.oz).join(', ')}.`,
    );
  }
  const partLength = (part: keyof OzParts) => Math.max(1, ...parts.map((t) => (t ? t[part].length : 0)));

  let running = 0;
  const id = (prefix: string) => `${prefix}${++running}`;
  const totals = (sum: number) => `<Totals><Total>${money(sum)}</Total></Totals>`;

  const itemXml = (p: Position): string => {
    const number = parseOz(p.oz)?.position ?? p.oz;
    const withQuantity = hasQuantityAndPrice(p) && !quantityMissing(p);
    const it = itemTotal(p);
    const price = p.unitPrice != null && hasQuantityAndPrice(p) ? `<UP>${money(p.unitPrice)}</UP>` : '';
    const text = (): string => {
      const short = `<OutlineText><OutlTxt><TextOutlTxt>${paragraphs(shortTextOf(p))}</TextOutlTxt></OutlTxt></OutlineText>`;
      const long = longTextOf(p);
      return long.trim() === ''
        ? short
        : `<CompleteText><DetailTxt><Text>${paragraphs(long)}</Text></DetailTxt>${short}</CompleteText>`;
    };
    return [
      `    <Item RNoPart="${escAttr(number)}" ID="${id('I')}">`,
      withQuantity ? `<Qty>${qty3(quantityOf(p))}</Qty>` : '',
      is84 ? '' : `<QU>${esc(normal(p.unit))}</QU>`,
      price,
      it === null ? '' : `<IT>${money(it)}</IT>`,
      is84 ? '' : `<Description>${text()}</Description>`,
      '</Item>',
    ].join('');
  };

  const usedTitles = titles.filter((t) => live.some((p) => p.title === t.key));
  let lotSum = 0;
  const titleXml = (title: Title): string => {
    const inTitle = live.filter((p) => p.title === title.key);
    const sum = round2(inTitle.reduce((s, p) => s + (itemTotal(p) ?? 0), 0));
    lotSum = round2(lotSum + sum);
    const label = is84 ? '' : `<LblTx>${paragraphs(title.name)}</LblTx>`;
    return [
      `   <BoQCtgy RNoPart="${escAttr(title.key)}" ID="${id('C')}">${label}<BoQBody><Itemlist>`,
      ...inTitle.map(itemXml),
      `   </Itemlist></BoQBody>${totals(sum)}</BoQCtgy>`,
    ].join('\n');
  };

  const name = shorten(options.projectName, 20, 'LV-Name (BoQInfo/Name)', warnings);
  const lotId = id('C');
  const body = usedTitles.map(titleXml);
  const lotLabel = is84 ? '' : `<LblTx>${paragraphs(options.lotLabel ?? 'Ausbau – Flächengewerke')}</LblTx>`;
  const program = esc(normal(options.programSystem ?? 'LV-Studio').slice(0, 60));
  const bkdns = `${bkdn('Lot', partLength('lot'))}${bkdn('BoQLevel', partLength('title'))}${bkdn('Item', partLength('position'))}`;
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
    `  <BoQCtgy RNoPart="${escAttr(lot)}" ID="${lotId}">${lotLabel}<BoQBody>`,
    ...body,
    `  </BoQBody>${totals(lotSum)}</BoQCtgy>`,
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
