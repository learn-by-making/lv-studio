/**
 * Plain controls without the engine: the frame's Design (`apps/frame/src/design.tsx`) and the standalone
 * tools' (`ToolFrame`) are built on them with the class prefix `fr`, drawn by the frame's stylesheet; the
 * words are the shared parts' (`TEXTS`). Loads no engine.
 */
import type { Controls, Design, Option } from './design.js';
import { optionGroups } from './option-groups.js';
import { TEXTS } from '../texts.js';

/** The browser's file dialog for several files at once; nothing happens when none is chosen. */
export function filesDialog(accept: string, onFiles: (files: File[]) => void): void {
  const el = document.createElement('input');
  el.type = 'file';
  el.multiple = true;
  el.accept = accept;
  el.onchange = () => {
    const list = [...(el.files ?? [])];
    if (list.length > 0) onFiles(list);
  };
  el.click();
}

/** The browser's file dialog for one file. */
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

/** One option of a select; a strong one in the layout's bold (`<p>-stark`). */
function plainOption<T extends string>(o: Option<T>, p: string) {
  return (
    <option key={o.value} value={o.value} disabled={o.disabled} className={o.strong ? `${p}-stark` : undefined}>
      {o.label}
    </option>
  );
}

export function plainDesign(layout: string, p: string): Design {
  const ui: Controls = {
    // A tip is the tooltip and, beside the name (the word or `label`), the accessible description (NF8). On a
    // field the tooltip stands on the whole label, word and field, and the field carries it as aria-description.
    Button: ({ onClick, children, label, tip, disabled: from, pressed, data, kind }) => (
      <button
        type="button"
        className={kind === 'haupt' || kind === 'ziel' ? `${p}-k ${p}-k-haupt` : kind === 'link' ? `${p}-k ${p}-k-link` : `${p}-k`}
        title={tip ?? label}
        aria-label={label}
        disabled={from}
        aria-pressed={pressed}
        onClick={onClick}
        {...data}
      >
        {children}
      </button>
    ),
    Switch: ({ label, on, onSwitch, tip, disabled }) => (
      <button type="button" className={`${p}-k`} role="switch" aria-checked={on} title={tip} disabled={disabled} onClick={onSwitch}>
        {on ? '✓ ' : ''}
        {label}
      </button>
    ),
    Choice: ({ label, value, options, onChoice, tip }) => (
      <label className={`${p}-feld`} title={tip}>
        <span>{label}</span>
        <select value={value} aria-description={tip} onChange={(e) => onChoice(e.target.value as typeof value)}>
          {optionGroups(options).map((run, i) =>
            run.group === null ? (
              run.options.map((o) => plainOption(o, p))
            ) : (
              <optgroup key={`${i}:${run.group}`} label={run.group}>
                {run.options.map((o) => plainOption(o, p))}
              </optgroup>
            ),
          )}
        </select>
      </label>
    ),
    Tick: ({ label, on, onSwitch, onlyBox, tip }) =>
      onlyBox ? (
        <input type="checkbox" aria-label={label} title={tip} checked={on} onChange={onSwitch} />
      ) : (
        <label className={`${p}-feld`} title={tip}>
          <input type="checkbox" aria-description={tip} checked={on} onChange={onSwitch} />
          {label}
        </label>
      ),
    Input: ({ label, value, onChange, onDone, onEnter, placeholder, wide, tip }) => (
      <label className={`${p}-feld`} title={tip}>
        <span>{label}</span>
        <input
          className={wide ? `${p}-breit` : undefined}
          aria-description={tip}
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
    TextField: ({ label, value, onChange, onDone, rows, tip }) => (
      <label className={`${p}-feld`} title={tip}>
        <span>{label}</span>
        <textarea rows={rows ?? 3} value={value} aria-description={tip} onChange={(e) => onChange(e.target.value)} onBlur={onDone} />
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
