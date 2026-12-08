import { aiBlock } from './ai-block.js';

export const claudeMcpBlock = aiBlock('claude-mcp', 'MCP', 'Claude über MCP', {
  short: 'Vorschau: Claude nutzt die Befehle über den MCP-Helfer',
  long: 'Vorschau: Claude Desktop oder Claude Code liest das Projekt über die Befehle des MCP-Helfers, mit dem eigenen Abo. Den Rechner verlässt, was Claude über die Befehle liest. Übernommen wird nur, was hier einzeln bestätigt wird.',
});
