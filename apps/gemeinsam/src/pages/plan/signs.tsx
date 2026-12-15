/**
 * The PDF tool's own signs: plain line drawings, 16 px, stroke 1.4 px, in the colour of the text around
 * them (`currentColor`), in the manner of the frame's signs (`apps/frame/src/icons.tsx`). Drawn for
 * LV-Studio after the design's sketches (`EigenstaendigPDFPlan`, `EigenstaendigPDFKommentar`); none
 * comes from a licensed set of symbols. Hidden from a screen reader: the button around a sign carries its name.
 */
import type { ReactNode } from 'react';
import type { PlanTool } from './session.js';

function Sign({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" data-plan-sign="">
      {children}
    </svg>
  );
}

/** One sign per tool of the strip. */
export const TOOL_SIGNS: Readonly<Record<PlanTool, ReactNode>> = {
  // an arrow pointer
  auswahl: (
    <Sign>
      <path d="M4 2.2v10.6l2.8-2.7 2 4.4 1.8-.9-2-4.3h3.8z" />
    </Sign>
  ),
  // four arrows outward: move the sheet
  verschieben: (
    <Sign>
      <path d="M8 1.8v12.4M1.8 8h12.4M6.2 3.6 8 1.8l1.8 1.8M6.2 12.4 8 14.2l1.8-1.8M3.6 6.2 1.8 8l1.8 1.8M12.4 6.2 14.2 8l-1.8 1.8" />
    </Sign>
  ),
  // a magnifier with a plus
  zoom: (
    <Sign>
      <circle cx="6.8" cy="6.8" r="4.4" />
      <path d="m10.1 10.1 4 4M4.9 6.8h3.8M6.8 4.9v3.8" />
    </Sign>
  ),
  // a letter T
  text: (
    <Sign>
      <path d="M3 4.2V2.6h10v1.6M8 2.6v10.8M5.8 13.4h4.4" />
    </Sign>
  ),
  // a cloud
  wolke: (
    <Sign>
      <path d="M4.2 12.2a2.3 2.3 0 0 1-.3-4.6 3.3 3.3 0 0 1 6.3-2.2 2.7 2.7 0 0 1 4 2.5 2.2 2.2 0 0 1-.6 4.3z" />
    </Sign>
  ),
  // a box and its arrow
  legende: (
    <Sign>
      <rect x="6.6" y="2" width="7.6" height="5.4" />
      <path d="M6.6 6.2 2.2 13.6M2.2 13.6l.4-2.4M2.2 13.6l2.2-.9" />
    </Sign>
  ),
  // a round stamp with a tick
  stempel: (
    <Sign>
      <circle cx="8" cy="8" r="5.8" />
      <path d="m5.4 8.1 1.8 1.8 3.4-3.6" />
    </Sign>
  ),
  // a measured length between two end marks
  strecke: (
    <Sign>
      <path d="M2.2 10.8 13.8 5.2M1.8 8.6l.9 4.4M13.3 3l.9 4.4" />
    </Sign>
  ),
  // a line through four points
  polylinie: (
    <Sign>
      <path d="M2 12.6 5.4 4.6l4.2 5.4 4.4-7.2" />
      <circle cx="2" cy="12.6" r=".8" />
      <circle cx="5.4" cy="4.6" r=".8" />
      <circle cx="9.6" cy="10" r=".8" />
      <circle cx="14" cy="2.8" r=".8" />
    </Sign>
  ),
  // a polygon, lightly filled
  flaeche: (
    <Sign>
      <path d="M2.4 4.2 9.8 2.4l3.8 5.4-2.6 6-8-1.8z" fill="currentColor" fillOpacity=".18" />
    </Sign>
  ),
  // an area, lightly filled, with a hole cut out: a deduction
  abzug: (
    <Sign>
      <path d="M2.2 2.6h11.6v10.8H2.2zM6.2 6.2v4h4v-4z" fill="currentColor" fillOpacity=".18" fillRule="evenodd" />
    </Sign>
  ),
  // a polygon's outline without fill, its corners marked: the perimeter
  umfang: (
    <Sign>
      <path d="M2.4 4.2 9.8 2.4l3.8 5.4-2.6 6-8-1.8z" />
      <circle cx="2.4" cy="4.2" r=".8" />
      <circle cx="9.8" cy="2.4" r=".8" />
      <circle cx="13.6" cy="7.8" r=".8" />
      <circle cx="11" cy="13.8" r=".8" />
      <circle cx="3" cy="12" r=".8" />
    </Sign>
  ),
  // three count marks
  zaehlen: (
    <Sign>
      <circle cx="4.6" cy="4.6" r="2.1" />
      <circle cx="11.4" cy="4.6" r="2.1" />
      <circle cx="8" cy="11.4" r="2.1" />
    </Sign>
  ),
  // two legs and the arc between them
  winkel: (
    <Sign>
      <path d="M2 13.4h12M2 13.4 10.8 3.6M6.8 13.4a4.8 4.8 0 0 0-1.4-3.5" />
    </Sign>
  ),
  // a circle, its centre and the line from the centre to the circle
  radius: (
    <Sign>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 8l4.2-4.2" />
      <circle cx="8" cy="8" r=".8" />
    </Sign>
  ),
  // a circle and the line across it through the centre
  durchmesser: (
    <Sign>
      <circle cx="8" cy="8" r="6" />
      <path d="M3.8 12.2l8.4-8.4" />
    </Sign>
  ),
  // a ruler
  kalibrieren: (
    <Sign>
      <path d="M1.6 11.2h12.8V7.6H1.6zM4.2 11.2V9.4M6.8 11.2V8.6M9.4 11.2V9.4M12 11.2V8.6" />
    </Sign>
  ),
  // a dashed frame with a small ruler in it: a region with a scale of its own
  ausschnitt: (
    <Sign>
      <path d="M1.8 2.6h12.4v10.8H1.8z" strokeDasharray="2.4 1.6" />
      <path d="M4.4 10.6h7.2M4.4 10.6V8.6M8 10.6V9.2M11.6 10.6V8.6" />
    </Sign>
  ),
  // lines of text, one of them under a solid bar: blacken
  schwaerzen: (
    <Sign>
      <path d="M2 3.4h12M2 12.6h12" />
      <path d="M2.6 6.2h10.8v3.6H2.6z" fill="currentColor" />
    </Sign>
  ),
  // a marker pen over a line of text
  hervorheben: (
    <Sign>
      <path d="M2.6 13.8h10.8M5 11.2l6.6-6.6 2 2-6.6 6.6H5z" />
      <path d="M9.6 6.6l2 2" />
    </Sign>
  ),
  // a letter U on its line
  unterstreichen: (
    <Sign>
      <path d="M4.6 2.4v5.2a3.4 3.4 0 0 0 6.8 0V2.4M3 13.8h10" />
    </Sign>
  ),
  // a letter S with a line through it
  durchstreichen: (
    <Sign>
      <path d="M2.6 8h10.8M11 4.4c-.8-1.4-4.8-1.8-5.8.2M5 11.6c.8 1.4 5 1.8 6-.4" />
    </Sign>
  ),
  // a speech bubble: a note pinned to the page
  notiz: (
    <Sign>
      <path d="M2.4 2.8h11.2v8H7.2l-3 2.6v-2.6H2.4z" />
    </Sign>
  ),
  // a letter T with a text cursor: free text on the page
  freitext: (
    <Sign>
      <path d="M2.8 3.6h8.4M7 3.6v9.6M12.8 9.6v4.2M11.8 9.6h2M11.8 13.8h2" />
    </Sign>
  ),
};

/** The magnifier of the search. */
export const SearchSign = () => (
  <Sign>
    <circle cx="7" cy="7" r="4.4" />
    <path d="m10.3 10.3 3.6 3.6" />
  </Sign>
);

/** A funnel: the filter of the list. */
export const FilterSign = () => (
  <Sign>
    <path d="M2.2 3h11.6L9.2 8.6v4.6l-2.4-1.2V8.6z" />
  </Sign>
);

/** An open eye: a layer is shown. */
export const EyeSign = () => (
  <Sign>
    <path d="M1.6 8s2.4-4.2 6.4-4.2S14.4 8 14.4 8s-2.4 4.2-6.4 4.2S1.6 8 1.6 8z" />
    <circle cx="8" cy="8" r="1.8" />
  </Sign>
);

/** An eye struck through: a layer is hidden. */
export const EyeClosedSign = () => (
  <Sign>
    <path d="M1.6 8s2.4-4.2 6.4-4.2S14.4 8 14.4 8s-2.4 4.2-6.4 4.2S1.6 8 1.6 8zM2.6 13.4 13.4 2.6" />
  </Sign>
);

/** Rückgängig: a curved arrow to the left. */
export const UndoSign = () => (
  <Sign>
    <path d="M5.2 3.4 2.4 6.2 5.2 9M2.6 6.2h6.8a3.8 3.8 0 0 1 0 7.6H6.6" />
  </Sign>
);

/** Wiederholen: a curved arrow to the right. */
export const RedoSign = () => (
  <Sign>
    <path d="M10.8 3.4l2.8 2.8-2.8 2.8M13.4 6.2H6.6a3.8 3.8 0 0 0 0 7.6h2.8" />
  </Sign>
);

/** Speichern: a disk. */
export const SaveSign = () => (
  <Sign>
    <path d="M2.6 2.6h8.6l2.2 2.2v8.6H2.6zM5 2.6v3.6h5.4V2.6M5 13.4V9.6h6v3.8" />
  </Sign>
);

/** Pages: two sheets. */
export const PagesSign = () => (
  <Sign>
    <path d="M4.6 2.4h6.8v9.4H4.6zM2.6 4.6v9h7" />
  </Sign>
);

/** Bookmarks: a ribbon. */
export const BookmarkSign = () => (
  <Sign>
    <path d="M4.2 2.2h7.6v11.6L8 10.8l-3.8 3z" />
  </Sign>
);

/** Ablage: a folder. */
export const FolderSign = () => (
  <Sign>
    <path d="M1.8 4.2v8.6h12.4V5.6H7.6L6.2 4.2z" />
  </Sign>
);

/** Kommentare: two speech bubbles, one behind the other. */
export const CommentsSign = () => (
  <Sign>
    <path d="M2 2.6h9v6.2H6.2L3.8 10.8v-2H2z" />
    <path d="M11 5.4h3v6h-1.4v1.8l-2.2-1.8H7.4V8.8" />
  </Sign>
);

/** Markierungen: a list with marks. */
export const ListSign = () => (
  <Sign>
    <path d="M5.6 4h8.2M5.6 8h8.2M5.6 12h8.2" />
    <path d="M2.2 4h1.2M2.2 8h1.2M2.2 12h1.2" />
  </Sign>
);

/** Werkzeugkasten: a tool box with its handle. */
export const ToolboxSign = () => (
  <Sign>
    <path d="M1.8 6.2h12.4v7.4H1.8zM1.8 9.4h12.4" />
    <path d="M5.6 6.2V4h4.8v2.2M7 9.4v1.6h2V9.4" />
  </Sign>
);
