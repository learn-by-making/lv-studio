/**
 * Recognising exchange formats on import — without reading them.
 *
 * Only GAEB DA XML is read (by `packages/gaeb`, unvalidated). GAEB 90 and
 * GAEB 2000 are recognised so the planner gets a clear sentence instead of
 * „keine gültige XML-Datei"; their specifications are not among the public
 * downloads of the GAEB (own research, 22.10.2026), so nothing
 * here parses them and nothing writes them.
 *
 * Signatures, and where each is documented:
 *  - extension letter + phase: `.D8x` = GAEB 1990, `.P8x` = GAEB DA 2000,
 *    `.X8x` = GAEB DA XML — the GAEB's own Datenaustausch-FAQ;
 *  - GAEB 2000 content: elements wrapped in `#begin[…]` / `#end[…]` —
 *    secondary source (Dangl IT, „The GAEB data formats in detail");
 *  - GAEB 90 content: lines of exactly 80 characters, two-digit line type at
 *    the start, six-digit line number at the end — the same secondary source.
 * Content signatures from a secondary source are reported as such in the
 * evidence. ÖNORM A 2063 / B 2063 have no publicly documented signature we
 * could cite; they are **not** detected (open question).
 */

export type ExchangeFormat = 'gaeb-xml' | 'gaeb-90' | 'gaeb-2000' | 'unbekannt';

export interface FormatDetection {
  format: ExchangeFormat;
  /** „83" when the extension or the content says so. */
  phase: string | null;
  /** Whether this app can read it (GAEB DA XML only, unvalidated). */
  lesbar: boolean;
  /** The sentence for the planner. */
  meldung: string;
  /** What the verdict rests on. Never empty. */
  belege: { label: string; value: string }[];
}

const FORMAT_NAME: Record<Exclude<ExchangeFormat, 'unbekannt'>, string> = {
  'gaeb-xml': 'GAEB DA XML',
  'gaeb-90': 'GAEB 90',
  'gaeb-2000': 'GAEB 2000',
};

const LETTER: Record<string, Exclude<ExchangeFormat, 'unbekannt'>> = {
  D: 'gaeb-90',
  P: 'gaeb-2000',
  X: 'gaeb-xml',
};

/** `.D83` → GAEB 90, phase 83. */
export function formatFromExtension(
  fileName: string,
): { format: Exclude<ExchangeFormat, 'unbekannt'>; phase: string; endung: string } | null {
  const m = /\.([DPX])(8\d)$/i.exec(fileName.trim());
  if (!m) return null;
  return {
    format: LETTER[(m[1] as string).toUpperCase()] as Exclude<ExchangeFormat, 'unbekannt'>,
    phase: m[2] as string,
    endung: `.${(m[1] as string).toUpperCase()}${m[2]}`,
  };
}

function textFromBytes(content: string | Uint8Array): string {
  if (typeof content === 'string') return content;
  // Latin-1 keeps every byte as one character: enough for signatures, no decoding guess.
  let out = '';
  const n = Math.min(content.length, 64 * 1024);
  for (let i = 0; i < n; i += 1) out += String.fromCharCode(content[i] as number);
  return out;
}

/** Content signature, or `null`. */
export function formatFromContent(content: string | Uint8Array): {
  format: Exclude<ExchangeFormat, 'unbekannt'>;
  beleg: string;
  sekundaer: boolean;
} | null {
  const text = textFromBytes(content).replace(/^﻿/, '');
  const header = text.slice(0, 4096);
  if (/<GAEB[\s>]/.test(header) && /GAEB_DA_XML/.test(header)) {
    return {
      format: 'gaeb-xml',
      beleg: 'Wurzelelement <GAEB> mit Namensraum GAEB_DA_XML',
      sekundaer: false,
    };
  }
  if (/#begin\[/i.test(header)) {
    return { format: 'gaeb-2000', beleg: 'Schlüsselwort „#begin[" im Kopf', sekundaer: true };
  }
  const lines = text
    .split(/\r?\n/)
    .filter((z) => z !== '')
    .slice(0, 20);
  if (
    lines.length >= 2 &&
    lines.every((z) => z.length === 80 && /^\d{2}/.test(z) && /\d{6}$/.test(z))
  ) {
    return {
      format: 'gaeb-90',
      beleg: `${lines.length} Zeilen zu je 80 Zeichen, Satzart vorn, sechsstellige Zeilennummer hinten`,
      sekundaer: true,
    };
  }
  return null;
}

const NOT_FREE = 'Lesen nicht unterstützt, Spezifikation nicht frei verfügbar';

export function detectFormat(fileName: string, content: string | Uint8Array): FormatDetection {
  const extension = formatFromExtension(fileName);
  const contentFormat = formatFromContent(content);
  const evidenceList: FormatDetection['belege'] = [];
  if (extension)
    evidenceList.push({
      label: 'Dateiendung',
      value: `${extension.endung} (${FORMAT_NAME[extension.format]}, laut GAEB-FAQ)`,
    });
  else
    evidenceList.push({
      label: 'Dateiendung',
      value: fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.')) : 'keine',
    });
  if (contentFormat) {
    evidenceList.push({
      label: 'Inhalt',
      value: `${contentFormat.beleg}${contentFormat.sekundaer ? ' (Signatur aus Sekundärquelle, nicht aus der Spezifikation)' : ''}`,
    });
  } else {
    evidenceList.push({ label: 'Inhalt', value: 'keine bekannte Signatur' });
  }

  // The content wins over the name: a renamed file is what it contains.
  const format = contentFormat?.format ?? extension?.format ?? 'unbekannt';
  const phase = extension?.phase ?? null;
  if (extension && contentFormat && extension.format !== contentFormat.format) {
    evidenceList.push({
      label: 'Widerspruch',
      value: `Endung sagt ${FORMAT_NAME[extension.format]}, Inhalt ${FORMAT_NAME[contentFormat.format]} — der Inhalt gilt`,
    });
  }

  if (format === 'unbekannt') {
    return {
      format,
      phase: null,
      lesbar: false,
      meldung:
        'Format nicht erkannt. Gelesen wird GAEB DA XML; GAEB 90 und GAEB 2000 werden erkannt, ÖNORM-Dateien nicht.',
      belege: evidenceList,
    };
  }
  const name = `${FORMAT_NAME[format]}${phase ? ` (${format === 'gaeb-90' ? 'D' : format === 'gaeb-2000' ? 'P' : 'X'}${phase})` : ''}`;
  if (format === 'gaeb-xml') {
    return {
      format,
      phase,
      lesbar: true,
      meldung: `Format erkannt: ${name} — wird mit dem eigenen GAEB-Leser gelesen, an Dateien aus einem AVA-Programm geprüft`,
      belege: evidenceList,
    };
  }
  return {
    format,
    phase,
    lesbar: false,
    meldung: `Format erkannt: ${name} — ${NOT_FREE}`,
    belege: evidenceList,
  };
}
