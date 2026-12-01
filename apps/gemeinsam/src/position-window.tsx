/**
 * The Positionsfenster (Stapel's „Fokus", brief 15 §3) as a shared part (0055): one position
 * with its long text, quantity and calculation path, locks, sources and history. It grows into
 * the Lebenslauf of a position, opened by a double-click on the OZ in every layout.
 *
 * Reading only, like the Lebenslauf will be: editing stays in the table. „bearbeiten",
 * „entsperren" and „zurücksetzen" are the layout's own table gestures, passed in; so are the
 * calculation path and the manual values with their conflicts, which each layout already draws
 * in its row details. The history filters the log by OZ text until positions carry their key
 * everywhere.
 */
import { useStore } from '@lv-studio/app-state';
import { eur, fmt, hasOverride, isUnlocked, longTextOf, type OverridableField, type Position, quantityOf, shortTextOf, subjectOf } from '@lv-studio/lv-model';
import { type ReactNode, useState } from 'react';
import { useDesign } from './design.js';
import { PinButton } from './slip.js';

const FIELDS: readonly OverridableField[] = ['shortText', 'longText', 'quantity'];

export function PositionWindow({
  p,
  onClose,
  onEdit,
  onReset,
  calculationPath,
  manualValues,
}: {
  p: Position;
  /** Closes the window; without it (the window „Eigenschaften“, 3b-1) there is no ✕ and no hint „Esc schließt“. */
  onClose?: () => void;
  /** Open the layout's editor for a field (long text; for a locked field this is the unlock). */
  onEdit: (field: OverridableField) => void;
  onReset: (field: OverridableField) => void;
  /** The layout's calculation path of the quantity (its row-detail breakdown). */
  calculationPath?: ReactNode;
  /** The layout's manual values and conflicts of this position. */
  manualValues?: ReactNode;
}) {
  const log = useStore((s) => s.project?.log ?? []);
  const history = useStore((s) => s.project?.manualHistory ?? []);
  const { ui, texts, classes } = useDesign();
  const t = texts.positionWindow;
  const my = log.filter((l) => l.text.includes(p.oz)).slice(-8).reverse();
  const changes = history.filter((h) => h.positionKey === p.key);
  const state = (f: OverridableField) =>
    p.manual ? t.state.manualPosition : hasOverride(p, f) ? t.state.fromManual : isUnlocked(p, f) ? t.state.unlocked : t.state.locked;
  const { on: einzahl, more: mehrzahl } = t.subject[subjectOf(p)] ?? t.subject.raum ?? { on: '', more: '' };

  return (
    <section data-positionsfenster={p.key} aria-label={`${t.title} ${p.oz}`}>
      <ui.Row kind="aktionen">
        <span className={`${classes.count} ${classes.quiet}`}>{p.oz}</span>
        <span className={classes.strong}>{shortTextOf(p) || t.withoutShortText}</span>
        {onClose ? <span className={`${classes.quiet} ${classes.small}`}>{t.escCloses}</span> : null}
        <PinButton p={p} />
        {onClose ? (
          <ui.Button label={t.close} onClick={onClose} data={{ 'data-icon-button': '' }}>
            ✕
          </ui.Button>
        ) : null}
      </ui.Row>
      <div data-pf-teile="">
        <div data-pf-teil="langtext">
          <ui.Subheading>{t.longText}</ui.Subheading>
          <p data-pf-langtext="" title={`${t.longText} ${t.edit}`} onDoubleClick={() => onEdit('longText')}>
            {longTextOf(p) || '—'}
          </p>
          <ui.Button label={`${t.longText} ${t.edit}`} onClick={() => onEdit('longText')} data={{ 'data-icon-button': '' }}>
            ✎
          </ui.Button>
        </div>
        <div data-pf-teil="menge">
          <ui.Subheading>{t.quantity}</ui.Subheading>
          <p className={classes.count}>
            {fmt(quantityOf(p))} {p.unit}
          </p>
          {p.manual ? <p className={classes.quiet}>{t.withoutCalculationPath}</p> : calculationPath}
        </div>
        <div data-pf-teil="sperren">
          <ui.Subheading>{t.lock}</ui.Subheading>
          <ui.Table
            columns={[
              { key: 'feld', label: t.columns.field },
              { key: 'stand', label: t.columns.state },
              { key: 'aktion', label: t.columns.action },
            ]}
            rows={FIELDS.map((f) => ({
              key: f,
              cells: {
                feld: t.fields[f],
                stand: <span className={hasOverride(p, f) ? classes.strong : classes.quiet}>{`${hasOverride(p, f) ? '✎ ' : ''}${state(f)}`}</span>,
                aktion: hasOverride(p, f) ? (
                  <ui.Button label={`${t.fields[f]} ${t.reset}`} onClick={() => onReset(f)}>
                    {t.reset}
                  </ui.Button>
                ) : !p.manual ? (
                  <ui.Button label={`${t.fields[f]} ${t.unlock}`} onClick={() => onEdit(f)}>
                    {t.unlock}
                  </ui.Button>
                ) : null,
              },
            }))}
          />
          {manualValues}
        </div>
        <div data-pf-teil="verlauf">
          <ui.Subheading>{t.sources}</ui.Subheading>
          <p className={classes.quiet}>
            {p.manual ? t.state.manualPosition : t.fromSources(p.contributions.length, einzahl, mehrzahl)}
            {p.skipped.length > 0 ? ` · ${t.skipped(p.skipped.length)}` : ''}
          </p>
          <ui.Subheading>{t.history}</ui.Subheading>
          {my.length === 0 && changes.length === 0 ? <p className={classes.quiet}>{t.noHistory}</p> : null}
          {changes.map((h) => (
            <div key={h.id} className={classes.small}>
              {t.fields[h.field as OverridableField] ?? h.field}: {String(h.from)} → {String(h.to)} · {h.reason} <span className={classes.quiet}>· {h.status}</span>
            </div>
          ))}
          {my.map((l) => (
            <div key={l.id} className={`${classes.small} ${classes.quiet}`}>
              {new Date(l.ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {l.text}
            </div>
          ))}
        </div>
        <Pricing positionKey={p.key} />
      </div>
    </section>
  );
}

const NO: readonly never[] = [];

const when = (iso: string) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * How the EP of this position came about (0063): the candidates of a taken-over estimate with
 * source, date and similarity, the spread, changes by hand with their reason, and the planner's
 * notes. His own record — it says so, and no export carries it.
 */
function Pricing({ positionKey }: { positionKey: string }) {
  const steps = useStore((s) => s.priceDetermination[positionKey] ?? NO);
  const note = useStore((s) => s.priceDeterminationNote);
  const { ui, texts, classes } = useDesign();
  const t = texts.positionWindow;
  const [text, setText] = useState('');
  return (
    <div data-pf-teil="preisermittlung">
      <ui.Subheading>{t.pricing}</ui.Subheading>
      <p className={`${classes.quiet} ${classes.small}`}>{t.pricingLead}</p>
      {steps.length === 0 ? <p className={classes.quiet}>{t.pricingEmpty}</p> : null}
      {steps.map((s, i) => (
        <div key={`${s.am}-${i}`} data-pf-preisschritt={s.art}>
          <p className={classes.small}>
            <span className={classes.quiet}>{when(s.am)}</span> · <span className={classes.strong}>{t.priceKind[s.art]}</span>
            {s.ep !== null ? ` · ${eur(s.ep)}` : ''} · {s.text}
          </p>
          {s.spanne ? (
            <p className={`${classes.small} ${classes.quiet}`}>
              {t.priceRange(s.spanne.min === null ? '—' : eur(s.spanne.min), s.spanne.median === null ? '—' : eur(s.spanne.median), s.spanne.max === null ? '—' : eur(s.spanne.max))}
            </p>
          ) : null}
          {s.kandidaten && s.kandidaten.length > 0 ? (
            <ui.Table
              columns={[
                { key: 'kurztext', label: t.priceCandidate.shortText },
                { key: 'ep', label: t.priceCandidate.ep, count: true },
                { key: 'quelle', label: t.priceCandidate.source },
                { key: 'datum', label: t.priceCandidate.date },
                { key: 'treffer', label: t.priceCandidate.hit },
              ]}
              rows={s.kandidaten.map((k, j) => ({
                key: `${j}`,
                cells: {
                  kurztext: k.kurztext,
                  ep: eur(k.ep),
                  quelle: k.quelle,
                  datum: k.datum ?? '—',
                  treffer: k.art === 'oz' ? t.priceHitOz : t.priceHitText(Math.round(k.aehnlichkeit * 100)),
                },
              }))}
            />
          ) : null}
        </div>
      ))}
      <ui.Row kind="aktionen">
        <ui.Input label={t.priceNote} value={text} onChange={setText} wide />
        <ui.Button
          disabled={text.trim() === ''}
          onClick={() => {
            note(positionKey, text);
            setText('');
          }}
        >
          {t.holdPriceNote}
        </ui.Button>
      </ui.Row>
    </div>
  );
}
