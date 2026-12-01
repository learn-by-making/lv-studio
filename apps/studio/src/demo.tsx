/**
 * The online demo (GitHub Pages, `npm run build:demo`) says what it is: for
 * trying out. What is saved stays in this browser under the demo's address,
 * and the downloaded file does not see it. The addresses are plain text, no
 * links: the build refuses any http(s) address in the page.
 *
 * Closing it lasts for this visit; the next visit shows it again.
 */
import { useState } from 'react';
import { T } from './strings.js';

declare const __LV_DEMO__: boolean | undefined;

/** True only in the demo build. */
export function isDemo(): boolean {
  return typeof __LV_DEMO__ !== 'undefined' && __LV_DEMO__ === true;
}

const CLOSED_KEY = 'lvs-studio-demo-zu';

function wasClosed(): boolean {
  try {
    return sessionStorage.getItem(CLOSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function DemoHint({ demo = isDemo() }: { demo?: boolean }) {
  const [closed, setClosed] = useState(wasClosed);
  if (!demo || closed) return null;
  return (
    <aside className="studio-demo" aria-label={T.demo.title}>
      <strong>{T.demo.title}</strong>
      <span>
        {T.demo.text} <b>{T.demo.address}</b>
      </span>
      <button
        type="button"
        aria-label={T.demo.close}
        title={T.demo.close}
        onClick={() => {
          try {
            sessionStorage.setItem(CLOSED_KEY, '1');
          } catch {
            /* storage blocked: closed until reload */
          }
          setClosed(true);
        }}
      >
        ×
      </button>
    </aside>
  );
}
