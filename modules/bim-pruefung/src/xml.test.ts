import { describe, expect, it } from 'vitest';
import { escapeXml, kind, parseXml, XmlError } from './xml.js';

describe('XML reader', () => {
  it('reads prefixes, attributes, entities, CDATA and skips comments', () => {
    const root = parseXml(
      `<?xml version="1.0"?><!-- c --><a:root xmlns:a="u" x='1 &amp; 2'><a:b>&lt;&#228;&#x00FC;&gt;</a:b><![CDATA[<raw>]]><c/></a:root>`,
    );
    expect(root.local).toBe('root');
    expect(root.attrs.x).toBe('1 & 2');
    expect(kind(root, 'b')?.text).toBe('<äü>');
    expect(root.text).toBe('<raw>');
    expect(kind(root, 'c')?.children).toEqual([]);
  });

  it('refuses mismatched and unclosed tags', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(XmlError);
    expect(() => parseXml('<a>')).toThrow(XmlError);
  });

  it('escapes what it writes', () => {
    expect(escapeXml(`<"&'>`)).toBe('&lt;&quot;&amp;&apos;&gt;');
  });
});
