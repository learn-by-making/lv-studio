/**
 * Hand a generated file to the user, from inside the page: the content never goes to a server.
 * Bytes stay bytes (a PDF put through a string would be corrupted). The object URL is let go
 * after the click. The same as `downloadBytes` in app-state, for parts that load no engine.
 * `doc`: the document of the click — a part drawn in a browser window of its own (⧉) clicks there.
 */
export function download(name: string, content: Uint8Array | string, type: string, doc: Document = document): void {
  const blob = new Blob([content as BlobPart], { type: type });
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = name;
  doc.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 500);
}
