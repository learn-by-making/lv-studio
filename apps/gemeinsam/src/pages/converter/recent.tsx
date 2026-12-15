/**
 * „Zuletzt“: the conversions handed out in this session — the file, its two ends, the source, the time —
 * each to download again (and a GAEB file's check list). That the list lasts for this session only is its
 * tip, not a sentence on the surface (NF12). A shared part: no class, no colour, no word of its own.
 */
import type { ConverterDesk } from '@lv-studio/drehscheibe';
import { useDesign } from '../../controls/design-core.js';
import { download } from '../../controls/download.js';
import { Button, Note } from '../../controls/kit.js';
import { useConverter } from './session.js';

export function ConverterRecent({ desk }: { desk: ConverterDesk }) {
  const { texts } = useDesign();
  const t = texts.converter.recent;
  const finished = useConverter(desk, (s) => s.finished);
  return (
    <div data-converter-recent="" title={t.sessionOnly}>
      {finished.length === 0 ? (
        <Note data={{ 'data-converter-recent-none': '' }} hint={t.sessionOnly}>
          {t.none}
        </Note>
      ) : (
        <ul aria-label={t.title} data-converter-recent-list="">
          {finished.map((f) => (
            <li key={f.id} data-converter-recent-item={f.id}>
              <span data-converter-recent-name="">{f.file.name}</span>
              <span data-converter-recent-meta="">
                {f.tags} · {f.source} · {t.time(f.at)}
              </span>
              <span data-converter-recent-actions="">
                <Button
                  small
                  kind="link"
                  label={t.again(f.file.name)}
                  onClick={() => download(f.file.name, f.file.inhalt, f.file.mime)}
                  data={{ 'data-converter-again': '' }}
                >
                  ⤓
                </Button>
                {f.check ? (
                  <Button
                    small
                    kind="link"
                    label={t.check(f.check.name)}
                    onClick={() => f.check && download(f.check.name, f.check.inhalt, f.check.mime)}
                    data={{ 'data-converter-again-check': '' }}
                  >
                    ⤓ CSV
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
