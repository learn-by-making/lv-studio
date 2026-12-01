import {
  isDict,
  isKeyword,
  isName,
  isRef,
  isStream,
  isString,
  Reader,
  type PdfDict,
  PdfDocument,
  type PdfStream,
  type PdfValue,
} from '@lv-studio/leselv';
import type { Message, ConverterResult } from '@lv-studio/wandler';
import { apply, UNIT, extend, emptyFrame, times, frameOf } from './geometry.js';
import { readFont, type Font } from './font.js';
import type {
  PlanBlockInstance,
  Colour,
  Matrix,
  Path,
  Point,
  RasterImage,
  Segment,
  PageModel,
  Subpath,
  PlanTextRun,
  UnreadableText,
} from './types.js';

/**
 * A page's content stream → render model (ISO 32000-1, §8 and §9).
 *
 * Read and carried out: `q Q cm w d gs(LW, D)`, path construction
 * `m l c v y h re`, painting `S s f F f* B B* b b* n`, colours
 * `g G rg RG k K cs CS sc SC scn SCN` (device spaces and ICCBased by
 * component count), text `BT ET Tf Tc Tw Tz TL Ts Td TD Tm T* Tj TJ ' "`,
 * `Do` for form XObjects (recursively, depth-limited) and images, inline
 * images `BI … ID … EI`. Marked content (`BMC BDC EMC MP DP`) and `BX EX` are
 * structure without drawing.
 *
 * Everything else — clipping, line caps and joins, shadings, Type3 glyph
 * operators, rendering modes, unknown words — is **counted** in
 * `nichtAusgewertet` and named in the report. Nothing is skipped silently.
 */

export interface ViewOptions {
  /** How deep form XObjects are followed. Default 8. */
  maxTiefe?: number;
}

const WITHOUT_EFFECT = new Set(['BMC', 'BDC', 'EMC', 'MP', 'DP', 'BX', 'EX']);

const WHY: Record<string, string> = {
  W: 'Beschneidungspfad nicht angewendet',
  'W*': 'Beschneidungspfad nicht angewendet',
  J: 'Linienenden nicht ausgewertet',
  j: 'Linienverbindungen nicht ausgewertet',
  M: 'Gehrungsgrenze nicht ausgewertet',
  ri: 'Farbwiedergabe nicht ausgewertet',
  i: 'Glättung nicht ausgewertet',
  sh: 'Farbverlauf nicht gezeichnet',
  Tr: 'Textdarstellungsart nicht ausgewertet',
  d0: 'Type3-Glyphe nicht ausgewertet',
  d1: 'Type3-Glyphe nicht ausgewertet',
  PS: 'PostScript-Objekt nicht ausgeführt',
};

interface PlanState {
  ctm: Matrix;
  linienbreite: number;
  strichelung: number[] | null;
  strich: Colour;
  fuell: Colour;
  strichKomponenten: number;
  fuellKomponenten: number;
  strichRaum: Colour['raum'];
  fuellRaum: Colour['raum'];
  schrift: Font | null;
  schriftName: string;
  groesse: number;
  tc: number;
  tw: number;
  th: number;
  tl: number;
  ts: number;
}

const BLACK: Colour = { raum: 'grau', werte: [0], css: 'rgb(0,0,0)' };

function colour(room: Colour['raum'], values: number[]): Colour {
  const b = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  let css: string | null = null;
  if (room === 'grau' && values.length === 1)
    css = `rgb(${b(values[0] ?? 0)},${b(values[0] ?? 0)},${b(values[0] ?? 0)})`;
  if (room === 'rgb' && values.length === 3)
    css = `rgb(${b(values[0] ?? 0)},${b(values[1] ?? 0)},${b(values[2] ?? 0)})`;
  if (room === 'cmyk' && values.length === 4) {
    const [c = 0, m = 0, y = 0, k = 0] = values;
    css = `rgb(${b((1 - c) * (1 - k))},${b((1 - m) * (1 - k))},${b((1 - y) * (1 - k))})`;
  }
  return { raum: room, werte: values, css };
}

function roomFromPart(n: number): Colour['raum'] {
  return n === 1 ? 'grau' : n === 3 ? 'rgb' : n === 4 ? 'cmyk' : 'unbekannt';
}

function numbers(ops: PdfValue[]): number[] {
  return ops.filter((o): o is number => typeof o === 'number');
}

function connect(pieces: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(pieces.reduce((n, d) => n + d.length + 1, 0));
  let p = 0;
  for (const d of pieces) {
    out.set(d, p);
    out[p + d.length] = 10;
    p += d.length + 1;
  }
  return out;
}

const scaleBar = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

class Interpret {
  pfade: Path[] = [];
  texte: PlanTextRun[] = [];
  unlesbar: UnreadableText[] = [];
  bilder: RasterImage[] = [];
  bloecke: PlanBlockInstance[] = [];
  nichtAusgewertet: Record<string, number> = {};
  bericht: Message[] = [];
  private schriften = new Map<PdfDict, Map<string, Font>>();
  private ohneBreite = 0;
  private unbekannteZeichen = 0;
  private aktiveFormen: PdfStream[] = [];

  constructor(
    private doc: PdfDocument,
    private maxDepth: number,
  ) {}

  zaehle(op: string): void {
    this.nichtAusgewertet[op] = (this.nichtAusgewertet[op] ?? 0) + 1;
  }

  private async schrift(res: PdfDict | null, name: string): Promise<Font | null> {
    if (!res) return null;
    let cache = this.schriften.get(res);
    if (!cache) {
      cache = new Map();
      this.schriften.set(res, cache);
    }
    const there = cache.get(name);
    if (there) return there;
    const fonts = await this.doc.objekt(res.d.get('Font'));
    const s = await readFont(this.doc, name, isDict(fonts) ? fonts.d.get(name) : undefined);
    cache.set(name, s);
    return s;
  }

  async lauf(
    data: Uint8Array,
    res: PdfDict | null,
    start: PlanState,
    depth: number,
    block: number | null,
  ): Promise<void> {
    const stack: PlanState[] = [];
    let gs: PlanState = { ...start };
    const ops: PdfValue[] = [];
    let subpaths: Subpath[] = [];
    let current: Subpath | null = null;
    let point: Point | null = null;
    let tm: Matrix = UNIT;
    let tlm: Matrix = UNIT;
    const l = new Reader(data, 0);

    const p = (x: number, y: number) => apply(gs.ctm, x, y);
    const newPart = (start: Point) => {
      current = { start, segmente: [], geschlossen: false };
      subpaths.push(current);
      point = start;
    };
    const segment = (s: Segment) => {
      if (!current) newPart(s.von);
      (current as Subpath).segmente.push(s);
      point = s.bis;
    };
    const closePath = () => {
      if (current) {
        current.geschlossen = true;
        point = current.start;
        current = null;
      }
    };
    const paint = (stroke: boolean, filling: boolean, rule: 'nonzero' | 'evenodd' | null) => {
      const pieces = subpaths.filter((t) => t.segmente.length > 0);
      subpaths = [];
      current = null;
      point = null;
      if (pieces.length === 0 || (!stroke && !filling)) return;
      const s = scaleBar(gs.ctm);
      this.pfade.push({
        id: this.pfade.length + 1,
        teilpfade: pieces,
        strich: stroke,
        fuellung: filling,
        fuellregel: filling ? rule : null,
        linienbreite: gs.linienbreite * s,
        strichelung: gs.strichelung ? gs.strichelung.map((d) => d * s) : null,
        strichfarbe: stroke ? gs.strich : null,
        fuellfarbe: filling ? gs.fuell : null,
        rahmen: frameOf(pieces),
        block,
      });
    };

    const show = async (strings: (Uint8Array | number)[]) => {
      const s = gs.schrift;
      const trm = times(tm, gs.ctm);
      const origin = apply(trm, 0, gs.ts);
      if (!s?.dekodiere) {
        this.unlesbar.push({
          x: origin.x,
          y: origin.y,
          schrift: gs.schriftName,
          grund: s?.grund ?? `keine Schrift gesetzt (Tf fehlt)`,
        });
        return;
      }
      let text = '';
      let advance = 0; // text space, unscaled by Tm
      let widthKnown = true;
      for (const part of strings) {
        if (typeof part === 'number') {
          advance += (-part / 1000) * gs.groesse * gs.th;
          continue;
        }
        const d = s.dekodiere(part);
        text += d.text;
        this.unbekannteZeichen += d.unbekannt;
        for (let i = 0; i < part.length; ) {
          const n = s.codeLaenge(part, i);
          let code = 0;
          for (let k = 0; k < n; k += 1) code = code * 256 + (part[i + k] ?? 0);
          const w = s.breite(code);
          if (w === null) widthKnown = false;
          const wordText = n === 1 && code === 32 ? gs.tw : 0;
          advance += (((w ?? 0) / 1000) * gs.groesse + gs.tc + wordText) * gs.th;
          i += n;
        }
      }
      if (!widthKnown) this.ohneBreite += 1;
      const xAchse = Math.hypot(trm[0], trm[1]);
      const yAchse = Math.hypot(trm[2], trm[3]);
      this.texte.push({
        id: this.texte.length + 1,
        x: origin.x,
        y: origin.y,
        text,
        schrift: gs.schriftName,
        basisSchrift: s.basis,
        groesse: gs.groesse * yAchse,
        winkel: (Math.atan2(trm[1], trm[0]) * 180) / Math.PI,
        breite: widthKnown ? advance * xAchse : null,
        kodierung: s.kodierung,
        block,
      });
      tm = times([1, 0, 0, 1, advance, 0], tm);
    };
    const nextRow = (tx: number, ty: number) => {
      tlm = times([1, 0, 0, 1, tx, ty], tlm);
      tm = tlm;
    };

    for (;;) {
      let w: PdfValue | undefined;
      try {
        w = l.wert();
      } catch (error) {
        this.bericht.push({
          art: 'unklar',
          text: `Seiteninhalt ab Byte ${l.pos} nicht lesbar (${error instanceof Error ? error.message : String(error)}); der Rest der Seite fehlt in der Ansicht.`,
        });
        break;
      }
      if (w === undefined) break;
      if (!isKeyword(w)) {
        ops.push(w);
        continue;
      }
      const z = numbers(ops);
      const n = (i: number) => z[z.length - i] ?? 0;
      switch (w.v) {
        case 'q':
          stack.push({ ...gs });
          break;
        case 'Q':
          gs = stack.pop() ?? gs;
          break;
        case 'cm':
          gs.ctm = times([n(6), n(5), n(4), n(3), n(2), n(1)], gs.ctm);
          break;
        case 'w':
          gs.linienbreite = n(1);
          break;
        case 'd': {
          const arr = ops[ops.length - 2];
          gs.strichelung =
            Array.isArray(arr) && arr.length > 0
              ? arr.filter((x): x is number => typeof x === 'number')
              : null;
          break;
        }
        case 'gs': {
          const name = ops[ops.length - 1];
          const ext = res ? await this.doc.objekt(res.d.get('ExtGState')) : null;
          const g = isDict(ext) && isName(name) ? await this.doc.objekt(ext.d.get(name.v)) : null;
          if (!isDict(g)) {
            this.zaehle('gs');
            break;
          }
          for (const [k, v] of g.d) {
            const value = await this.doc.objekt(v);
            if (k === 'Type') continue;
            if (k === 'LW' && typeof value === 'number') gs.linienbreite = value;
            else if (k === 'D' && Array.isArray(value) && Array.isArray(value[0]))
              gs.strichelung =
                (value[0] as PdfValue[]).length > 0
                  ? (value[0] as PdfValue[]).filter((x): x is number => typeof x === 'number')
                  : null;
            else this.zaehle(`gs/${k}`);
          }
          break;
        }
        case 'm':
          newPart(p(n(2), n(1)));
          break;
        case 'l': {
          const until = p(n(2), n(1));
          if (point) segment({ art: 'linie', von: point, bis: until });
          else newPart(until);
          break;
        }
        case 'c':
          if (point)
            segment({
              art: 'kurve',
              von: point,
              k1: p(n(6), n(5)),
              k2: p(n(4), n(3)),
              bis: p(n(2), n(1)),
            });
          break;
        case 'v':
          if (point)
            segment({ art: 'kurve', von: point, k1: point, k2: p(n(4), n(3)), bis: p(n(2), n(1)) });
          break;
        case 'y':
          if (point) {
            const until = p(n(2), n(1));
            segment({ art: 'kurve', von: point, k1: p(n(4), n(3)), k2: until, bis: until });
          }
          break;
        case 'h':
          closePath();
          break;
        case 're': {
          const [x, y, bw, bh] = [n(4), n(3), n(2), n(1)];
          const a = p(x, y);
          const b = p(x + bw, y);
          const c = p(x + bw, y + bh);
          const d = p(x, y + bh);
          newPart(a);
          segment({ art: 'linie', von: a, bis: b });
          segment({ art: 'linie', von: b, bis: c });
          segment({ art: 'linie', von: c, bis: d });
          segment({ art: 'linie', von: d, bis: a });
          closePath();
          break;
        }
        case 'S':
          paint(true, false, null);
          break;
        case 's':
          closePath();
          paint(true, false, null);
          break;
        case 'f':
        case 'F':
          paint(false, true, 'nonzero');
          break;
        case 'f*':
          paint(false, true, 'evenodd');
          break;
        case 'B':
          paint(true, true, 'nonzero');
          break;
        case 'B*':
          paint(true, true, 'evenodd');
          break;
        case 'b':
          closePath();
          paint(true, true, 'nonzero');
          break;
        case 'b*':
          closePath();
          paint(true, true, 'evenodd');
          break;
        case 'n':
          paint(false, false, null);
          break;
        case 'g':
          gs.fuell = colour('grau', [n(1)]);
          gs.fuellRaum = 'grau';
          gs.fuellKomponenten = 1;
          break;
        case 'G':
          gs.strich = colour('grau', [n(1)]);
          gs.strichRaum = 'grau';
          gs.strichKomponenten = 1;
          break;
        case 'rg':
          gs.fuell = colour('rgb', [n(3), n(2), n(1)]);
          gs.fuellRaum = 'rgb';
          gs.fuellKomponenten = 3;
          break;
        case 'RG':
          gs.strich = colour('rgb', [n(3), n(2), n(1)]);
          gs.strichRaum = 'rgb';
          gs.strichKomponenten = 3;
          break;
        case 'k':
          gs.fuell = colour('cmyk', [n(4), n(3), n(2), n(1)]);
          gs.fuellRaum = 'cmyk';
          gs.fuellKomponenten = 4;
          break;
        case 'K':
          gs.strich = colour('cmyk', [n(4), n(3), n(2), n(1)]);
          gs.strichRaum = 'cmyk';
          gs.strichKomponenten = 4;
          break;
        case 'cs':
        case 'CS': {
          const name = ops[ops.length - 1];
          const { raum: room, komponenten: components } = await this.farbraum(res, name);
          if (room === 'unbekannt')
            this.zaehle(`${w.v} (Farbraum ${isName(name) ? name.v : '?'})`);
          if (w.v === 'cs') {
            gs.fuellRaum = room;
            gs.fuellKomponenten = components;
            gs.fuell = colour(room, new Array(Math.max(components, 0)).fill(0));
          } else {
            gs.strichRaum = room;
            gs.strichKomponenten = components;
            gs.strich = colour(room, new Array(Math.max(components, 0)).fill(0));
          }
          break;
        }
        case 'sc':
        case 'scn':
        case 'SC':
        case 'SCN': {
          const fill = w.v === 'sc' || w.v === 'scn';
          const room = fill ? gs.fuellRaum : gs.strichRaum;
          if (ops.some((o) => isName(o)) || room === 'unbekannt') {
            this.zaehle(`${w.v} (Muster oder Sonderfarbe)`);
            if (fill) gs.fuell = { raum: 'unbekannt', werte: z, css: null };
            else gs.strich = { raum: 'unbekannt', werte: z, css: null };
          } else if (fill) gs.fuell = colour(room, z);
          else gs.strich = colour(room, z);
          break;
        }
        case 'BT':
          tm = UNIT;
          tlm = UNIT;
          break;
        case 'ET':
          break;
        case 'Tf': {
          const name = ops[ops.length - 2];
          gs.schriftName = isName(name) ? name.v : '';
          gs.groesse = n(1);
          gs.schrift = await this.schrift(res, gs.schriftName);
          break;
        }
        case 'Tc':
          gs.tc = n(1);
          break;
        case 'Tw':
          gs.tw = n(1);
          break;
        case 'Tz':
          gs.th = n(1) / 100;
          break;
        case 'TL':
          gs.tl = n(1);
          break;
        case 'Ts':
          gs.ts = n(1);
          break;
        case 'Td':
          nextRow(n(2), n(1));
          break;
        case 'TD':
          gs.tl = -n(1);
          nextRow(n(2), n(1));
          break;
        case 'Tm':
          tlm = [n(6), n(5), n(4), n(3), n(2), n(1)];
          tm = tlm;
          break;
        case 'T*':
          nextRow(0, -gs.tl);
          break;
        case 'Tj': {
          const s = ops[ops.length - 1];
          if (isString(s)) await show([s.b]);
          break;
        }
        case 'TJ': {
          const a = ops[ops.length - 1];
          if (Array.isArray(a))
            await show(
              a
                .filter((x) => typeof x === 'number' || isString(x))
                .map((x) => (typeof x === 'number' ? x : (x as { b: Uint8Array }).b)),
            );
          break;
        }
        case "'": {
          nextRow(0, -gs.tl);
          const s = ops[ops.length - 1];
          if (isString(s)) await show([s.b]);
          break;
        }
        case '"': {
          gs.tw = n(2);
          gs.tc = n(1);
          nextRow(0, -gs.tl);
          const s = ops[ops.length - 1];
          if (isString(s)) await show([s.b]);
          break;
        }
        case 'Do':
          await this.xobjekt(res, ops[ops.length - 1], gs, depth, block);
          break;
        case 'BI':
          this.inlineBild(l, data, gs.ctm, block);
          break;
        default:
          if (!WITHOUT_EFFECT.has(w.v)) this.zaehle(w.v);
      }
      ops.length = 0;
    }
    if (subpaths.some((t) => t.segmente.length > 0)) {
      this.bericht.push({
        art: 'verworfen',
        text: 'Ein Pfad wurde aufgebaut, aber nie gezeichnet (kein S/f/n am Ende des Inhalts).',
      });
    }
  }

  private async farbraum(
    res: PdfDict | null,
    name: PdfValue | undefined,
  ): Promise<{ raum: Colour['raum']; komponenten: number }> {
    if (!isName(name)) return { raum: 'unbekannt', komponenten: 0 };
    if (name.v === 'DeviceGray' || name.v === 'G') return { raum: 'grau', komponenten: 1 };
    if (name.v === 'DeviceRGB' || name.v === 'RGB') return { raum: 'rgb', komponenten: 3 };
    if (name.v === 'DeviceCMYK' || name.v === 'CMYK') return { raum: 'cmyk', komponenten: 4 };
    const cs = res ? await this.doc.objekt(res.d.get('ColorSpace')) : null;
    const def = isDict(cs) ? await this.doc.objekt(cs.d.get(name.v)) : null;
    if (Array.isArray(def) && isName(def[0], 'ICCBased')) {
      const icc = await this.doc.objekt(def[1]);
      const nKomp = isStream(icc) ? await this.doc.objekt(icc.dict.d.get('N')) : null;
      if (typeof nKomp === 'number') return { raum: roomFromPart(nKomp), komponenten: nKomp };
    }
    return { raum: 'unbekannt', komponenten: 0 };
  }

  private async xobjekt(
    res: PdfDict | null,
    name: PdfValue | undefined,
    gs: PlanState,
    depth: number,
    block: number | null,
  ): Promise<void> {
    const xo = res ? await this.doc.objekt(res.d.get('XObject')) : null;
    const ref = isDict(xo) && isName(name) ? xo.d.get(name.v) : undefined;
    const s = await this.doc.objekt(ref);
    const resName = isName(name) ? name.v : '?';
    if (!isStream(s)) {
      this.bericht.push({ art: 'verworfen', text: `XObject /${resName} nicht gefunden.` });
      this.zaehle('Do (fehlt)');
      return;
    }
    const sub = s.dict.d.get('Subtype');
    if (isName(sub, 'Image')) {
      const bw = await this.doc.objekt(s.dict.d.get('Width'));
      const bh = await this.doc.objekt(s.dict.d.get('Height'));
      this.bild(
        resName,
        gs.ctm,
        typeof bw === 'number' ? bw : null,
        typeof bh === 'number' ? bh : null,
        block,
      );
      return;
    }
    if (!isName(sub, 'Form')) {
      this.zaehle(`Do (${isName(sub) ? sub.v : 'ohne Subtype'})`);
      return;
    }
    if (depth >= this.maxDepth) {
      this.bericht.push({
        art: 'verworfen',
        text: `Formular /${resName} in Verschachtelungstiefe ${depth + 1} nicht mehr gelesen (Grenze ${this.maxDepth}).`,
      });
      this.zaehle('Do (zu tief)');
      return;
    }
    if (this.aktiveFormen.includes(s)) {
      this.bericht.push({
        art: 'verworfen',
        text: `Formular /${resName} ruft sich selbst auf; nicht wiederholt.`,
      });
      this.zaehle('Do (Kreis)');
      return;
    }
    const mw = await this.doc.objekt(s.dict.d.get('Matrix'));
    const fm: Matrix =
      Array.isArray(mw) && mw.length === 6 && mw.every((x) => typeof x === 'number')
        ? (mw as Matrix)
        : UNIT;
    const ctm = times(fm, gs.ctm);
    const id = this.bloecke.length + 1;
    this.bloecke.push({
      id,
      name: resName,
      objekt: isRef(ref) ? ref.n : null,
      matrix: ctm,
      tiefe: depth + 1,
      eltern: block,
    });
    const own = await this.doc.objekt(s.dict.d.get('Resources'));
    let data: Uint8Array;
    try {
      data = await this.doc.streamDaten(s);
    } catch (error) {
      this.bericht.push({
        art: 'verworfen',
        text: `Formular /${resName} nicht lesbar: ${error instanceof Error ? error.message : String(error)}`,
      });
      return;
    }
    this.aktiveFormen.push(s);
    await this.lauf(data, isDict(own) ? own : res, { ...gs, ctm }, depth + 1, id);
    this.aktiveFormen.pop();
  }

  private bild(
    name: string,
    ctm: Matrix,
    bw: number | null,
    bh: number | null,
    block: number | null,
  ) {
    const corners: [Point, Point, Point, Point] = [
      apply(ctm, 0, 0),
      apply(ctm, 1, 0),
      apply(ctm, 1, 1),
      apply(ctm, 0, 1),
    ];
    const frame = emptyFrame();
    for (const e of corners) extend(frame, e);
    this.bilder.push({
      id: this.bilder.length + 1,
      name,
      ecken: corners,
      rahmen: frame,
      breitePx: bw,
      hoehePx: bh,
      hinweis: 'Rasterbild, nicht messbar',
      block,
    });
  }

  private inlineBild(l: Reader, data: Uint8Array, ctm: Matrix, block: number | null) {
    const values: PdfValue[] = [];
    for (;;) {
      const w = l.wert();
      if (w === undefined || isKeyword(w, 'ID')) break;
      values.push(w);
    }
    const dict = new Map<string, PdfValue>();
    for (let i = 0; i + 1 < values.length; i += 2) {
      const k = values[i];
      if (isName(k)) dict.set(k.v, values[i + 1] as PdfValue);
    }
    // data: up to whitespace + EI + whitespace/end
    let pos = l.pos + 1;
    for (; pos < data.length - 1; pos += 1) {
      const beforeValue = data[pos - 1] as number;
      if (
        (beforeValue === 32 || beforeValue === 10 || beforeValue === 13 || beforeValue === 9) &&
        data[pos] === 0x45 &&
        data[pos + 1] === 0x49 &&
        (pos + 2 >= data.length || [32, 10, 13, 9].includes(data[pos + 2] as number))
      )
        break;
    }
    l.pos = Math.min(data.length, pos + 2);
    const bw = dict.get('W') ?? dict.get('Width');
    const bh = dict.get('H') ?? dict.get('Height');
    this.bild(
      'inline',
      ctm,
      typeof bw === 'number' ? bw : null,
      typeof bh === 'number' ? bh : null,
      block,
    );
  }

  abschluss(): void {
    if (this.ohneBreite > 0) {
      this.bericht.push({
        art: 'unklar',
        text: `${this.ohneBreite} Textläufe in Schriften ohne Zeichenbreiten: Länge unbekannt, ein direkt folgender Lauf derselben Zeile steht womöglich zu weit links.`,
      });
    }
    if (this.unbekannteZeichen > 0) {
      this.bericht.push({
        art: 'unklar',
        text: `${this.unbekannteZeichen} Zeichen ohne bekannte Bedeutung als „�“ übernommen.`,
      });
    }
    const groups = new Map<string, string[]>();
    for (const [op, count] of Object.entries(this.nichtAusgewertet)) {
      const reason =
        WHY[op] ??
        (op.startsWith('gs/') ? 'Grafikzustand-Eintrag nicht ausgewertet' : 'nicht unterstützt');
      groups.set(reason, [...(groups.get(reason) ?? []), `${op} ×${count}`]);
    }
    for (const [reason, list] of groups) {
      this.bericht.push({ art: 'verworfen', text: `${reason}: ${list.join(', ')}.` });
    }
    const unreadable = new Map<string, number>();
    for (const u of this.unlesbar) unreadable.set(u.grund, (unreadable.get(u.grund) ?? 0) + 1);
    for (const [reason, count] of unreadable) {
      this.bericht.push({ art: 'verworfen', text: `${count} Textläufe nicht gelesen: ${reason}.` });
    }
    if (this.bilder.length > 0) {
      this.bericht.push({
        art: 'info',
        text: `${this.bilder.length} Rasterbild${this.bilder.length === 1 ? '' : 'er'} auf der Seite: angezeigt als Fläche, nicht messbar.`,
      });
    }
  }
}

function box(
  w: PdfValue,
  fallback: [number, number, number, number],
): [number, number, number, number] {
  if (Array.isArray(w) && w.length === 4 && w.every((x) => typeof x === 'number')) {
    const [a, b, c, d] = w as number[];
    return [
      Math.min(a as number, c as number),
      Math.min(b as number, d as number),
      Math.max(a as number, c as number),
      Math.max(b as number, d as number),
    ];
  }
  return fallback;
}

/** The render model of one page (1-based) of an already loaded document. */
export async function pageModel(
  doc: PdfDocument,
  pageNo: number,
  options: ViewOptions = {},
): Promise<ConverterResult<PageModel>> {
  const pages = await doc.seiten();
  const page = pages[pageNo - 1];
  if (!page) {
    return {
      ok: false,
      fehler: `Seite ${pageNo} gibt es nicht (die Datei hat ${pages.length}).`,
      bericht: [...doc.bericht],
    };
  }
  const report: Message[] = [...doc.bericht];
  const mbW = await doc.geerbt(page, 'MediaBox');
  const mediaBox = box(mbW, [0, 0, 612, 792]);
  if (!Array.isArray(mbW)) {
    report.push({ art: 'unklar', text: 'Seite ohne lesbare MediaBox; US Letter angenommen.' });
  }
  const visible = box(await doc.geerbt(page, 'CropBox'), mediaBox);
  const rot = await doc.geerbt(page, 'Rotate');
  const r = typeof rot === 'number' ? (((Math.round(rot / 90) * 90) % 360) + 360) % 360 : 0;
  const uu = await doc.objekt(page.d.get('UserUnit'));
  const userUnit = typeof uu === 'number' && uu > 0 ? uu : 1;
  if (userUnit !== 1) report.push({ art: 'info', text: `Seiteneinheit /UserUnit ${userUnit}.` });

  const content = await doc.objekt(page.d.get('Contents'));
  const pieces = Array.isArray(content) ? content : content === null ? [] : [content];
  const data: Uint8Array[] = [];
  for (const t of pieces) {
    const s = await doc.objekt(t);
    if (!isStream(s)) continue;
    try {
      data.push(await doc.streamDaten(s));
    } catch (error) {
      report.push({
        art: 'verworfen',
        text: `Ein Teil des Seiteninhalts ist nicht lesbar: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
  const res = await doc.geerbt(page, 'Resources');
  const it = new Interpret(doc, options.maxTiefe ?? 8);
  await it.lauf(
    connect(data),
    isDict(res) ? res : null,
    {
      ctm: UNIT,
      linienbreite: 1,
      strichelung: null,
      strich: BLACK,
      fuell: BLACK,
      strichKomponenten: 1,
      fuellKomponenten: 1,
      strichRaum: 'grau',
      fuellRaum: 'grau',
      schrift: null,
      schriftName: '',
      groesse: 0,
      tc: 0,
      tw: 0,
      th: 1,
      tl: 0,
      ts: 0,
    },
    0,
    null,
  );
  it.abschluss();
  return {
    ok: true,
    ergebnis: {
      seite: pageNo,
      mediaBox,
      sichtbar: visible,
      breite: visible[2] - visible[0],
      hoehe: visible[3] - visible[1],
      drehung: r as 0 | 90 | 180 | 270,
      einheitMeter: (0.0254 / 72) * userUnit,
      pfade: it.pfade,
      texte: it.texte,
      unlesbareTexte: it.unlesbar,
      bilder: it.bilder,
      bloecke: it.bloecke,
      nichtAusgewertet: it.nichtAusgewertet,
      bericht: [...report, ...it.bericht],
    },
    bericht: [],
  };
}

/** Load a PDF and build the render model of one page (1-based). Never throws for a bad file. */
export async function planView(
  bytes: Uint8Array,
  page = 1,
  options: ViewOptions = {},
): Promise<ConverterResult<PageModel>> {
  let doc: PdfDocument;
  try {
    doc = await PdfDocument.laden(bytes);
  } catch (error) {
    return {
      ok: false,
      fehler: error instanceof Error ? error.message : String(error),
      bericht: [],
    };
  }
  try {
    return await pageModel(doc, page, options);
  } catch (error) {
    return {
      ok: false,
      fehler: `Seite ${page} nicht lesbar: ${error instanceof Error ? error.message : String(error)}`,
      bericht: [...doc.bericht],
    };
  }
}

/** Number of pages, for the viewer's page picker. */
export async function pageCount(bytes: Uint8Array): Promise<ConverterResult<number>> {
  try {
    const doc = await PdfDocument.laden(bytes);
    return { ok: true, ergebnis: (await doc.seiten()).length, bericht: [...doc.bericht] };
  } catch (error) {
    return {
      ok: false,
      fehler: error instanceof Error ? error.message : String(error),
      bericht: [],
    };
  }
}
