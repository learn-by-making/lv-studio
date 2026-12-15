/**
 * Begründete Annahmen as a shared part: a missing quantity estimated from a ratio, set as a
 * manual value whose reason carries the calculation, and the register of every assumption of the
 * LV. Logic in `@lv-studio/app-state` (`annahmen.ts`); here only the form and the list.
 */
import { assumptionUnitWarning, assumptionsRegister, assumptionCalculate, assumptionSet, type AssumptionInput, useStore } from '@lv-studio/app-state';
import { fmt, parseDe, shortTextOf } from '@lv-studio/lv-model';
import { useState } from 'react';
import { useDesign } from '../controls/design-core.js';

const EMPTY: AssumptionInput = { verhaeltnis: 0, verhaeltnisEinheit: '', herkunft: '', bezug: 0, bezugText: '', aufrunden: true, liefert: '', bis: '' };

export function AssumptionPage() {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.assumptions;
  const project = useStore((s) => s.project);
  const positions = (project?.positions ?? []).filter((p) => !p.flags.isRemoved);
  const [key, setKey] = useState(positions[0]?.key ?? '');
  const [e, setE] = useState<AssumptionInput>(EMPTY);
  const [raw, setRaw] = useState({ verhaeltnis: '', bezug: '' });
  const [message, setMessage] = useState<string | null>(null);
  const p = positions.find((x) => x.key === key);
  const input = { ...e, verhaeltnis: parseDe(raw.verhaeltnis) ?? 0, bezug: parseDe(raw.bezug) ?? 0 };
  const preview = p ? assumptionCalculate(input, p.unit) : null;
  const register = assumptionsRegister(project);

  return (
    <>
      <ui.Section title={t.title} data={{ 'data-annahme-form': '' }}>
        <ui.Choice
          label={t.position}
          name="annahme-position"
          value={key}
          list
          options={positions.map((x) => ({ value: x.key, label: `${x.oz} ${shortTextOf(x)} (${x.unit})` }))}
          onChoice={setKey}
        />
        <ui.Row kind="auswahl">
          <ui.Input label={t.ratio} value={raw.verhaeltnis} onChange={(v) => setRaw({ ...raw, verhaeltnis: v })} placeholder="0,012" />
          <ui.Input label={t.unit} value={e.verhaeltnisEinheit} onChange={(v) => setE({ ...e, verhaeltnisEinheit: v })} placeholder="St/m²" />
          <ui.Input label={t.reference} value={raw.bezug} onChange={(v) => setRaw({ ...raw, bezug: v })} placeholder="850" />
          <ui.Input label={t.referenceText} value={e.bezugText} onChange={(v) => setE({ ...e, bezugText: v })} placeholder="m² NGF" />
        </ui.Row>
        <ui.Input label={t.provenance} value={e.herkunft} onChange={(v) => setE({ ...e, herkunft: v })} placeholder={t.provenancePlace} wide />
        <ui.Row kind="auswahl">
          <ui.Tick label={t.roundUp} on={e.aufrunden} onSwitch={() => setE({ ...e, aufrunden: !e.aufrunden })} />
          <ui.Input label={t.delivers} value={e.liefert} onChange={(v) => setE({ ...e, liefert: v })} placeholder="TGA" />
          <ui.Input label={t.until} value={e.bis} onChange={(v) => setE({ ...e, bis: v })} placeholder="15.11.2026" />
        </ui.Row>
        <p className={preview ? classes.strong : classes.quiet} title={preview ? undefined : t.previewEmptyTip} data-annahme-vorschau="">
          {preview ? preview.grund : t.previewEmpty}
        </p>
        {p && assumptionUnitWarning(input, p.unit) ? <p className={classes.warning}>▲ {assumptionUnitWarning(input, p.unit)}</p> : null}
        {/* What the button does is its tooltip (NF8b). */}
        <ui.Button
          tip={t.setTip}
          kind="haupt"
          disabled={!p || !preview}
          onClick={() => {
            if (!p) return;
            const r = assumptionSet(p, input);
            const text = r.ok ? t.wasSet(p.oz, fmt(r.menge), p.unit) : r.grund;
            setMessage(text);
            services.reportMessage(text);
          }}
        >
          {t.set}
        </ui.Button>
        {message ? <ui.Hint kind="meldung">{message}</ui.Hint> : null}
      </ui.Section>
      <ui.Section title={t.register} data={{ 'data-annahmen-register': '' }}>
        {register.length === 0 ? <p className={classes.quiet}>{t.registerEmpty}</p> : null}
        {register.length > 0 ? (
          <ui.Table
            columns={[
              { key: 'oz', label: t.columns.oz },
              { key: 'kurztext', label: t.columns.shortText },
              { key: 'menge', label: t.columns.quantity, count: true },
              { key: 'rechnung', label: t.columns.invoice },
              { key: 'liefert', label: t.columns.delivers },
              { key: 'bis', label: t.columns.until },
              { key: 'stand', label: t.columns.state },
              { key: 'gehe', label: '' },
            ]}
            rows={register.map((z) => ({
              key: z.positionKey,
              cells: {
                oz: z.oz,
                kurztext: z.kurztext,
                menge: `${typeof z.menge === 'number' ? fmt(z.menge) : z.menge} ${z.einheit}`,
                rechnung: <span className={classes.small}>{z.rechnung}</span>,
                liefert: z.liefert || <i className={classes.quiet}>{t.nobody}</i>,
                bis: z.bis || '—',
                stand: z.stand === 'offen' ? <b className={classes.strong}>{t.state.open}</b> : z.stand === 'Konflikt' ? <span className={classes.warning} title={t.state.conflictTip}>▲ {t.state.conflict}</span> : <span className={classes.quiet}>{t.state.replaced}</span>,
                gehe: (
                  <ui.Button kind="link" label={`${t.toPosition} ${z.oz}`} onClick={() => services.toPosition(z.positionKey)}>
                    {t.toPosition}
                  </ui.Button>
                ),
              },
            }))}
          />
        ) : null}
      </ui.Section>
    </>
  );
}
