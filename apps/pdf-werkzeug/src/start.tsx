// Fonts bundled (no network), Latin and Latin Extended only: Inter in the weights frame.css uses, and
// IBM Plex for the skin „Architekt“ (OFL). Other scripts fall back to the browser's system font.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-ext-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-ext-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-ext-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-ext-700.css';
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
// The error page's style, shared with LV-Studio; everything else is the frame's stylesheet.
import '@lv-studio/gemeinsam/error-boundary.css';
import { ErrorBoundary } from '@lv-studio/gemeinsam/error-boundary';
import type { TextRecognition } from '@lv-studio/gemeinsam/plan';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';

/**
 * The tool on the page, for both files: `main.tsx` (the normal `pdf-werkzeug.html`) starts it without a recognition,
 * `main-texterkennung.tsx` (`pdf-werkzeug-texterkennung.html`, PW15) with one.
 */
export function start(recognition?: TextRecognition): void {
  const wurzel = document.getElementById('root');
  if (!wurzel) return;
  createRoot(wurzel).render(
    <StrictMode>
      <ErrorBoundary>
        <App search={window.location.search} {...(recognition ? { recognition } : {})} />
      </ErrorBoundary>
    </StrictMode>,
  );
}
