// Fonts are bundled (no network), Latin and Latin Extended only: Cyrillic, Greek and Vietnamese
// fall back to the browser's system font.
import '@fontsource/inter-tight/latin-400.css';
import '@fontsource/inter-tight/latin-ext-400.css';
import '@fontsource/inter-tight/latin-600.css';
import '@fontsource/inter-tight/latin-ext-600.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@lv-studio/gemeinsam/error-boundary';
import { App } from './App.js';

const wurzel = document.getElementById('root');
if (wurzel) {
  createRoot(wurzel).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
}
