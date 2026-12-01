/**
 * Hand a generated file to the user.
 *
 * A blob URL built in the page: the content never goes to a server, which is
 * the whole promise of the app. The object URL is revoked after the click so
 * the blob does not sit in memory for the rest of the session.
 */
export function download(fileName: string, text: string, mimeType: string): void {
  downloadBytes(fileName, text, mimeType);
}

/**
 * The same, for a file that is bytes rather than text.
 *
 * A PDF put through a string would be corrupted on the way — silently, and
 * only visible when someone else cannot open it.
 */
export function downloadBytes(fileName: string, data: string | Uint8Array, mimeType: string): void {
  const blob = new Blob([data as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 500);
}
