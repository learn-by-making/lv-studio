import {
  kindOf,
  longTextOf,
  quantityOrNull,
  type Position,
  shortTextOf,
  type Title,
} from '@lv-studio/lv-model';
import type { AvaFile, FileTitle } from '@lv-studio/rueckimport';
import { textHash } from './fingerprint.js';
import { CONTENT_FORMAT, type ContentPosition, type LvContent } from './types.js';

/**
 * The full content of an exchanged LV (decision 0048) — the base of the
 * three-way comparison. Recorded with every dispatch from 0048 on, and with
 * every file read as „bearbeitetes LV“ (so the next return is compared with
 * what the AVA had, not with an older dispatch).
 */

/** The LV as sent: live positions, the titles that hold them. */
export function lvContent(positions: readonly Position[], titles: readonly Title[]): LvContent {
  const live = positions.filter((p) => !p.flags.isRemoved);
  return {
    format: CONTENT_FORMAT,
    quelle: 'lv',
    titel: titles
      .filter((t) => live.some((p) => p.title === t.key))
      .map((t) => ({ key: t.key, name: t.name })),
    positionen: live.map((p) => {
      const longText = longTextOf(p);
      return {
        oz: p.oz,
        key: p.key,
        titel: p.title,
        art: String(kindOf(p)),
        ...(p.alternativeGroup ? { wahlGruppe: p.alternativeGroup } : {}),
        kurztext: shortTextOf(p),
        langtext: longText,
        langtextHash: textHash(longText),
        menge: quantityOrNull(p),
        einheit: p.unit,
        ep: p.unitPrice,
        ...(p.manual !== true ? { erzeugt: true } : {}),
      };
    }),
  };
}

/**
 * A file as our reader read it. The kind is `null`: the reader reads none
 * (open question 2 of 21 Oct) — that is the reader's limit, not the file's.
 * A second item with the same OZ is left out, as everywhere.
 */
export function contentFromFile(file: AvaFile, titleValue: readonly FileTitle[]): LvContent {
  const positionList: ContentPosition[] = file.positionen
    .filter((p) => !p.doppelt)
    .map((p) => ({
      oz: p.oz,
      titel: p.titel,
      art: null,
      kurztext: p.kurztext,
      langtext: p.langtext,
      langtextHash: textHash(p.langtext),
      menge: p.menge,
      einheit: p.einheit,
      ep: p.ep,
    }));
  return {
    format: CONTENT_FORMAT,
    quelle: 'datei',
    titel: titleValue.map((t) => ({ key: t.key, name: t.name })),
    positionen: positionList,
  };
}
