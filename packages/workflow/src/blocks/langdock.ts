import { aiBlock } from './ai-block.js';

export const langdockBlock = aiBlock('langdock', 'LDK', 'Langdock (remote)', {
  short: 'Geplant: Langdock erreicht nur entfernte MCP-Server',
  long: 'Geplant: Langdock rechnet in der Cloud oder auf einem eigenen Server und ruft Projektdaten über die Befehle ab. Langdock erreicht nur MCP-Server über eine Web-Adresse; ein gesicherter Server dafür ist offen. Bis dahin läuft nichts.',
});
