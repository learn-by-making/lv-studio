import { beforeEach, describe, expect, it } from 'vitest';
import {
  detachAll,
  asTablesText,
  pinned,
  pinAll,
  discardCopy,
  readPinned,
  writeCopy,
  placeSlipKind,
  placeSlipMode,
  slipId,
  slipGrid,
} from './pinned.js';

beforeEach(() => {
  detachAll();
  placeSlipKind('rand');
  placeSlipMode('original', () => null, '');
  discardCopy();
});

describe('Zettel: angeheftete Positionstexte', () => {
  it('liest die erste Fassung (eine Liste von Schlüsseln) als Zettel aus diesem LV', () => {
    expect(readPinned(['a', 7, 'b'])).toEqual({ art: 'rand', sicht: 'karten', modus: 'original', zettel: [{ quelle: 'dieses', key: 'a' }, { quelle: 'dieses', key: 'b' }] });
    expect(readPinned({ art: 'quer', zettel: [{ quelle: 's1', key: 'k', x: 'x', y: 4 }] }).zettel).toEqual([
      { quelle: 's1', key: 'k', x: undefined, y: 4, w: undefined, h: undefined, kopie: undefined },
    ]);
  });

  it('mehrere auf einmal öffnen das eigene Fenster; einer allein lässt die Wahl, wie sie ist', () => {
    pinAll(['a']);
    expect(pinned().art).toBe('rand');
    pinAll(['b', 'c'], 'spur-2');
    expect(pinned().art).toBe('fenster');
    expect(pinned().zettel.map(slipId)).toEqual(['spur-2|b', 'spur-2|c', 'dieses|a']);
  });

  it('Kopie friert den Text ein und wird frei bearbeitet; das Original bleibt, wie es ist', () => {
    pinAll(['a']);
    placeSlipMode('kopie', () => ({ oz: '01.0010', kurz: 'K', lang: 'Original' }), '03.11.26');
    expect(pinned().zettel[0]?.kopie).toEqual({ oz: '01.0010', kurz: 'K', lang: 'Original', am: '03.11.26' });
    writeCopy('dieses|a', 'Bearbeitet');
    placeSlipMode('original', () => null, '');
    placeSlipMode('kopie', () => ({ oz: '', kurz: '', lang: 'neu gelesen' }), 'später');
    // A copy is kept until it is thrown away.
    expect(pinned().zettel[0]?.kopie?.lang).toBe('Bearbeitet');
  });

  it('Raster: so viele Spalten, wie in die Fläche passen, mindestens eine', () => {
    expect(slipGrid(3, { x: 10, y: 20, w: 700, h: 600 }, { w: 320, h: 240 })).toEqual([
      { x: 10, y: 20 },
      { x: 342, y: 20 },
      { x: 10, y: 272 },
    ]);
    expect(slipGrid(2, { x: 0, y: 0, w: 100, h: 100 }, { w: 320, h: 240 }).map((l) => l.x)).toEqual([0, 0]);
  });

  it('Tabellentext für Excel: ein Langtext mit Zeilenumbruch und Anführungszeichen bleibt eine Zelle', () => {
    expect(asTablesText([['OZ', 'Langtext'], ['01.0010', 'Zeile 1\nZeile "2"']])).toBe('OZ\tLangtext\r\n01.0010\t"Zeile 1\nZeile ""2"""');
  });
});
