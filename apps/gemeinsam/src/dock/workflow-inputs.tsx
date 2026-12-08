/**
 * The inputs of a Workflow on its page (KA3): a planner without the Baukasten chooses what comes in
 * at IN. Each plug shows its one source — a file of the Ablage (chosen from the Ablage or loaded
 * here) or a cable from another Workflow (shown, made in the Baukasten). A file chosen or loaded
 * here goes on a plug wired into the first block of the Workflow that takes its Datenart: the same
 * wire the Baukasten shows. Words come from the layout's texts, no class names and no colours here.
 */
import { ablageOf, blockFileSource, sourceLoaded, useGraphLock, useStore } from '@lv-studio/app-state';
import { familyInfo, INPUT_NODE_ID, innerWorkflow, plugInUse, plugLabel, portFamily, readPlugs } from '@lv-studio/workflow';
import { asBlockFile } from '../block-file.js';
import { useDesign } from '../controls/design.js';

export function WorkflowInputs({ node }: { node: string }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.workflowTabs;
  const tn = texts.node;
  const locked = useGraphLock((g) => g.locked);
  const root = useStore((s) => s.workflow);
  const blockFiles = useStore((s) => s.blockFiles);
  const inside = innerWorkflow(root.blocks.find((b) => b.id === node) ?? { id: '', definition: '', config: {} });
  const input = inside?.blocks.find((b) => b.definition === INPUT_NODE_ID);
  const plugs = input ? readPlugs(input.config) : [];
  const ablage = ablageOf(root, blockFiles).map((e) => e.name);
  const choose = (i: number, name: string) => {
    if (!input) return;
    const reason = useStore.getState().kitPlugFile(input.id, i, name === '' ? null : name, [node]);
    if (reason) services.reportMessage(reason);
    else void services.recalculate();
  };
  const load = () =>
    services.chooseFile('.xlsx,.xlsm,.csv,.ifc,.x81,.x82,.x83,.x84,.x85,.x86,.pdf,.json', (f) => {
      void (async () => {
        const file = await asBlockFile(f);
        const reason = await useStore.getState().nodeFileAdd([node], file);
        if (reason) return services.reportMessage(reason);
        const at = innerWorkflow(useStore.getState().workflow.blocks.find((b) => b.id === node) ?? { id: '', definition: '', config: {} });
        const inId = at?.blocks.find((b) => b.definition === INPUT_NODE_ID)?.id;
        if (inId && useStore.getState().lastStand?.outcome !== 'same') await sourceLoaded(blockFileSource(INPUT_NODE_ID, inId, file.name));
        services.reportMessage(tn.fileLoaded(f.name));
      })();
    });
  return (
    <section data-workflow-inputs={node} aria-label={t.inputsTitle}>
      <p className={classes.strong}>{t.inputsTitle}</p>
      <p className={classes.quiet}>{t.inputsSentence}</p>
      {plugs.length === 0 ? <p className={classes.quiet}>{t.inputsNone}</p> : null}
      <ol>
        {plugs.map((p, i) => {
          const outside = !p.source && p.kind !== undefined && input !== undefined && plugInUse(root, [node], input.id, i);
          return (
            <li key={i} data-workflow-input={i}>
              <span>{plugLabel(p) ?? tn.plugFree}</span>{' '}
              <span className={`${classes.small} ${classes.quiet}`}>{p.kind ? familyInfo(portFamily(p.kind)).name : tn.plugFree}</span>{' '}
              {outside ? (
                <span className={classes.quiet}>{t.inputFromOutside}</span>
              ) : locked || ablage.length === 0 ? (
                p.source ? <span className={classes.quiet}>{tn.plugFile(p.source.file)}</span> : null
              ) : (
                <ui.Choice
                  label={tn.plugFileChoose(i + 1)}
                  name={`${node}-eingang-${i}`}
                  value={p.source?.file ?? ''}
                  options={[{ value: '', label: tn.plugFileNone }, ...ablage.map((n) => ({ value: n, label: n }))]}
                  onChoice={(v) => choose(i, v)}
                  list
                />
              )}
            </li>
          );
        })}
      </ol>
      {locked ? null : (
        <ui.Button kind="link" data={{ 'data-workflow-input-laden': node }} onClick={load} label={tn.plugFileLoadTip}>
          {tn.plugFileLoad}
        </ui.Button>
      )}
    </section>
  );
}
