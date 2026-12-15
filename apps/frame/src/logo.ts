/**
 * The planner's own logo at the foot of the left rail: a program setting of this machine, kept in
 * this browser beside the frame's other settings (`localStorage`), never in the project file and never
 * sent anywhere. Without one the frame shows its placeholder.
 *
 * - Accepted are PNG, JPEG, WebP and SVG up to `LOGO_MAX_BYTES`: the picture is stored as a data
 *   address, and the browser keeps only a few megabytes for a page; a larger file is refused with the
 *   reason in German (`logoRefusal`).
 * - The picture is only ever drawn as an `<img>`: an SVG shown so runs no script and loads nothing,
 *   and its markup never enters the page. A stored value that is not a data address of an accepted
 *   type is ignored on reading (`readLogo`).
 * - Beside it the planner's text, shown only while the rail is open. Picture and text are set apart
 *   (Einstellungen → „Eigenes Logo“): an own text may stand beside the learnbymaking mark, an own
 *   picture beside „learnbymaking“ or no word. Without either (`null`) the rail shows the standard,
 *   the mark with „learnbymaking“. The same key in LV-Studio, the Wandler and the PDF-Werkzeug.
 */
import { T } from './strings.js';

/** The picture types a logo may have, by the type the browser reports for the file. */
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'] as const;

/** What the file dialog offers. */
export const LOGO_ACCEPT = '.png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml';

/** The largest file taken: 200 KB, about 270 KB as a data address in the browser's storage. */
export const LOGO_MAX_BYTES = 200 * 1024;

/** The longest text beside the logo. */
export const LOGO_TEXT_MAX = 40;

/** Where the logo is remembered in this browser. */
export const LOGO_KEY = 'lvs.frame.logo';

/**
 * The planner's logo: the picture as a data address (null: the learnbymaking mark), the file's name
 * (said in Einstellungen; empty without a picture) and the text beside it ('' : no word).
 */
export interface FrameLogo {
  src: string | null;
  name: string;
  text: string;
}

/** Why a file cannot be the logo, in German; null when it can. */
export function logoRefusal(file: { name: string; type: string; size: number }): string | null {
  if (!(LOGO_TYPES as readonly string[]).includes(file.type)) return T.logo.wrongType(file.name);
  if (file.size > LOGO_MAX_BYTES) return T.logo.tooLarge(file.name, Math.ceil(file.size / 1024), LOGO_MAX_BYTES / 1024);
  return null;
}

/** A data address of an accepted picture type, nothing else (no address that would load from elsewhere). */
export function isLogoSource(src: unknown): src is string {
  return typeof src === 'string' && LOGO_TYPES.some((t) => src.startsWith(`data:${t};base64,`));
}

/** The remembered logo, read tolerantly: anything unreadable or foreign is no logo. */
export function readLogo(text: string | null): FrameLogo | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as { src?: unknown; name?: unknown; text?: unknown };
    const words = typeof v.text === 'string' ? v.text.slice(0, LOGO_TEXT_MAX) : '';
    // Only an own text, beside the standard mark.
    if (v.src === null) return typeof v.text === 'string' ? { src: null, name: '', text: words } : null;
    if (!isLogoSource(v.src)) return null;
    return { src: v.src, name: typeof v.name === 'string' ? v.name : '', text: words };
  } catch {
    return null;
  }
}

/** The logo remembered in this browser; null at the first start and where storage is blocked. */
export function rememberedLogo(): FrameLogo | null {
  try {
    return readLogo(globalThis.localStorage?.getItem(LOGO_KEY) ?? null);
  } catch {
    return null;
  }
}

/** Remember the logo (null: the placeholder again). False where the browser would not keep it. */
export function storeLogo(logo: FrameLogo | null): boolean {
  try {
    if (logo) globalThis.localStorage?.setItem(LOGO_KEY, JSON.stringify(logo));
    else globalThis.localStorage?.removeItem(LOGO_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Read a file as a data address (the picture is kept as such). */
export function fileAsDataAddress(file: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? done(reader.result) : fail(new Error('no data address')));
    reader.onerror = () => fail(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(file);
  });
}
