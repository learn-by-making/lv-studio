/**
 * The text recognition in the browser (PW15), only for the second files `pdf-werkzeug-texterkennung.html` and
 * `lv-studio-texterkennung.html` (served as `@lv-studio/gemeinsam/texterkennung`, imported only by their entries
 * `main-texterkennung.tsx`; no other module of this workspace imports it): the packed engine
 * (`virtual:lvs-texterkennung-daten`: the worker's source and the German data, gzip and base64) unpacked with the
 * browser's own `DecompressionStream` when the first page is read — not when the file opens — and the worker made from
 * a Blob URL (no file beside the HTML, no network). The engine's logic is `@lv-studio/texterkennung`'s, pure and tested;
 * this is only its wiring.
 *
 * Only the SIMD core is packed (Chrome, Edge and Firefox have had WebAssembly SIMD since 2021); a browser without it is
 * told so in words instead of being given a slower core.
 */
/// <reference path="./texterkennung-daten.d.ts" />
import type { TextRecognition } from '@lv-studio/plaene';
import { createTextRecognition, ENGINE_WORDS, type WorkerPort } from '@lv-studio/texterkennung';
import { LANGUAGE, WORKER } from 'virtual:lvs-texterkennung-daten';
import { TEXTS_PLANVIEWER } from './pages/texts-planviewer.js';

/** The smallest module with a SIMD instruction (`wasm-feature-detect`'s probe): valid only where SIMD is there. */
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

const hasSimd = (): boolean => {
  try {
    return typeof WebAssembly === 'object' && WebAssembly.validate(SIMD_PROBE);
  } catch {
    return false;
  }
};

/** Base64 to bytes. */
function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** gzip unpacked by the browser. */
async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A browser worker as the client's port; its Blob URL let go with it. */
function portOf(worker: Worker, url: string): WorkerPort {
  return {
    postMessage: (m) => worker.postMessage(m),
    onMessage: (h) => {
      worker.onmessage = (e) => h(e.data);
    },
    onError: (h) => {
      worker.onerror = (e) => h(e.message || 'Die Texterkennung hat einen Fehler gemeldet.');
    },
    terminate: () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    },
  };
}

export function browserRecognition(): TextRecognition {
  let source: Promise<string> | null = null;
  return createTextRecognition({
    engine: ENGINE_WORDS,
    unavailable: () => (hasSimd() && typeof DecompressionStream === 'function' && typeof Worker === 'function' ? null : TEXTS_PLANVIEWER.recognition.noSimd),
    async spawn() {
      source ??= gunzip(fromBase64(WORKER)).then((b) => new TextDecoder().decode(b));
      const url = URL.createObjectURL(new Blob([await source], { type: 'text/javascript' }));
      return portOf(new Worker(url), url);
    },
    language: async () => gunzip(fromBase64(LANGUAGE)),
  });
}
