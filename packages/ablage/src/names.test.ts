import { describe, expect, it } from 'vitest';
import { extensionOf, normalisePath, pathPart, dayFromText, timestampOf } from './names.js';

describe('pfadteil', () => {
  it('schreibt Umlaute und ß um', () => {
    expect(pathPart('Fußbodenaufbau Größe Übergänge')).toBe('Fussbodenaufbau_Groesse_Uebergaenge');
    expect(pathPart('ÄÖÜ äöü')).toBe('AeOeUe_aeoeue');
  });

  it('entfernt Akzente und Sonderzeichen, ohne Wörter zu verlieren', () => {
    expect(pathPart('Café Erdgeschoss*')).toBe('Cafe_Erdgeschoss');
    expect(pathPart('  Plan  (Index C)  ')).toBe('Plan_-Index_C');
  });

  it('enthält nur ASCII-Zeichen, die jeder Server verträgt', () => {
    expect(pathPart('Wände & Decken – 2. OG „Nord“ / Süd: 50%')).toMatch(/^[A-Za-z0-9._-]+$/);
  });

  it('wird nie leer und meidet reservierte Windows-Namen', () => {
    expect(pathPart('***')).toBe('ohne_Namen');
    expect(pathPart('CON')).toBe('CON_');
    expect(pathPart('nul.txt')).toBe('nul.txt_');
  });

  it('kürzt auf die Höchstlänge', () => {
    expect(pathPart('a'.repeat(100), 20)).toHaveLength(20);
  });
});

describe('Datum und Pfad', () => {
  it('nimmt ein reines Datum, wie es geschrieben ist', () => {
    expect(dayFromText('2026-10-14')).toBe('2026-10-14');
    expect(dayFromText('kein Datum')).toBeNull();
    expect(dayFromText(undefined)).toBeNull();
  });

  it('bildet den Zeitstempel einer Sicherung in Ortszeit', () => {
    expect(timestampOf(new Date(2026, 9, 21, 9, 5))).toBe('2026-10-21_0905');
  });

  it('normalisiert Endungen und Pfade', () => {
    expect(extensionOf('.X83')).toBe('x83');
    expect(extensionOf('')).toBe('dat');
    expect(normalisePath('.\\01_Grundlagen\\\\Plaene/a.pdf')).toBe('01_Grundlagen/Plaene/a.pdf');
  });
});
