/**
 * The sign of a block's kind, as the Fahrplan draws its stops: ○ Eingang, ◇ übersetzt (and a check),
 * □ Arbeit, ■ Ausgabe. A drawn line in the ink of its place (`currentColor`), never a colour of its
 * own; the kind in words is the caller's (`label`: the sign's name and tooltip), so the shape is never
 * alone. Eingang, Ausgang and Workflow nodes have no group and no sign: the caller leaves it out.
 *
 * Like every shared part it writes no class and no colour: `data-art-sign` with the group.
 */
import type { StationGroup } from '@lv-studio/workflow';

export function ArtSign({ group, label }: { group: StationGroup; label: string }) {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" role="img" aria-label={label} data-art-sign={group}>
      <title>{label}</title>
      {group === 'eingang' ? <circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.3" /> : null}
      {group === 'uebersetzt' ? <path d="M6 1.2 10.8 6 6 10.8 1.2 6z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="miter" /> : null}
      {group === 'arbeit' ? <rect x="1.65" y="1.65" width="8.7" height="8.7" fill="none" stroke="currentColor" strokeWidth="1.3" /> : null}
      {group === 'ausgabe' ? <rect x="1.5" y="1.5" width="9" height="9" fill="currentColor" /> : null}
    </svg>
  );
}
