/**
 * The plugs of an Eingang or Ausgang in its node window: how many
 * („Stecker: 2“), each with its name (renamable), its kind or „frei“, „entfernen“ for a plug without
 * cable, and „+ Stecker“; a plug of IN its Rolle (NE14: Ausschreibung, Angebot, Vorlage, Vergleich, or none).
 * Every change goes through `kitPlugs` (app-state → `editPlugs`), which
 * refuses with the reason; words come from the layout's texts, no class names and no colours here.
 */
import { ablageOf, useGraphLock, useStore } from '@lv-studio/app-state';
import { familyInfo, INPUT_NODE_ID, isPlugRole, OUTPUT_NODE_ID, PLUG_ROLE_NAME, PLUG_ROLES, type PlugEdit, plugInUse, plugLabel, portFamily, readPlugs, workflowAtPath } from '@lv-studio/workflow';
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
    return reason;
  };
  // NE14: a Rolle changes what the blocks behind read, so the chain runs after it.
  const setRole = (i: number, value: string) => {
    const role = isPlugRole(value) ? value : null;
    if (edit({ op: 'role', index: i, role }) === null) {
      services.reportMessage(t.plugRoleSet(i + 1, role ? PLUG_ROLE_NAME[role] : null));
      void services.recalculate();
    }
  };
  // KA3: IN is the one loader. A plug of IN reads a file of the Ablage; the file decides its Datenart.
  const input = block.definition === INPUT_NODE_ID;
  // NF5a (Befund 21): the files that came in through this IN first and bold, under their word; the
  // other files of the Ablage (another IN's) below, under theirs — told apart by the group's word, not weight alone.
  const entries = input ? ablageOf(root, blockFiles) : [];
  const ablage = entries.map((e) => e.name);
  const fileOptions = [
    { value: '', label: t.plugFileNone },
    ...entries.filter((e) => e.inId === id).map((e) => ({ value: e.name, label: e.name, group: t.plugFilesHere, strong: true })),
    ...entries.filter((e) => e.inId !== id).map((e) => ({ value: e.name, label: e.name, group: t.plugFilesOther })),
  ];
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
                    options={fileOptions}
                    onChoice={(v) => chooseFile(i, v)}
                    list
                  />{' '}
                </span>
              ) : p.source ? (
                <span className={classes.quiet}>{t.plugFile(p.source.file)} </span>
              ) : null}
              {input ? (
                locked ? (
                  <span data-kp-stecker-rolle={i} data-plug-role={p.role ?? ''}>{`${t.plugRole}: ${p.role ? PLUG_ROLE_NAME[p.role] : t.plugRoleNone}`} </span>
                ) : (
                  <span data-kp-stecker-rolle={i} data-plug-role={p.role ?? ''}>
                    <ui.Choice
                      label={t.plugRoleChoose(i + 1)}
                      tip={t.plugRoleTip}
                      name={`${id}-rolle-${i}`}
                      value={p.role ?? ''}
                      options={[{ value: '', label: t.plugRoleNone }, ...PLUG_ROLES.map((r) => ({ value: r, label: PLUG_ROLE_NAME[r] }))]}
                      onChoice={(v) => setRole(i, v)}
                      list
                    />{' '}
                  </span>
                )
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
        // „+ Stecker“ and „Datei laden …“ side by side as a row of actions, not run together as one word.
        <ui.Row kind="aktionen">
          <ui.Button kind="link" data={{ 'data-kp-stecker-neu': id }} onClick={() => edit({ op: 'add' })}>
            {t.plugAdd}
          </ui.Button>
          {input ? (
            <ui.Button kind="link" data={{ 'data-kp-in-laden': id }} onClick={loadFile} tip={t.plugFileLoadTip}>
              {t.plugFileLoad}
            </ui.Button>
          ) : null}
        </ui.Row>
      )}
    </div>
  );
}
