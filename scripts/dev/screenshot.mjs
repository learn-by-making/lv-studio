// Drive headless Chrome over CDP: open a URL, run click steps, take a screenshot.
// Usage: node scripts/dev/screenshot.mjs <url> <out.png> <step>...
//   step = "click:<text>" | "sel:<css selector>" | "eval:<js>" | "wait:<ms>"
// The Chrome profile folder is deleted at the end: otherwise every run leaves a Temp\cdp-* folder behind,
// and a few hundred runs fill tens of gigabytes.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, out, ...steps] = process.argv.slice(2);
const port = 9333 + Math.floor(Math.random() * 500);
const dir = mkdtempSync(join(tmpdir(), 'cdp-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--window-size=1400,900', 'about:blank',
]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(300);
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    target = list.find((t) => t.type === 'page');
  } catch {}
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await sleep(6000);
for (const s of steps) {
  if (s.startsWith('wait:')) await sleep(Number(s.slice(5)));
  if (s.startsWith('eval:')) {
    const r = await send('Runtime.evaluate', { expression: s.slice(5), returnByValue: true, awaitPromise: true });
    console.log(s.slice(0, 60), JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails?.text ?? null).slice(0, 400));
    await sleep(1500);
  }
  if (s.startsWith('sel:')) {
    const r = await send('Runtime.evaluate', { expression: `(() => { const el = document.querySelector(${JSON.stringify(s.slice(4))}); if (!el) return 'not found'; el.click(); return 'ok'; })()`, returnByValue: true });
    console.log(s, r.result?.result?.value);
    await sleep(2500);
  }
  if (s.startsWith('click:')) {
    const text = s.slice(6);
    const r = await send('Runtime.evaluate', { expression: `(() => { const el = [...document.querySelectorAll('button, a, [role=button], [role=tab], [data-tab]')].find((b) => (b.textContent || '').trim().toLowerCase().startsWith(${JSON.stringify(text.toLowerCase())})); if (!el) return 'not found'; el.click(); return 'ok'; })()`, returnByValue: true });
    console.log(s, r.result?.result?.value);
    await sleep(2500);
  }
}
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log('written', out);
ws.close();
chrome.kill();
await sleep(1000);
try {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
} catch {}
process.exit(0);
