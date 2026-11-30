// Reads a PDF into pages of text pieces with their position as you'd see the page
// (x from the left, y from the top), allowing for pages stored sideways (landscape).
import { getDocument, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';

export async function pdfItems(data) {
  const doc = await getDocument({ data: new Uint8Array(data), isEvalSupported: false, verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    pages.push(
      content.items
        .filter((it) => 'str' in it && it.str.trim() !== '')
        .map((it) => {
          const [, , , , x, y] = Util.transform(viewport.transform, it.transform);
          // Shift x to the middle of the text so it lines up with the middle of its column.
          return { s: it.str.trim(), x: x + (it.width ?? 0) / 2, y };
        }),
    );
  }
  return pages;
}
