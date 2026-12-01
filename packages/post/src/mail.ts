import { readEml } from './mime/eml.js';
import { isCfb } from './msg/cfb.js';
import { readMsg } from './msg/msg.js';
import type { MailReadResult, Mail } from './types.js';

/** Endings this package reads as mails. */
export const MAIL_EXTENSION = ['eml', 'msg'] as const;

export function isMailFile(name: string): boolean {
  return /\.(eml|msg)$/i.test(name);
}

/**
 * Read a mail file: a compound file (by its signature, whatever the name) is
 * an Outlook .msg, everything else is read as .eml. Never throws.
 */
export function readMail(bytes: Uint8Array, fileName: string): MailReadResult<Mail> {
  if (isCfb(bytes)) return readMsg(bytes, fileName);
  if (/\.msg$/i.test(fileName)) {
    return {
      ok: false,
      fehler: `${fileName}: endet auf .msg, ist aber keine Outlook-Compound-Datei.`,
      bericht: [],
    };
  }
  return readEml(bytes, fileName);
}
