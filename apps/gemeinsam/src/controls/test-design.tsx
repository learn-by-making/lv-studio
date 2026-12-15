/** Test helper: a bare Gestaltung for the shared parts' own tests (not exported by the package). */
import type { Controls, Design } from './design.js';
import { optionGroups } from './option-groups.js';
import { TEXTS } from '../texts.js';

/** A bare layout: plain elements, marked so the test sees which control a part asked for. */
const ui: Omit<Controls, 'List'> = {
  Button: ({ onClick, children, label, tip, disabled: from, pressed, data }) => (
    <button
      type="button"
      aria-label={label}
      title={tip}
      disabled={from}
      aria-pressed={pressed}
      onClick={onClick}
      {...data}
    >
      {children}
    </button>
  ),
  Switch: ({ label, on, onSwitch, tip, disabled }) => (
    <button type="button" role="switch" aria-checked={on} title={tip} disabled={disabled} onClick={onSwitch}>
      {label}
    </button>
  ),
  Choice: ({ label, value, options, onChoice, tip }) => (
    <select aria-label={label} title={tip} value={value} onChange={(e) => onChoice(e.target.value as typeof value)}>
      {optionGroups(options).map((run, i) => {
        const items = run.options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled} data-strong={o.strong ? '' : undefined}>
            {o.label}
          </option>
        ));
        return run.group === null ? items : (
          <optgroup key={`${i}:${run.group}`} label={run.group}>
            {items}
          </optgroup>
        );
      })}
    </select>
  ),
  Tick: ({ label, on, onSwitch, onlyBox, tip }) =>
    onlyBox ? (
      <input type="checkbox" aria-label={label} title={tip} checked={on} onChange={onSwitch} />
    ) : (
      <label>
        <input type="checkbox" title={tip} checked={on} onChange={onSwitch} />
        {label}
      </label>
    ),
  Input: ({ label, value, onChange, onDone, onEnter, kind, tip }) => (
    <input
      aria-label={label}
      title={tip}
      type={kind === 'passwort' ? 'password' : 'text'}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onDone}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (onEnter ?? onDone)?.();
      }}
    />
  ),
  Expand: ({ title, children }) => (
    <details>
      <summary>{title}</summary>
      {children}
    </details>
  ),
  TextField: ({ label, value, onChange, onDone, tip }) => (
    <textarea
      aria-label={label}
      title={tip}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onDone}
    />
  ),
  Section: ({ title, lead, children, data }) => (
    <section {...data}>
      <h4>{title}</h4>
      {lead ? <p>{lead}</p> : null}
      {children}
    </section>
  ),
  Hint: ({ children, data }) => (
    <p role="note" {...data}>
      {children}
    </p>
  ),
  Output: ({ options, onOutput }) => (
    <span>
      {options.map((o) => (
        <button key={o.value} type="button" data-ausgabe={o.value} onClick={() => onOutput(o.value)}>
          {o.label}
        </button>
      ))}
    </span>
  ),
  Row: ({ children, data }) => <div {...data}>{children}</div>,
  Table: ({ columns, rows }) => (
    <table>
      <tbody>
        <tr>
          {columns.map((s) => (
            <th key={s.key}>{s.label}</th>
          ))}
        </tr>
        {rows.map((z) => (
          <tr key={z.key} data-oz={z.key}>
            {columns.map((s) => (
              <td key={s.key}>{z.cells[s.key]}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  ),
  Subheading: ({ children }) => <h4>{children}</h4>,
  Empty: ({ sign, label, data }) => (
    <p role="status" aria-label={label} data-empty={sign} {...data}>
      …
    </p>
  ),
};
const uiWithList: Controls = { ...ui, List: ui.Table };

export const BARE: Design = {
  layout: 'test',
  ui: uiWithList,
  texts: TEXTS,
  services: {
    reportMessage: () => {},
    recalculate: async () => {},
    chooseFile: () => {},
    exampleFiles: () => ({}),
    toPosition: () => {},
  },
  classes: {
    quiet: 'leise',
    small: 'klein',
    strong: 'stark',
    count: 'zahl',
    before: 'vorher',
    after: 'nachher',
    warning: 'warnung',
  },
};
