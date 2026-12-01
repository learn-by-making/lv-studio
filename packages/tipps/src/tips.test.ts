import { ALL_PHASES as PHASES } from '@lv-studio/stapel';
import { BLOCKS, blockById, isAiBlock, AI_PROFILES } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import {
  anchorFor,
  anchorSlug,
  anchorParts,
  firstVisitViews,
  firstVisitTip,
  helpChapters,
  helpTarget,
  isAnchor,
  moreTarget,
  fitsLayout,
  requiredAnchors,
  popupDomId,
  TIPS,
  tipCoverage,
  tipAria,
  tipById,
  tipDomId,
  tipFor,
  tipModules,
  tipsAt,
  tipTimings,
  orphanedTips,
} from './index.js';

/** Sentence ends: . ! ? followed (after closing quotes) by space or the end. */
function sentences(text: string): number {
  return (text.match(/[.!?][“”"»)]*(?=\s|$)/g) ?? []).length;
}

const FORM_OF_ADDRESS = /(?<![\p{L}])(du|dich|dir|dein\w*|Sie|Ihnen|Ihr\w*|euch|euer\w*)(?![\p{L}])/u;

describe('catalogue coverage', () => {
  it('every Spur in PHASES has a tip in both layouts', () => {
    const anchor = PHASES.map((p) => anchorFor.spur(p.key));
    expect(tipCoverage(anchor, 'stapel')).toEqual([]);
    expect(tipCoverage(anchor, 'reiter')).toEqual([]);
  });

  it('every step of every phase has a tip', () => {
    const anchor = PHASES.flatMap((p) => p.steps.map((s) => anchorFor.schritt(p.key, s.id)));
    expect(anchor.length).toBeGreaterThanOrEqual(29);
    expect(tipCoverage(anchor)).toEqual([]);
  });

  it('every BLOCKS entry has a tip (read at test time)', () => {
    const missing = tipCoverage(BLOCKS.map((b) => anchorFor.block(b.id)));
    expect(missing).toEqual([]);
  });

  it('every required anchor is covered in its layout', () => {
    const missing = requiredAnchors()
      .filter((p) => tipCoverage([p.anchor], p.layout).length > 0)
      .map((p) => p.anchor);
    expect(missing).toEqual([]);
  });

  it('tippAbdeckung names what is missing', () => {
    expect(tipCoverage(['block:gibt-es-nicht', 'spur:mengen'])).toEqual(['block:gibt-es-nicht']);
  });

  it('no tip points at a step or block that no longer exists', () => {
    expect(orphanedTips()).toEqual([]);
  });

  it('covers the named areas', () => {
    for (const a of [
      'ansicht:stapel',
      'ansicht:matrix',
      'ansicht:aufgaben',
      'ansicht:projektnetz',
      'schalter:stapel',
      'reiter:spuren',
      'begriff:nachziehen',
      'status:konflikt',
      'status:ki-vorschlag',
      'lv:sperre',
      'lv:handwert',
      'lv:positionsart',
      'lv:oz-fest',
      'lv:tastatur',
      'werkzeug:termine',
      'werkzeug:produktmatrix',
      'ki:leitplanken',
      'ki:mcp-helfer',
      'datei:lvstudio',
      'datei:kein-upload',
      // release 0.1: the new parts of the Baukasten and the LV
      'begriff:palette',
      'begriff:phasen',
      'begriff:baukasten-uebersicht',
      'begriff:knoten-parameter',
      'begriff:knoten-zustand',
      'begriff:referenz-lv',
      'begriff:indexkette',
    ]) {
      expect(tipsAt(a).length, a).toBeGreaterThan(0);
    }
  });
});

describe('texts', () => {
  it('ids are unique', () => {
    const ids = TIPS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('one tip per anchor and layout', () => {
    for (const t of TIPS) {
      const others = tipsAt(t.target).filter(
        (x) => x !== t && (fitsLayout(x, t.layout) || fitsLayout(t, x.layout)),
      );
      expect(others, t.id).toEqual([]);
    }
  });

  it('kurz is at most 80 characters and not empty', () => {
    const tooLong = TIPS.filter((t) => t.short.length > 80 || t.short.trim() === '');
    expect(tooLong.map((t) => `${t.id} (${t.short.length})`)).toEqual([]);
  });

  it('lang has 2 to 4 sentences', () => {
    const wrong = TIPS.filter((t) => sentences(t.long) < 2 || sentences(t.long) > 4);
    expect(wrong.map((t) => `${t.id}: ${sentences(t.long)}`)).toEqual([]);
  });

  it('lang is more than kurz', () => {
    for (const t of TIPS) expect(t.long.length, t.id).toBeGreaterThan(t.short.length);
  });

  it('impersonal: no „du“, „Sie“, „dein“, „Ihr“ as address', () => {
    const hits = TIPS.filter((t) => FORM_OF_ADDRESS.test(`${t.title} ${t.short} ${t.long}`));
    expect(hits.map((t) => t.id)).toEqual([]);
  });

  it('the address check itself catches address forms', () => {
    expect(FORM_OF_ADDRESS.test('Hier kannst du ziehen')).toBe(true);
    expect(FORM_OF_ADDRESS.test('Ziehen Sie die Spalte')).toBe(true);
    expect(FORM_OF_ADDRESS.test('in Ihrem Projekt')).toBe(true);
    expect(FORM_OF_ADDRESS.test('direkt und dienlich, sie bleiben')).toBe(false);
  });

  it('no placeholder texts', () => {
    for (const t of TIPS) {
      expect(`${t.short} ${t.long}`, t.id).not.toMatch(/TODO|lorem|xxx|platzhaltertext/i);
    }
  });

  it('checks say they never change anything', () => {
    for (const id of ['mengencheck', 'produktcheck', 'lv-qualitaet', 'kostenabgleich']) {
      expect(tipById(`block-${id}`)?.long, id).toMatch(/ändert (nichts|keine|keinen)/);
    }
  });

  it('a block that cannot run says Vorschau, geplant or läuft nicht, and why', () => {
    for (const b of BLOCKS.filter((x) => !x.available)) {
      const t = tipsAt(anchorFor.block(b.id))[0]!;
      if (isAiBlock(b.id)) {
        const state = AI_PROFILES[b.id].stage;
        expect(t.long, b.id).toMatch(state === 'vorschau' ? /Vorschau/ : /Geplant/);
        expect(t.short, b.id).toMatch(state === 'vorschau' ? /Vorschau/ : /Geplant/);
      } else {
        expect(t.long, b.id).toMatch(/läuft nicht|geplant/);
      }
    }
  });

  it('a retired block says it is no longer offered, short and long', () => {
    const retired = BLOCKS.filter((x) => x.retired);
    expect(retired.map((b) => b.id)).toEqual(['baustelleneinrichtung', 'geruest', 'stundenlohn']);
    for (const b of retired) {
      const t = tipsAt(anchorFor.block(b.id))[0]!;
      expect(t.short, b.id).toMatch(/^Wird nicht mehr angeboten/);
      expect(t.long, b.id).toMatch(/^Wird nicht mehr angeboten/);
    }
  });

  it('a replaced block names and links its successor', () => {
    for (const b of BLOCKS.filter((x) => x.replacedBy)) {
      const t = tipsAt(anchorFor.block(b.id))[0]!;
      const successors = blockById(b.replacedBy!)!;
      expect(t.long).toContain(successors.name);
      expect(t.more).toBe(anchorFor.block(successors.id));
    }
  });

  it('block tips carry the block name as title and its phase', () => {
    for (const b of BLOCKS) {
      const t = tipsAt(anchorFor.block(b.id))[0]!;
      expect(t.title).toBe(b.name);
      expect(t.track).toBe(b.phase);
    }
  });
});

describe('anchors', () => {
  it('ankerFuer builds the documented scheme', () => {
    expect(anchorFor.spur('mengen')).toBe('spur:mengen');
    expect(anchorFor.schritt('mengen', 'quellen')).toBe('schritt:mengen/quellen');
    expect(anchorFor.block('flaechengewerke')).toBe('block:flaechengewerke');
    expect(anchorFor.werkzeug('termine')).toBe('werkzeug:termine');
    expect(anchorFor.ansicht('matrix')).toBe('ansicht:matrix');
    expect(anchorFor.schalter('stapel')).toBe('schalter:stapel');
    expect(anchorFor.ki('vorschlaege')).toBe('ki:vorschlaege');
  });

  it('status and state accept display words', () => {
    expect(anchorFor.status('zu bestätigen')).toBe('status:zu-bestaetigen');
    expect(anchorFor.status('KI-Vorschlag')).toBe('status:ki-vorschlag');
    expect(anchorFor.status('geändert')).toBe('status:geaendert');
    expect(anchorFor.zustand('nicht angelegt')).toBe('zustand:nicht-angelegt');
    expect(anchorSlug(' Zu tun ')).toBe('zu-tun');
  });

  it('parses and validates', () => {
    expect(anchorParts('schritt:mengen/quellen')).toEqual({
      kind: 'schritt',
      name: 'mengen/quellen',
    });
    expect(anchorParts('quatsch:x')).toBeNull();
    expect(anchorParts('spur:')).toBeNull();
    expect(isAnchor('block:lv')).toBe(true);
    expect(isAnchor(42)).toBe(false);
    for (const t of TIPS) expect(isAnchor(t.target), t.id).toBe(true);
  });

  it('DOM ids are valid and unique per anchor', () => {
    const ids = new Set<string>();
    for (const t of TIPS) {
      const id = tipDomId(t.target);
      expect(id).toMatch(/^[a-z][a-z0-9_-]*$/i);
      ids.add(id);
    }
    expect(ids.size).toBe(new Set(TIPS.map((t) => t.target)).size);
    expect(popupDomId('spur:mengen')).not.toBe(tipDomId('spur:mengen'));
  });

  it('tippAria gives describedby, tooltip, popup and title ids', () => {
    const a = tipAria('block:lv');
    expect(a.describedBy).toBe(a.tooltipId);
    expect(a.popupTitleId).toBe(`${a.popupId}-titel`);
  });
});

describe('behaviour', () => {
  it('tippFuer returns the hover tip for the layout', () => {
    expect(tipFor('spur:mengen', 'stapel')?.id).toBe('spur-mengen');
    expect(tipFor('schalter:stapel', 'stapel')).not.toBeNull();
    expect(tipFor('schalter:stapel', 'reiter')).toBeNull();
    expect(tipFor('reiter:spuren', 'stapel')).toBeNull();
    expect(tipFor('gibt:es-nicht', 'stapel')).toBeNull();
  });

  it('tippFuer skips popup-only tips', () => {
    expect(tipsAt('ki:chat')[0]?.kind).toBe('erstbesuch');
    expect(tipFor('ki:chat', 'stapel')).toBeNull();
  });

  it('all off and per module off silence hover tips', () => {
    expect(tipFor('spur:mengen', 'stapel', true)).toBeNull();
    expect(tipFor('spur:mengen', 'stapel', { off: false, modulesOff: ['stapel'] })).toBeNull();
    expect(tipFor('lv:sperre', 'stapel', { off: false, modulesOff: ['stapel'] })).not.toBeNull();
  });

  it('erstbesuchTipp shows once per view', () => {
    const t = firstVisitTip('ansicht:matrix', [], false, { layout: 'stapel' });
    expect(t?.target).toBe('ansicht:matrix');
    expect(firstVisitTip('ansicht:matrix', ['ansicht:matrix'], false)).toBeNull();
  });

  it('erstbesuchTipp: never while an action runs, never a second popup', () => {
    expect(firstVisitTip('spur:mengen', [], false, { running: true })).toBeNull();
    expect(firstVisitTip('spur:mengen', [], false, { open: 'ansicht:lv' })).toBeNull();
    expect(firstVisitTip('spur:mengen', [], false, { open: 'spur:mengen' })).not.toBeNull();
  });

  it('erstbesuchTipp respects switches, layout and hover-only tips', () => {
    expect(firstVisitTip('spur:mengen', [], true)).toBeNull();
    expect(
      firstVisitTip('block:mengencheck', [], { off: false, modulesOff: ['mengencheck'] }),
    ).toBeNull();
    expect(firstVisitTip('ansicht:matrix', [], false, { layout: 'reiter' })).toBeNull();
    expect(firstVisitTip('lv:sperre', [], false)).toBeNull();
    expect(firstVisitTip('ki:chat', [], false)?.id).toBe('ki-chat');
  });

  it('every Spur, block and tool has a first-visit popup in both layouts', () => {
    for (const layout of ['stapel', 'reiter'] as const) {
      const views = new Set(firstVisitViews(layout));
      for (const p of PHASES) expect(views.has(anchorFor.spur(p.key))).toBe(true);
      for (const b of BLOCKS) expect(views.has(anchorFor.block(b.id))).toBe(true);
      expect(views.has('werkzeug:termine')).toBe(true);
    }
  });

  it('reduced motion removes fades but keeps the hover delay', () => {
    expect(tipTimings(true).showMs).toBe(0);
    expect(tipTimings(true).hideMs).toBe(0);
    expect(tipTimings(true).delayMs).toBe(tipTimings(false).delayMs);
  });

  it('module keys are listed with names and counts', () => {
    const modules = tipModules();
    const ids = modules.map((m) => m.id);
    for (const t of TIPS) expect(ids).toContain(t.module);
    expect(modules.find((m) => m.id === 'flaechen')?.name).toBe('Flächengewerke');
    expect(modules.find((m) => m.id === 'ki')?.count).toBeGreaterThanOrEqual(8);
  });
});

describe('Hilfe', () => {
  it('chapters hold every long text once', () => {
    const entries = helpChapters().flatMap((k) => k.entries);
    expect(entries.length).toBe(TIPS.length);
  });

  it('per layout, layout-only entries are left out', () => {
    const stapel = helpChapters('stapel').flatMap((k) => k.entries.map((e) => e.target));
    const tabs = helpChapters('reiter').flatMap((k) => k.entries.map((e) => e.target));
    expect(stapel).toContain('ansicht:matrix');
    expect(tabs).not.toContain('ansicht:matrix');
    expect(tabs).toContain('reiter:spuren');
  });

  it('steps and blocks are grouped by Spur', () => {
    const work = helpChapters().find((k) => k.id === 'arbeitsweise')!;
    expect(work.entries.find((e) => e.target === 'schritt:mengen/quellen')?.group).toBe(
      'LV-Erstellung',
    );
    const blocks = helpChapters().find((k) => k.id === 'bausteine')!;
    expect(blocks.entries.find((e) => e.target === 'block:raumliste')?.group).toBe(
      'In jedem Workflow',
    );
  });

  it('the old LV kinds are workflows of the LV-Erstellung, never a phase number of their own', () => {
    expect(tipById('spur-mengen')?.title).toBe('LV-Erstellung · Mengen');
    expect(tipById('schritt-mengen-quellen')?.title).toBe('Mengen · Quellen');
    const old = /\b0[3-9] (Produkte|Vorlagen|Mengen|Texte|Übergeordnet|Export|Lese-LV)|Spur (Mengen|Texte|Vorlagen|Produkte|Export)|Spur 0[1-9]|zentrale Spur/;
    for (const t of TIPS) expect(`${t.title} ${t.short} ${t.long}`, t.id).not.toMatch(old);
  });

  it('every „mehr“ target resolves in both layouts', () => {
    for (const layout of ['stapel', 'reiter'] as const) {
      for (const t of TIPS.filter((x) => fitsLayout(x, layout))) {
        expect(helpTarget(moreTarget(t), layout), `${t.id} → ${moreTarget(t)}`).not.toBeNull();
      }
    }
  });

  it('hilfeZiel finds chapter and entry', () => {
    expect(helpTarget('hilfe:ki')).toEqual({ chapter: 'ki', entry: null });
    expect(helpTarget('lv:handwert')).toEqual({ chapter: 'lv', entry: 'lv-handwert' });
    expect(helpTarget('gibt:nichts')).toBeNull();
  });
});
