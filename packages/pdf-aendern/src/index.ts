/**
 * Changing existing PDFs (`@cantoo/pdf-lib`, MIT, the only workspace that imports it): annotations written into a
 * new copy or burnt into its pages, the names of the annotations a PDF has, a new PDF from a plan of pages (PW10)
 * and a PDF's outline and page labels read and written, and a redacted copy whose redacted pages are pictures, with
 * its self-check (PW12, `redact.ts`, `redact-check.ts`, with the search of `scan.ts`, `drawn.ts` and `terms.ts`). Pure: no React, no DOM; the
 * caller hands in bytes and plain drafts and gets bytes back.
 */
export { ANNOTATION_SUBTYPES, type AnnotationSubtype, type DraftText, type PageBox, type PagePoint, type PdfAnnotationDraft, pdfDate, type Rgb, type StrokeLook } from './draft.js';
export { annotationNames, pdfJsId } from './names.js';
export { type LabelStyle, labelRanges, labelText, type OutlineEntry, type PageLabel, type PageLabelRange, type ReadOutlineItem, readOutline, readPageLabels, writeOutline, writePageLabels } from './outline.js';
export { type PlannedHit, type PlannedPage, type PlanRect, rectCovered, type UncoveredHit, uncoveredHits, unprovenPages } from './cover.js';
export { hiddenTextCopy, markedTextCopy, PROOF_HIDE, PROOF_HIDE_TAG, PROOF_TAG, type ProofCopyPage, type ProofCopyResult, type ProofOp, proofOpKey } from './proof-copy.js';
export { type PagePlanReport, type PagePlanResult, type PlanPageIn, type PlanSourceIn, writePagePlan } from './pages.js';
export {
  type FlatOutlineItem,
  geometryOf,
  hitSentence,
  imageMatrix,
  INFO_KEYS,
  normalRotate,
  type PageExtras,
  type PageGeometry,
  type PageTermHit,
  type RedactedPageImage,
  type RedactionFacts,
  type RedactionFactsResult,
  type RedactionReport,
  type RedactionScanResult,
  type RedactionWrite,
  type RedactionWriteResult,
  redactionFacts,
  redactionScan,
  uncoveredSentence,
  unprovenSentence,
  unreachableObjects,
  unreadableChars,
  viewTransform,
  writeRedacted,
} from './redact.js';
export { type DrawnBy, drawnWithoutRun } from './scan.js';
export { unmappedChars } from './unmapped.js';
export { DRAWN_TEXT_OPTIONS, type DrawnAnnotation, type DrawnText, drawnTextOf, type OperatorListLike, PDFJS_OPS } from './drawn.js';
export { type PdfJsLikeDocument, type PdfReadBack, type RedactionExpect, type RedactionVerdict, readBackWith, verifyRedacted } from './redact-check.js';
export { BYTE_CHECK_MIN_CHARS, containsTerm, foldChar, foldText, hasLetter, MIN_TERM_CHARS, termIn, termTooShort, tidyTerm } from './terms.js';
export { type Skipped, type WriteOptions, type WriteResult, writeAnnotations } from './write.js';
