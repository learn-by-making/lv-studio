/**
 * The settings „Gliederung“ of the table as a shared part (GL.3): one row per level the LV has (its
 * digits 1–4 and its step, 1er or 10er), the digits and the step of the positions, the OZ they give,
 * „beim Verschieben neu nummerieren“, „Neu durchnummerieren“ and the sums. A change goes through the
 * store (`setOutlineMask`: one undo step, renumbered by the engine) and is refused there with its
 * German reason, which this part shows. It never creates or removes a level.
 *
 * The Gliederungspunkte themselves are inserted, renamed, moved and deleted in the LV view and the
 * window „Gliederung“ (GL.4), not here.
 */
import { useStore } from '@lv-studio/app-state';
import {
  joinOz,
  OZ_HEADING_DIGITS_MAX,
  OZ_MAX_PLACES,
  OZ_POSITION_DIGITS_MAX,
  type OzMask,
  ozDepth,
  ozHeadingDigits,
  ozHeadingStep,
  ozPlaces,
  outlineDepth,
  sumRuleFrom,
  titleKeyDepth,
  unevenOutline,
  unevenOutlineSentence,
} from '@lv-studio/lv-model';
import { useState } from 'react';
import { useDesign } from '../controls/design.js';
import { Button, Field, FieldGroup, Fields, Note, Segments } from '../controls/kit.js';

type Step = '1' | '10';
type Digits = '1' | '2' | '3' | '4' | '5' | '6';

/** The mask with the digits or the step of level `depth` (0: the positions) set. */
export function maskWith(mask: OzMask, depth: number, change: { digits?: number; step?: number }): OzMask {
  if (depth === 0) return { ...mask, ...(change.digits ? { position: change.digits } : {}), ...(change.step ? { step: change.step } : {}) };
  const headings = mask.headings.map((d, i) => (i === depth - 1 && change.digits ? change.digits : d));
  const steps = mask.headings.map((_d, i) => (i === depth - 1 && change.step ? change.step : ozHeadingStep(mask, i + 1)));
  const { headingSteps: _old, ...rest } = mask;
  return { ...rest, headings, ...(steps.some((s) => s !== 1) ? { headingSteps: steps } : {}) };
}

/** The OZ of the first position on the deepest of `levels` levels: each level's first number in its step. */
export function exampleOz(mask: OzMask, levels: number = ozDepth(mask)): string {
  const title = Array.from({ length: Math.max(1, levels) }, (_x, i) => String(ozHeadingStep(mask, i + 1))).join('.');
  return joinOz({ title, position: mask.step }, mask);
}

/** The choices of digits: 1 to 4, and a wider value the mask has (from an imported LV) beside them. */
function digitOptions(value: number, max: number): (readonly [Digits, string])[] {
  const n = Math.max(max, value);
  return Array.from({ length: n }, (_x, i) => [String(i + 1) as Digits, String(i + 1)] as const).filter(([d]) => Number(d) <= max || Number(d) === value);
}

/** The settings „Gliederung“: levels, positions, OZ, numbering, sums. */
function OutlineSettings() {
  const { texts, services } = useDesign();
  const t = texts.structure;
  const project = useStore((s) => s.project);
  const options = useStore((s) => s.lvOptions);
  const [problem, setProblem] = useState('');
  if (!project) return null;
  const mask = options.mask;
  const rule = sumRuleFrom(options.sumRule);
  const depth = outlineDepth(project);
  // Positions on different levels (NE1b.3): said here too, in the engine's sentence; nothing is changed.
  const uneven = unevenOutline(project);
  const st = () => useStore.getState();
  const say = (r: { ok: true; text: string } | { ok: false; grund: string }) => {
    setProblem(r.ok ? '' : r.grund);
    services.reportMessage(r.ok ? r.text : t.refused(r.grund));
    return r.ok;
  };
  const change = (level: number, what: { digits?: number; step?: number }) => say(st().setOutlineMask(maskWith(mask, level, what)));
  const live = project.positions.filter((p) => p.flags.isRemoved !== true);
  const rows = [
    ...Array.from({ length: depth }, (_x, i) => ({
      level: i + 1,
      name: t.level(i + 1),
      digits: ozHeadingDigits(mask, i + 1),
      step: ozHeadingStep(mask, i + 1),
      count: t.levelCount(project.titles.filter((x) => titleKeyDepth(x.key) === i + 1).length),
      max: OZ_HEADING_DIGITS_MAX,
    })),
    { level: 0, name: t.positions, digits: mask.position, step: mask.step, count: t.positionCount(live.length), max: OZ_POSITION_DIGITS_MAX },
  ];
  const example = exampleOz(mask, depth);
  return (
    <div data-gliederung-einstellung="">
      <FieldGroup>{t.levelsTitle}</FieldGroup>
      {depth === 0 ? <Note hint={t.noLevelsTip} data={{ 'data-gliederung-keine-ebene': '' }}>{t.noLevels}</Note> : null}
      {uneven ? <Note data={{ 'data-gliederung-ungleich': '' }}>{unevenOutlineSentence(uneven)}</Note> : null}
      {rows.map((row) => (
        <Fields key={row.level} label={row.name} data={{ 'data-gliederung-ebene': String(row.level) }}>
          <Field name={row.name} set data={{ 'data-gliederung-anzahl': '' }}>
            {row.count}
          </Field>
          <Field name={t.digits}>
            <Segments<Digits>
              label={t.digitsOf(row.name)}
              value={String(row.digits) as Digits}
              options={digitOptions(row.digits, row.max)}
              onChoose={(d) => change(row.level, { digits: Number(d) })}
              each="data-gliederung-stellen"
            />
          </Field>
          <Field name={t.step}>
            <Segments<Step>
              label={t.stepOf(row.name)}
              value={String(row.step) as Step}
              options={[
                ['1', t.stepOptions['1']],
                ['10', t.stepOptions['10']],
              ]}
              onChoose={(s) => change(row.level, { step: Number(s) })}
              each="data-gliederung-schritt"
            />
          </Field>
        </Fields>
      ))}
      <Fields>
        <Field name={t.oz} set data={{ 'data-gliederung-beispiel': '' }}>
          {t.example(example, ozPlaces(mask), OZ_MAX_PLACES)}
        </Field>
      </Fields>
      {problem !== '' ? (
        <Note data={{ 'data-gliederung-grund': '' }}>{t.refused(problem)}</Note>
      ) : null}

      <FieldGroup>{t.numberingTitle}</FieldGroup>
      <Fields>
        <Field name={t.autoMove}>
          <Segments<'aus' | 'an'>
            label={t.autoMove}
            tip={t.autoMoveTip}
            value={options.autoNumber ? 'an' : 'aus'}
            options={[
              ['aus', t.autoMoveOptions.aus],
              ['an', t.autoMoveOptions.an],
            ]}
            onChoose={(v) => st().setLvOptions({ autoNumber: v === 'an' })}
          />
        </Field>
      </Fields>
      <Fields>
        <Field name={t.renumber}>
          <Button small tip={t.renumberTip} data={{ 'data-gliederung-neu-nummerieren': '' }} onClick={() => say(st().renumberLv({ title: true }))}>
            {t.renumber}
          </Button>
        </Field>
      </Fields>

      <FieldGroup>{t.sumsTitle}</FieldGroup>
      <Fields data={{ 'data-gliederung-summen': '' }}>
        <Field name={t.sumsContingency}>
          <Segments<'nein' | 'ja'>
            label={t.sumsContingency}
            value={rule.bedarfMitGp ? 'ja' : 'nein'}
            options={[
              ['nein', t.sumsOptions.nein],
              ['ja', t.sumsOptions.ja],
            ]}
            onChoose={(v) => st().setSumsRule({ bedarfMitGp: v === 'ja' })}
          />
        </Field>
        <Field name={t.sumsAddOn}>
          <Segments<'nein' | 'ja'>
            label={t.sumsAddOn}
            value={rule.zulage ? 'ja' : 'nein'}
            options={[
              ['nein', t.sumsOptions.nein],
              ['ja', t.sumsOptions.ja],
            ]}
            onChoose={(v) => st().setSumsRule({ zulage: v === 'ja' })}
          />
        </Field>
      </Fields>
    </div>
  );
}

export function StructureEditor() {
  const { ui, texts } = useDesign();
  const t = texts.structure;
  const project = useStore((s) => s.project);
  if (!project) return null;
  return (
    <ui.Section title={t.title} data={{ 'data-gliederung': '' }}>
      <OutlineSettings />
    </ui.Section>
  );
}
