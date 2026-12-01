/**
 * Recherche without a network request — two ways in, neither fetches.
 *
 * **Weg A — links.** `suchLinks()` composes search queries from the criteria
 * and puts them into an address template the *planner* sets (empty by
 * default: this package names no search engine). The result is a list of
 * strings. The app shows them as links the planner opens in their own browser;
 * the app itself requests nothing, and a list of links is just text.
 *
 * **Weg B — a research file.** Somebody outside the app — a person, or Claude
 * via MCP — writes candidates into a JSON file of format
 * `lvstudio-recherche/1` (schema: `RECHERCHE_SCHEMA`,
 * `schema/lvstudio-recherche-1.schema.json`). `rechercheLesen()` validates it;
 * every value carries the source „Recherche (extern)" or, where the file or
 * the value says an AI produced it, „KI-Vorschlag" — and starts unconfirmed
 * until the planner confirms it per cell. The URLs in the file are kept as
 * text and never opened by the app.
 */

import type { Message } from '@lv-studio/wandler';
import {
  requirementText,
  type ProductCandidate,
  type CandidateWithValues,
  type CandidateValue,
  type Criterion,
  type SourceKind,
  slug,
  numberFromValue,
} from './matrix.js';

/* ---------- Weg A ---------- */

export interface SearchOptions {
  /**
   * Address template with `{q}` for the encoded query, set by the planner
   * (e.g. its preferred search engine). `null`/empty: only the queries are
   * returned, as text to copy.
   */
  vorlage?: string | null;
  /** What is searched for, e.g. „Kautschukbelag" or the Gewerk „Bodenbelag". */
  suchbegriff?: string;
  /** Extra word for data-sheet searches. Default „Datenblatt". */
  zusatz?: string;
}

export interface SearchLink {
  titel: string;
  /** The query as typed into a search field. */
  anfrage: string;
  /** The address, or `null` when no template is set. Text — the app opens nothing. */
  url: string | null;
}

export interface SearchLinks {
  links: SearchLink[];
  hinweis: string;
}

export const SEARCH_LINKS_HINT =
  'Diese Links sind nur Text. LV-Studio ruft sie nicht auf; sie öffnen sich im eigenen Browser, wenn sie angeklickt werden.';

function wordFor(k: Criterion): string {
  const a = k.anforderung;
  if (a.art === 'klasse') return a.klasse;
  if (a.art === 'text' && a.text === k.merkmal) return a.text;
  return `${k.merkmal} ${requirementText(a)}`;
}

function link(title: string, query: string, template: string | null): SearchLink {
  const q = query.replace(/\s+/g, ' ').trim();
  return {
    titel: title,
    anfrage: q,
    url: template?.includes('{q}') ? template.replace('{q}', encodeURIComponent(q)) : null,
  };
}

/**
 * Search queries (and, with an address template, links) for the criteria —
 * produktneutral: one query with all Pflicht criteria, one per criterion; with
 * a product: its data sheet, and the product with each criterion.
 */
export function searchLinks(
  criteria: readonly Criterion[],
  product?: { hersteller: string; produkt: string } | null,
  options: SearchOptions = {},
): SearchLinks {
  const template = options.vorlage?.trim() ? options.vorlage.trim() : null;
  const term = (options.suchbegriff ?? '').trim();
  const addition = options.zusatz ?? 'Datenblatt';
  const left: SearchLink[] = [];
  const required = criteria.filter((k) => k.pflicht);
  if (product) {
    const name = `${product.hersteller} ${product.produkt}`.trim();
    left.push(link(`${name}: ${addition}`, `${name} ${addition}`, template));
    for (const k of criteria)
      left.push(link(`${name}: ${k.merkmal}`, `${name} ${k.merkmal}`, template));
  } else {
    if (required.length > 0) {
      left.push(
        link(
          `${term || 'Produkt'} mit allen Pflicht-Kriterien`,
          [term, ...required.map(wordFor), addition].join(' '),
          template,
        ),
      );
    }
    for (const k of criteria) {
      left.push(
        link(
          `${term ? `${term}: ` : ''}${k.merkmal}`,
          [term, wordFor(k), addition].join(' '),
          template,
        ),
      );
    }
  }
  const hint = template
    ? SEARCH_LINKS_HINT
    : `${SEARCH_LINKS_HINT} Keine Suchadresse eingetragen — nur die Suchanfragen zum Kopieren.`;
  return { links: left, hinweis: hint };
}

/* ---------- Weg B ---------- */

export const RESEARCH_FORMAT = 'lvstudio-recherche/1' as const;

/**
 * The JSON Schema of `lvstudio-recherche/1` — what Claude/MCP or a person is told
 * to write. The file `schema/lvstudio-recherche-1.schema.json` is this object
 * plus the `$schema` line (draft 2020-12); that address stays out of the code,
 * so no address reaches an app build through this package.
 */
export const RESEARCH_SCHEMA = {
  $id: 'lvstudio-recherche/1',
  title: 'LV-Studio Recherche-Datei',
  description:
    'Produktkandidaten aus einer Recherche außerhalb von LV-Studio. Jeder Wert nennt seine Fundstelle. LV-Studio ruft keine der Adressen auf; alle Werte sind unbestätigt, bis der Planer sie je Zelle bestätigt.',
  type: 'object',
  required: ['format', 'erstellt', 'erstelltVon', 'kandidaten'],
  additionalProperties: false,
  properties: {
    format: { const: 'lvstudio-recherche/1' },
    erstellt: {
      type: 'string',
      pattern: '^\\d{4}-\\d{2}-\\d{2}',
      description: 'Datum der Recherche (ISO 8601).',
    },
    erstelltVon: {
      type: 'object',
      required: ['art'],
      additionalProperties: false,
      properties: {
        art: {
          enum: ['person', 'ki'],
          description: '„ki", wenn eine KI (z. B. Claude über MCP) die Datei geschrieben hat.',
        },
        name: { type: 'string' },
      },
    },
    anfrage: { type: 'string', description: 'Wonach gesucht wurde, in Worten.' },
    kandidaten: {
      type: 'array',
      items: {
        type: 'object',
        required: ['hersteller', 'produkt', 'url', 'abgerufen', 'werte'],
        additionalProperties: false,
        properties: {
          hersteller: { type: 'string', minLength: 1 },
          produkt: { type: 'string', minLength: 1 },
          url: {
            type: 'string',
            pattern: '^https?://',
            description: 'Wo die Angaben stehen. Wird nur als Text gezeigt.',
          },
          abgerufen: {
            type: 'string',
            pattern: '^\\d{4}-\\d{2}-\\d{2}',
            description: 'Wann die Seite gelesen wurde (ISO 8601).',
          },
          werte: {
            type: 'array',
            items: {
              type: 'object',
              required: ['merkmal', 'wert', 'einheit', 'fundstelle'],
              additionalProperties: false,
              properties: {
                merkmal: { type: 'string', minLength: 1 },
                wert: {
                  type: 'string',
                  minLength: 1,
                  description: 'Wie angegeben, ohne Einheit, wenn die Einheit getrennt steht.',
                },
                einheit: { type: ['string', 'null'] },
                fundstelle: {
                  type: 'string',
                  minLength: 1,
                  description: 'Wo genau: Abschnitt, Seite, Tabellenzeile, wörtlich zitiert.',
                },
                herkunft: {
                  enum: ['person', 'ki'],
                  description:
                    'Abweichend von erstelltVon, wenn nur dieser Wert von einer KI stammt.',
                },
              },
            },
          },
        },
      },
    },
  },
} as const;

export interface ResearchValue {
  merkmal: string;
  wert: string;
  einheit: string | null;
  fundstelle: string;
  herkunft?: 'person' | 'ki';
}

export interface ResearchCandidate {
  hersteller: string;
  produkt: string;
  url: string;
  abgerufen: string;
  werte: ResearchValue[];
}

export interface ResearchFile {
  format: typeof RESEARCH_FORMAT;
  erstellt: string;
  erstelltVon: { art: 'person' | 'ki'; name?: string };
  anfrage?: string;
  kandidaten: ResearchCandidate[];
}

export type ResearchResult =
  | { ok: true; datei: ResearchFile; kandidaten: CandidateWithValues[]; meldungen: Message[] }
  | { ok: false; fehler: string; meldungen: Message[] };

const ISO = /^\d{4}-\d{2}-\d{2}/;
const URL_TEXT = /^https?:\/\/\S+$/;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

/**
 * A research file (text or parsed JSON) → candidates for the matrix.
 *
 * Validated against the format: a broken file is refused as a whole; a
 * candidate or value that breaks the rules is dropped and named, the rest is
 * read. A value without `fundstelle` is not read — a value says where it came
 * from. `dateiname` becomes the source's file.
 */
export function readResearch(
  input: string | unknown,
  fileName = 'Recherche-Datei',
): ResearchResult {
  const messages: Message[] = [];
  let raw: unknown = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input.replace(/^﻿/, ''));
    } catch (error) {
      return {
        ok: false,
        fehler: `Kein gültiges JSON: ${error instanceof Error ? error.message : String(error)}`,
        meldungen: messages,
      };
    }
  }
  if (!isObject(raw)) return { ok: false, fehler: 'Die Datei ist kein JSON-Objekt.', meldungen: messages };
  if (raw.format !== RESEARCH_FORMAT) {
    return {
      ok: false,
      fehler: `Format „${String(raw.format)}" unbekannt — erwartet „${RESEARCH_FORMAT}".`,
      meldungen: messages,
    };
  }
  const created = text(raw.erstellt);
  if (!created || !ISO.test(created))
    return { ok: false, fehler: '„erstellt" fehlt oder ist kein Datum (JJJJ-MM-TT).', meldungen: messages };
  const from = raw.erstelltVon;
  if (!isObject(from) || (from.art !== 'person' && from.art !== 'ki')) {
    return { ok: false, fehler: '„erstelltVon.art" muss „person" oder „ki" sein.', meldungen: messages };
  }
  if (!Array.isArray(raw.kandidaten))
    return { ok: false, fehler: '„kandidaten" fehlt.', meldungen: messages };
  const knownFields = new Set(['format', 'erstellt', 'erstelltVon', 'anfrage', 'kandidaten']);
  for (const f of Object.keys(raw)) {
    if (!knownFields.has(f))
      messages.push({ art: 'unklar', text: `Unbekanntes Feld „${f}" nicht gelesen.` });
  }
  const fileKind: 'person' | 'ki' = from.art;
  const inputFile: ResearchFile = {
    format: RESEARCH_FORMAT,
    erstellt: created,
    erstelltVon: { art: fileKind, ...(text(from.name) ? { name: text(from.name) as string } : {}) },
    ...(text(raw.anfrage) ? { anfrage: text(raw.anfrage) as string } : {}),
    kandidaten: [],
  };
  const candidates: CandidateWithValues[] = [];
  const ids = new Set<string>();

  raw.kandidaten.forEach((c: unknown, n: number) => {
    const nr = `Kandidat ${n + 1}`;
    if (!isObject(c)) {
      messages.push({ art: 'verworfen', text: `${nr}: kein Objekt.` });
      return;
    }
    const manufacturer = text(c.hersteller);
    const product = text(c.produkt);
    const url = text(c.url);
    const retrieved = text(c.abgerufen);
    const missing = [
      !manufacturer && 'hersteller',
      !product && 'produkt',
      !(url && URL_TEXT.test(url)) && 'url (http/https)',
      !(retrieved && ISO.test(retrieved)) && 'abgerufen (Datum)',
      !Array.isArray(c.werte) && 'werte',
    ].filter((f): f is string => typeof f === 'string');
    if (missing.length > 0) {
      messages.push({
        art: 'verworfen',
        text: `${nr}: ${missing.join(', ')} fehlt oder ungültig — nicht gelesen.`,
      });
      return;
    }
    const rk: ResearchCandidate = {
      hersteller: manufacturer as string,
      produkt: product as string,
      url: url as string,
      abgerufen: retrieved as string,
      werte: [],
    };
    let id = slug(`${rk.hersteller}-${rk.produkt}`);
    for (let i = 2; ids.has(id); i += 1) id = `${slug(`${rk.hersteller}-${rk.produkt}`)}-${i}`;
    ids.add(id);
    const candidate: ProductCandidate = {
      id,
      hersteller: rk.hersteller,
      produkt: rk.produkt,
      quelle: `${fileName} (${fileKind === 'ki' ? 'KI-Vorschlag' : 'Recherche extern'}, ${inputFile.erstellt})`,
      url: rk.url,
    };
    const values: CandidateValue[] = [];
    (c.werte as unknown[]).forEach((w: unknown, m: number) => {
      const where = `${rk.produkt}, Wert ${m + 1}`;
      if (!isObject(w)) {
        messages.push({ art: 'verworfen', text: `${where}: kein Objekt.` });
        return;
      }
      const feature = text(w.merkmal);
      const value = typeof w.wert === 'number' ? String(w.wert).replace('.', ',') : text(w.wert);
      const foundAt = text(w.fundstelle);
      const unit = w.einheit === null || w.einheit === undefined ? null : text(w.einheit);
      if (!feature || !value) {
        messages.push({
          art: 'verworfen',
          text: `${where}: merkmal oder wert fehlt — nicht gelesen.`,
        });
        return;
      }
      if (!foundAt) {
        messages.push({
          art: 'verworfen',
          text: `${where} (${feature}): keine Fundstelle — nicht gelesen.`,
        });
        return;
      }
      const provenance = w.herkunft === 'ki' || w.herkunft === 'person' ? w.herkunft : fileKind;
      rk.werte.push({ merkmal: feature, wert: value, einheit: unit, fundstelle: foundAt, ...(w.herkunft ? { herkunft: provenance } : {}) });
      const kind: SourceKind = provenance === 'ki' ? 'ki-vorschlag' : 'recherche-extern';
      const withUnit = unit && !value.endsWith(unit) ? `${value} ${unit}` : value;
      values.push({
        merkmal: feature,
        wert: withUnit,
        zahl: numberFromValue(value),
        einheit: unit,
        quelle: {
          art: kind,
          datei: fileName,
          blatt: null,
          seite: null,
          zeile: null,
          url: rk.url,
          fundstelle: foundAt,
          datum: rk.abgerufen,
        },
        bestaetigt: false,
      });
    });
    inputFile.kandidaten.push(rk);
    candidates.push({ kandidat: candidate, werte: values });
  });

  const ai = candidates.reduce(
    (n, c) => n + c.werte.filter((w) => w.quelle.art === 'ki-vorschlag').length,
    0,
  );
  messages.push({
    art: 'info',
    text: `${fileName}: ${candidates.length} Kandidat(en), ${candidates.reduce((n, c) => n + c.werte.length, 0)} Wert(e), davon ${ai} KI-Vorschlag — alle unbestätigt. Die Adressen werden nicht aufgerufen.`,
  });
  return { ok: true, datei: inputFile, kandidaten: candidates, meldungen: messages };
}
