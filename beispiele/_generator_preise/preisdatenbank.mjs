/**
 * Fictional past awards for the Preisdatenbank demo (decision 0051).
 *
 *   node beispiele/_generator_preise/preisdatenbank.mjs
 *
 * Writes beispiele/preisdatenbank/: per Vergabe one X84 per bidder and one
 * X86 for the award, in the structure `packages/gaeb` writes (unvalidated
 * GAEB, like every demo file), plus `vergaben.json` naming project, Gewerk,
 * bidder and price date per file. Every name, price and project is invented;
 * the projects are the other demos'. Deterministic: same output on every run.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../preisdatenbank');

let seed = 51;
function zufall() {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
}

// Door sizes in metres, as a door list gives them (NE1.4: so that they fit Kita Lerchenbühl). A text says
// enough besides its width that a door of another material of the same width stays below the
// Schätzpreise' least similarity (0,5): a wooden door is never priced like a steel one.
const LEISTUNGEN = {
  Türen: [
    ['Innentür T30 RS, 1-flügelig, Breite 1,01 m, Stahlzarge', 'Stk', 1250],
    ['Innentür T90, 1-flügelig, Breite 1,01 m, Stahlzarge', 'Stk', 2150],
    ['Innentür Holz, Röhrenspan, Holzzarge, einflügelig, furniert, Drücker Edelstahl, Breite 0,885 m', 'Stk', 520],
    ['Ganzglastür ESG 10 mm, Beschläge Edelstahl', 'Stk', 960],
    ['Zulage Türschließer mit Gleitschiene', 'Stk', 185],
  ],
  Trockenbau: [
    ['GK-Ständerwand CW 100, 2-lagig beplankt, 125 mm', 'm²', 58],
    ['GK-Vorsatzschale CW 50, 1-lagig', 'm²', 39],
    ['Abgehängte GK-Decke, Unterkonstruktion CD', 'm²', 47],
    ['Revisionsklappe 300 x 300, GK', 'Stk', 92],
    ['Anschlussfuge Acryl, überstreichbar', 'm', 4.8],
  ],
  Bodenbelag: [
    ['Linoleum 2,5 mm, verklebt, inkl. Grundierung', 'm²', 41],
    ['Sockelleiste Linoleum, Hohlkehle 60 mm', 'm', 12.5],
    ['Kautschukbelag 3,0 mm, Treppenstufe', 'Stk', 74],
    ['Spachtelung Untergrund, bis 3 mm', 'm²', 7.9],
  ],
  Maler: [
    ['Dispersionsanstrich Wand, Nassabrieb Klasse 2, zweimal', 'm²', 6.4],
    ['Dispersionsanstrich Decke, weiß, zweimal', 'm²', 7.2],
    ['Lackierung Stahlzarge, Kunstharz', 'Stk', 48],
  ],
};

const VERGABEN = [
  { projekt: 'Bürohaus Lindenhof', gewerk: 'Bodenbelag', datum: '2022-04-07', bieter: ['Bodenwerk Ammerland', 'Belagsbau Kestner', 'Fußboden Riedel KG'], zuschlag: 1 },
  { projekt: 'Bürohaus Lindenhof', gewerk: 'Maler', datum: '2022-06-21', bieter: ['Malerbetrieb Fennhaus', 'Farbe & Raum Ostkamp', 'Malerwerkstatt Brill'], zuschlag: 0 },
  { projekt: 'Kulturspeicher Kranhafen', gewerk: 'Trockenbau', datum: '2023-09-14', bieter: ['Ausbau Lindgren KG', 'Trockenbau Hanseklar GmbH', 'Innenausbau Brakel', 'Wandbau Seefeld'], zuschlag: 1 },
  { projekt: 'Kulturspeicher Kranhafen', gewerk: 'Türen', datum: '2023-11-02', bieter: ['Türenbau Ostkamp', 'Objekttüren Marlow', 'Holz & Stahl Brakel'], zuschlag: 0 },
  { projekt: 'Grundschule Am Weidengrund', gewerk: 'Türen', datum: '2025-03-12', bieter: ['Türenbau Ostkamp', 'Objekttüren Marlow', 'Türwerk Nord', 'Holz & Stahl Brakel'], zuschlag: 2 },
  { projekt: 'Grundschule Am Weidengrund', gewerk: 'Bodenbelag', datum: '2025-05-28', bieter: ['Bodenwerk Ammerland', 'Fußboden Riedel KG', 'Belagsbau Kestner'], zuschlag: 0 },
  { projekt: 'Atelierhaus Alte Glashütte', gewerk: 'Trockenbau', datum: '2026-02-19', bieter: ['Trockenbau Hanseklar GmbH', 'Ausbau Lindgren KG', 'Innenausbau Brakel'], zuschlag: 0 },
];

/**
 * Added later (NE1.4, 10.12.2026), after the services above in each file, with their own random numbers
 * so that every price above stays as it was: the doors and the transition profile of Kita Lerchenbühl.
 */
const DAZU = {
  Türen: [
    ['Innentür Holz, Breite 1,01 m', 'Stk', 640],
    ['Innentür Holz, zweiflügelig, Breite 1,51 m', 'Stk', 1180],
    ['Innentür Stahl, Stahlzarge, einflügelig, Rauchschutz, lackiert, Drücker Edelstahl, Breite 0,885 m', 'Stk', 790],
    ['Außentür Aluminium, Breite 1,76 m', 'Stk', 3400],
  ],
  Bodenbelag: [['Übergangsprofil bei Belagswechsel, Edelstahl', 'm', 19.5]],
};

let seedDazu = 52;
function zufallDazu() {
  seedDazu = (seedDazu * 1103515245 + 12345) % 2147483648;
  return seedDazu / 2147483648;
}

/** Price level per year: invented, about +4 % a year. */
const NIVEAU = { 2022: 0.9, 2023: 0.94, 2024: 0.98, 2025: 1.0, 2026: 1.04 };

function xml(dp, titelName, items) {
  const pos = items
    .map(
      (i, n) =>
        `<Item RNoPart="${String((n + 1) * 10).padStart(4, '0')}"><Qty>${i.menge.toFixed(3)}</Qty><QU>${i.einheit}</QU>${i.ep === null ? '' : `<UP>${i.ep.toFixed(2)}</UP><IT>${(i.ep * i.menge).toFixed(2)}</IT>`}<Description><CompleteText><OutlineText>${i.text}</OutlineText><DetailTxt>${i.text}. Ausführung nach Planung des Büros (fiktives Beispiel).</DetailTxt></CompleteText></Description></Item>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA${dp}/3.3"><GAEBInfo><Version>3.3</Version><ProgSystem>LV-Studio Beispielgenerator</ProgSystem></GAEBInfo><Award><DP>${dp}</DP><BoQ><BoQInfo><Name>${titelName}</Name></BoQInfo><BoQBody><BoQCtgy RNoPart="1"><LblTx>Los 1</LblTx><BoQBody><BoQCtgy RNoPart="01"><LblTx>${titelName}</LblTx><BoQBody><Itemlist>${pos}</Itemlist></BoQBody></BoQCtgy></BoQBody></BoQCtgy></BoQBody></BoQ></Award></GAEB>\n`;
}

const kurz = (s) =>
  s
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
    .replace(/[^A-Za-z0-9]+/g, '')
    .slice(0, 14);

await mkdir(out, { recursive: true });
const liste = [];
for (const v of VERGABEN) {
  const niveau = NIVEAU[Number(v.datum.slice(0, 4))];
  const leistungen = LEISTUNGEN[v.gewerk];
  const mengen = leistungen.map(([, einheit]) => (einheit === 'Stk' ? Math.round(4 + zufall() * 30) : Math.round(40 + zufall() * 600)));
  const dazu = DAZU[v.gewerk] ?? [];
  const mengenDazu = dazu.map(([, einheit]) => (einheit === 'Stk' ? Math.round(2 + zufallDazu() * 20) : Math.round(4 + zufallDazu() * 40)));
  for (const [b, bieter] of v.bieter.entries()) {
    // Each bidder has a level; one position per offer now and then is far off — an outlier to find.
    const stufe = 0.9 + zufall() * 0.25;
    const items = leistungen.map(([text, einheit, basis], i) => {
      const ausreisser = zufall() < 0.08 ? 1.6 : 1;
      const fehlt = zufall() < 0.04;
      return {
        text,
        einheit,
        menge: mengen[i],
        ep: fehlt ? null : Math.round(basis * niveau * stufe * ausreisser * (0.95 + zufall() * 0.1) * 100) / 100,
      };
    });
    // The later ones: the bidder's level, never an outlier or a gap, their own random numbers.
    for (const [i, [text, einheit, basis]] of dazu.entries()) {
      items.push({ text, einheit, menge: mengenDazu[i], ep: Math.round(basis * niveau * stufe * (0.95 + zufallDazu() * 0.1) * 100) / 100 });
    }
    const stamm = `${v.datum}_${kurz(v.projekt)}_${kurz(v.gewerk)}_${kurz(bieter)}`;
    const name = `${stamm}.X84`;
    liste.push({ datei: name, projekt: v.projekt, gewerk: v.gewerk, bieter, preisstand: v.datum });
    await writeFile(join(out, name), xml('84', v.gewerk, items));
    if (b === v.zuschlag) {
      const auftrag = `${stamm}_Auftrag.X86`;
      liste.push({ datei: auftrag, projekt: v.projekt, gewerk: v.gewerk, bieter, preisstand: v.datum });
      await writeFile(join(out, auftrag), xml('86', v.gewerk, items.map((x) => ({ ...x, ep: x.ep === null ? null : Math.round(x.ep * 0.98 * 100) / 100 }))));
    }
  }
}
await writeFile(
  join(out, 'vergaben.json'),
  `${JSON.stringify({ hinweis: 'Erfundene Vergaben für die Preisdatenbank (0051). Alle Namen und Preise sind fiktiv.', dateien: liste }, null, 1)}\n`,
);
await writeFile(
  join(out, 'LIESMICH.md'),
  `# Preisdatenbank — Beispiel (fiktiv)\n\nErfundene vergangene Vergaben über die Demo-Projekte: je Vergabe ein X84 je Bieter und ein X86 für den Zuschlag (nachverhandelt −2 %). Preisniveau steigt erfunden um etwa 4 % im Jahr; ab und zu ist ein Preis weit weg (Ausreißer), selten fehlt einer (bleibt leer, nie 0). Aufbau wie \`packages/gaeb\` schreibt — **unvalidiertes GAEB**.\n\nErzeugt von \`beispiele/_generator_preise/preisdatenbank.mjs\`; \`vergaben.json\` nennt Projekt, Gewerk, Bieter und Preisstand je Datei (die Dateien selbst nennen keinen Bieter).\n\nIn der App: Werkzeug „Preisdatenbank“ → „Beispiel ansehen“. Das Beispiel wird **nie gespeichert** und landet nie in der eigenen Preisdatenbank.\n`,
);
console.log(`${liste.length} Dateien in ${out}`);
