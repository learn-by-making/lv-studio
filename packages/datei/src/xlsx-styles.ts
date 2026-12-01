/**
 * Cell styles and conditional-format styles (`dxf`) for the XLSX writer.
 *
 * The first three cell styles are fixed and never change, so a workbook that
 * uses none of the extensions keeps the exact `styles.xml` it always had:
 * 0 = Standard, 1 = fett (Kopfzeile), 2 = `#,##0.00`.
 * Every further style is registered on first use and gets the next index.
 */

export type XlsxFormat =
  | 'standard'
  | 'zwei-dezimalen'
  | 'ganzzahl'
  | 'datum'
  | 'datum-kurz'
  | 'prozent'
  | { code: string };

/** A cell style. Colours are `RRGGBB` (with or without `#`). */
export interface XlsxStyle {
  fett?: boolean;
  kursiv?: boolean;
  schriftfarbe?: string;
  hintergrund?: string;
  format?: XlsxFormat;
  ausrichtung?: 'links' | 'mitte' | 'rechts';
  umbruch?: boolean;
  /** A thin grey border on all four sides. */
  rahmen?: boolean;
}

/** The style a conditional-format rule applies (an Excel `dxf`). */
export interface XlsxConditionalStyle {
  fett?: boolean;
  schriftfarbe?: string;
  hintergrund?: string;
  /** A medium border on the named sides, e.g. a „heute" line left and right. */
  rahmen?: { farbe: string; seiten: readonly ('links' | 'rechts' | 'oben' | 'unten')[] };
}

export class XlsxStyleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XlsxStilFehler';
  }
}

/** `#1F6FEB` / `1f6feb` → `FF1F6FEB`. Anything else is refused. */
export function argb(colour: string): string {
  const hex = colour.replace(/^#/, '');
  if (!/^[0-9A-Fa-f]{6}$/.test(hex)) {
    throw new XlsxStyleError(`Farbe „${colour}" ist kein RRGGBB-Wert.`);
  }
  return `FF${hex.toUpperCase()}`;
}

function attr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const BASE_FONTS = [
  '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>',
  '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>',
];
const BASE_FILLS = [
  '<fill><patternFill patternType="none"/></fill>',
  '<fill><patternFill patternType="gray125"/></fill>',
];
const BASE_BORDERS = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
const BASE_XFS = [
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
  '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
];

const BUILT_IN: Record<string, number> = {
  standard: 0,
  ganzzahl: 1,
  'zwei-dezimalen': 4,
  prozent: 9,
};
const OWN: Record<string, string> = {
  datum: 'DD.MM.YYYY',
  'datum-kurz': 'DD.MM.',
};

/** Is this format one that shows a date? (Used to decide how a cell is read back.) */
export function isDateFormat(format: XlsxFormat | undefined): boolean {
  if (format === 'datum' || format === 'datum-kurz') return true;
  if (format && typeof format === 'object') {
    const bare = format.code.replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, '');
    return /[dmy]/i.test(bare);
  }
  return false;
}

export class StyleTable {
  private readonly fonts = [...BASE_FONTS];
  private readonly fills = [...BASE_FILLS];
  private readonly borders = [...BASE_BORDERS];
  private readonly xfs = [...BASE_XFS];
  private readonly numFmts: { id: number; code: string }[] = [];
  private readonly dxfs: string[] = [];
  private readonly xfIndex = new Map<string, number>();
  private readonly dxfIndex = new Map<string, number>();

  private index(list: string[], xml: string): number {
    const found = list.indexOf(xml);
    if (found >= 0) return found;
    list.push(xml);
    return list.length - 1;
  }

  private numFmtId(format: XlsxFormat | undefined): number {
    if (format === undefined) return 0;
    if (typeof format === 'string' && format in BUILT_IN) return BUILT_IN[format]!;
    const code = typeof format === 'string' ? OWN[format] : format.code;
    if (!code) throw new XlsxStyleError(`Unbekanntes Zahlenformat „${String(format)}".`);
    const known = this.numFmts.find((f) => f.code === code);
    if (known) return known.id;
    const id = 164 + this.numFmts.length;
    this.numFmts.push({ id, code });
    return id;
  }

  /** The `s` index for a cell style. */
  xf(cellStyle: XlsxStyle): number {
    const key = JSON.stringify([
      cellStyle.fett ?? false,
      cellStyle.kursiv ?? false,
      cellStyle.schriftfarbe ?? '',
      cellStyle.hintergrund ?? '',
      cellStyle.format ?? '',
      cellStyle.ausrichtung ?? '',
      cellStyle.umbruch ?? false,
      cellStyle.rahmen ?? false,
    ]);
    const known = this.xfIndex.get(key);
    if (known !== undefined) return known;

    const font = `<font>${cellStyle.fett ? '<b/>' : ''}${cellStyle.kursiv ? '<i/>' : ''}<sz val="11"/>${
      cellStyle.schriftfarbe ? `<color rgb="${argb(cellStyle.schriftfarbe)}"/>` : ''
    }<name val="Calibri"/><family val="2"/></font>`;
    const fontId = this.index(this.fonts, font);
    const fillId = cellStyle.hintergrund
      ? this.index(
          this.fills,
          `<fill><patternFill patternType="solid"><fgColor rgb="${argb(cellStyle.hintergrund)}"/><bgColor indexed="64"/></patternFill></fill>`,
        )
      : 0;
    const borderId = cellStyle.rahmen
      ? this.index(
          this.borders,
          '<border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border>',
        )
      : 0;
    const numFmtId = this.numFmtId(cellStyle.format);
    const align =
      cellStyle.ausrichtung || cellStyle.umbruch
        ? `<alignment${
            cellStyle.ausrichtung
              ? ` horizontal="${{ links: 'left', mitte: 'center', rechts: 'right' }[cellStyle.ausrichtung]}"`
              : ''
          }${cellStyle.umbruch ? ' wrapText="1" vertical="top"' : ''}/>`
        : '';
    const xml = `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${
      numFmtId ? ' applyNumberFormat="1"' : ''
    }${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${
      borderId ? ' applyBorder="1"' : ''
    }${align ? ' applyAlignment="1">' : '/>'}${align ? `${align}</xf>` : ''}`;
    const id = this.index(this.xfs, xml);
    this.xfIndex.set(key, id);
    return id;
  }

  /** The `dxfId` for a conditional-format style. */
  dxf(cellStyle: XlsxConditionalStyle): number {
    const key = JSON.stringify(cellStyle);
    const known = this.dxfIndex.get(key);
    if (known !== undefined) return known;
    const font =
      cellStyle.fett || cellStyle.schriftfarbe
        ? `<font>${cellStyle.fett ? '<b/>' : ''}${
            cellStyle.schriftfarbe ? `<color rgb="${argb(cellStyle.schriftfarbe)}"/>` : ''
          }</font>`
        : '';
    const fill = cellStyle.hintergrund
      ? `<fill><patternFill patternType="solid"><bgColor rgb="${argb(cellStyle.hintergrund)}"/></patternFill></fill>`
      : '';
    let border = '';
    if (cellStyle.rahmen) {
      const colour = argb(cellStyle.rahmen.farbe);
      const side = (name: string, de: 'links' | 'rechts' | 'oben' | 'unten') =>
        cellStyle.rahmen!.seiten.includes(de)
          ? `<${name} style="medium"><color rgb="${colour}"/></${name}>`
          : '';
      border = `<border>${side('left', 'links')}${side('right', 'rechts')}${side('top', 'oben')}${side('bottom', 'unten')}</border>`;
    }
    this.dxfs.push(`<dxf>${font}${fill}${border}</dxf>`);
    const id = this.dxfs.length - 1;
    this.dxfIndex.set(key, id);
    return id;
  }

  /** Nothing beyond the three fixed styles was registered. */
  get unveraendert(): boolean {
    return this.xfs.length === BASE_XFS.length && this.dxfs.length === 0;
  }

  xml(ns: string): string {
    const numFmts =
      this.numFmts.length > 0
        ? `<numFmts count="${this.numFmts.length}">${this.numFmts
            .map((f) => `<numFmt numFmtId="${f.id}" formatCode="${attr(f.code)}"/>`)
            .join('')}</numFmts>`
        : '';
    return [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      `<styleSheet xmlns="${ns}">`,
      numFmts,
      `<fonts count="${this.fonts.length}">`,
      ...this.fonts,
      '</fonts>',
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>`,
      `<borders count="${this.borders.length}">${this.borders.join('')}</borders>`,
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
      `<cellXfs count="${this.xfs.length}">`,
      ...this.xfs,
      '</cellXfs>',
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
      this.dxfs.length > 0 ? `<dxfs count="${this.dxfs.length}">${this.dxfs.join('')}</dxfs>` : '',
      '</styleSheet>',
    ].join('');
  }
}
