/**
 * Gliederung und Nummerierung des LV as a shared part: the titles and Untertitel to create,
 * rename, move and delete, the project's OZ mask (levels, digits, step), the „beim Verschieben
 * automatisch neu nummerieren" setting and the command „Neu durchnummerieren" (1er / 10er).
 * What happens goes through the store's `lv-actions` (`insertTitle`, `moveTitle`, `renameTitle`,
 * `deleteTitle`, `renumberLv`, `setLvOptions`); this part only asks and shows the answer.
 */
import { useStore } from '@lv-studio/app-state';
import {
  joinOz,
  type OzLevel,
  type OzMask,
  ozHasLot,
  ozLevels,
  ozTitleDepth,
  parentTitleKey,
  titleKeyDepth,
} from '@lv-studio/lv-model';
import { useState } from 'react';
import { useDesign } from '../controls/design.js';

type LevelChoice = 'T' | 'LT' | 'TU' | 'LTU';

const LEVELS: Record<LevelChoice, OzLevel[]> = {
  T: ['title'],
  LT: ['lot', 'title'],
  TU: ['title', 'subtitle'],
  LTU: ['lot', 'title', 'subtitle'],
};

export function levelChoiceOf(mask: OzMask): LevelChoice {
  const key = ozLevels(mask).join();
  return (Object.keys(LEVELS) as LevelChoice[]).find((k) => LEVELS[k].join() === key) ?? 'LT';
}

/** An example OZ for a mask: first Los, first Titel, first Untertitel, first Position. */
export function exampleOz(mask: OzMask): string {
  return joinOz({ lot: '1', title: ozTitleDepth(mask) > 1 ? '1.1' : '1', position: mask.step }, mask);
}

/** A text field that keeps what is typed and saves it when the field is left. */
function NameField({ label, value, onSave }: { label: string; value: string; onSave: (v: string) => void }) {
  const { ui } = useDesign();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <ui.Input
      label={label}
      value={draft ?? value}
      onChange={setDraft}
      onDone={() => {
        if (draft !== null && draft.trim() !== '' && draft.trim() !== value) onSave(draft.trim());
        setDraft(null);
      }}
    />
  );
}

/** A digit count field: saved when the field is left, 1 to 6. */
function DigitsField({ label, value, onSave }: { label: string; value: number; onSave: (n: number) => void }) {
  const { ui } = useDesign();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <ui.Input
      label={label}
      value={draft ?? String(value)}
      onChange={setDraft}
      onDone={() => {
        if (draft !== null) onSave(Number(draft));
        setDraft(null);
      }}
    />
  );
}

export function StructureEditor() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.structure;
  const project = useStore((s) => s.project);
  const options = useStore((s) => s.lvOptions);
  const [step, setStep] = useState<'1' | '10'>('10');
  const [newTitle, setNewTitle] = useState('');
  const [newSub, setNewSub] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  if (!project) return null;
  const mask = options.mask;
  const depthMax = ozTitleDepth(mask);
  const st = () => useStore.getState();
  const say = (r: { ok: true; text: string } | { ok: false; grund: string }) => {
    setProblem(r.ok ? '' : r.grund);
    services.reportMessage(r.ok ? r.text : r.grund);
    return r.ok;
  };
  const countIn = (key: string) => project.positions.filter((p) => p.title === key && p.flags.isRemoved !== true).length;
  const holdsAny = (key: string) => project.positions.some((p) => p.title === key);
  const siblingsOf = (key: string) => project.titles.filter((x) => parentTitleKey(x.key) === parentTitleKey(key));

  const setMask = (patch: Partial<OzMask>) => {
    const next: OzMask = { ...mask, ...patch };
    const levels = patch.levels ?? ozLevels(next);
    if (!levels.includes('subtitle') && project.titles.some((x) => titleKeyDepth(x.key) > 1)) {
      setProblem(t.subtitlesInUse);
      return;
    }
    for (const d of [next.lot, next.title, next.position, next.subtitle ?? 2]) {
      if (!Number.isInteger(d) || d < 1 || d > 6) {
        setProblem(t.digitsRange);
        return;
      }
    }
    setProblem('');
    st().setLvOptions({ mask: next });
  };

  const rows = project.titles.map((title) => {
    const depth = titleKeyDepth(title.key);
    const sibs = siblingsOf(title.key);
    const at = sibs.findIndex((x) => x.key === title.key);
    const canSub = depth < depthMax && !holdsAny(title.key);
    return {
      key: title.key,
      cells: {
        oz: <span className={depth > 1 ? classes.quiet : classes.strong}>{`${depth > 1 ? '– ' : ''}${title.key}`}</span>,
        name: <NameField label={t.nameOf(title.key)} value={title.name} onSave={(v) => say(st().renameTitle(title.key, v))} />,
        positions: <span className={classes.count}>{countIn(title.key)}</span>,
        actions: (
          <ui.Row kind="aktionen">
            <ui.Button label={`${t.up}: ${title.key}`} disabled={at <= 0} onClick={() => say(st().moveTitle(title.key, at - 1))}>
              {t.up}
            </ui.Button>
            <ui.Button label={`${t.down}: ${title.key}`} disabled={at >= sibs.length - 1} onClick={() => say(st().moveTitle(title.key, at + 1))}>
              {t.down}
            </ui.Button>
            {canSub ? (
              <>
                <ui.Input
                  label={t.newSubName(title.key)}
                  value={newSub[title.key] ?? ''}
                  onChange={(v) => setNewSub({ ...newSub, [title.key]: v })}
                  placeholder={t.newSubDefault}
                />
                <ui.Button
                  label={`${t.addSub}: ${title.key}`}
                  onClick={() => {
                    const kids = project.titles.filter((x) => parentTitleKey(x.key) === title.key).length;
                    if (say(st().insertTitle(kids, newSub[title.key] ?? '', title.key))) setNewSub({ ...newSub, [title.key]: '' });
                  }}
                >
                  {t.addSub}
                </ui.Button>
              </>
            ) : null}
            <ui.Button label={`${t.remove}: ${title.key}`} disabled={holdsAny(title.key)} onClick={() => say(st().deleteTitle(title.key))}>
              {t.remove}
            </ui.Button>
          </ui.Row>
        ),
      },
    };
  });

  const example = exampleOz(mask);
  return (
    <ui.Section title={t.title} lead={t.lead} data={{ 'data-gliederung': '' }}>
      <ui.Subheading>{t.outlineTitle}</ui.Subheading>
      {rows.length === 0 ? <p className={classes.quiet}>{t.empty}</p> : null}
      {rows.length > 0 ? (
        <ui.Table
          data={{ 'data-gliederung-tabelle': '' }}
          columns={[
            { key: 'oz', label: t.columns.oz },
            { key: 'name', label: t.columns.name },
            { key: 'positions', label: t.columns.positions, count: true },
            { key: 'actions', label: t.columns.actions },
          ]}
          rows={rows}
        />
      ) : null}
      <ui.Row kind="aktionen">
        <ui.Input label={t.newTitleName} value={newTitle} onChange={setNewTitle} placeholder={t.newTitleDefault} />
        <ui.Button
          onClick={() => {
            if (say(st().insertTitle(project.titles.filter((x) => titleKeyDepth(x.key) === 1).length, newTitle))) setNewTitle('');
          }}
        >
          {t.newTitle}
        </ui.Button>
      </ui.Row>

      <ui.Subheading>{t.maskTitle}</ui.Subheading>
      <p className={classes.quiet}>{t.maskLead}</p>
      <ui.Choice
        name="oz-levels"
        label={t.levels}
        value={levelChoiceOf(mask)}
        options={(Object.keys(LEVELS) as LevelChoice[]).map((k) => ({ value: k, label: t.levelOptions[k] }))}
        onChoice={(k) => setMask({ levels: LEVELS[k] })}
      />
      <ui.Row kind="auswahl">
        {ozHasLot(mask) ? <DigitsField label={t.digitsLot} value={mask.lot} onSave={(n) => setMask({ lot: n })} /> : null}
        <DigitsField label={t.digitsTitle} value={mask.title} onSave={(n) => setMask({ title: n })} />
        {depthMax > 1 ? <DigitsField label={t.digitsSub} value={mask.subtitle ?? 2} onSave={(n) => setMask({ subtitle: n })} /> : null}
        <DigitsField label={t.digitsPosition} value={mask.position} onSave={(n) => setMask({ position: n })} />
      </ui.Row>
      <ui.Choice
        name="oz-step"
        label={t.step}
        value={String(mask.step) as '1' | '10'}
        options={[
          { value: '1', label: t.stepOptions['1'] },
          { value: '10', label: t.stepOptions['10'] },
        ]}
        onChoice={(v) => setMask({ step: Number(v) })}
      />
      <p className={classes.quiet} data-gliederung-beispiel="">
        {t.example(example)}
      </p>
      <ui.Tick label={t.autoMove} on={options.autoNumber} onSwitch={() => st().setLvOptions({ autoNumber: !options.autoNumber })} />
      <p className={classes.quiet}>{t.autoMoveLead}</p>
      {problem !== '' ? <ui.Hint kind="meldung">{problem}</ui.Hint> : null}

      <ui.Subheading>{t.renumberTitle}</ui.Subheading>
      <p className={classes.quiet}>{t.renumberLead}</p>
      <ui.Choice
        name="oz-renumber-step"
        label={t.renumberStep}
        value={step}
        options={[
          { value: '1', label: t.stepOptions['1'] },
          { value: '10', label: t.stepOptions['10'] },
        ]}
        onChoice={setStep}
      />
      <ui.Button kind="haupt" onClick={() => say(st().renumberLv({ title: true, step: Number(step) }))}>
        {t.renumberDo}
      </ui.Button>
    </ui.Section>
  );
}
