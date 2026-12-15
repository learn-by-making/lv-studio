// Runs first in the recognition's worker, before the tesseract core and tesseract.js's worker script (PW15).
// The tool promises no network: the core is in this worker and the language data is handed in as bytes, so nothing
// is ever fetched. Should a path of the library still try, it fails here at once instead of reaching out: fetch,
// importScripts, XMLHttpRequest, WebSocket and EventSource refuse.
(function () {
  var refuse = function () {
    throw new Error('Die Texterkennung greift nicht ins Netz.');
  };
  self.fetch = function () {
    return Promise.reject(new Error('Die Texterkennung greift nicht ins Netz.'));
  };
  self.importScripts = refuse;
  self.XMLHttpRequest = refuse;
  self.WebSocket = refuse;
  self.EventSource = refuse;
})();
