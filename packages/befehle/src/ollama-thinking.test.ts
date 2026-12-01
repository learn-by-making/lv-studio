import { describe, expect, it } from 'vitest';
import { withoutThinking, readOllamaAnswer } from './ollama.js';

describe('ohneDenken', () => {
  it('keeps only the answer after the reasoning a model wrote into its content', () => {
    const raw =
      'We need to produce a short text.\nCount: 69.\n</think>\n\nLinoleum 2,5 mm, verklebt';
    expect(withoutThinking(raw)).toBe('Linoleum 2,5 mm, verklebt');
  });
  it('removes a leading think block', () => {
    expect(withoutThinking('<think>abwägen</think> Antwort')).toBe('Antwort');
  });
  it('leaves an answer without reasoning untouched', () => {
    expect(withoutThinking('Antwort')).toBe('Antwort');
  });
  it('applies to what the adapter reads from Ollama', () => {
    const a = readOllamaAnswer({ message: { role: 'assistant', content: 'x</think>Kurztext' } });
    expect(a.text).toBe('Kurztext');
  });
});
