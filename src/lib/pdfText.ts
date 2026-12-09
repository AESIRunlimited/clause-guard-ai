export interface PdfExtractResult {
  text: string;
  pageCount: number;
  charCount: number;
}

let workerConfigured = false;

async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  if (!workerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    workerConfigured = true;
  }
  return pdfjs;
}

export async function extractPdfText(
  file: File,
  onPage?: (page: number, total: number) => void
): Promise<PdfExtractResult> {
  const pdfjs = await loadPdfjs();
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  const doc = await loadingTask.promise;

  const pages: string[] = [];
  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    pages.push(`--- Page ${pageNum} of ${doc.numPages} ---\n${pageText}`);
    onPage?.(pageNum, doc.numPages);
    page.cleanup();
  }

  await loadingTask.destroy();

  const text = pages.join("\n\n").trim();
  if (text.replace(/--- Page \d+ of \d+ ---/g, "").trim().length < 40) {
    throw new Error(
      "No selectable text found in this PDF — it is probably a scan or photo. Paste the policy text instead, or run it through OCR first."
    );
  }

  return { text, pageCount: doc.numPages, charCount: text.length };
}
