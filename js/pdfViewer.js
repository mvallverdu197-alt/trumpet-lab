// PDF.js renderer with IndexedDB caching, HiDPI scaling, auto-rotation & per-exercise overrides
import { getPdfFromDB } from './storage.js';

export class PdfViewer {
  constructor(canvasEl, containerEl, { onPageChange, onMissingBook }) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.container = containerEl;
    this.onPageChange = onPageChange || (() => {});
    this.onMissingBook = onMissingBook || (() => {});

    this.docCache = new Map(); // bookId -> PDFDocumentProxy
    this.currentBookId = null;
    this.currentDoc = null;
    this.currentPage = 1;
    this.totalPages = 0;
    this.scale = 1.0;
    this.fitWidth = true;
    this.rotation = 0;
    this.reversePages = false;
    this.pageRotations = null;
    this.renderTask = null;

    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
  }

  invalidateBook(bookId) {
    this.docCache.delete(bookId);
  }

  async loadBook(bookId) {
    if (this.docCache.has(bookId)) {
      return this.docCache.get(bookId);
    }
    const stored = await getPdfFromDB(bookId);
    if (!stored || !stored.data) return null;
    if (!window.pdfjsLib) {
      throw new Error('PDF.js no disponible (comprova connexió inicial per guardar-lo en memòria cau).');
    }
    const loadingTask = window.pdfjsLib.getDocument({ data: stored.data.slice(0) });
    const doc = await loadingTask.promise;
    this.docCache.set(bookId, doc);
    return doc;
  }

  async openExercise(ex, override = null) {
    this.currentBookId = ex.bookId;
    this.reversePages = !!ex.reversePages;
    this.pageRotations = ex.pageRotations || null;

    const doc = await this.loadBook(ex.bookId);
    if (!doc) {
      this.currentDoc = null;
      this.onMissingBook(ex.bookId);
      return false;
    }

    this.currentDoc = doc;
    this.totalPages = doc.numPages;
    this.currentPage = Math.max(1, Math.min(this.totalPages, (override?.page) || ex.page || 1));

    const defaultPageRot = this.pageRotations && this.pageRotations[String(this.currentPage)] !== undefined
      ? this.pageRotations[String(this.currentPage)]
      : (ex.rotation || 0);
    this.rotation = override?.rotation !== undefined ? override.rotation : defaultPageRot;

    await this.render();
    return true;
  }

  async goToPage(pageNum) {
    if (!this.currentDoc) return;
    const clamped = Math.max(1, Math.min(this.totalPages, pageNum));
    this.currentPage = clamped;
    if (this.pageRotations && this.pageRotations[String(clamped)] !== undefined) {
      this.rotation = this.pageRotations[String(clamped)];
    }
    await this.render();
  }

  async stepPage(delta) {
    // In reversed scans (Cinco Semanas), "Next" moves down in PDF page index
    const dir = this.reversePages ? -delta : delta;
    await this.goToPage(this.currentPage + dir);
  }

  async rotate90() {
    this.rotation = (this.rotation + 90) % 360;
    await this.render();
  }

  async zoomBy(factor) {
    this.fitWidth = false;
    this.scale = Math.max(0.5, Math.min(3.2, this.scale * factor));
    await this.render();
  }

  async resetFit() {
    this.fitWidth = true;
    await this.render();
  }

  async render() {
    if (!this.currentDoc) return;
    if (this.renderTask) {
      try { this.renderTask.cancel(); } catch {}
    }

    const page = await this.currentDoc.getPage(this.currentPage);
    const baseRot = (page.rotate + this.rotation) % 360;
    const unscaled = page.getViewport({ scale: 1.0, rotation: baseRot });

    if (this.fitWidth) {
      const availW = Math.max(300, this.container.clientWidth - 24);
      this.scale = Math.min(2.2, availW / unscaled.width);
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const viewport = page.getViewport({ scale: this.scale * dpr, rotation: baseRot });

    this.canvas.width = Math.floor(viewport.width);
    this.canvas.height = Math.floor(viewport.height);
    this.canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
    this.canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

    this.renderTask = page.render({ canvasContext: this.ctx, viewport });
    try {
      await this.renderTask.promise;
    } catch (err) {
      if (err?.name !== 'RenderingCancelledException') console.error(err);
    }
    this.onPageChange(this.currentPage, this.totalPages, this.rotation);
  }
}
