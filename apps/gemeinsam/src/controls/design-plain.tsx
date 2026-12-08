/**
 * Plain controls for a small tool without a project — the standalone PDF tool and the
 * standalone Wandler. Each tool passes its own class prefix (`pw`, `ww`) and draws them in its own
 * stylesheet; the words are the shared parts' (`TEXTS`). Loads no engine.
 */
import type { Controls, Design } from './design.js';
import { TEXTS } from '../texts.js';

/** The browser's file dialog. */
export function fileDialog(accept: string, onFile: (f: File) => void): void {
  const el = document.createElement('input');
  el.type = 'file';
  el.accept = accept;
  el.onchange = () => {
    const f = el.files?.[0];
    if (f) onFile(f);
  };
  el.click();
}

export function plainDesign(layout: string, p: string): Design {
  const ui: Controls = {
    Button: ({ onClick, children, label, disabled: from, pressed, data, kind }) => (
      <button
        type="button"
        className={kind === 'haupt' || kind === 'ziel' ? `${p}-k ${p}-k-haupt` : kind === 'link' ? `${p}-k ${p}-k-link` : `${p}-k`}
        title={label}
        aria-label={label}
        disabled={from}
        aria-pressed={pressed}
        onClick={onClick}
        {...data}
      >
        {children}
      </button>
    ),
    Switch: ({ label, on, onSwitch }) => (
      <button type="button" className={`${p}-k`} role="switch" aria-checked={on} onClick={onSwitch}>
        {on ? '✓ ' : ''}
        {label}
      </button>
    ),
    Choice: ({ label, value, options, onChoice }) => (
      <label className={`${p}-feld`}>
        <span>{label}</span>
        <select value={value} onChange={(e) => onChoice(e.target.value as typeof value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    ),
    Tick: ({ label, on, onSwitch, onlyBox }) =>
      onlyBox ? (
        <input type="checkbox" aria-label={label} checked={on} onChange={onSwitch} />
      ) : (
        <label className={`${p}-feld`}>
          <input type="checkbox" checked={on} onChange={onSwitch} />
          {label}
        </label>
      ),
    Input: ({ label, value, onChange, onDone, onEnter, placeholder, wide }) => (
      <label className={`${p}-feld`}>
        <span>{label}</span>
        <input
          className={wide ? `${p}-breit` : undefined}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onDone}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (onEnter ?? onDone)?.();
          }}
        />
      </label>
    ),
    TextField: ({ label, value, onChange, onDone, rows }) => (
      <label className={`${p}-feld`}>
        <span>{label}</span>
        <textarea rows={rows ?? 3} value={value} onChange={(e) => onChange(e.target.value)} onBlur={onDone} />
      </label>
    ),
    Expand: ({ title, children }) => (
      <details>
        <summary>{title}</summary>
        {children}
      </details>
    ),
    Section: ({ title, lead, children, data }) => (
      <section className={`${p}-abschnitt`} {...data}>
        <h2>{title}</h2>
        {lead ? <p className={`${p}-leise`}>{lead}</p> : null}
        {children}
      </section>
    ),
    Hint: ({ children, data }) => (
      <p className={`${p}-meldung`} role="note" {...data}>
        {children}
      </p>
    ),
    Output: ({ label, options, onOutput }) => (
      <div className={`${p}-reihe`} role="group" aria-label={label}>
        <span className={`${p}-leise`}>{label}:</span>
        {options.map((o) => (
          <button key={o.value} type="button" className={`${p}-k`} data-ausgabe={o.value} onClick={() => onOutput(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    ),
    Row: ({ children, data }) => (
      <div className={`${p}-reihe`} {...data}>
        {children}
      </div>
    ),
    Table: ({ columns, rows, data }) => (
      <table className={`${p}-tabelle`} {...data}>
        <thead>
          <tr>
            {columns.map((s) => (
              <th key={s.key} className={s.count ? `${p}-zahl` : undefined}>
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((z) => (
            <tr key={z.key}>
              {columns.map((s) => (
                <td key={s.key} className={s.count ? `${p}-zahl` : undefined}>
                  {z.cells[s.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    ),
    List: (props) => ui.Table(props),
    Subheading: ({ children }) => <h3>{children}</h3>,
    // A plain sign of its own: the frame draws its folder there.
    Empty: ({ sign, label, data }) => (
      <p className={`${p}-leise`} role="status" aria-label={label} title={label} data-empty={sign} {...data}>
        <span aria-hidden="true">{sign === 'folder' ? '▭ …' : '▤ …'}</span>
      </p>
    ),
  };

  return {
    layout,
    ui,
    texts: TEXTS,
    services: {
      reportMessage: () => {},
      recalculate: async () => {},
      chooseFile: fileDialog,
      exampleFiles: () => ({}),
      toPosition: () => {},
    },
    classes: {
      quiet: `${p}-leise`,
      small: `${p}-klein`,
      strong: `${p}-stark`,
      count: `${p}-zahl`,
      before: `${p}-vorher`,
      after: `${p}-nachher`,
      warning: `${p}-warnung`,
    },
  };
}
