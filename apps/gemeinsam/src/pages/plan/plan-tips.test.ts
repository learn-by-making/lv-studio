import { setRedactionReleasedForTests } from '@lv-studio/plaene';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tipFor } from '../../controls/tips-model.js';
import { TEXTS_PLAN_TIPS } from '../texts-plan-tips.js';
import { isPlanTipAnchor, type PlanTipInput, planTipContext } from './plan-tips.js';
import type { MarkingsView, PlanMode, PlanTool } from './session.js';

// „Schwärzen“ switched on for these tests, whatever the release switch says (`release.ts` of plaene); its OFF state: `redaction-preparing.test.tsx`
beforeAll(() => setRedactionReleasedForTests(true));
afterAll(() => setRedactionReleasedForTests(null));

const MODES: PlanMode[] = ['ansehen', 'markieren', 'messen', 'kommentieren'];
const TOOLS: PlanTool[] = [
  'auswahl',
  'verschieben',
  'zoom',
  'text',
  'wolke',
  'legende',
  'stempel',
  'strecke',
  'polylinie',
  'flaeche',
  'abzug',
  'umfang',
  'zaehlen',
  'winkel',
  'radius',
  'durchmesser',
  'kalibrieren',
  'ausschnitt',
  'schwaerzen',
  'hervorheben',
  'unterstreichen',
  'durchstreichen',
  'notiz',
  'freitext',
];
const VIEWS: MarkingsView[] = ['liste', 'summen', 'spalten'];

const BASE: PlanTipInput = {
  open: true,
  mode: 'ansehen',
  tool: 'auswahl',
  scaleConfirmed: true,
  selectedKind: null,
  markingsShown: false,
  markingsView: 'liste',
  toolboxShown: false,
  unsaved: false,
};

/** Every key `planTipContext` can give. */
function allKeys(): Set<string> {
  const keys = new Set<string>([...planTipContext({ ...BASE, open: false }), ...planTipContext({ ...BASE, open: false, exampleOffered: true })]);
  for (const mode of MODES)
    for (const tool of TOOLS)
      for (const markingsView of VIEWS)
        for (const flag of [true, false])
          for (const selectedKind of [null, 'flaeche', 'text'] as const) {
            for (const compare of [null, 'ansehen', 'ausrichten'] as const) {
              for (const naming of [null, 'feld', 'liste'] as const) {
                for (const redact of [null, 'vorgemerkt', 'pruefen'] as const) {
                  const symbolSearch = flag ? ('rahmen' as const) : ('vorschlaege' as const);
                  const room = flag ? ('klick' as const) : ('vorschlag' as const);
                  const recognition = flag ? ('bereit' as const) : ('erkannt' as const);
                  const input = { ...BASE, mode, tool, markingsView, selectedKind, scaleConfirmed: !flag, markingsShown: flag, toolboxShown: flag, unsaved: flag, compare, marked: flag, foreign: flag ? 2 : 0, pagesChanged: flag, naming, redact, symbolSearch, room, recognition };
                  for (const k of planTipContext(input)) keys.add(k);
                }
              }
            }
          }
  return keys;
}

describe('planTipContext', () => {
  it('nothing open: only the empty start, with the example where it is offered', () => {
    expect(planTipContext({ ...BASE, open: false, mode: 'messen', tool: 'flaeche', unsaved: true })).toEqual(['leer']);
    expect(planTipContext({ ...BASE, open: false, exampleOffered: true })).toEqual(['leer', 'leer:beispiel']);
  });

  it('a plain tool in a mode: the mode only', () => {
    expect(planTipContext(BASE)).toEqual(['modus:ansehen']);
    expect(planTipContext({ ...BASE, mode: 'kommentieren', tool: 'zoom' })).toEqual(['modus:kommentieren']);
  });

  it('measuring without a confirmed scale: the scale first, then the tool, the mode, the windows, the file', () => {
    expect(planTipContext({ ...BASE, mode: 'messen', tool: 'flaeche', scaleConfirmed: false, markingsShown: true, markingsView: 'summen', toolboxShown: true, unsaved: true })).toEqual([
      'massstab:fehlt',
      'werkzeug:flaeche',
      'modus:messen',
      'werkzeugkasten',
      'ansicht:summen',
      'ungespeichert',
    ]);
  });

  it('calibrating, or a confirmed scale: no reminder of the scale', () => {
    expect(planTipContext({ ...BASE, mode: 'messen', tool: 'kalibrieren', scaleConfirmed: false })).toEqual(['werkzeug:kalibrieren', 'modus:messen']);
    expect(planTipContext({ ...BASE, mode: 'messen', tool: 'strecke' })).toEqual(['werkzeug:strecke', 'modus:messen']);
    expect(planTipContext({ ...BASE, mode: 'markieren', scaleConfirmed: false })).toEqual(['modus:markieren']);
  });

  it('„Vergleichen“: the comparison first, while aligning its alignment before it', () => {
    expect(planTipContext({ ...BASE, compare: 'ansehen' })).toEqual(['vergleich', 'modus:ansehen']);
    expect(planTipContext({ ...BASE, mode: 'messen', tool: 'strecke', compare: 'ausrichten', scaleConfirmed: false })).toEqual(['vergleich:ausrichten', 'vergleich', 'massstab:fehlt', 'werkzeug:strecke', 'modus:messen']);
    expect(planTipContext({ ...BASE, compare: null })).toEqual(['modus:ansehen']);
  });

  it('the PDF as the way to others: its own annotations before the mode, writing a PDF after the list', () => {
    expect(planTipContext({ ...BASE, mode: 'kommentieren', foreign: 3 })).toEqual(['aus-der-pdf', 'modus:kommentieren']);
    expect(planTipContext({ ...BASE, markingsShown: true, marked: true, unsaved: true })).toEqual(['modus:ansehen', 'ansicht:liste', 'in-pdf', 'bericht', 'ungespeichert']);
    expect(planTipContext({ ...BASE, markingsShown: true, markingsView: 'summen', marked: true })).toEqual(['modus:ansehen', 'ansicht:summen']);
    expect(planTipContext({ ...BASE, markingsShown: true, marked: false, foreign: 0 })).toEqual(['modus:ansehen', 'ansicht:liste']);
  });

  it('the working copy of the pages changed: its tip after the PDF’s own annotations, before the mode', () => {
    expect(planTipContext({ ...BASE, foreign: 1, pagesChanged: true })).toEqual(['aus-der-pdf', 'seiten:arbeitskopie', 'modus:ansehen']);
    expect(planTipContext({ ...BASE, pagesChanged: false })).toEqual(['modus:ansehen']);
  });

  it('„Seiten benennen“: the field being drawn first, then the list; after a comparison, before the scale', () => {
    expect(planTipContext({ ...BASE, naming: 'feld' })).toEqual(['seiten:benennen:feld', 'seiten:benennen', 'modus:ansehen']);
    expect(planTipContext({ ...BASE, naming: 'liste', compare: 'ansehen', mode: 'messen', scaleConfirmed: false })).toEqual(['vergleich', 'seiten:benennen', 'massstab:fehlt', 'modus:messen']);
    expect(planTipContext({ ...BASE, naming: null })).toEqual(['modus:ansehen']);
  });

  it('„Schwärzen“: the summary before saving first; the pending marks after the tool’s tip, before the mode', () => {
    expect(planTipContext({ ...BASE, mode: 'markieren', tool: 'schwaerzen', redact: 'vorgemerkt' })).toEqual(['werkzeug:schwaerzen', 'schwaerzen:vorgemerkt', 'modus:markieren']);
    expect(planTipContext({ ...BASE, redact: 'pruefen' })).toEqual(['schwaerzen:pruefen', 'schwaerzen:vorgemerkt', 'modus:ansehen']);
    expect(planTipContext({ ...BASE, redact: null })).toEqual(['modus:ansehen']);
  });

  it('„Gleiche finden“: the frame or the proposals before the tool’s own tip', () => {
    expect(planTipContext({ ...BASE, mode: 'messen', tool: 'zaehlen', symbolSearch: 'rahmen' })).toEqual(['symbolsuche:rahmen', 'werkzeug:zaehlen', 'modus:messen']);
    expect(planTipContext({ ...BASE, mode: 'messen', tool: 'zaehlen', symbolSearch: 'vorschlaege' })).toEqual(['symbolsuche:vorschlaege', 'werkzeug:zaehlen', 'modus:messen']);
    expect(planTipContext({ ...BASE, mode: 'messen', tool: 'zaehlen', symbolSearch: null })).toEqual(['werkzeug:zaehlen', 'modus:messen']);
  });

  it('„Raum per Klick“: the click or the proposal before the tool’s own tip', () => {
    expect(planTipContext({ ...BASE, mode: 'messen', tool: 'flaeche', scaleConfirmed: true, room: 'klick' })).toEqual(['raum:klick', 'werkzeug:flaeche', 'modus:messen']);
    expect(planTipContext({ ...BASE, mode: 'messen', tool: 'flaeche', scaleConfirmed: true, room: 'vorschlag' })).toEqual(['raum:vorschlag', 'werkzeug:flaeche', 'modus:messen']);
    expect(planTipContext({ ...BASE, mode: 'messen', tool: 'flaeche', scaleConfirmed: true, room: null })).toEqual(['werkzeug:flaeche', 'modus:messen']);
  });

  it('a chosen marking: its height first where it can have one', () => {
    expect(planTipContext({ ...BASE, mode: 'messen', selectedKind: 'polylinie' })).toEqual(['markierung:hoehe', 'markierung:gewaehlt', 'modus:messen']);
    expect(planTipContext({ ...BASE, mode: 'markieren', selectedKind: 'wolke' })).toEqual(['markierung:gewaehlt', 'modus:markieren']);
  });
});

describe('the PDF tool’s tips', () => {
  const tips = TEXTS_PLAN_TIPS;

  it('unique ids with the app’s prefix', () => {
    expect(new Set(tips.map((t) => t.id)).size).toBe(tips.length);
    for (const t of tips) expect(t.id).toMatch(/^pdf\.[a-z.-]+$/);
  });

  it('every `when` is a key planTipContext gives, every anchor a known one', () => {
    const keys = allKeys();
    for (const t of tips) {
      expect(keys.has(t.when), t.id).toBe(true);
      if (t.anchor !== undefined) expect(isPlanTipAnchor(t.anchor), t.id).toBe(true);
    }
  });

  it('covers the start, the four modes, the scale, the tools, the views, the Werkzeugkasten, the chosen marking and the file', () => {
    const whens = new Set(tips.map((t) => t.when));
    for (const key of [
      'leer',
      'modus:ansehen',
      'modus:markieren',
      'modus:messen',
      'modus:kommentieren',
      'massstab:fehlt',
      'werkzeug:kalibrieren',
      'werkzeug:strecke',
      'werkzeug:polylinie',
      'werkzeug:flaeche',
      'werkzeug:abzug',
      'werkzeug:umfang',
      'werkzeug:radius',
      'werkzeug:durchmesser',
      'werkzeug:zaehlen',
      'werkzeug:winkel',
      'werkzeug:ausschnitt',
      'ansicht:liste',
      'ansicht:summen',
      'ansicht:spalten',
      'werkzeugkasten',
      'markierung:hoehe',
      'ungespeichert',
      'vergleich',
      'vergleich:ausrichten',
      'aus-der-pdf',
      'in-pdf',
      'bericht',
      'seiten:arbeitskopie',
      'seiten:benennen',
      'seiten:benennen:feld',
      'werkzeug:schwaerzen',
      'schwaerzen:vorgemerkt',
      'schwaerzen:pruefen',
    ])
      expect(whens.has(key), key).toBe(true);
  });

  it('short: a title of at most four words, a text of one to three sentences', () => {
    for (const t of tips) {
      expect(t.title.split(/\s+/).length, t.id).toBeLessThanOrEqual(4);
      expect(t.text.length, t.id).toBeLessThanOrEqual(260);
      const sentences = t.text.split(/[.!?](?:\s|$)/).filter((s) => s.trim() !== '');
      expect(sentences.length, t.id).toBeGreaterThanOrEqual(1);
      expect(sentences.length, t.id).toBeLessThanOrEqual(3);
    }
  });

  it('no forbidden word: no clause, no standard, no product, no old layout, no „Sie“', () => {
    for (const t of tips) {
      const words = `${t.title} ${t.text}`;
      expect(words, t.id).not.toMatch(/rahmen|stapel|reiter|spur/i);
      expect(words, t.id).not.toMatch(/\bVOB\b|\bATV\b|\bDIN\b|\bGAEB\b|\bDA ?\d|\bISO\b|\bEN \d/);
      expect(words, t.id).not.toMatch(/Bluebeam|Revu|Adobe|Acrobat|Excel-Makro|AutoCAD|Teams/i);
      expect(words, t.id).not.toMatch(/\b(Sie|Ihr|Ihre|Ihnen)\b/);
    }
  });

  it('the first tip of a measuring tool without a scale is the scale’s', () => {
    const context = planTipContext({ ...BASE, mode: 'messen', tool: 'flaeche', scaleConfirmed: false });
    expect(tipFor(tips, context, { on: true, seen: [] })?.id).toBe('pdf.massstab.fehlt');
    expect(tipFor(tips, context, { on: true, seen: ['pdf.massstab.fehlt'] })?.id).toBe('pdf.werkzeug.flaeche');
  });
});
