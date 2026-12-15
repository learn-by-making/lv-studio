/**
 * The parts' window on a Wandler desk (`ConverterDesk` of `@lv-studio/drehscheibe`): a value of its
 * state, drawn again when it changes; the files a person chooses or drops, read as bytes. No engine.
 */
import type { ConversionTab, ConverterDesk, DeskState, SourceFile } from '@lv-studio/drehscheibe';
import { useEffect, useSyncExternalStore } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { filesDialog } from '../../controls/design-plain.js';

/** A value of the desk's state; the part draws again when it changes. `pick` returns a part of the state, never a new object. */
export function useConverter<T>(desk: ConverterDesk, pick: (s: DeskState) => T): T {
  return useSyncExternalStore(
    desk.subscribe,
    () => pick(desk.get()),
    () => pick(desk.get()),
  );
}

/** The shown conversion of a desk, and its source. */
export function useCurrent(desk: ConverterDesk): {
  conversion: ConversionTab;
  source: SourceFile | null;
} {
  const current = useConverter(desk, (s) => s.current);
  const conversions = useConverter(desk, (s) => s.conversions);
  const sources = useConverter(desk, (s) => s.sources);
  const conversion = conversions.find((c) => c.id === current) ?? (conversions[0] as ConversionTab);
  const source = conversion.source
    ? (sources.find((s) => s.id === conversion.source) ?? null)
    : null;
  return { conversion, source };
}

/** What makes the shown conversion this one: the tab, its source, its target. */
const conversionKey = (desk: ConverterDesk): string => {
  const s = desk.get();
  const c = s.conversions.find((x) => x.id === s.current);
  return c ? `${c.id}|${c.source ?? ''}|${c.target ?? ''}` : '';
};

/** The last message a desk's parts gave, with the conversion it was about. */
const saidOf = new WeakMap<ConverterDesk, { text: string; key: string }>();

/**
 * The Wandler's message: it goes to the layout's status line and belongs to the conversion shown now.
 * `useWithdrawOnSwitch` takes it back when another conversion (or source, or target) is shown.
 */
export function useConverterSay(desk: ConverterDesk): (text: string) => void {
  const { services } = useDesign();
  return (text) => {
    saidOf.set(desk, { text, key: conversionKey(desk) });
    services.reportMessage(text);
  };
}

/** Takes the Wandler's last message back from the status line once it no longer fits the conversion shown. */
export function useWithdrawOnSwitch(desk: ConverterDesk): void {
  const { services } = useDesign();
  const key = useConverter(desk, () => conversionKey(desk));
  useEffect(() => {
    const said = saidOf.get(desk);
    if (!said || said.key === key) return;
    saidOf.delete(desk);
    services.withdrawMessage?.(said.text);
  }, [desk, key, services]);
}

/** The files the Wandler reads, for the browser's file dialog. */
export const CONVERTER_ACCEPT =
  '.xlsx,.xlsm,.csv,.pdf,.x81,.x82,.x83,.x84,.x86,.d81,.d83,.p81,.p83,.xml,.docx,.ifc,.json,.gbn,.txt';

/** A file as the desk takes it. */
export interface FileBytes {
  name: string;
  bytes: Uint8Array;
  origin?: string;
}

/** Read files (from a dialog or a drop) as bytes. */
export async function bytesOf(files: Iterable<File>): Promise<FileBytes[]> {
  return Promise.all(
    [...files].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
  );
}

/** Add the files of a drop or a dialog to the desk. */
export async function addFiles(desk: ConverterDesk, files: Iterable<File>): Promise<void> {
  await desk.add(await bytesOf(files));
}

/** The browser's file dialog for the files the Wandler reads, several at once. */
export function chooseFiles(onFiles: (files: File[]) => void): void {
  filesDialog(CONVERTER_ACCEPT, onFiles);
}
