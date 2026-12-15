// Fonts, bundled (no network): the frame uses Inter in the weights 400–700.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
// The skin „Architekt“: IBM Plex Sans Condensed and IBM Plex Mono (OFL), latin and latin-ext only.
import '@fontsource/ibm-plex-sans-condensed/latin-400.css';
import '@fontsource/ibm-plex-sans-condensed/latin-ext-400.css';
import '@fontsource/ibm-plex-sans-condensed/latin-600.css';
import '@fontsource/ibm-plex-sans-condensed/latin-ext-600.css';
import '@fontsource/ibm-plex-sans-condensed/latin-700.css';
import '@fontsource/ibm-plex-sans-condensed/latin-ext-700.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-ext-400.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-ext-600.css';
import '@lv-studio/gemeinsam/error-boundary.css';
import './studio.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@lv-studio/gemeinsam/error-boundary';
import type { TextRecognition } from '@lv-studio/gemeinsam/plan';
import { saveAfterCrash } from './crash.js';
import { Studio } from './studio.js';
// After the frame (`./studio.js`), so the modules and stylesheets keep the order they had before this file was split.
import { studioPlanDesk, studioProgramName } from '@lv-studio/gemeinsam/pages';

/**
 * LV-Studio on the page, for both files, as the PDF tool starts its two: `main.tsx` (the normal `lv-studio.html`) starts
 * it without a recognition, `main-texterkennung.tsx` (`lv-studio-texterkennung.html`, „LV-Studio mit Texterkennung“)
 * with one, handed to the desk of its PDF-Werkzeug (the page `pdf-plan`) before the first render.
 */
export function start(recognition?: TextRecognition): void {
  if (recognition) studioPlanDesk.handRecognition(recognition);
  // One build, everything in it: there is one version for everyone, nothing is locked.
  document.title = studioProgramName();
  const root = document.getElementById('root');
  if (!root) return;
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary onSave={saveAfterCrash}>
        <Studio search={window.location.search} />
      </ErrorBoundary>
    </StrictMode>,
  );
}
