// Fonts bundled (no network): Inter Tight for the text, Inter for figures and as the fallback.
import '@fontsource/inter-tight/400.css';
import '@fontsource/inter-tight/500.css';
import '@fontsource/inter-tight/600.css';
import '@fontsource/inter/400.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FrameLayout } from './layout.js';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <FrameLayout search={window.location.search} />
    </StrictMode>,
  );
}
