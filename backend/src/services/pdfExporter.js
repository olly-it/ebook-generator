const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');
const { imageSize } = require('image-size');

const DPI = 200; // pixels-to-points conversion (1 point = 1/72 inch)

const median = (sorted) => sorted[Math.floor(sorted.length / 2)];

/**
 * Picks a single page format that best fits the book: median width and
 * median aspect ratio across all pages, so odd crops (half pages, spreads)
 * don't skew the format. Returns size in points.
 */
function computePageSize(dimsList) {
  const widths = dimsList.map((d) => d.width).sort((a, b) => a - b);
  const ratios = dimsList.map((d) => d.height / d.width).sort((a, b) => a - b);
  const widthPx = median(widths);
  const heightPx = widthPx * median(ratios);
  return {
    width: (widthPx / DPI) * 72,
    height: (heightPx / DPI) * 72,
  };
}

/**
 * Assembles an array of image paths into a PDF file.
 * All pages share one format derived from the images themselves;
 * each image is scaled to fit and centered on its page.
 */
function exportToPdf(imagePaths, outputPath) {
  return new Promise((resolve, reject) => {
    const pages = [];
    for (const imgPath of imagePaths) {
      if (!fs.existsSync(imgPath)) continue;
      try {
        const dims = imageSize(fs.readFileSync(imgPath));
        pages.push({ imgPath, dims });
      } catch {
        // unreadable image: skip
      }
    }
    if (!pages.length) return reject(new Error('No pages to export'));

    const page = computePageSize(pages.map((p) => p.dims));

    const doc = new PDFDocument({ autoFirstPage: false, margin: 0 });
    const stream = fs.createWriteStream(outputPath);

    doc.pipe(stream);

    for (const { imgPath, dims } of pages) {
      const imgW = (dims.width / DPI) * 72;
      const imgH = (dims.height / DPI) * 72;
      const scale = Math.min(page.width / imgW, page.height / imgH);
      const w = imgW * scale;
      const h = imgH * scale;

      doc.addPage({ size: [page.width, page.height], margin: 0 });
      doc.image(imgPath, (page.width - w) / 2, (page.height - h) / 2, { width: w, height: h });
    }

    doc.end();
    stream.on('finish', resolve);
    stream.on('error', reject);
  });
}

module.exports = { exportToPdf };
