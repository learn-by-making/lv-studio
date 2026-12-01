/**
 * The plugs of an Eingang or Ausgang in its node window: how many
 * („Stecker: 2“), each with its name (renamable), its kind or „frei“, „entfernen“ for a plug without
 * cable, and „+ Stecker“. Every change goes through `kitPlugs` (app-state → `editPlugs`), which
 * refuses with the reason; words come from the layout's texts, no class names and no colours here.
 */
import { useGraphLock, useStore } from '@lv-studio/app-state';
import { INPUT_NODE_ID, OUTPUT_NODE_ID, type PlugEdit, plugInUse, plugLabel, portFamily, readPlugs, workflowAtPath } from '@lv-studio/workflow';
import { useState } from 'react';
import { useDesign } from './design.js';

export function PlugSettings({ id }: { id: string }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.node;
  const locked = useGraphLock((g) => g.locked);
  const root = useStore((s) => s.workflow);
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
              <span className={`${classes.small} ${classes.quiet}`}>{p.kind ? `${portFamily(p.kind)}${used ? ` · ${t.plugInUse}` : ''}` : t.plugFree}</span>{' '}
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
    </div>
  );
}
