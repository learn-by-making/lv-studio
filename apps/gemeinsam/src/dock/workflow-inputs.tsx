/**
 * The inputs of a Workflow without the Baukasten (KA3, NE6.0): each plug of its IN has one source,
 * chosen here — a file of the Ablage (chosen from the Ablage or loaded here) or the output of another
 * Workflow of the same Vergabeeinheit. A file goes on a plug wired into the first block of the Workflow
 * that takes its Datenart; another Workflow's output is a wire on the level above (`workflowInputTake`),
 * the same wire the Baukasten shows there, and `connectionProblem()` decides which outputs are offered.
 * A plug that already takes several Workflows lists them, each to give up, and offers one more.
 * A plug with a Datenart is offered only the files of the Ablage of that Datenart (`ablageFileKind`); each
 * plug's Rolle (NE14: Ausschreibung, Angebot, Vorlage, Vergleich, or none) is chosen here too.
 *
 * Drawn with the kit, so it stands in „Eigenschaften“ as on a Workflow's page; the words are the
 * layout's (`texts.workflowTabs`, `texts.node`), no class names and no colours here.
 */
import { ablageFileKind, ablageOf, blockFileSource, graphLockProblem, sourceLoaded, useGraphLock, useStack, useStore } from '@lv-studio/app-state';
import {
  INPUT_NODE_ID,
  innerWorkflow,
  instanceLabel,
  isPlugRole,
  PLUG_ROLE_NAME,
  PLUG_ROLES,
  type PortKind,
  plugLabel,
  portLabel,
  readPlugs,
  type Workflow,
  workflowInputDrop,
  workflowInputsFrom,
  workflowInputTake,
  workflowOutputOffers,
} from '@lv-studio/workflow';
import { asBlockFile } from '../block-file.js';
import { useDesign } from '../controls/design.js';
import { Button, Field, FieldChoice, FieldGroup, Fields, Note } from '../controls/kit.js';

/** A choice's value: no source, a file of the Ablage, or the output `kind` of the Workflow node `from`. */
const FILE = 'datei:';
const FROM = 'workflow:';
const fromValue = (from: string, kind: PortKind) => `${FROM}${from}|${kind}`;

/** The engine's graph after a change on a Workflow's page, written back so tabs and Fahrplan see it, then run. */
function write(next: Workflow, recalculate: () => unknown): void {
  useStore.setState({ workflow: next, dirty: true, saved: false });
  useStack.getState().zurueckschreiben();
  void recalculate();
}

export function WorkflowInputs({ node }: { node: string }) {
  const { texts, services } = useDesign();
  const t = texts.workflowTabs;
  const tn = texts.node;
  const locked = useGraphLock((g) => g.locked);
  const root = useStore((s) => s.workflow);
  const blockFiles = useStore((s) => s.blockFiles);
  const block = root.blocks.find((b) => b.id === node);
  const inside = block ? innerWorkflow(block) : null;
  const input = inside?.blocks.find((b) => b.definition === INPUT_NODE_ID);
  const plugs = input ? readPlugs(input.config) : [];
  const ablage = ablageOf(root, blockFiles).map((e) => e.name);
  const nameOf = (id: string) => {
    const b = root.blocks.find((x) => x.id === id);
    return b ? instanceLabel(b) : id;
  };

  /** Plug `i` takes the value chosen: no source, a file, or another Workflow's output (in place of what it took). */
  const choose = (i: number, value: string) => {
    const refused = graphLockProblem();
    if (refused || !input) return refused ? services.reportMessage(refused) : undefined;
    const now = useStore.getState().workflow;
    const cut = workflowInputDrop(now, node, i);
    if (value.startsWith(FROM)) {
      const [from = '', kind] = value.slice(FROM.length).split('|') as [string, PortKind];
      const r = workflowInputTake(cut, node, i, from, kind);
      if (!r.ok) return services.reportMessage(r.reason);
      write(r.workflow, services.recalculate);
      return services.reportMessage(t.inputTaken(nameOf(from)));
    }
    if (cut !== now) useStore.setState({ workflow: cut, dirty: true, saved: false });
    const reason = useStore.getState().kitPlugFile(input.id, i, value.startsWith(FILE) ? value.slice(FILE.length) : null, [node]);
    if (reason) return services.reportMessage(reason);
    write(useStore.getState().workflow, services.recalculate);
  };
  /** One more Workflow on plug `i`, beside those it takes. */
  const add = (i: number, value: string) => {
    if (!value.startsWith(FROM)) return;
    const refused = graphLockProblem();
    if (refused) return services.reportMessage(refused);
    const [from = '', kind] = value.slice(FROM.length).split('|') as [string, PortKind];
    const r = workflowInputTake(useStore.getState().workflow, node, i, from, kind);
    if (!r.ok) return services.reportMessage(r.reason);
    write(r.workflow, services.recalculate);
    services.reportMessage(t.inputTaken(nameOf(from)));
  };
  /** NE14: plug `i`'s Rolle; the chain runs after it (what the blocks behind read changes). */
  const setRole = (i: number, value: string) => {
    if (!input) return;
    const role = isPlugRole(value) ? value : null;
    const refused = useStore.getState().kitPlugs(input.id, { op: 'role', index: i, role }, [node]);
    if (refused) return services.reportMessage(refused);
    write(useStore.getState().workflow, services.recalculate);
    services.reportMessage(tn.plugRoleSet(i + 1, role ? PLUG_ROLE_NAME[role] : null));
  };
  const roleOptions: (readonly [string, string])[] = [['', tn.plugRoleNone], ...PLUG_ROLES.map((r) => [r, PLUG_ROLE_NAME[r]] as const)];
  const drop = (i: number, from: string) => {
    const refused = graphLockProblem();
    if (refused) return services.reportMessage(refused);
    write(workflowInputDrop(useStore.getState().workflow, node, i, from), services.recalculate);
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
      <FieldGroup>{t.inputsTitle}</FieldGroup>
      {plugs.length === 0 ? <Note data={{ 'data-workflow-inputs-none': '' }}>{t.inputsNone}</Note> : null}
      <Fields>
        {plugs.map((p, i) => {
          const name = plugLabel(p) ?? tn.plugFree;
          const from = workflowInputsFrom(root, node, i);
          const offers = workflowOutputOffers(root, node, i).filter((o) => o.problem === null);
          const offerOptions = offers.map((o) => [fromValue(o.from, o.kind), t.inputFromWorkflow(o.workflow, o.output)] as const);
          const data = { 'data-workflow-input': String(i) };
          const roleName = `${name} · ${tn.plugRole}`;
          if (locked) {
            const word = p.source ? tn.plugFile(p.source.file) : from.length > 0 ? from.map((f) => t.inputFromWorkflow(nameOf(f), p.kind ? plugOutput(root, f, p.kind) : '')).join(', ') : t.inputNone;
            return (
              <div key={i} data-workflow-input-plug={String(i)}>
                <Field name={name} set data={data}>
                  {word}
                </Field>
                <Field name={roleName} set data={{ 'data-workflow-input-role': String(i) }}>
                  {p.role ? PLUG_ROLE_NAME[p.role] : tn.plugRoleNone}
                </Field>
              </div>
            );
          }
          const role = (
            <FieldChoice name={roleName} tip={tn.plugRoleTip} value={p.role ?? ''} options={roleOptions} onChoose={(v) => setRole(i, v)} data={{ 'data-workflow-input-role': String(i) }} />
          );
          if (from.length > 1) {
            // Several Workflows on one plug (Positionen and Mengen into „LV zusammenstellen“): each to give up, one more to add.
            return (
              <div key={i} data-workflow-input-many={String(i)} data-workflow-input-plug={String(i)}>
                {from.map((f) => (
                  <Field key={f} name={name} set data={{ ...data, 'data-workflow-input-from': f }}>
                    {t.inputFromWorkflow(nameOf(f), p.kind ? plugOutput(root, f, p.kind) : '')}{' '}
                    <Button small label={t.inputDropTip(nameOf(f))} onClick={() => drop(i, f)} data={{ 'data-workflow-input-drop': f }}>
                      {t.inputDrop}
                    </Button>
                  </Field>
                ))}
                {offers.length > 0 ? (
                  <FieldChoice name={t.inputMore} value="" options={[['', t.inputMoreChoose], ...offerOptions]} onChoose={(v) => add(i, v)} data={{ 'data-workflow-input-more': String(i) }} />
                ) : null}
                {role}
              </div>
            );
          }
          const current = from[0] && p.kind ? fromValue(from[0], p.kind) : p.source ? `${FILE}${p.source.file}` : '';
          // A plug with a Datenart takes only a file of that Datenart (the file decides it, KA3); a free one any file IN reads.
          const files = ablage.filter((n) => {
            const kind = ablageFileKind(root, blockFiles, n);
            return kind !== null && (!p.kind || kind === p.kind);
          });
          const options: (readonly [string, string])[] = [['', t.inputNone], ...files.map((n) => [`${FILE}${n}`, tn.plugFile(n)] as const), ...offerOptions];
          if (current !== '' && !options.some(([v]) => v === current)) {
            options.push([current, from[0] && p.kind ? t.inputFromWorkflow(nameOf(from[0]), plugOutput(root, from[0], p.kind)) : tn.plugFile(p.source?.file ?? '')]);
          }
          return (
            <div key={i} data-workflow-input-plug={String(i)}>
              <FieldChoice name={name} value={current} options={options} onChoose={(v) => choose(i, v)} data={data} />
              {role}
            </div>
          );
        })}
      </Fields>
      {locked ? null : (
        <Button kind="link" small tip={tn.plugFileLoadTip} onClick={load} data={{ 'data-workflow-input-laden': node }}>
          {tn.plugFileLoad}
        </Button>
      )}
    </section>
  );
}

/** The name of the OUT plug of the Workflow node `from` that gives `kind` (`portLabel`). */
function plugOutput(root: Workflow, from: string, kind: PortKind): string {
  const b = root.blocks.find((x) => x.id === from);
  return b ? portLabel(b, 'out', kind) : '';
}
