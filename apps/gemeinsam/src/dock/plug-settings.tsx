/**
 * The plugs of an Eingang or Ausgang in its node window: how many
 * („Stecker: 2“), each with its name (renamable), its kind or „frei“, „entfernen“ for a plug without
 * cable, and „+ Stecker“. Every change goes through `kitPlugs` (app-state → `editPlugs`), which
 * refuses with the reason; words come from the layout's texts, no class names and no colours here.
 */
import { ablageOf, useGraphLock, useStore } from '@lv-studio/app-state';
import { familyInfo, INPUT_NODE_ID, OUTPUT_NODE_ID, type PlugEdit, plugInUse, plugLabel, portFamily, readPlugs, workflowAtPath } from '@lv-studio/workflow';
import { useState } from 'react';
import { asBlockFile } from '../block-file.js';
import { useDesign } from '../controls/design.js';
import { loadAtIn } from '../motor.js';

export function PlugSettings({ id }: { id: string }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.node;
  const locked = useGraphLock((g) => g.locked);
  const root = useStore((s) => s.workflow);
  const blockFiles = useStore((s) => s.blockFiles);
  const path = useStore((s) => s.kitPath);
  const [count, setCount] = useState<string | null>(null);
  const [names, setNames] = useState<Record<number, string>>({});
  const block = workflowAtPath(root, path).blocks.find((b) => b.id === id);
  if (!block || (block.definition !== INPUT_NODE_ID && block.definition !== OUTPUT_NODE_ID)) return null;
  const plugs = readPlugs(block.config);
  const edit = (change: PlugEdit) => {
    const reason = useStore.getState().kitPlugs(id, change);
    if (reason) services.reportMessage(reason);
  };
  // KA3: IN is the one loader. A plug of IN reads a file of the Ablage; the file decides its Datenart.
  const input = block.definition === INPUT_NODE_ID;
  const ablage = input ? ablageOf(root, blockFiles).map((e) => e.name) : [];
  const chooseFile = (i: number, name: string) => {
    const reason = useStore.getState().kitPlugFile(id, i, name === '' ? null : name);
    if (reason) services.reportMessage(reason);
  };
  const loadFile = () =>
    services.chooseFile('.xlsx,.xlsm,.csv,.ifc,.x81,.x82,.x83,.x84,.x85,.x86,.pdf,.json', (f) => {
      void (async () => {
        const reason = await loadAtIn(path, id, await asBlockFile(f));
        services.reportMessage(reason ?? t.fileLoaded(f.name));
      })();
    });
  return (
    <div data-kp-stecker={id}>
      <p className={classes.quiet}>{t.plugSentence(block.definition === OUTPUT_NODE_ID)}</p>
      {locked ? (
        <p>
          {t.plugCount}: {plugs.length}
        </p>
      ) : (
        <span data-kp-stecker-zahl="">
          {t.plugCount}:{' '}
        <ui.Input
          key={`${id}-${plugs.length}`}
          label={t.plugCount}
          value={count ?? String(plugs.length)}
          onChange={setCount}
          onDone={() => {
            const n = Number(count);
            if (count !== null && Number.isFinite(n) && n !== plugs.length) edit({ op: 'count', count: n });
            setCount(null);
          }}
        />
        </span>
      )}
      <ol data-kp-stecker-liste="">
        {plugs.map((p, i) => {
          const used = plugInUse(root, path, id, i);
          const label = plugLabel(p);
          return (
            <li key={i} data-kp-stecker-eintrag={i} data-plug-free={p.kind ? undefined : ''}>
              {locked ? (
                <span>{label ?? t.plugFree}</span>
              ) : (
                <ui.Input
                  key={`${id}-${i}-${label ?? ''}`}
                  label={t.plugName(i + 1)}
                  value={names[i] ?? label ?? ''}
                  placeholder={t.plugFree}
                  onChange={(v) => setNames((x) => ({ ...x, [i]: v }))}
                  onDone={() => {
                    const v = names[i];
                    if (v !== undefined && v.trim() !== (label ?? '')) edit({ op: 'rename', index: i, name: v });
                    setNames(({ [i]: _, ...rest }) => rest);
                  }}
                />
              )}{' '}
              {input && !locked && (p.source || !p.kind) && ablage.length > 0 ? (
                <span data-kp-stecker-datei={i}>
                  <ui.Choice
                    label={t.plugFileChoose(i + 1)}
                    name={`${id}-datei-${i}`}
                    value={p.source?.file ?? ''}
                    options={[{ value: '', label: t.plugFileNone }, ...ablage.map((n) => ({ value: n, label: n }))]}
                    onChoice={(v) => chooseFile(i, v)}
                    list
                  />{' '}
                </span>
              ) : p.source ? (
                <span className={classes.quiet}>{t.plugFile(p.source.file)} </span>
              ) : null}
              {/* The data by its family's name: no Kürzel outside the Baukasten (07.12.2026). */}
              <span className={`${classes.small} ${classes.quiet}`}>{p.kind ? `${familyInfo(portFamily(p.kind)).name}${used ? ` · ${t.plugInUse}` : ''}` : t.plugFree}</span>{' '}
              {locked || used ? null : (
                <ui.Button kind="link" data={{ 'data-kp-stecker-entfernen': String(i) }} onClick={() => edit({ op: 'remove', index: i })}>
                  {t.plugRemove}
                </ui.Button>
              )}
            </li>
          );
        })}
      </ol>
      {locked ? null : (
        <ui.Button kind="link" data={{ 'data-kp-stecker-neu': id }} onClick={() => edit({ op: 'add' })}>
          {t.plugAdd}
        </ui.Button>
      )}
      {input && !locked ? (
        <ui.Button kind="link" data={{ 'data-kp-in-laden': id }} onClick={loadFile} label={t.plugFileLoadTip}>
          {t.plugFileLoad}
        </ui.Button>
      ) : null}
    </div>
  );
}
