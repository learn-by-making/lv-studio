/**
 * Write `beispiele/lindenhof/16_Referenz-LV_Bodenbelag_Lindenhof.xlsx`: the reference LV 09 as an
 * office keeps an LV in Excel — one sheet, a short head, one table with OZ, Kurztext, Langtext,
 * Menge, Einheit, EP and GP, the Titel as bold rows with their sum below, the GP and the sums as
 * formulas (with their values cached), thin grey lines, one font, the head row frozen.
 *
 * Same content as `09_Referenz-LV_Bodenbelag_Lindenhof.X82`: read with the app's own GAEB reader,
 * written with the app's own XLSX writer (`packages/datei`, with styles), so the two files cannot
 * drift apart. It is also the look the frame's LV table follows.
 * All data is fictional; prices are not offers.
 *
 * Run with `npx vite-node beispiele/_referenz_lv_xlsx_erzeugen.ts`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type XlsxStyle, type XlsxValue, writeXlsx } from '@lv-studio/datei';
import { importGaeb } from '@lv-studio/gaeb';

const here = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const folder = join(here, 'lindenhof');
const SOURCE = '09_Referenz-LV_Bodenbelag_Lindenhof.X82';
const TARGET = '16_Referenz-LV_Bodenbelag_Lindenhof.xlsx';

const xml = readFileSync(join(folder, SOURCE), 'utf8');
const lv = importGaeb(xml, SOURCE);
if (lv.positions.length !== 8) throw new Error(`09 hat ${lv.positions.length} Positionen, erwartet 8.`);
if (lv.missingQuantity.length > 0) throw new Error('09 hat Positionen ohne Menge; die Tabelle schreibt keine 0.');

/**
 * The lot above the Titel („1 Bodenbelagsarbeiten“): since gbn/23 the reader keeps it as the level-1
 * Gliederungspunkt; the Titel are the Gliederungspunkte below it (key `1.01`).
 */
const lot = lv.titles.find((t) => !t.key.includes('.'));
const lotNo = lot?.key ?? '1';
const lotName = lot?.name ?? 'Bodenbelagsarbeiten';

const GREY = 'D9D9D9';
const head: XlsxStyle = { fett: true, hintergrund: GREY, rahmen: true };
const headRight: XlsxStyle = { ...head, ausrichtung: 'rechts' };
const line: XlsxStyle = { rahmen: true };
const wrap: XlsxStyle = { rahmen: true, umbruch: true };
const qty: XlsxStyle = { rahmen: true, format: { code: '#,##0.000' } };
const money: XlsxStyle = { rahmen: true, format: { code: '#,##0.00' } };
const bold: XlsxStyle = { fett: true, rahmen: true };
const boldMoney: XlsxStyle = { fett: true, rahmen: true, format: { code: '#,##0.00' } };

const cents = (n: number) => Math.round(n * 100) / 100;
const cellOf = (wert: string | number | null, stil: XlsxStyle): XlsxValue => ({ wert, stil });
const empty = (stil: XlsxStyle = line): XlsxValue => ({ wert: null, stil });

const HEAD_ROW = 4; // 1-based
const rows: XlsxValue[][] = [
  [{ wert: lv.projectName, stil: { fett: true } }],
  ['Leistungsverzeichnis Bodenbelagsarbeiten (DIN 18365) · Preisstand 2026 · Beträge netto in Euro · fiktive Beispieldaten'],
  [],
  [
    cellOf('OZ', head),
    cellOf('Kurztext', head),
    cellOf('Langtext', head),
    cellOf('Menge', headRight),
    cellOf('Einheit', head),
    cellOf('EP', headRight),
    cellOf('GP', headRight),
  ],
  [cellOf(lotNo, bold), cellOf(lotName, bold), empty(), empty(), empty(), empty(), empty()],
];
const groups: { von: number; bis: number }[] = [];
const titleSums: { row: number; value: number }[] = [];

for (const t of lv.titles.filter((x) => x.key.startsWith(`${lotNo}.`))) {
  const positions = lv.positions.filter((p) => p.title === t.key);
  const oz = t.key;
  rows.push([cellOf(oz, bold), cellOf(t.name, bold), empty(), empty(), empty(), empty(), empty()]);
  const first = rows.length + 1;
  let sum = 0;
  for (const p of positions) {
    const r = rows.length + 1;
    const gp = cents(p.source.quantity * (p.unitPrice ?? 0));
    if (p.unitPrice === null) throw new Error(`${p.oz} hat keinen EP.`);
    sum = cents(sum + gp);
    rows.push([
      cellOf(p.oz, line),
      cellOf(p.source.shortText, wrap),
      cellOf(p.source.longText, wrap),
      cellOf(p.source.quantity, qty),
      cellOf(p.unit, line),
      cellOf(p.unitPrice, money),
      { formel: `ROUND(D${r}*F${r},2)`, wert: gp, stil: money },
    ]);
  }
  const last = rows.length;
  groups.push({ von: first, bis: last });
  const r = rows.length + 1;
  rows.push([
    empty(bold),
    cellOf(`Summe ${oz} ${t.name}`, bold),
    empty(),
    empty(),
    empty(),
    empty(),
    { formel: `SUM(G${first}:G${last})`, wert: sum, stil: boldMoney },
  ]);
  titleSums.push({ row: r, value: sum });
}

const total = cents(titleSums.reduce((s, x) => s + x.value, 0));
rows.push([
  empty(bold),
  cellOf(`Summe ${lotNo} ${lotName}`, bold),
  empty(),
  empty(),
  empty(),
  empty(),
  { formel: titleSums.map((x) => `G${x.row}`).join('+'), wert: total, stil: boldMoney },
]);
rows.push([
  empty(bold),
  cellOf('Summe LV netto', bold),
  empty(),
  empty(),
  empty(),
  empty(),
  { formel: `G${rows.length}`, wert: total, stil: boldMoney },
]);

const bytes = writeXlsx(
  [
    {
      name: 'LV Bodenbelag',
      zeilen: rows,
      kopfzeile: HEAD_ROW,
      spaltenbreiten: [12, 42, 70, 12, 8, 11, 13],
      zeilenGruppen: groups,
    },
  ],
  { neuBerechnen: true },
);
writeFileSync(join(folder, TARGET), bytes);
console.log(`${TARGET}: ${lv.positions.length} Positionen, ${lv.titles.length} Titel, Summe ${total.toFixed(2)} €`);
