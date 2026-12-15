import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { QU_MAX, RNO_PART, VERS_DATE } from './xml-parts.js';

/**
 * A structural check of the GAEB files this app writes — the part of the XSD 3.3 (and 3.2) that
 * covers the elements our writers use, readable without the schema files. It runs in every test
 * run; the real check against the official XSD needs the GAEB schema files, which are not in the
 * repository (`docs/was-geprueft-ist.md`, `scripts/gaeb-xsd-pruefen.py`).
 *
 * What it checks, per the XSD of each phase (81, 82, 83, 84, 86): namespace, `DP` and
 * `GAEBInfo` agree; the parties each phase requires (`CTR` in 84 and 86, `OWN` and `CnstSite` in
 * 86); `ID` present and unique; `RNoPart` form; `Name` ≤ 20, `LblBoQ` ≤ 60 (none in 84); `LblTx`
 * per category (none in 84) and `Totals` per category (84, 86); in an `Item` the order of the
 * elements we write and which phase allows which (no price in 81/83, no `QU` and no short text in
 * 84, `QU` required in 83), the decimal forms, `QU` ≤ 4, texts only as `<p>`; a `BoQBody` holds
 * `BoQCtgy` and `Remark` or one `Itemlist` alone, a `Remark` (GL.6) its `ID` and `Description` and no
 * `RNoPart`. It does **not** know
 * the rest of the schema: an element it does not know is reported, so a writer that grows has to
 * grow this check (or be checked against the XSD).
 *
 * `ruleNotes` lists rules of the Fachdokumentation the XSD does not express (FD33 S. 78): an item
 * without `Qty` needs `QtyTBD` or `LumpSumItem`, outside X84.
 */
export interface GaebStructureCheck {
  phase: string | null;
  version: string | null;
  errors: string[];
  ruleNotes: string[];
}

interface Node {
  name: string;
  attrs: Record<string, string>;
  children: Node[];
  text: string;
}

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
});

function toNodes(raw: unknown[]): Node[] {
  const out: Node[] = [];
  for (const entry of raw) {
    const record = entry as Record<string, unknown>;
    const name = Object.keys(record).find((k) => k !== ':@');
    if (!name || name === '#text' || name.startsWith('?')) continue;
    const kids = (record[name] as unknown[]) ?? [];
    const text = kids
      .map((k) => (k as Record<string, unknown>)['#text'])
      .filter((t) => t !== undefined)
      .join('');
    out.push({
      name: name.replace(/^[\w-]+:/, ''),
      attrs: (record[':@'] as Record<string, string>) ?? {},
      children: toNodes(kids),
      text: String(text),
    });
  }
  return out;
}

const child = (n: Node, name: string) => n.children.find((c) => c.name === name);
const children = (n: Node, name: string) => n.children.filter((c) => c.name === name);

/** `tgDecimal_p_s`: at most p digits, s of them after the point. */
function decimal(value: string, p: number, s: number): boolean {
  const m = /^-?(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!m) return false;
  const int = (m[1] ?? '').replace(/^0+(?=\d)/, '');
  const frac = m[2] ?? '';
  return frac.length <= s && int.length <= p - s;
}

/** The elements an `Item` may carry in our files, in schema order (a subset of `tgItem`). */
const ITEM_ORDER = ['NotOffered', 'Provis', 'LumpSumItem', 'HourIt', 'QtyTBD', 'Qty', 'QU', 'UP', 'IT', 'Description'];

export function checkGaebStructure(xml: string): GaebStructureCheck {
  const errors: string[] = [];
  const ruleNotes: string[] = [];
  const valid = XMLValidator.validate(xml);
  if (valid !== true) {
    return { phase: null, version: null, errors: [`kein wohlgeformtes XML: ${valid.err.msg} (Zeile ${valid.err.line})`], ruleNotes };
  }
  const root = toNodes(parser.parse(xml) as unknown[]).find((n) => n.name === 'GAEB');
  if (!root) return { phase: null, version: null, errors: ['Wurzelelement <GAEB> fehlt'], ruleNotes };
  const ns = /^http:\/\/www\.gaeb\.de\/GAEB_DA_XML\/DA(8\d)\/(3\.[23])$/.exec(root.attrs.xmlns ?? '');
  if (!ns) return { phase: null, version: null, errors: [`Namensraum nicht erkannt: ${root.attrs.xmlns ?? '—'}`], ruleNotes };
  const phase = ns[1] as string;
  const version = ns[2] as '3.2' | '3.3';
  const err = (text: string) => errors.push(text);

  // GAEBInfo: Version, VersDate, Date first.
  const info = child(root, 'GAEBInfo');
  const infoNames = info?.children.map((c) => c.name) ?? [];
  if (infoNames.slice(0, 3).join() !== 'Version,VersDate,Date') err('GAEBInfo: Version, VersDate, Date müssen zuerst stehen');
  if (info && child(info, 'Version')?.text !== version) err('GAEBInfo/Version passt nicht zum Namensraum');
  if (info && child(info, 'VersDate')?.text !== VERS_DATE[version]) err(`GAEBInfo/VersDate muss ${VERS_DATE[version]} sein`);
  if (info && !/^\d{4}-\d{2}-\d{2}$/.test(child(info, 'Date')?.text ?? '')) err('GAEBInfo/Date ist kein Datum JJJJ-MM-TT');
  const top = root.children.map((c) => c.name);
  const expectedTop = top.includes('PrjInfo') ? ['GAEBInfo', 'PrjInfo', 'Award'] : ['GAEBInfo', 'Award'];
  if (top.join() !== expectedTop.join()) err(`GAEB: Kinder ${top.join(', ')} statt ${expectedTop.join(', ')}`);
  const prj = child(root, 'PrjInfo');
  if (prj && !child(prj, 'NamePrj')) err('PrjInfo ohne NamePrj');

  const award = child(root, 'Award');
  if (!award) return { phase, version, errors: [...errors, 'Award fehlt'], ruleNotes };
  if (child(award, 'DP')?.text !== phase) err('Award/DP passt nicht zum Namensraum');
  const awardOrder: Record<string, string[]> = {
    '84': ['DP', 'AwardInfo', 'CTR', 'BoQ'],
    '86': ['DP', 'AwardInfo', 'OWN', 'CTR', 'CnstSite', 'BoQ'],
  };
  const required = awardOrder[phase] ?? ['DP', 'AwardInfo', 'BoQ'];
  const awardNames = award.children.map((c) => c.name);
  for (const name of required) {
    if (name !== 'AwardInfo' && !awardNames.includes(name)) err(`Award/${name} fehlt (Pflicht in X${phase})`);
  }
  for (const name of awardNames) if (!required.includes(name)) err(`Award/${name} in X${phase} nicht geprüft`);
  if (awardNames.join() !== required.filter((n) => awardNames.includes(n)).join()) err(`Award: Reihenfolge ${awardNames.join(', ')}`);
  const awardInfo = child(award, 'AwardInfo');
  if (awardInfo && !child(awardInfo, 'Cur')) err('AwardInfo/Cur fehlt');
  for (const tag of ['OWN', 'CTR']) {
    const party = child(award, tag);
    if (!party) continue;
    checkAddress(party, tag, err);
    if (!['EEA', 'Other'].includes(child(party, 'CntryType')?.text ?? '')) err(`${tag}/CntryType fehlt oder ist nicht EEA/Other`);
  }
  const site = child(award, 'CnstSite');
  if (site) checkAddress(site, 'CnstSite', err);

  const boq = child(award, 'BoQ');
  if (!boq) return { phase, version, errors, ruleNotes };
  const boqInfo = child(boq, 'BoQInfo');
  const name = boqInfo ? child(boqInfo, 'Name')?.text ?? '' : '';
  if (name === '' || name.length > 20) err('BoQInfo/Name fehlt oder hat mehr als 20 Zeichen');
  const lbl = boqInfo ? child(boqInfo, 'LblBoQ') : undefined;
  if (phase === '84' && lbl) err('BoQInfo/LblBoQ gibt es in X84 nicht');
  if (phase !== '84' && (!lbl || lbl.text.length > 60)) err('BoQInfo/LblBoQ fehlt oder hat mehr als 60 Zeichen');
  if (phase !== '84' && boqInfo && !child(boqInfo, 'OutlCompl')) err('BoQInfo/OutlCompl fehlt');
  if (!boqInfo || children(boqInfo, 'BoQBkdn').length === 0) err('BoQInfo/BoQBkdn fehlt');

  const ids = new Set<string>();
  const seeId = (n: Node, where: string) => {
    const id = n.attrs.ID;
    if (!id) err(`${where}: Attribut ID fehlt`);
    else if (ids.has(id)) err(`${where}: ID ${id} doppelt`);
    else ids.add(id);
  };
  seeId(boq, 'BoQ');

  const walk = (body: Node | undefined, path: string) => {
    if (!body) return;
    // `tgBoQBody`: Remark, PerfDescr and BoQCtgy in any order, or one Itemlist alone.
    const names = body.children.map((c) => c.name);
    if (names.includes('Itemlist') && names.length > 1) err(`BoQBody ${path || 'LV'}: Itemlist steht nicht allein`);
    for (const c of body.children) {
      if (c.name === 'Remark') checkRemark(c, `Remark in ${path || 'LV'}`, phase, err, seeId);
      else if (c.name !== 'BoQCtgy' && c.name !== 'Itemlist') err(`BoQBody ${path || 'LV'}: <${c.name}> nicht geprüft`);
    }
    for (const ctgy of children(body, 'BoQCtgy')) {
      const rno = ctgy.attrs.RNoPart ?? '';
      const here = `${path}${rno}.`;
      seeId(ctgy, `BoQCtgy ${here}`);
      if (!RNO_PART.test(rno)) err(`BoQCtgy ${here}: RNoPart „${rno}“ nicht 1–14 Zeichen [0-9A-Za-z_]`);
      const lblTx = child(ctgy, 'LblTx');
      if (phase === '84' && lblTx) err(`BoQCtgy ${here}: LblTx gibt es in X84 nicht`);
      if (phase !== '84' && !lblTx) err(`BoQCtgy ${here}: LblTx fehlt`);
      if (lblTx) checkText(lblTx, `BoQCtgy ${here} LblTx`, err);
      const totals = child(ctgy, 'Totals');
      if ((phase === '84' || phase === '86') && !totals) err(`BoQCtgy ${here}: Totals fehlt (Pflicht in X${phase})`);
      if (totals && !decimal(child(totals, 'Total')?.text ?? '', 13, 2)) err(`BoQCtgy ${here}: Totals/Total keine Dezimalzahl (13,2)`);
      const inner = child(ctgy, 'BoQBody');
      walk(inner, here);
      for (const list of inner ? children(inner, 'Itemlist') : []) {
        for (const item of list.children) {
          if (item.name === 'Remark') {
            checkRemark(item, `Remark in ${here}`, phase, err, seeId);
            continue;
          }
          if (item.name !== 'Item') {
            err(`Itemlist ${here}: <${item.name}> nicht geprüft`);
            continue;
          }
          checkItem(item, `${here}${item.attrs.RNoPart ?? '?'}`, phase, err, ruleNotes, seeId);
        }
      }
    }
  };
  walk(child(boq, 'BoQBody'), '');
  return { phase, version, errors, ruleNotes };
}

function checkAddress(party: Node, tag: string, err: (t: string) => void): void {
  const address = child(party, 'Address');
  if (!address) {
    err(`${tag}/Address fehlt`);
    return;
  }
  const limits: [string, number][] = [
    ['Name1', 40],
    ['Street', 40],
    ['PCode', 20],
    ['City', 40],
  ];
  const names = address.children.map((c) => c.name);
  if (names.join() !== limits.map(([n]) => n).join()) err(`${tag}/Address: ${names.join(', ')} statt Name1, Street, PCode, City`);
  for (const [n, max] of limits) {
    const v = child(address, n)?.text ?? '';
    if (v.trim() === '' || v.length > max) err(`${tag}/Address/${n} fehlt oder hat mehr als ${max} Zeichen`);
  }
}

/**
 * `tgMLText`, `tgFTextTC`: paragraphs `<p>` (in `tgFTextTC`, the long text, also lists `<ul>` / `<ol>`), no bare
 * text. A `<p>` holds `<span>` and `<br>`; a `<span>` is text with at most `class` and `style` (NE12: bold as
 * `style="font-weight:bold"`); an `<li>` holds `<p>`, `<span>`, `<br>` and a nested list (XSD 3.3 `tgp`,
 * `tgspan`, `tgul`, `tgol`, `tgli`).
 */
function checkText(node: Node, where: string, err: (t: string) => void, lists = false): void {
  if (node.text.trim() !== '') err(`${where}: Text ohne <p>`);
  const paragraph = (p: Node, at: string) => {
    if (p.text.trim() !== '') err(`${at}: Text ohne <span>`);
    for (const c of p.children) {
      if (c.name === 'br') continue;
      if (c.name !== 'span') err(`${at}: <${c.name}> in <p>`);
      else {
        if (c.children.length > 0) err(`${at}: <span> mit Elementen`);
        for (const k of Object.keys(c.attrs)) if (k !== 'style' && k !== 'class') err(`${at}: <span ${k}>`);
      }
    }
  };
  const list = (l: Node, at: string) => {
    for (const li of l.children) {
      if (li.name !== 'li') {
        err(`${at}: <${li.name}> statt <li>`);
        continue;
      }
      if (li.text.trim() !== '') err(`${at}: Text ohne <p> im <li>`);
      for (const c of li.children) {
        if (c.name === 'p') paragraph(c, `${at} li`);
        else if (c.name === 'ul' || c.name === 'ol') list(c, `${at} li`);
        else if (c.name !== 'span' && c.name !== 'br') err(`${at}: <${c.name}> im <li>`);
      }
    }
  };
  for (const c of node.children) {
    if (c.name === 'p') paragraph(c, where);
    else if (lists && (c.name === 'ul' || c.name === 'ol')) list(c, `${where} ${c.name}`);
    else err(`${where}: <${c.name}> statt <p>`);
  }
}

/** `tgRemark` (Hinweistext): `ID`, a `Description` (optional only in X84), no `RNoPart`. */
function checkRemark(
  remark: Node,
  where: string,
  phase: string,
  err: (t: string) => void,
  seeId: (n: Node, where: string) => void,
): void {
  seeId(remark, where);
  if (remark.attrs.RNoPart !== undefined) err(`${where}: RNoPart gibt es bei Remark nicht`);
  for (const c of remark.children) if (c.name !== 'Description') err(`${where}: <${c.name}> nicht geprüft`);
  const description = child(remark, 'Description');
  if (!description) {
    if (phase !== '84') err(`${where}: Description fehlt`);
    return;
  }
  checkDescription(description, where, err);
}

/** `tgDescription`: `CompleteText` or `OutlineText`, each text as `<p>`. */
function checkDescription(description: Node, where: string, err: (t: string) => void): void {
  const complete = child(description, 'CompleteText');
  const outline = child(description, 'OutlineText') ?? (complete ? child(complete, 'OutlineText') : undefined);
  if (!complete && !outline) err(`${where}: Description ohne CompleteText und OutlineText`);
  const detail = complete ? child(complete, 'DetailTxt') : undefined;
  const detailText = detail ? child(detail, 'Text') : undefined;
  if (detailText) checkText(detailText, `${where} DetailTxt/Text`, err, true);
  const outlTxt = outline ? child(outline, 'OutlTxt') : undefined;
  const textOutl = outlTxt ? child(outlTxt, 'TextOutlTxt') : undefined;
  if (outline && !textOutl) err(`${where}: OutlineText ohne OutlTxt/TextOutlTxt`);
  if (textOutl) checkText(textOutl, `${where} TextOutlTxt`, err);
}

function checkItem(
  item: Node,
  where: string,
  phase: string,
  err: (t: string) => void,
  ruleNotes: string[],
  seeId: (n: Node, where: string) => void,
): void {
  seeId(item, `Item ${where}`);
  if (!RNO_PART.test(item.attrs.RNoPart ?? '')) err(`Item ${where}: RNoPart nicht 1–14 Zeichen [0-9A-Za-z_]`);
  const names = item.children.map((c) => c.name);
  let last = -1;
  for (const name of names) {
    const at = ITEM_ORDER.indexOf(name);
    if (at < 0) err(`Item ${where}: <${name}> nicht geprüft`);
    else if (at <= last) err(`Item ${where}: <${name}> an falscher Stelle`);
    else last = at;
  }
  const has = (n: string) => names.includes(n);
  if ((phase === '81' || phase === '83') && (has('UP') || has('IT'))) err(`Item ${where}: Preis in X${phase}`);
  if (phase === '84' && has('QU')) err(`Item ${where}: QU gibt es in X84 nicht`);
  if (phase === '83' && !has('QU')) err(`Item ${where}: QU fehlt (Pflicht in X83)`);
  if (phase !== '84' && !has('Description')) err(`Item ${where}: Description fehlt`);
  if (phase === '84' && !has('UP') && !has('NotOffered')) ruleNotes.push(`Item ${where}: in X84 ohne UP und ohne NotOffered`);
  if (has('Qty') && !decimal(child(item, 'Qty')?.text ?? '', 11, 3)) err(`Item ${where}: Qty keine Dezimalzahl (11,3)`);
  if (has('UP') && !decimal(child(item, 'UP')?.text ?? '', 13, 3)) err(`Item ${where}: UP keine Dezimalzahl (13,3)`);
  if (has('IT') && !decimal(child(item, 'IT')?.text ?? '', 13, 2)) err(`Item ${where}: IT keine Dezimalzahl (13,2)`);
  const qu = child(item, 'QU');
  if (qu && (qu.text.length > QU_MAX || /[\t\r\n]/.test(qu.text))) err(`Item ${where}: QU „${qu.text}“ länger als ${QU_MAX} Zeichen`);
  if (phase !== '84' && !has('Qty') && !has('QtyTBD') && !has('LumpSumItem')) {
    ruleNotes.push(`Item ${where}: ohne Qty, ohne QtyTBD und LumpSumItem (FD33 S. 78, Regeln zu Item 2 und 7)`);
  }
  const description = child(item, 'Description');
  if (!description) return;
  const complete = child(description, 'CompleteText');
  const outline = child(description, 'OutlineText') ?? (complete ? child(complete, 'OutlineText') : undefined);
  if (phase === '84' && outline) err(`Item ${where}: Kurztext (OutlineText) gibt es in X84 nicht`);
  checkDescription(description, `Item ${where}`, err);
}
