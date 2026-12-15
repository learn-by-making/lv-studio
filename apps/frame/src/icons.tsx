/**
 * The frame's own signs for the top bar and the two side rails: plain line drawings, 16 px, stroke
 * 1.4 px, in the colour of the text around them (`currentColor`). Drawn for LV-Studio after the
 * design's sketches; none comes from a licensed set of symbols. Hidden from a screen reader: the
 * button around a sign carries its name.
 */
import type { ReactNode } from 'react';

function Sign({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      data-frame-sign=""
    >
      {children}
    </svg>
  );
}

/** ☰ the menu. */
export const MenuSign = () => (
  <Sign>
    <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
  </Sign>
);

/**
 * The Fahrplan: one straight line with three stops, as the Fahrplan itself is drawn. The line is drawn only
 * between the stops, so the stops stay open on any ground. (Until 14 Dec 2026 both signs were two things joined
 * by an angled line, circles here and squares there, and were taken for each other: the maintainer's finding.)
 */
export const TransitSign = () => (
  <Sign size={13}>
    <circle cx="3" cy="8" r="1.7" />
    <circle cx="8" cy="8" r="1.7" />
    <circle cx="13" cy="8" r="1.7" />
    <path d="M4.7 8h1.6M9.7 8h1.6" />
  </Sign>
);

/** The Baukasten: three blocks laid in bond, no line (four squares in a grid are the Projekt-Browser's). */
export const KitSign = () => (
  <Sign size={13}>
    <rect x="1.5" y="9" width="6" height="4" />
    <rect x="8.5" y="9" width="6" height="4" />
    <rect x="5" y="3.5" width="6" height="4" />
  </Sign>
);

export const UndoSign = () => (
  <Sign>
    <path d="M5 4 2.5 6.5 5 9" />
    <path d="M2.5 6.5h7a3.5 3.5 0 0 1 0 7H7" />
  </Sign>
);

export const RedoSign = () => (
  <Sign>
    <path d="m11 4 2.5 2.5L11 9" />
    <path d="M13.5 6.5h-7a3.5 3.5 0 0 0 0 7H9" />
  </Sign>
);

export const SaveSign = () => (
  <Sign>
    <path d="M2.5 2.5h9l2 2v9h-11z" />
    <path d="M5 2.5V6h5V2.5M5 13.5v-4h6v4" />
  </Sign>
);

/** The Workflow: an input, a work block and an output in a row. */
export const WorkflowSign = () => (
  <Sign>
    <circle cx="3.5" cy="4" r="1.8" />
    <rect x="6.5" y="6.5" width="3.5" height="3.5" />
    <rect x="11" y="10.5" width="3.5" height="3.5" />
    <path d="M5.3 4h2.9v2.5M10 8.2h2.8v2.3" />
  </Sign>
);

/** Dateien: a folder. */
export const FilesSign = () => (
  <Sign>
    <path d="M1.5 4.5H6L7.5 6h7v7h-13z" />
  </Sign>
);

/** Offene Punkte: a checklist, one box ticked and two empty, each with its line. */
export const OpenItemsSign = () => (
  <Sign>
    <path d="M2 2.5h3v3H2z" />
    <path d="m2.6 4 .8.8L4.8 3" />
    <path d="M2 7h3v3H2zM2 11.5h3v3H2z" />
    <path d="M7.5 4h6.5M7.5 8.5h6.5M7.5 13h6.5" />
  </Sign>
);

/** Eigenschaften: three sliders. */
export const PropertiesSign = () => (
  <Sign>
    <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
    <circle cx="5.5" cy="4" r="1.4" />
    <circle cx="10.5" cy="8" r="1.4" />
    <circle cx="7" cy="12" r="1.4" />
  </Sign>
);

export const SearchSign = () => (
  <Sign>
    <circle cx="7" cy="7" r="4.2" />
    <path d="m10.2 10.2 3.3 3.3" />
  </Sign>
);

/** Verlauf: a clock with the arrow going back. */
export const HistorySign = () => (
  <Sign>
    <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.6h2.6" />
    <path d="M8 5v3.2l2 1.2" />
  </Sign>
);

/** Hinweise: a triangle with its mark. */
export const NoticesSign = () => (
  <Sign>
    <path d="M8 2l6.5 11.5h-13z" />
    <path d="M8 6.5v3M8 11.5v.2" />
  </Sign>
);

/** Info: an i in a circle. */
export const InfoSign = () => (
  <Sign>
    <circle cx="8" cy="8" r="5.8" />
    <path d="M8 7.2v4M8 4.8v.2" />
  </Sign>
);

/** The window „Demo“ (NE5.4): a path from one stop to the next. */
export const DemoSign = () => (
  <Sign>
    <path d="M3 12.5h3.5l3-9H13" />
    <circle cx="3" cy="12.5" r="1.4" />
    <circle cx="13" cy="3.5" r="1.4" />
  </Sign>
);

/* ---------- the group at the right of a window's title line ---------- */

/** A padlock: the lock of a Workflow's phase (the windows' lock „Andocken sperren“ went on 14 Dec 2026). */
export const LockSign = () => (
  <Sign size={14}>
    <rect x="3.5" y="7" width="9" height="7" />
    <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
  </Sign>
);

/** Docking at a side: a frame with that side filled. */
export const DockSideSign = ({ side }: { side: 'left' | 'right' | 'bottom' | 'top' }) => {
  const fill = { left: { x: 2, y: 3, w: 4, h: 10 }, right: { x: 10, y: 3, w: 4, h: 10 }, bottom: { x: 2, y: 9, w: 12, h: 4 }, top: { x: 2, y: 3, w: 12, h: 4 } }[side];
  return (
    <Sign size={14}>
      <rect x="2" y="3" width="12" height="10" />
      <rect x={fill.x} y={fill.y} width={fill.w} height={fill.h} fill="currentColor" stroke="none" />
    </Sign>
  );
};

/** Floating („schwebend“): two frames, one over the other. */
export const FloatSign = () => (
  <Sign size={14}>
    <rect x="2" y="5.5" width="8.5" height="7.5" />
    <path d="M5.5 5.5V3h8.5v7.5h-3.5" />
  </Sign>
);

/** ⧉ in a browser window of its own: a frame and an arrow out of it. */
export const PopOutSign = () => (
  <Sign size={14}>
    <path d="M7 3H2.5v10.5H13V9" />
    <path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5" />
  </Sign>
);

/** Vollbild: four corners outwards. */
export const FullSign = () => (
  <Sign size={14}>
    <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />
  </Sign>
);

/** Back from Vollbild: four corners inwards. */
export const UnfullSign = () => (
  <Sign size={14}>
    <path d="M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5" />
  </Sign>
);

/** × closes. */
export const CloseSign = () => (
  <Sign size={14}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </Sign>
);

/* ---------- further rail signs ---------- */

/** Gliederung: lines indented under a stem. */
export const OutlineSign = () => (
  <Sign>
    <path d="M2.5 3.5h5M4.5 7h6M4.5 10.5h6M2.5 14h5" />
    <path d="M2.5 3.5v10.5" strokeWidth="1" />
  </Sign>
);

/**
 * The Projekt-Browser: four squares (until 14 Dec 2026 the sign of the window „Projekte“, which went; the browser's
 * own sign, three lines with a point on each, was the twin of Eigenschaften's sliders and went with it).
 */
export const ProjectsSign = () => (
  <Sign>
    <rect x="2" y="2.5" width="5" height="5" />
    <rect x="9" y="2.5" width="5" height="5" />
    <rect x="2" y="9" width="5" height="5" />
    <rect x="9" y="9" width="5" height="5" />
  </Sign>
);

/** Einstellungen: a gear with eight teeth round a hole (never rays: the sun is light/dark's). */
export const SettingsSign = () => (
  <Sign>
    <path d="M13.05 6.75 14.91 6.9 14.91 9.1 13.05 9.25 12.45 10.68 13.66 12.11 12.11 13.66 10.68 12.45 9.25 13.05 9.1 14.91 6.9 14.91 6.75 13.05 5.32 12.45 3.89 13.66 2.34 12.11 3.55 10.68 2.95 9.25 1.09 9.1 1.09 6.9 2.95 6.75 3.55 5.32 2.34 3.89 3.89 2.34 5.32 3.55 6.75 2.95 6.9 1.09 9.1 1.09 9.25 2.95 10.68 3.55 12.11 2.34 13.66 3.89 12.45 5.32z" />
    <circle cx="8" cy="8" r="2.2" />
  </Sign>
);

/** The PDF-Werkzeug: a sheet with a turned corner and a measured line on it. */
export const PdfToolSign = () => (
  <Sign>
    <path d="M3.5 1.5h6l3 3v10h-9z" />
    <path d="M9.5 1.5v3h3" />
    <path d="M5.5 10.5h5M5.5 9.5v2M10.5 9.5v2" />
  </Sign>
);

/** The Wandler: two arrows turning one file kind into another. */
export const ConverterSign = () => (
  <Sign>
    <path d="M2 5.5h11M10.5 3 13 5.5 10.5 8" />
    <path d="M14 10.5H3M5.5 8 3 10.5 5.5 13" />
  </Sign>
);

/**
 * The standard logo at the foot of the left rail: the circle of the learnbymaking mark, split by a
 * diagonal (the middle of the mark on learnbymaking.com, the „learnbymaking-Kreis“ of the design).
 * It stands until the planner loads her own (NB1.3; from 7 to 9 Dec 2026 a ring with a point stood
 * there as a placeholder).
 */
export const LearnbymakingMark = ({ label }: { label: string }) => (
  <svg viewBox="597 100 700 700" width="24" height="24" role="img" aria-label={label} fill="currentColor" data-frame-logo-mark="">
    <path d="M1202.6 210.9 A350 350 0 0 1 805.5 770.1 Z" />
    <path d="M1088.5 129.9 A350 350 0 0 0 691.4 689.1 Z" />
  </svg>
);
