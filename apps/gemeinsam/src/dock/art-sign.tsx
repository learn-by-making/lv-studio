/**
 * The sign of a block's Art (NB5.2, KA1.2), the same in the Baukasten's graph, the Fahrplan and its
 * legend: ◇ Übersetzer, □ Hauptbaustein, ■ Ausgabe, △ Ansicht, ○ Strukturbaustein (IN, OUT, a Workflow
 * node). The four signs the station groups had keep the Art closest to their meaning (◇ übersetzt, □ the
 * work, ■ what goes out, ○ where it comes in: IN); △ is the new one, a proposal for the maintainer. A
 * drawn line in the ink of its place (`currentColor`), never a colour of its own; the Art in words is the
 * caller's (`label`: the sign's name and tooltip), and „Eigenschaften“ says it, so the shape is never
 * alone. The Art is `roleOf()` (packages/workflow), never re-derived here.
 *
 * Like every shared part it writes no class and no colour: `data-art-sign` with the Art.
 */
import type { BlockRole } from '@lv-studio/workflow';

/** The five signs' geometry in a 12 × 12 box, one entry per Art; drawn by `ArtSign` and the Fahrplan's legend. */
export function ArtShape({ role }: { role: BlockRole }) {
  const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.3 } as const;
  if (role === 'struktur') return <circle cx="6" cy="6" r="4.6" {...line} />;
  if (role === 'uebersetzer') return <path d="M6 1.2 10.8 6 6 10.8 1.2 6z" {...line} strokeLinejoin="miter" />;
  if (role === 'hauptbaustein') return <rect x="1.65" y="1.65" width="8.7" height="8.7" {...line} />;
  if (role === 'ausgabe') return <rect x="1.5" y="1.5" width="9" height="9" fill="currentColor" />;
  return <path d="M6 1.4 10.9 10.2 1.1 10.2z" {...line} strokeLinejoin="miter" />;
}

export function ArtSign({ role, label }: { role: BlockRole; label: string }) {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" role="img" aria-label={label} data-art-sign={role}>
      <title>{label}</title>
      <ArtShape role={role} />
    </svg>
  );
}
