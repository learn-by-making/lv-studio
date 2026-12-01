/**
 * The code pages of older text exchange files (0063): GAEB 90 and REB DA11 files from German AVA
 * programs come as DOS code page 850 („ASCII“/OEM) or as Windows-1252 („ANSI“) — both occur, and no
 * standard decides it for a reader. So a reader recognises the code page by its umlauts and says
 * which it took; a writer lets the planner choose. UTF-8 is taken where the bytes are valid UTF-8.
 *
 * The tables of the upper half (0x80–0xFF) were generated from Python's `cp850` and `cp1252`
 * codecs, not typed from memory. CP437 and CP850 agree on the German letters, so CP850 serves both.
 */

export type Charset = 'utf-8' | 'cp850' | 'windows-1252';

const ABOVE: Readonly<Record<'cp850' | 'windows-1252', string>> = {
  cp850:
    'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ ',
  'windows-1252':
    '€�‚ƒ„…†‡ˆ‰Š‹Œ�Ž��‘’“”•–—˜™š›œ�žŸ ¡¢£¤¥¦§¨©ª«¬­®¯°±²³´µ¶·¸¹º»¼½¾¿ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖ×ØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõö÷øùúûüýþÿ',
};

/** The German letters as bytes in each code page — the signal a reader counts. */
const UMLAUTS: Readonly<Record<'cp850' | 'windows-1252', readonly number[]>> = {
  cp850: [0x84, 0x94, 0x81, 0x8e, 0x99, 0x9a, 0xe1],
  'windows-1252': [0xe4, 0xf6, 0xfc, 0xc4, 0xd6, 0xdc, 0xdf],
};

function isUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export interface CharsetDetection {
  zeichensatz: Charset;
  /** Why, in a sentence for the report. */
  grund: string;
}

/**
 * Which code page the bytes are in: UTF-8 when valid, else the code page whose umlauts are more
 * frequent. A byte 0x81 (ü in CP850) is unassigned in Windows-1252, so it alone points to CP850.
 * No signal or a tie keeps Windows-1252, as LV-Studio read such files before.
 */
export function detectCharset(bytes: Uint8Array): CharsetDetection {
  let hoch = 0;
  for (const b of bytes) if (b >= 0x80) hoch += 1;
  if (hoch === 0) return { zeichensatz: 'utf-8', grund: 'nur ASCII-Zeichen' };
  if (isUtf8(bytes)) return { zeichensatz: 'utf-8', grund: 'gültiges UTF-8' };
  const countOf = (list: readonly number[]) => bytes.reduce((n, b) => n + (list.includes(b) ? 1 : 0), 0);
  const oem = countOf(UMLAUTS.cp850);
  const ansi = countOf(UMLAUTS['windows-1252']);
  if (bytes.includes(0x81) || oem > ansi) {
    return { zeichensatz: 'cp850', grund: `${oem} Umlaut(e) als DOS-Codepage 850 erkannt` };
  }
  return {
    zeichensatz: 'windows-1252',
    grund: ansi > 0 ? `${ansi} Umlaut(e) als Windows-1252 erkannt` : 'kein Umlaut erkennbar — als Windows-1252 gelesen',
  };
}

export function decode(bytes: Uint8Array, zs: Charset): string {
  if (zs === 'utf-8') return new TextDecoder('utf-8').decode(bytes);
  const table = ABOVE[zs];
  let out = '';
  for (const b of bytes) out += b < 0x80 ? String.fromCharCode(b) : (table[b - 0x80] as string);
  return out;
}

/**
 * The text as bytes of a code page. A character the code page lacks becomes „?“ and is counted —
 * the file then says something other than the text, and the planner should know.
 */
export function encode(text: string, zs: Charset): { bytes: Uint8Array; fehlend: string[] } {
  if (zs === 'utf-8') return { bytes: new TextEncoder().encode(text), fehlend: [] };
  const table = ABOVE[zs];
  const missing = new Set<string>();
  const out: number[] = [];
  for (const z of text) {
    const c = z.codePointAt(0) as number;
    if (c < 0x80) {
      out.push(c);
      continue;
    }
    const i = table.indexOf(z);
    if (i >= 0 && z !== '�') out.push(0x80 + i);
    else {
      out.push(0x3f);
      missing.add(z);
    }
  }
  return { bytes: new Uint8Array(out), fehlend: [...missing] };
}

export const CHARSET_NAME: Readonly<Record<Charset, string>> = {
  'utf-8': 'UTF-8',
  cp850: 'DOS-Codepage 850 (ASCII/OEM)',
  'windows-1252': 'Windows-1252 (ANSI)',
};
