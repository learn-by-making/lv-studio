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
import './studio.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@lv-studio/gemeinsam/error-boundary';
import { saveAfterCrash } from './crash.js';
import { Studio } from './studio.js';

// One build, everything in it: there is one version for everyone, nothing is locked.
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
