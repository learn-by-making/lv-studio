/**
 * The Wandler's two other views, kept from before the three columns: „Übersicht“, the grid of every pair
 * of formats (`CONVERSIONS`: ✓, ✓* with its condition, – with its reason), and „Einzelne Wandler“, the
 * catalogue (`CONVERTERS`) one converter at a time. Both act on the same desk as „Quelle → Ziel“: a pair
 * or a writer that fits the chosen source takes its format as the target; a reader shows the source read;
 * nothing here converts by a way of its own. The empty LV template stays here. A shared part: no class,
 * no colour, no word of its own.
 */
import {
  CONVERSIONS,
  type ConverterDesk,
  canGo,
  FILE_FORMATS,
  type FileFormat,
  FORMAT_NAME,
  targetsFor,
} from '@lv-studio/drehscheibe';
import { CONVERTERS, type ConverterEntry, lvTemplate, tableToXlsx } from '@lv-studio/wandler';
import { useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { download } from '../../controls/download.js';
import { Button, Note } from '../../controls/kit.js';
import { useConverterSay, useCurrent } from './session.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** „Übersicht“: from × to, each cell available, available under a condition, or not with its reason. */
export function ConverterGrid({ desk, onTaken }: { desk: ConverterDesk; onTaken: () => void }) {
  const { texts } = useDesign();
  const t = texts.converter;
  const { source } = useCurrent(desk);
  const from = source?.format ?? null;
  const [pair, setPair] = useState<{ from: FileFormat; to: FileFormat } | null>(null);
  const k = pair ? CONVERSIONS[pair.from][pair.to] : null;
  const say = (e: (typeof CONVERSIONS)[FileFormat][FileFormat]) =>
    e.verfuegbar ? t.pairChain(e.kette, e.bedingung) : e.grund;
  const choose = (f: FileFormat, to: FileFormat) => {
    setPair({ from: f, to });
    // A pair that fits the chosen source sets its target, and „Quelle → Ziel“ shows it.
    if (f === from && canGo(source, to)) {
      void desk.target(to);
      onTaken();
    }
  };
  return (
    <div data-converter-overview="">
      <div data-converter-grid="">
        <table aria-label={t.grid} title={t.gridLead}>
          <thead>
            <tr>
              <th scope="col">{t.fromTo}</th>
              {FILE_FORMATS.map((n) => (
                <th scope="col" key={n}>
                  {t.format[n]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FILE_FORMATS.map((v) => (
              <tr key={v} data-converter-grid-source={from === v ? '' : undefined}>
                <th scope="row">{t.format[v]}</th>
                {FILE_FORMATS.map((n) => {
                  const e = CONVERSIONS[v][n];
                  const chosen = pair?.from === v && pair.to === n;
                  return (
                    <td
                      key={n}
                      data-converter-goes={e.verfuegbar ? 'ja' : 'nein'}
                      data-converter-grid-chosen={chosen ? '' : undefined}
                    >
                      <button
                        type="button"
                        title={say(e)}
                        aria-label={`${t.pair(FORMAT_NAME[v], FORMAT_NAME[n])}: ${e.verfuegbar ? t.goes : `${t.goesNot} – ${e.grund}`}`}
                        aria-pressed={chosen}
                        onClick={() => choose(v, n)}
                      >
                        {e.verfuegbar ? (e.bedingung ? t.withCondition : t.yes) : t.no}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Note>{t.legend}</Note>
      {pair && k ? (
        <p data-converter-pair="" role="status">
          <span data-converter-pair-name="">
            {t.pair(FORMAT_NAME[pair.from], FORMAT_NAME[pair.to])}
          </span>{' '}
          {say(k)}
        </p>
      ) : null}
    </div>
  );
}

/** What a catalogue entry does with the chosen source: show it read, write it, or nothing yet (and why). */
type Act =
  | { kind: 'zeigen' }
  | { kind: 'schreiben'; to: FileFormat }
  | { kind: 'vorlage' }
  | { kind: 'nicht'; why: string };

const isFormat = (f: string): f is FileFormat => (FILE_FORMATS as readonly string[]).includes(f);

/**
 * „Einzelne Wandler“: each entry of the catalogue with what it does. A reader („Excel → Tabelle“) fits
 * a source of its format and shows it read under „Quelle → Ziel“; a writer („Tabelle → Excel“) fits
 * every read source that `CONVERSIONS` lets go to its format, and converts and hands out the file; the
 * hub („von → nach“) opens „Quelle → Ziel“; the LV template is handed out as an empty Excel table.
 */
export function ConverterCatalogue({ desk, onShow }: { desk: ConverterDesk; onShow: () => void }) {
  const { texts } = useDesign();
  const t = texts.converter;
  const tell = useConverterSay(desk);
  const { source } = useCurrent(desk);
  const targets = targetsFor(source);
  const actOf = (w: ConverterEntry): Act => {
    if (w.id === 'lv-vorlage') return { kind: 'vorlage' };
    if (w.id === 'konvertiere') return { kind: 'zeigen' };
    if (w.nach === 'tabelle' && isFormat(w.von)) {
      if (source?.format === w.von && source.reading.state === 'read') return { kind: 'zeigen' };
      return { kind: 'nicht', why: t.fitsNot(t.format[w.von]) };
    }
    if (w.von === 'tabelle' && isFormat(w.nach)) {
      const to = w.nach;
      const target = targets.find((x) => x.format === to);
      if (target?.blocked === null) return { kind: 'schreiben', to };
      if (source?.reading.state !== 'read') return { kind: 'nicht', why: t.needsSource };
      return {
        kind: 'nicht',
        why: target
          ? t.whyNot(t.format[to], target.blocked ? t.blocked[target.blocked] : '', target.reason)
          : t.needsSource,
      };
    }
    return { kind: 'nicht', why: t.needsSource };
  };
  const run = async (act: Act) => {
    if (act.kind === 'vorlage') {
      const r = tableToXlsx(lvTemplate());
      if (r.ok) {
        download(r.ergebnis.dateiname, r.ergebnis.bytes, XLSX);
        tell(t.downloaded(r.ergebnis.dateiname));
      }
      return;
    }
    if (act.kind === 'zeigen') {
      onShow();
      return;
    }
    if (act.kind === 'schreiben') {
      await desk.target(act.to);
      const done = await desk.convert();
      // Not written (a table that is no LV for GAEB): „Quelle → Ziel“ shows why, in the report; the message
      // names the conversion and goes when another one is shown.
      if (!done) {
        tell(t.notWrittenOf(source?.name ?? '', t.format[act.to]));
        onShow();
        return;
      }
      download(done.file.name, done.file.inhalt, done.file.mime);
      tell(t.downloaded(done.file.name));
    }
  };
  return (
    <div data-converter-catalogue="">
      <ul aria-label={t.catalogue} title={t.singleLead} data-converter-entries="">
        {CONVERTERS.map((w) => {
          const act = actOf(w);
          const word =
            act.kind === 'vorlage' ? t.lvTemplate : act.kind === 'schreiben' ? t.apply : t.show;
          const tip =
            act.kind === 'vorlage'
              ? t.lvTemplateTip
              : act.kind === 'schreiben'
                ? t.applyTip(w.name)
                : w.id === 'konvertiere'
                  ? t.hubTip
                  : t.showTip(w.name);
          return (
            <li
              key={w.id}
              data-converter-entry={w.id}
              data-converter-fits={act.kind === 'nicht' ? undefined : ''}
            >
              <span data-converter-entry-name="">{w.name}</span>
              <span data-converter-entry-text="">{w.beschreibung}</span>
              <span data-converter-entry-act="">
                {act.kind === 'nicht' ? (
                  <span data-converter-entry-why="">{act.why}</span>
                ) : (
                  <Button
                    small
                    kind={act.kind === 'schreiben' ? 'secondary' : 'link'}
                    label={tip}
                    onClick={() => void run(act)}
                    data={{ 'data-converter-run': w.id }}
                  >
                    {word}
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
