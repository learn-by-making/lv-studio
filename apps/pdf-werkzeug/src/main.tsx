// Schriften gebündelt (kein Netz).
import '@fontsource/inter-tight/400.css';
import '@fontsource/inter-tight/600.css';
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
