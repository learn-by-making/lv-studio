import { describe, expect, it } from 'vitest';
import {
  addReply,
  changeComment,
  commentAt,
  commentCounts,
  commentsCsv,
  commentTitle,
  filteredComments,
  germanDate,
  makeComment,
  nextCommentNumber,
  openShownCount,
  removeComment,
  resolveShownComments,
  setCommentStatus,
  type TextComment,
} from './comment.js';
import {
  canRedo,
  EMPTY_MARKINGS,
  isUnsaved,
  markSaved,
  record,
  redo,
  startHistory,
  undo,
  withComments,
} from './history.js';
import {
  type MarkingFile,
  markingFileMismatch,
  readMarkingFile,
  writeMarkingFile,
} from './marking-file.js';
import { selectText, type TextRun, textLines, textRuns } from './text-select.js';

/** Fictional: the Baubeschreibung Kita Lindenhof, page 12. */
const QUOTE = 'Die CM-Messung ist je angefangene 200 m² durchzuführen';

const highlight = makeComment([], {
  id: 'k1',
  art: 'hervorheben',
  seite: 12,
  zitat: QUOTE,
  rechtecke: [{ x0: 100, y0: 600, x1: 400, y1: 612 }],
  kuerzel: 'JA',
  datum: '2026-12-08',
  text: 'Abweichung zu LV 1.01.0010: dort „je 200 m²“ ohne „angefangene“.',
});
const underline = makeComment([highlight], {
  id: 'k2',
  art: 'unterstreichen',
  seite: 12,
  zitat: 'Sockelausbildung in Nassräumen als Hohlkehle h = 100 mm',
  rechtecke: [{ x0: 100, y0: 500, x1: 380, y1: 512 }],
  kuerzel: 'JA',
  datum: '2026-12-08',
});
const note = makeComment([highlight, underline], {
  id: 'k3',
  art: 'notiz',
  seite: 3,
  punkt: { x: 50, y: 700 },
  kuerzel: '',
  datum: '2026-12-09',
});

describe('Kommentare: Nummer, Titel, Status, Antworten', () => {
  it('nummeriert fortlaufend; eine gelöschte Nummer wird nicht wieder vergeben', () => {
    expect([highlight.nummer, underline.nummer, note.nummer]).toEqual([1, 2, 3]);
    const rest = removeComment([highlight, underline, note], 'k3');
    expect(nextCommentNumber(rest)).toBe(3);
    expect(nextCommentNumber(removeComment([highlight, underline, note], 'k2'))).toBe(4);
  });

  it('der Titel sind die ersten Wörter des Zitats; ohne Zitat Art und Nummer', () => {
    expect(highlight.titel).toBe('Die CM-Messung ist je angefangene 200 …');
    expect(commentTitle('unterstreichen', 'Hohlkehle h = 100 mm', 2)).toBe('Hohlkehle h = 100 mm');
    expect(note.titel).toBe('Notiz 3');
    expect(
      commentTitle(
        'hervorheben',
        'Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichenhersteller',
        1,
      ),
    ).toBe('Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichenhersteller');
  });

  it('ohne Kürzel bleibt das Kürzel leer, es wird keins erfunden', () => {
    expect(note.kuerzel).toBe('');
    expect(highlight.status).toBe('offen');
  });

  it('Status, Antworten und Zählung für den Filter', () => {
    let list: readonly TextComment[] = [highlight, underline, note];
    list = setCommentStatus(list, 'k2', 'erledigt');
    list = addReply(list, 'k1', {
      text: '  Mit der Bauleitung geklärt. ',
      kuerzel: 'MB',
      datum: '2026-12-09',
    });
    expect(addReply(list, 'k1', { text: '   ', kuerzel: 'MB', datum: '2026-12-09' })).toBe(list);
    expect(list[0]?.antworten).toEqual([
      { text: 'Mit der Bauleitung geklärt.', kuerzel: 'MB', datum: '2026-12-09' },
    ]);
    expect(commentCounts(list)).toEqual({ alle: 3, offen: 2, erledigt: 1 });
    expect(filteredComments(list, 'erledigt').map((c) => c.id)).toEqual(['k2']);
    // reading order: page 3 before page 12, on a page from the top
    expect(filteredComments(list, 'alle').map((c) => c.id)).toEqual(['k3', 'k1', 'k2']);
    expect(changeComment(list, 'k1', (c) => ({ ...c, titel: 'CM-Messung' }))[0]?.titel).toBe(
      'CM-Messung',
    );
  });

  it('findet den Kommentar unter dem Zeiger: im Rechteck oder nahe am Punkt', () => {
    const list = [highlight, underline, note];
    expect(commentAt(list, 12, { x: 200, y: 605 }, 1, 8)).toBe('k1');
    expect(commentAt(list, 12, { x: 200, y: 560 }, 1, 8)).toBeNull();
    expect(commentAt(list, 3, { x: 55, y: 703 }, 1, 8)).toBe('k3');
    expect(commentAt(list, 4, { x: 55, y: 703 }, 1, 8)).toBeNull();
  });

  it('Datum deutsch', () => {
    expect(germanDate('2026-12-08')).toBe('08.12.2026');
  });
});

describe('Kommentare: Rückgängig über die eine Geschichte', () => {
  it('Anlegen, Antworten, Erledigt sind Schritte; sie zählen als ungespeichert', () => {
    let h = startHistory();
    h = record(h, withComments(h.present, [highlight]));
    h = record(
      h,
      withComments(
        h.present,
        addReply(h.present.comments, 'k1', { text: 'ok', kuerzel: 'JA', datum: '2026-12-08' }),
      ),
    );
    h = record(h, withComments(h.present, setCommentStatus(h.present.comments, 'k1', 'erledigt')));
    expect(isUnsaved(h)).toBe(true);
    h = markSaved(h);
    expect(isUnsaved(h)).toBe(false);
    h = undo(h);
    expect(h.present.comments[0]?.status).toBe('offen');
    expect(isUnsaved(h)).toBe(true);
    h = undo(h);
    expect(h.present.comments[0]?.antworten).toEqual([]);
    h = undo(h);
    expect(h.present.comments).toEqual([]);
    expect(canRedo(h)).toBe(true);
    h = redo(redo(redo(h)));
    expect(h.present.comments[0]?.status).toBe('erledigt');
    expect(withComments(EMPTY_MARKINGS, EMPTY_MARKINGS.comments)).toBe(EMPTY_MARKINGS);
  });
});

describe('„alle als erledigt markieren“ (14.12.2026)', () => {
  const list = setCommentStatus([highlight, underline, note], 'k2', 'erledigt');

  it('setzt jeden offenen Kommentar, den der Filter zeigt, auf erledigt; die anderen bleiben, wie sie sind', () => {
    expect(openShownCount(list, 'alle')).toBe(2);
    expect(openShownCount(list, 'offen')).toBe(2);
    const all = resolveShownComments(list, 'alle');
    expect(all.map((c) => [c.id, c.status])).toEqual([
      ['k1', 'erledigt'],
      ['k2', 'erledigt'],
      ['k3', 'erledigt'],
    ]);
    // the done one is the same object, nothing else of a comment changes
    expect(all[1]).toBe(list[1]);
    expect({ ...all[0], status: 'offen' }).toEqual(list[0]);
    expect(resolveShownComments(list, 'offen').map((c) => c.status)).toEqual(['erledigt', 'erledigt', 'erledigt']);
    expect(commentCounts(all)).toEqual({ alle: 3, offen: 0, erledigt: 3 });
  });

  it('ohne offenen Kommentar im Filter: nichts zu tun, dieselbe Liste (kein Schritt)', () => {
    expect(openShownCount(list, 'erledigt')).toBe(0);
    expect(resolveShownComments(list, 'erledigt')).toBe(list);
    const done = resolveShownComments(list, 'alle');
    expect(openShownCount(done, 'alle')).toBe(0);
    expect(resolveShownComments(done, 'alle')).toBe(done);
    expect(resolveShownComments([], 'alle')).toEqual([]);
  });

  it('ist ein Schritt der einen Geschichte: Rückgängig holt alle wieder offen', () => {
    let h = record(startHistory(), withComments(startHistory().present, list));
    h = record(h, withComments(h.present, resolveShownComments(h.present.comments, 'alle')));
    expect(commentCounts(h.present.comments).offen).toBe(0);
    h = undo(h);
    expect(h.present.comments.map((c) => c.status)).toEqual(['offen', 'erledigt', 'offen']);
  });
});

describe('Kommentare als CSV', () => {
  it('Semikolon, UTF-8 mit BOM, die Spalten der Liste; Antworten in einer Zelle', () => {
    const list = addReply([highlight, note], 'k1', {
      text: 'Geklärt; bleibt so.',
      kuerzel: 'MB',
      datum: '2026-12-09',
    });
    const csv = commentsCsv(list);
    expect(
      csv.startsWith(
        '﻿Nr.;Seite;Art;Titel;zitierter Text;Kommentar;Kürzel;Datum;Status;Antworten\r\n',
      ),
    ).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[1]).toBe('3;3;Notiz;Notiz 3;;;;09.12.2026;offen;');
    expect(lines[2]).toContain(
      `1;12;Hervorheben;Die CM-Messung ist je angefangene 200 …;${QUOTE};`,
    );
    expect(lines[2]).toContain(';JA;08.12.2026;offen;"MB, 09.12.2026: Geklärt; bleibt so."');
  });
});

describe('Markierungsdatei Fassung 2: Kommentare', () => {
  const replied = addReply(
    [highlight, setCommentStatus([underline], 'k2', 'erledigt')[0] as TextComment, note],
    'k1',
    { text: 'Geklärt.', kuerzel: '', datum: '2026-12-09' },
  );
  const file: MarkingFile = {
    pdf: { name: 'Baubeschreibung.pdf', pages: 86 },
    state: { ...EMPTY_MARKINGS, comments: replied },
  };

  it('schreibt und liest die Kommentare ohne Verlust', () => {
    const text = writeMarkingFile(file);
    const json = JSON.parse(text) as { version: number; comments: Record<string, unknown>[] };
    expect(json.version).toBe(4);
    expect(json.comments[0]).toMatchObject({
      id: 'k1',
      number: 1,
      kind: 'hervorheben',
      page: 12,
      quote: QUOTE,
      rects: [[100, 600, 400, 612]],
      initials: 'JA',
      date: '2026-12-08',
      status: 'offen',
    });
    expect(json.comments[2]).toMatchObject({ kind: 'notiz', point: [50, 700], initials: '' });
    expect(json.comments[2]).not.toHaveProperty('quote');
    const r = readMarkingFile(text);
    if (!r.ok) throw new Error(r.reason);
    expect(r.file.state.comments).toEqual(replied);
    expect(writeMarkingFile(r.file)).toBe(text);
  });

  it('liest Fassung 1 (mit leerer Kommentarliste) weiter', () => {
    const v1 = {
      format: 'lvstudio-markierungen',
      version: 1,
      pdf: { name: 'Grundriss EG.pdf', pages: 4 },
      calibrations: [],
      markings: [],
      comments: [],
    };
    const r = readMarkingFile(JSON.stringify(v1));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.file.state.comments).toEqual([]);
    const without = readMarkingFile(JSON.stringify({ ...v1, comments: undefined }));
    expect(without.ok).toBe(true);
  });

  it('weist falsche Kommentare mit einem deutschen Satz ab, ohne zu werfen', () => {
    const base = JSON.parse(writeMarkingFile(file)) as Record<string, unknown>;
    const comments = base.comments as Record<string, unknown>[];
    const reason = (cs: unknown) => {
      const r = readMarkingFile(JSON.stringify({ ...base, comments: cs }));
      return r.ok ? '' : r.reason;
    };
    expect(reason([{ ...comments[0], kind: 'kringel' }])).toContain(
      '„kringel“ ist als kind unbekannt',
    );
    expect(reason([{ ...comments[0], status: 'geprüft' }])).toContain(
      '„geprüft“ ist als status unbekannt',
    );
    expect(reason([{ ...comments[0], rects: [] }])).toContain('„rects“');
    expect(reason([{ ...comments[0], rects: [[1, 2, 3]] }])).toContain('[x0, y0, x1, y1]');
    expect(reason([{ ...comments[2], point: undefined }])).toContain('ohne „point“');
    expect(reason([{ ...comments[0], date: '8.12.2026' }])).toContain('JJJJ-MM-TT');
    expect(reason([{ ...comments[0], number: 0 }])).toContain('keine ganze Zahl über 0');
    expect(reason([comments[0], { ...comments[1], number: 1 }])).toContain(
      'Kommentarnummer 1 steht zweimal',
    );
    expect(reason([comments[0], { ...comments[1], id: 'k1' }])).toContain('zweimal');
    expect(reason([{ ...comments[0], replies: [{ text: 1 }] }])).toContain('Antwort');
    expect(reason('x')).toContain('„comments“');
  });

  it('nennt Kommentare auf Seiten, die die PDF nicht hat', () => {
    expect(markingFileMismatch(file, 'Baubeschreibung.pdf', 10)).toEqual([
      'Die Datei kennt 86 Seiten, diese PDF hat 10.',
      '2 Kommentare liegen auf Seiten, die diese PDF nicht hat; sie bleiben erhalten, werden aber nicht gezeigt.',
    ]);
  });
});

describe('Text auswählen', () => {
  // Two lines of a fictional page, 10 pt, each run's width 5 pt per character.
  const run = (text: string, x: number, y: number): TextRun => ({
    text,
    x,
    y,
    width: text.length * 5,
    height: 10,
  });
  const runs = [
    run('2.2 Die CM-Messung ist', 100, 600),
    run('je angefangene 200 m²', 220, 600),
    run('durchzuführen und zu', 100, 585),
  ];

  it('ordnet Läufe zu Zeilen von oben nach unten, links nach rechts', () => {
    const lines = textLines([...runs].reverse());
    expect(lines.map((l) => l.runs.map((r) => r.text).join('|'))).toEqual([
      '2.2 Die CM-Messung ist|je angefangene 200 m²',
      'durchzuführen und zu',
    ]);
  });

  it('wählt zwischen Start und Ende in Lesereihenfolge, über zwei Zeilen, ein Rechteck je Zeile', () => {
    // from before „Die“ (x 120) to after „durchzuführen“ (13 characters from 100: up to 165)
    const s = selectText(runs, { x: 119, y: 603 }, { x: 166, y: 588 });
    expect(s?.text).toBe('Die CM-Messung ist je angefangene 200 m² durchzuführen');
    expect(s?.rects).toHaveLength(2);
    expect(s?.rects[0]).toMatchObject({ x0: 120, x1: 325 });
    expect(s?.rects[1]).toMatchObject({ x0: 100, x1: 165 });
    // backwards gives the same
    expect(selectText(runs, { x: 166, y: 588 }, { x: 119, y: 603 })?.text).toBe(s?.text);
  });

  it('ein Klick ohne Ziehen oder nur Leerraum wählt nichts; ohne Text nichts', () => {
    expect(selectText(runs, { x: 130, y: 603 }, { x: 131, y: 603 })).toBeNull();
    expect(selectText([], { x: 0, y: 0 }, { x: 100, y: 100 })).toBeNull();
  });

  it('verteilt die Breite eines Laufs nach den Zeichenbreiten der Schrift, wenn der Betrachter sie misst', () => {
    // „il“ + „MM“: narrow letters first; measured, the caret after „il“ lies far left of the middle
    const r: TextRun = { text: 'ilMM', x: 0, y: 0, width: 100, height: 10, font: 'serif' };
    const measure = (ch: string) => (ch === 'M' ? 9 : 3);
    expect(selectText([r], { x: -1, y: 3 }, { x: 20, y: 3 }, measure)?.text).toBe('il');
    expect(selectText([r], { x: -1, y: 3 }, { x: 20, y: 3 })?.text).toBe('i');
    expect(selectText([r], { x: -1, y: 3 }, { x: 20, y: 3 }, measure)?.rects[0]?.x1).toBeCloseTo(25, 6);
  });

  it('nimmt aus pdf.js nur waagerechten Text mit Breite', () => {
    expect(
      textRuns([
        { str: 'Vorbemerkungen', transform: [13, 0, 0, 13, 72, 760], width: 104, height: 13, fontName: 'g_d0_f1' },
        { str: 'gedreht', transform: [0, 10, -10, 0, 30, 400], width: 40, height: 10 },
        { str: '', transform: [10, 0, 0, 10, 0, 0], width: 0, height: 10 },
      ], { g_d0_f1: { fontFamily: 'serif' } }),
    ).toEqual([{ text: 'Vorbemerkungen', x: 72, y: 760, width: 104, height: 13, font: 'serif' }]);
  });
});
