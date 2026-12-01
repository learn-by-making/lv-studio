import { describe, expect, it } from 'vitest';
import { decode, detectCharset, encode } from './charset.js';

const TEXT = 'Flur Süd, Büro Öst, Maßband ÄÜöäüß';

describe('code pages of DA11 and GAEB 90 files (0063)', () => {
  it('writes and reads back both code pages; the bytes are the code page’s own', () => {
    const oem = encode(TEXT, 'cp850');
    expect(oem.fehlend).toEqual([]);
    expect([...oem.bytes]).toContain(0x81); // ü in CP850
    expect([...oem.bytes]).toContain(0xe1); // ß in CP850
    expect(decode(oem.bytes, 'cp850')).toBe(TEXT);
    const ansi = encode(TEXT, 'windows-1252');
    expect([...ansi.bytes]).toContain(0xfc); // ü in Windows-1252
    expect(decode(ansi.bytes, 'windows-1252')).toBe(TEXT);
  });

  it('recognises the code page by its umlauts and says why', () => {
    expect(detectCharset(encode(TEXT, 'cp850').bytes)).toMatchObject({ zeichensatz: 'cp850' });
    expect(detectCharset(encode(TEXT, 'windows-1252').bytes)).toMatchObject({ zeichensatz: 'windows-1252' });
    expect(detectCharset(new TextEncoder().encode(TEXT))).toMatchObject({ zeichensatz: 'utf-8' });
    expect(detectCharset(new TextEncoder().encode('Flur 1'))).toEqual({ zeichensatz: 'utf-8', grund: 'nur ASCII-Zeichen' });
    // A lone ö of CP850 (0x94) without any 0x81: still more OEM than ANSI umlauts.
    expect(detectCharset(new Uint8Array([0x46, 0x94, 0x6e]))).toMatchObject({ zeichensatz: 'cp850' });
    expect(detectCharset(encode(TEXT, 'cp850').bytes).grund).toContain('DOS-Codepage 850');
  });

  it('a character the code page lacks becomes „?“ and is named', () => {
    const r = encode('Preis 12 €', 'cp850');
    expect(new TextDecoder().decode(r.bytes)).toBe('Preis 12 ?');
    expect(r.fehlend).toEqual(['€']);
    expect(encode('Preis 12 €', 'windows-1252').fehlend).toEqual([]);
  });
});
