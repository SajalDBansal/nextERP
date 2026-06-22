import PDFDocument from "pdfkit";

type RenderReportPdfInput = {
  title: string;
  rows: Array<Record<string, unknown>>;
  generatedAt?: Date;
};

const formatCell = (value: unknown) => {
  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value && typeof value === "object") {
    return JSON.stringify(value);
  }

  return String(value ?? "");
};

export const renderReportPdf = ({
  title,
  rows,
  generatedAt = new Date(),
}: RenderReportPdfInput) =>
  new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 48,
      bufferPages: true,
    });
    const chunks: Buffer[] = [];

    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("error", reject);
    doc.on("end", () => resolve(Buffer.concat(chunks)));

    doc.fontSize(18).text(title, { align: "left" });
    doc.moveDown(0.5);
    doc
      .fontSize(9)
      .fillColor("#555555")
      .text(`Generated ${generatedAt.toISOString()}`);
    doc.moveDown();
    doc.fillColor("#111111");

    if (rows.length === 0) {
      doc.fontSize(11).text("No rows found for this report.");
      doc.end();
      return;
    }

    const headers = Array.from(
      new Set(rows.flatMap((row) => Object.keys(row))),
    ).slice(0, 8);
    const pageWidth =
      doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const columnWidth = pageWidth / Math.max(headers.length, 1);

    doc.fontSize(8).font("Helvetica-Bold");
    headers.forEach((header, index) => {
      doc.text(header, doc.page.margins.left + index * columnWidth, doc.y, {
        width: columnWidth - 6,
        continued: index < headers.length - 1,
      });
    });
    doc.text("");
    doc.moveDown(0.35);
    doc.font("Helvetica");

    rows.slice(0, 500).forEach((row) => {
      if (doc.y > doc.page.height - doc.page.margins.bottom - 32) {
        doc.addPage();
        doc.fontSize(8);
      }

      const y = doc.y;
      headers.forEach((header, index) => {
        doc.text(
          formatCell(row[header]).slice(0, 140),
          doc.page.margins.left + index * columnWidth,
          y,
          {
            width: columnWidth - 6,
            height: 32,
            ellipsis: true,
          },
        );
      });
      doc.y = y + 34;
    });

    if (rows.length > 500) {
      doc.moveDown();
      doc
        .fontSize(9)
        .fillColor("#555555")
        .text(`Showing first 500 of ${rows.length} rows.`);
    }

    const range = doc.bufferedPageRange();
    for (let index = range.start; index < range.start + range.count; index += 1) {
      doc.switchToPage(index);
      doc
        .fontSize(8)
        .fillColor("#777777")
        .text(
          `Page ${index + 1} of ${range.count}`,
          doc.page.margins.left,
          doc.page.height - 36,
          { align: "right" },
        );
    }

    doc.end();
  });
