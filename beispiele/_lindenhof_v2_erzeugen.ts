/**
 * Write the Lindenhof files of Fassung 2 into `beispiele/lindenhof/`:
 *
 * - `08_Preisliste_Bodenbelag_Lindenhof.xlsx` — the price list of a fictional floor layer, with gaps;
 * - `09_Referenz-LV_Bodenbelag_Lindenhof.X82` — a reference LV Bodenbelagsarbeiten (DIN 18365) from
 *   an earlier fictional project of the office, with its unit prices (X82);
 * - `10_Leitfabrikate_Bodenbelag_Lindenhof.xlsx` — lead products (fictional manufacturers);
 * - `11_Tuerliste_Lindenhof_Stand-2026-10-01.xlsx` — the 41 doors of the IFC model 04, with the
 *   floor covering on both sides and the profile at the threshold;
 * - `12_Buero-Vorlage_Bodenbelag_Schutz-Stundenlohn.X81` — the office's template for protection
 *   and day-work positions, for the Vorlagenbibliothek (X81, no prices).
 *
 * Run with `npx vite-node beispiele/_lindenhof_v2_erzeugen.ts`.
 *
 * Read, not invented: the doors come out of `04_Lindenhof_Stand-2026-10-01.ifc` (name, GlobalId,
 * width, height), the floor coverings out of `01_Raumliste_Lindenhof_Stand-2026-10-01.xlsx`. The
 * GAEB files go through the app's own exporter, the workbooks through its own writer, so the files
 * cannot drift from what the app reads. All data is fictional; prices are not offers.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateInto } from '@lv-studio/core';
import { type XlsxBlatt, xlsxSchreiben } from '@lv-studio/datei';
import { exportGaeb } from '@lv-studio/gaeb';
import { pickSheet, readXlsx } from '@lv-studio/import';
import type { PositionProposal } from '@lv-studio/module-api';

const here = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const folder = join(here, 'lindenhof');
/** Fixed, so re-running does not churn the files for no reason. */
const DATE = '2026-10-01';

/* ---------- what the planning says: rooms (01) and doors (04) ---------- */

const roomRows = pickSheet(readXlsx(new Uint8Array(readFileSync(join(folder, '01_Raumliste_Lindenhof_Stand-2026-10-01.xlsx'))))).rows;
const header = roomRows.findIndex((r) => r[0]?.trim() === 'Raum-Nr.');
const col = (name: string) => (roomRows[header] ?? []).findIndex((c) => c.trim() === name);
const rooms = new Map<string, { name: string; storey: string; floor: string }>();
for (const r of roomRows.slice(header + 1)) {
  const nr = (r[0] ?? '').trim();
  if (!/^\d\.\d\d$/.test(nr)) continue;
  rooms.set(nr, { name: r[col('Raumbezeichnung')] ?? '', storey: r[col('Ebene')] ?? '', floor: r[col('Belag Boden')] ?? '' });
}

const ifc = readFileSync(join(folder, '04_Lindenhof_Stand-2026-10-01.ifc'), 'utf8');
const doors = [...ifc.matchAll(/IFCDOOR\('([^']+)',\$,'(T-(\d\.\d\d)-(\d+))',[^;]*?,([\d.]+),([\d.]+),\$,\$,\$\);/g)].map((m) => ({
  globalId: m[1] as string,
  name: m[2] as string,
  room: m[3] as string,
  height: Math.round(Number(m[5]) * 1000),
  width: Math.round(Number(m[6]) * 1000),
}));
if (doors.length !== 41) throw new Error(`04 hat ${doors.length} Türen, erwartet 41.`);

/** The corridor of each storey: every door of the model sits on its side (LIESMICH, IFC-Details). */
const CORRIDOR: Record<string, string> = { EG: '0.13', '1.OG': '1.12', '2.OG': '2.12' };
/** The main entrance: the first door of the foyer opens to the outside. */
const ENTRANCE = 'T-0.01-1';

/** The profile at a threshold, from the two coverings that meet there. */
function profile(room: string, other: string | null): string {
  if (other === null) return 'Abschlussprofil Eingang, Edelstahl';
  const a = room.toLowerCase();
  if (a.includes('teppich')) return 'Übergangsprofil Teppich/Linoleum, Aluminium';
  if (a.includes('linoleum')) return 'Trennschiene Linoleum, Edelstahl';
  if (a.includes('feinsteinzeug')) return 'Übergangsprofil Fliese/Linoleum, Edelstahl';
  if (a.includes('betonwerkstein')) return 'Anpassungsprofil Betonwerkstein/Linoleum, Edelstahl';
  if (a.includes('estrich')) return 'Abschlussprofil Linoleum an Beschichtung, Edelstahl';
  throw new Error(`Kein Profil für „${room}“.`);
}

/** Fire protection as the door schedule of the fictional project has it (stair, technical rooms). */
function fire(name: string): string {
  if (/treppenhaus/i.test(name)) return 'T30-RS';
  if (/technik|server|archiv/i.test(name)) return 'T30';
  return '';
}

const doorSheet: XlsxBlatt = {
  name: 'Türliste',
  kopfzeile: 4,
  zeilen: [
    ['Türliste – Bodenanschlüsse'],
    [`Bürohaus Lindenhof (fiktives Demoprojekt) · Stand ${DATE.split('-').reverse().join('.')} · aus Modell 04_Lindenhof_Stand-2026-10-01.ifc`],
    [],
    ['Tür-Nr.', 'GlobalId', 'Geschoss', 'von Raum', 'nach Raum', 'Raumbezeichnung', 'Breite [mm]', 'Höhe [mm]', 'Belag Raum', 'Belag Flur', 'Übergangsprofil', 'Feuerschutz', 'Bemerkung'],
    ...doors.map((d) => {
      const room = rooms.get(d.room);
      if (!room) throw new Error(`Raum ${d.room} von ${d.name} fehlt in 01.`);
      const outside = d.name === ENTRANCE;
      const corridor = outside ? null : (CORRIDOR[room.storey] ?? null);
      const other = corridor ? (rooms.get(corridor)?.floor ?? null) : null;
      return [
        d.name,
        d.globalId,
        room.storey,
        outside ? '' : (corridor ?? ''),
        d.room,
        room.name,
        d.width,
        d.height,
        room.floor,
        other ?? (outside ? 'außen' : ''),
        profile(room.floor, other),
        fire(room.name),
        outside ? 'Haupteingang, außen' : '',
      ];
    }),
  ],
};

/* ---------- the reference LV (09) and the office's template (12) ---------- */

type Pos = [oz: string, shortText: string, unit: string, longText: string, quantity: number, unitPrice?: number];

function lv(titles: [string, string][], positions: Pos[]): ReturnType<typeof generateInto> {
  const proposals: PositionProposal[] = positions.map(([oz, shortText, unit, longText, quantity, unitPrice]) => {
    const [titleKey, positionNumber] = oz.split('.') as [string, string];
    return {
      key: `ref:${oz}`,
      titleKey,
      titleName: titles.find(([k]) => k === titleKey)?.[1] ?? titleKey,
      positionNumber,
      unit,
      shortText,
      longText,
      quantity,
      // A template has no quantities: missing, never 0.
      ...(quantity === 0 ? { mengeFehlt: true } : {}),
      unitPrice: unitPrice ?? null,
      contributions: [],
      skipped: [],
      formula: '',
    };
  });
  return generateInto({ titles: titles.map(([key, name]) => ({ key, name })), proposals, warnings: [] }, { moduleKey: 'referenz' });
}

/**
 * Bodenbelagsarbeiten (DIN 18365) of the fictional „Verwaltungsgebäude Am Kanal“ (2025): what the
 * office tendered there for an office floor of linoleum and carpet. The quantities are that
 * project's, and stay behind: Übernehmen takes positions without quantities and without prices.
 * The unit prices are the office's Kostenanschlag, carried forward to the 2026 level: where the floor
 * layer's list 08 has the position, its price; the Sauberlaufzone and the cove skirting, which 08
 * leaves „auf Anfrage“, have a plausible price of their own. Fictional, no offers.
 */
const reference = lv(
  [
    ['01', 'Vorbereitende Arbeiten'],
    ['02', 'Bodenbeläge'],
    ['03', 'Sockel'],
  ],
  [
    ['01.0010', 'Belegreife prüfen, CM-Messung', 'St', 'Belegreife des Estrichs durch CM-Messung feststellen und protokollieren, je Messstelle. Messstellen nach Angabe der Bauleitung.', 14, 38],
    ['01.0020', 'Untergrund grundieren, Dispersionsvorstrich', 'm²', 'Zementestrich anschleifen, absaugen und mit Dispersionsvorstrich grundieren, auf die Spachtelmasse abgestimmt.', 1320, 2.9],
    ['01.0030', 'Untergrund spachteln, bis 3 mm', 'm²', 'Untergrund mit zementärer Ausgleichsmasse vollflächig spachteln, Schichtdicke bis 3 mm.', 1320, 8.4],
    ['02.0010', 'Linoleum 2,5 mm, Bahnenware, verschweißt', 'm²', 'Linoleum nach DIN EN ISO 24011, Dicke 2,5 mm, Bahnenware, vollflächig verkleben, Nähte thermisch verschweißen. Brandverhalten Cfl-s1.', 540, 44.5],
    ['02.0020', 'Teppichboden Bahnenware, Schlingenpol, verklebt', 'm²', 'Textiler Bodenbelag, Schlingenpol, Bahnenware, vollflächig verkleben, für Stuhlrollen geeignet. Brandverhalten Cfl-s1.', 780, 36.8],
    ['02.0030', 'Sauberlaufzone Ripsfaser, im Rahmen', 'm²', 'Sauberlaufzone aus Ripsfaserbelag in bauseitigem Rahmen, Höhe bündig mit dem angrenzenden Belag.', 6, 268],
    ['03.0010', 'Sockelleiste Holz 60 × 16 mm, weiß lackiert', 'm', 'Sockelleiste aus Holz, 60 × 16 mm, werkseitig weiß lackiert, geklebt, Ecken auf Gehrung.', 610, 13.6],
    ['03.0020', 'Linoleum-Hohlkehle, h = 100 mm', 'm', 'Sockel als Hohlkehle aus dem Linoleum hochgezogen, Höhe 100 mm, mit Kehlleiste und Abschlussprofil.', 240, 24.8],
  ],
);

/** The office's own template: protection and day work, no quantities, for the library. */
const office = lv(
  [['04', 'Schutz und Stundenlohnarbeiten']],
  [
    ['04.0010', 'Bodenbelag schützen, Abdeckung', 'm²', 'Fertigen Bodenbelag bis zur Abnahme mit Hartfaserplatten auf Schutzvlies abdecken, Stöße abkleben, nach Abschluss entfernen.', 0],
    ['04.0020', 'Stundenlohnarbeiten Bodenleger', 'h', 'Stundenlohnarbeiten Facharbeiter Bodenleger, nur auf schriftliche Anordnung der Bauleitung.', 0],
    ['04.0030', 'Stundenlohnarbeiten Helfer', 'h', 'Stundenlohnarbeiten Helfer, nur auf schriftliche Anordnung der Bauleitung.', 0],
  ],
);

/** A GAEB file in the phase of its purpose: X82 with prices for a reference, X81 for a template. */
function gaeb(phase: '81' | '82', name: string, result: ReturnType<typeof generateInto>): string {
  const r = exportGaeb(result.positions, result.titles, {
    projectName: name,
    phase,
    version: '3.3',
    lotLabel: 'Bodenbelagsarbeiten',
    programSystem: 'LV-Studio (Beispieldaten, fiktiv)',
    datum: DATE,
  });
  return r.xml;
}

/* ---------- the price list (08) and the lead products (10) ---------- */

/**
 * The floor layer's price list, Stand 01.10.2026, net. Gaps on purpose: the Sauberlaufzone, the
 * cove skirting and the profile at the stair have no price yet („auf Anfrage“) — they must stay
 * empty in the LV and be reported, never become 0. Day work is not on a price list at all.
 */
const PRICES: [kg: string, shortText: string, unit: string, ep: number | null, note: string][] = [
  ['324/353', 'Belegreife prüfen, CM-Messung', 'St', 38, ''],
  ['324/353', 'Untergrund grundieren, Dispersionsvorstrich', 'm²', 2.9, ''],
  ['324/353', 'Untergrund spachteln, bis 3 mm', 'm²', 8.4, ''],
  ['324/353', 'Linoleum 2,5 mm, Bahnenware, verschweißt', 'm²', 44.5, ''],
  ['324/353', 'Teppichboden Bahnenware, Schlingenpol, verklebt', 'm²', 36.8, ''],
  ['324/353', 'Sauberlaufzone Ripsfaser, im Rahmen', 'm²', null, 'auf Anfrage'],
  ['324/353', 'Sockelleiste Holz 60 × 16 mm, weiß lackiert', 'm', 13.6, ''],
  ['324/353', 'Linoleum-Hohlkehle, h = 100 mm', 'm', null, 'auf Anfrage'],
  ['324/353', 'Übergangsprofil Teppich/Linoleum, Aluminium', 'St', 24.5, 'je Tür bis 1,01 m'],
  ['324/353', 'Trennschiene Linoleum, Edelstahl', 'St', 31, 'je Tür bis 1,01 m'],
  ['324/353', 'Übergangsprofil Fliese/Linoleum, Edelstahl', 'St', 33.5, 'je Tür bis 1,01 m'],
  ['324/353', 'Anpassungsprofil Betonwerkstein/Linoleum, Edelstahl', 'St', null, 'auf Anfrage'],
  ['324/353', 'Abschlussprofil Linoleum an Beschichtung, Edelstahl', 'St', 29, 'je Tür bis 1,01 m'],
  ['324/353', 'Abschlussprofil Eingang, Edelstahl', 'St', 46, 'je Tür bis 1,01 m'],
  ['324/353', 'Bodenbelag schützen, Abdeckung', 'm²', 4.2, ''],
];

const priceSheet: XlsxBlatt = {
  name: 'Preisliste',
  kopfzeile: 5,
  zeilen: [
    ['Preisliste Bodenbelagsarbeiten – Bodenbau Lindenblatt GmbH (fiktiv)'],
    ['Bürohaus Lindenhof (fiktives Demoprojekt) · Stand 01.10.2026 · Preise netto, keine Angebotspreise'],
    ['KG nach DIN 276: 324 Gründungsbeläge (EG auf der Bodenplatte), 353 Deckenbeläge (1. und 2. OG).'],
    [],
    ['KG', 'Kurztext', 'Einheit', 'EP netto', 'Stand', 'Hinweis'],
    ...PRICES.map(([kg, text, unit, ep, note]) => [kg, text, unit, ep, '01.10.2026', note]),
  ],
};

const leadSheet: XlsxBlatt = {
  name: 'Leitfabrikate',
  kopfzeile: 5,
  zeilen: [
    ['Leitfabrikate'],
    ['Bürohaus Lindenhof (fiktives Demoprojekt) · Büro Muster Architekten (fiktiv) · Stand 01.10.2026'],
    ['Fiktive Hersteller und Produkte. Produktneutral ausschreiben, außer wo „Name ausschreiben = ja“.'],
    [],
    ['Gewerk', 'OZ', 'Bauteil', 'Leitfabrikat Hersteller', 'Produkt', 'Neutrale Kriterien', 'Name ausschreiben', 'Begründung'],
    ['Bodenbelag', '02.0010', 'Boden Flure und Besprechung', 'Linowerk Elbtal', 'Elbtal Lino 2.5', 'Linoleum nach DIN EN ISO 24011; 2,5 mm; Cfl-s1; R9; Farbe nach Bemusterung', 'nein', ''],
    ['Bodenbelag', '02.0020', 'Boden Büros', 'Teppichwerk Hallig', 'Hallig Loop 600', 'Schlingenpol; Polgewicht ≥ 600 g/m²; Cfl-s1; Stuhlrollen geeignet (Klasse 33)', 'nein', ''],
    ['Bodenbelag', '02.0030', 'Sauberlaufzone Eingang', 'Teppichwerk Hallig', 'Kaltstart 22', '', 'nein', 'Kriterien fehlen noch'],
    ['Bodenbelag', '03.0010', 'Sockel Büros', 'Leistenbau Moorkamp', 'Moorkamp Sockel 60 weiß', 'Massivholz; 60 × 16 mm; werkseitig weiß lackiert', 'nein', ''],
    ['Bodenbelag', '', 'Übergangsprofile an Türen', 'Profilwerk Saalach', 'Saalach Übergang 25', 'Aluminium oder Edelstahl; für Belagshöhen 2–15 mm; geschraubt', 'nein', ''],
  ],
};

const files: [string, string | Uint8Array][] = [
  ['08_Preisliste_Bodenbelag_Lindenhof.xlsx', xlsxSchreiben([priceSheet])],
  ['09_Referenz-LV_Bodenbelag_Lindenhof.X82', gaeb('82', 'Verwaltungsgebäude Am Kanal (fiktiv) – Referenz', reference)],
  ['10_Leitfabrikate_Bodenbelag_Lindenhof.xlsx', xlsxSchreiben([leadSheet])],
  ['11_Tuerliste_Lindenhof_Stand-2026-10-01.xlsx', xlsxSchreiben([doorSheet])],
  ['12_Buero-Vorlage_Bodenbelag_Schutz-Stundenlohn.X81', gaeb('81', 'Büro-Vorlage Bodenbelag (fiktiv)', office)],
];

for (const [name, content] of files) {
  writeFileSync(join(folder, name), content);
  console.log(`${name} · ${content.length} ${typeof content === 'string' ? 'Zeichen' : 'Bytes'}`);
}
