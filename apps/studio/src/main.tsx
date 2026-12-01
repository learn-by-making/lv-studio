// Fonts of the layouts, bundled (no network): Stapel uses Inter 300–500, Reiter Inter Tight and Inter,
// Tabelle and Klassisch Inter Tight 400–600.
import '@fontsource/inter/300.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter-tight/400.css';
import '@fontsource/inter-tight/500.css';
import '@fontsource/inter-tight/600.css';
import './studio.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@lv-studio/gemeinsam/error-boundary';
import { saveAfterCrash } from './crash.js';
import { Studio } from './studio.js';

// One build, everything in it (decision 0065, 06.11.2026: no Plus build any more).
document.title = 'LV-Studio';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary onSave={saveAfterCrash}>
        <Studio search={window.location.search} />
      </ErrorBoundary>
    </StrictMode>,
  );
}
