/**
 * The Wandler in LV-Studio: the shared parts of `wandler-kern.tsx`, plus what only a project has —
 * the files its Wandler blocks wrote, listed under the grid. The block is retired since KA2.8 (the
 * Wandler is a Werkzeug in the right rail); an older project that has one still runs it.
 */
import { downloadBytes, useStore } from '@lv-studio/app-state';
import { useDesign } from '../controls/design.js';
import { type HubProps, ConverterHub as Drehscheibe } from './converter-core.js';

export { SingleConverter, ConverterTable } from './converter-core.js';

function FromBlocks() {
  const { ui, texts, classes } = useDesign();
  const filed = useStore((s) => s.filedFiles);
  const wf = useStore((s) => s.workflow);
  const converterIds = new Set(wf.blocks.filter((b) => b.definition === 'wandler').map((b) => b.id));
  const from = Object.entries(filed).filter(([id]) => converterIds.has(id));
  if (from.length === 0) return null;
  return (
    <>
      <ui.Subheading>{texts.converter.filed}</ui.Subheading>
      {from.map(([id, d]) => (
        <ui.Row key={id} kind="aktionen">
          <ui.Button onClick={() => downloadBytes(d.name, d.inhalt, d.mime ?? 'application/octet-stream')}>{d.name}</ui.Button>
          <span className={`${classes.quiet} ${classes.small}`}>{d.bericht.slice(0, 3).join(' · ')}</span>
        </ui.Row>
      ))}
    </>
  );
}

export function ConverterHub(props: Omit<HubProps, 'unten'>) {
  return <Drehscheibe {...props} bottom={<FromBlocks />} />;
}
