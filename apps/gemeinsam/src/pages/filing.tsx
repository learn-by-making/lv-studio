/**
 * The Ablage tool as a shared part, and the page that shows the project
 * folder: connecting it (`FolderConnect`), its files
 * with kind, version and state (`FolderFiles`), the names of loaded files; then planning the folder
 * — fixed folders, versions instead of overwriting, an index and the log —, written into the
 * connected folder or downloaded as a ZIP, and the backups by the rule. Nothing is deleted but the
 * original of a renamed VE's file once its copy is verified: removing a backup is only noted, the
 * files stay.
 *
 * The plan is `@lv-studio/ablage`'s and is made with the paths that lie in the connected folder
 * (`vorhandenePfade`), so a file nobody filed („unbekannt“) is never written over; carrying it out
 * is app-state's (`carryOutFiling`). What a layout adds to the project file (Stapel: the imported
 * sources with their Stand) comes in as `further` — only without a connected folder: with one, every
 * loaded file is filed and linked when it is loaded.
 */
import { carryOutFiling, downloadBytes, folderPaths, tradeRenamesNow, useProjectFolder, useStack } from '@lv-studio/app-state';
import { FILE_EXTENSION } from '@lv-studio/stapel';
import {
  type FilingEntry,
  type FilingPlan,
  filingAsZip,
  type Manifest,
  planFiling,
  backupsFrom,
  backupPlan,
  noteRemoval,
} from '@lv-studio/ablage';
import { useState } from 'react';
import { useDesign } from '../controls/design.js';
import { FolderConnect, FolderFiles } from '../project-folder.js';
import { InputNameSetting } from '../dock/results.js';

function setManifest(manifest: Manifest): void {
  useStack.getState().aendere((s) => ({ ...s, tools: { ...s.tools, filing: { manifest } } }));
}

export function FilingTool({ further }: { further?: (now: string) => FilingEntry[] }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.filing;
  const stack = useStack((s) => s.stack);
  const manifest = ((stack?.tools.filing as { manifest?: Manifest } | undefined)?.manifest ?? null) as Manifest | null;
  const [plan, setPlan] = useState<FilingPlan | null>(null);
  const [question, setQuestion] = useState<string[] | null>(null);
  const connected = useProjectFolder((s) => s.status) === 'verbunden';

  const makePlan = async () => {
    const sp = useStack.getState();
    if (!sp.stack) return services.reportMessage(t.noProject);
    const now = new Date().toISOString();
    // With a connected folder the loaded files are filed already (at loading); without one Stapel adds its sources.
    const entries: FilingEntry[] = [{ art: 'projekt', name: 'Projekt', endung: FILE_EXTENSION.slice(1), eingang: now, quelle: 'erzeugt', text: sp.saveStack() }, ...(connected ? [] : (further?.(now) ?? []))];
    const vorhandenePfade = connected ? await folderPaths() : [];
    // A renamed VE's files move with it, only in the connected folder (the listing says what lies there).
    setPlan(await planFiling(manifest, entries, { projekt: sp.stack.name, jetzt: now, protokoll: sp.stack.log, vorhandenePfade, umbenannt: connected ? tradeRenamesNow() : [] }));
  };
  const done = (p: FilingPlan) => {
    // The manifest is the connected folder's record: a ZIP downloaded beside it does not change it.
    if (!connected) setManifest(p.manifest);
    setPlan(null);
  };
  const safe = manifest ? backupPlan(backupsFrom(manifest).map((s) => s.am), new Date()) : null;
  const safePaths = manifest ? backupsFrom(manifest) : [];

  return (
    <ui.Section title={t.title} data={{ 'data-ablage': '' }}>
      <FolderConnect />
      <FolderFiles />
      <InputNameSetting />
      <ui.Row kind="aktionen">
        <ui.Button kind="haupt" onClick={() => void makePlan()}>
          {t.makePlan}
        </ui.Button>
        <span className={`${classes.quiet} ${classes.small}`}>{manifest ? t.recently(manifest.geschrieben.slice(0, 16).replace('T', ' '), manifest.dateien.length) : t.stillNothing}</span>
      </ui.Row>
      {plan ? (
        <div data-ablageplan="">
          <ui.Subheading>
            {plan.projektordner} · {t.processes(plan.vorgaenge.length)}
          </ui.Subheading>
          <ui.Table
            columns={[
              { key: 'art', label: t.columns.kind },
              { key: 'pfad', label: t.columns.path },
              { key: 'grund', label: t.columns.reason },
            ]}
            rows={plan.vorgaenge.map((v, i) => ({
              key: `${v.art}-${i}`,
              cells: {
                art: <span className={v.art === 'ueberspringen' ? classes.quiet : classes.strong}>{t.kind[v.art] ?? v.art}</span>,
                pfad: 'pfad' in v ? v.pfad : `${v.von} → ${v.nach}`,
                grund: <span className={classes.quiet}>{v.grund}</span>,
              },
            }))}
          />
          {plan.hinweise.map((h) => (
            <div key={h} className={classes.small}>
              {h}
            </div>
          ))}
          <ui.Row kind="aktionen">
            {connected ? (
              <ui.Button
                tip={t.inProjectFolderTip}
                kind="haupt"
                onClick={async () => {
                  const r = await carryOutFiling(plan);
                  setPlan(null);
                  services.reportMessage(r.ok ? t.written(r.written) : r.reason);
                }}
                data={{ 'data-ablage-into-folder': '' }}
              >
                {t.inProjectFolder}
              </ui.Button>
            ) : null}
            <ui.Button
              kind={connected ? 'link' : 'haupt'}
              onClick={() => {
                const z = filingAsZip(plan);
                downloadBytes(z.dateiname, z.daten, 'application/zip');
                for (const h of z.hinweise) services.reportMessage(h);
                done(plan);
              }}
            >
              {t.asZip}
            </ui.Button>
            <ui.Button onClick={() => setPlan(null)}>{t.discard}</ui.Button>
          </ui.Row>
        </div>
      ) : null}
      {safe ? (
        <div data-sicherungen="">
          <ui.Subheading>{t.backups}</ui.Subheading>
          <p className={`${classes.quiet} ${classes.small}`} title={t.ruleTip(safe.regel.quelle, safe.regel.stunden, safe.regel.maxInStunden, safe.regel.tage, safe.regel.wochen)}>
            {t.rule(safe.behalten.length, safe.entfernbar.length)}
          </p>
          {safe.entfernbar.map((e) => (
            <div key={e.index} className={classes.small}>
              {safePaths[e.index]?.pfad} · {e.grund}
            </div>
          ))}
          {safe.entfernbar.length ? (
            question ? (
              <ui.Row kind="aktionen">
                <span className={classes.strong}>{t.removeQuestion(question.length)}</span>
                <ui.Button
                  kind="haupt"
                  onClick={() => {
                    if (!manifest) return;
                    const r = noteRemoval(manifest, question, new Date().toISOString(), t.removeReason);
                    setManifest(r.manifest);
                    for (const a of r.abgelehnt) services.reportMessage(a);
                    setQuestion(null);
                  }}
                >
                  {t.yes}
                </ui.Button>
                <ui.Button onClick={() => setQuestion(null)}>{t.no}</ui.Button>
              </ui.Row>
            ) : (
              <ui.Button tip={t.removeTip} onClick={() => setQuestion(safe.entfernbar.map((e) => safePaths[e.index]?.pfad ?? '').filter(Boolean))}>{t.remove}</ui.Button>
            )
          ) : null}
        </div>
      ) : null}
    </ui.Section>
  );
}
