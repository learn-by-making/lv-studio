/** Types of `vite-daten.mjs` (the build-time data of the recognition, PW15). */
export function texterkennungDateien(): { prelude: string; core: string; worker: string; language: string };
export function workerQuelle(): string;
export function datenModulUngecacht(): string;
export function cacheSchluessel(): string;
export const CACHE_DIR: string;
export let datenModulHerkunft: 'gepackt' | 'cache' | null;
export function datenModul(): string;
export function texterkennungSpuren(): string[];
export function texterkennungDaten(): { name: string; resolveId(id: string): string | null; load(id: string): string | null };
