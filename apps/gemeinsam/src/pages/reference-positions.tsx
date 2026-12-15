/**
 * The page of „Bezugspositionen finden“ (NE11.3) by the rule of every block's page: its step „Vorschläge“ on
 * top; left what arrived, the block's settings (which positions it compares, how alike they must be) and the
 * proposals, each with „Übernehmen“ or „Zurücknehmen“; right what goes out: the Befunde (`BlockOutput`).
 *
 * The block never changes the LV. „Übernehmen“ is the planner's action per proposal (`adoptReference` in
 * app-state): the position's long text becomes the wording of the own settings with the link to the other
 * position, in the LV block the proposal came from. A proposal's state is read against the LV now
 * (`referenceStateOf`), said in a word, never by colour alone. Like every shared part it writes no class of
 * its own, no colour and no word.
 */
import {
  adoptReference,
  referencePayloadOf,
  referencePreviewFor,
  referenceStateOf,
  undoReference,
  useReferenceWording,
  useStore,
} from '@lv-studio/app-state';
import { REFERENCE_SCOPES, referenceDefaults, referenceSettingsOf } from '@lv-studio/lv-vergleich';
import { blockAt } from '@lv-studio/workflow';
import { useEffect, useMemo, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { BlockArrived, BlockOutput } from '../dock/block-flow.js';
import { BlockSteps, StepHalves } from '../dock/block-steps.js';

const EMPTY: Readonly<Record<string, unknown>> = {};

/** A number field that writes the block's config when it is left or Enter is pressed. */
function NumberSetting({ label, value, onDone }: { label: string; value: number; onDone: (n: number) => void }) {
  const { ui } = useDesign();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <ui.Input
      label={label}
      value={text}
      onChange={setText}
      onDone={() => {
        const n = Number(text.replace(',', '.'));
        if (Number.isFinite(n) && n !== value) onDone(n);
        else setText(String(value));
      }}
    />
  );
}

/** The page of the „Bezugspositionen finden“ block at report id `block`. */
export function ReferencePositionsPage({ block }: { block: string }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.referencePositions;
  const report = useStore((s) => s.runReport);
  const project = useStore((s) => s.project);
  const workflow = useStore((s) => s.workflow);
  const config = useStore((s) => blockAt(s.workflow, block)?.config ?? EMPTY);
  const wording = useReferenceWording((s) => s.wording);
  const settings = referenceSettingsOf(config);
  const defaults = referenceDefaults();
  const payload = useMemo(() => referencePayloadOf(report, block), [report, block]);
  const plainId = block.split('/').at(-1) as string;
  const write = (patch: Record<string, unknown>) => {
    useStore.getState().setBlockConfig(plainId, patch);
    void services.recalculate();
  };
  const say = (r: { ok: boolean; text?: string; grund?: string }) => services.reportMessage((r.ok ? r.text : r.grund) ?? '');

  const proposals = payload?.proposals ?? [];
  const choice = (
    <div
      data-bezug-settings={`${settings.scope}|${settings.minSimilarity}|${settings.minLength}`}
      title={t.defaults(t.scopes[defaults.scope] ?? defaults.scope, defaults.minSimilarity, defaults.minLength)}
    >
      <ui.Row kind="auswahl">
        <ui.Choice
          label={t.scope}
          name={`bezug-scope-${block}`}
          value={settings.scope}
          options={REFERENCE_SCOPES.map((s) => ({ value: s, label: t.scopes[s] ?? s }))}
          onChoice={(v) => write({ scope: v })}
        />
      </ui.Row>
      <ui.Row kind="auswahl">
        <NumberSetting label={t.similarity} value={settings.minSimilarity} onDone={(n) => write({ minSimilarity: n })} />
        <NumberSetting label={t.length} value={settings.minLength} onDone={(n) => write({ minLength: n })} />
      </ui.Row>
      {!payload ? (
        <p className={classes.quiet} data-bezug-missing="">
          {t.notRun}
        </p>
      ) : proposals.length === 0 ? (
        <p className={classes.quiet} title={t.noneTip}>
          {t.none}
        </p>
      ) : (
        <>
          <p className={classes.strong}>{t.count(proposals.length)}</p>
          <ul data-bezug-proposals={proposals.length}>
            {proposals.map((p) => {
              const state = referenceStateOf(project, workflow, p);
              return (
                <li key={p.id} data-bezug-proposal={p.id} data-bezug-state={state}>
                  <span className={classes.strong}>
                    {p.oz} {p.shortText}
                  </span>{' '}
                  <span>{t.like(p.targetOz, p.targetShortText)}</span>
                  <br />
                  <span className={`${classes.quiet} ${classes.small}`}>
                    {t.shared(p.similarity, p.unit)} · {t.but(p.difference)}
                  </span>
                  <br />
                  <span className={classes.small} data-bezug-becomes="" title={t.wordingHere}>
                    {t.becomes} {referencePreviewFor(p, wording)}
                  </span>
                  <ui.Row kind="aktionen">
                    <span className={classes.strong} data-bezug-state-word="">
                      {t.state[state] ?? state}
                    </span>
                    {state === 'uebernommen' ? (
                      <ui.Button kind="link" label={t.undoTip(p.oz)} onClick={() => say(undoReference(block, p.id))} data={{ 'data-bezug-undo': p.id }}>
                        {t.undo}
                      </ui.Button>
                    ) : (
                      <ui.Button
                        label={t.adoptTip(p.oz, p.targetOz)}
                        disabled={state !== 'offen'}
                        onClick={() => say(adoptReference(block, p.id))}
                        data={{ 'data-bezug-adopt': p.id }}
                      >
                        {t.adopt}
                      </ui.Button>
                    )}
                  </ui.Row>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
  return (
    <div data-bezug-page={block}>
      <BlockSteps
        definition="bezugspositionen"
        steps={{
          Vorschläge: {
            lead: t.lead,
            content: (
              <StepHalves
                step="Vorschläge"
                start={55}
                first={
                  <>
                    <BlockArrived block={block} />
                    {choice}
                  </>
                }
                second={<BlockOutput block={block} />}
              />
            ),
          },
        }}
      />
    </div>
  );
}
