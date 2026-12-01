/**
 * Small behaviours several shared parts need, drawn with the layout's controls (0055).
 */
import { fmt, parseDe } from '@lv-studio/lv-model';
import { useEffect, useState } from 'react';
import { type Data, useDesign } from './design.js';

/**
 * A button that asks once more before it acts („entfernen" → „wirklich entfernen?"). `name` is the
 * accessible name of the first step as it is, for a sign as the visible word („✕" → „Stand entfernen");
 * `data` marks both steps (the second also with `data-confirm-ask`).
 */
export function ConfirmButton({
  question,
  onYes,
  children,
  label,
  name,
  data,
}: {
  question: string;
  onYes: () => void;
  children: string;
  label?: string;
  name?: string;
  data?: Data;
}) {
  const { ui, services } = useDesign();
  const [open, setOpen] = useState(false);
  const questions = services.confirm;
  const first = name ? { label: name } : label ? { label: `${label}: ${children}` } : {};
  const marks = data ? { data } : {};
  if (questions) {
    return (
      <ui.Button
        {...first}
        {...marks}
        onClick={() => {
          if (questions(label ? `${label}: ${question}` : question)) onYes();
        }}
      >
        {children}
      </ui.Button>
    );
  }
  return open ? (
    <ui.Button
      {...(label ? { label: `${label}: ${question}` } : {})}
      data={{ ...data, 'data-confirm-ask': '' }}
      onClick={() => {
        onYes();
        setOpen(false);
      }}
    >
      {question}
    </ui.Button>
  ) : (
    <ui.Button {...first} {...marks} onClick={() => setOpen(true)}>
      {children}
    </ui.Button>
  );
}

/**
 * An input that keeps a draft and hands it over only on leaving the field (and Enter, for one
 * line): a value is a decision, not every keystroke of it. A change from outside (another layout,
 * an import) replaces the draft.
 */
export function Draft({
  label,
  value,
  set,
  multiline = false,
  date = false,
  wide,
  placeholder,
}: {
  label: string;
  value: string;
  set: (v: string) => void;
  multiline?: boolean;
  date?: boolean;
  wide?: boolean;
  placeholder?: string;
}) {
  const { ui } = useDesign();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const done = () => {
    if (draft !== value) set(draft);
  };
  const extra = placeholder === undefined ? {} : { platzhalter: placeholder };
  if (multiline)
    return (
      <ui.TextField
        label={label}
        value={draft}
        onChange={setDraft}
        onDone={done}
        rows={2}
        {...extra}
      />
    );
  return (
    <ui.Input
      label={label}
      value={draft}
      onChange={setDraft}
      onDone={done}
      {...extra}
      {...(wide ? { wide } : {})}
      {...(date ? { kind: 'datum' as const } : {})}
    />
  );
}

/**
 * A number typed the German way (1,5), handed over on leaving the field or Enter. An emptied field
 * is `null` — „not applied", never 0; something that is no number keeps the old value.
 */
export function NumberField({
  label,
  value,
  onSet,
  placeholder,
}: {
  label: string;
  value: number | null;
  onSet: (v: number | null) => void;
  placeholder?: string;
}) {
  const { ui } = useDesign();
  const shown = value == null ? '' : fmt(value);
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const done = () => {
    const text = draft.trim();
    const n = text === '' ? null : parseDe(text);
    if (text !== '' && n == null) return setDraft(shown);
    if (n !== value) onSet(n);
  };
  return <ui.Input label={label} value={draft} onChange={setDraft} onDone={done} {...(placeholder ? { placeholder } : {})} />;
}
