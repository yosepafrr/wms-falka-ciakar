import type { PDFFont, PDFPage, RGB } from 'pdf-lib';
import { stockDate, stockNumber } from '@/features/stock/stock-format';

export type PdfText = { text: string; size?: number; bold?: boolean };
export type PdfCell =
  | { kind: 'check' }
  | { kind: 'write' }
  | { kind: 'quantity'; value: number }
  | { kind: 'text'; lines: PdfText[] }
  | { kind: 'deadline'; label: string | null; urgent: boolean; date: string };
export type PdfColumn = { label: string; width?: number; right?: boolean };
export type PdfContent = {
  title: string;
  summary: string;
  columns: PdfColumn[];
  rows: PdfCell[][];
  notes: PdfText[];
};
type PdfSheet = {
  id: number;
  printed_at: string;
  printed_by_name: string | null;
};

const page = { width: 595.28, height: 841.89, margin: 34, bottom: 52 };
const padding = { x: 6, y: 6 };
const lineHeight = 1.3;
const printTime = (value: string | Date) =>
  `${stockDate.format(new Date(value))} WIB`;

/** Dokumen A4 yang dibuka di tab baru, sama seperti label pengiriman. */
export async function createListPdf(sheet: PdfSheet, content: PdfContent) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const hex = (value: number): RGB =>
    rgb((value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
  const color = {
    ink: hex(0x1b2733),
    brand: hex(0x1b3a5c),
    roof: hex(0x2f7fc4),
    parcel: hex(0xd99536),
    soft: hex(0x4a5965),
    tint: hex(0xe2ebf5),
    note: hex(0xf1f4f7),
    line: hex(0xb4c0ca),
    white: hex(0xffffff),
  };
  pdf.setTitle(`${content.title} no. ${sheet.id}`, {
    showInWindowTitleBar: true,
  });

  // Huruf bawaan PDF hanya memuat aksara Latin.
  const supported = new Set(regular.getCharacterSet());
  const clean = (value: string) =>
    Array.from(value.normalize('NFC').replace(/\s+/g, ' '), (char) =>
      supported.has(char.codePointAt(0) ?? 0) ? char : '?',
    ).join('');

  function wrap(value: string, font: PDFFont, size: number, width: number) {
    const fits = (text: string) => font.widthOfTextAtSize(text, size) <= width;
    const lines: string[] = [];
    let line = '';
    for (const word of clean(value).trim().split(' ')) {
      if (line && fits(`${line} ${word}`)) {
        line = `${line} ${word}`;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const char of word) {
        if (line && !fits(line + char)) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
    }
    return [...lines, line];
  }

  let current: PDFPage = pdf.addPage([page.width, page.height]);
  let top = page.margin;
  const inner = page.width - 2 * page.margin;

  /** `y` dihitung dari atas kertas. Mengembalikan tinggi teks. */
  function write(
    lines: PdfText[],
    x: number,
    y: number,
    width: number,
    options: { right?: boolean; color?: RGB; draw?: boolean } = {},
  ) {
    let height = 0;
    for (const { text, size = 10, bold: strong } of lines) {
      const font = strong ? bold : regular;
      for (const line of wrap(text, font, size, width)) {
        if (options.draw !== false)
          current.drawText(line, {
            x: options.right
              ? x + width - font.widthOfTextAtSize(line, size)
              : x,
            y: page.height - y - height - size,
            size,
            font,
            color: options.color ?? (size < 10 ? color.soft : color.ink),
          });
        height += size * lineHeight;
      }
    }
    return height;
  }
  const rule = (y: number, thickness: number, ink: RGB) =>
    current.drawLine({
      start: { x: page.margin, y: page.height - y },
      end: { x: page.width - page.margin, y: page.height - y },
      thickness,
      color: ink,
    });

  // Logo Satu atap (ADR-022), sama dengan BrandMark.
  const logo = { x: page.margin, y: page.height - page.margin, scale: 0.5 };
  for (const [path, ink] of [
    ['M18.5 86V42.5L54 14', color.brand],
    ['M77.5 86V42.5L59.5 28', color.roof],
  ] as const)
    current.drawSvgPath(path, { ...logo, borderColor: ink, borderWidth: 13 });
  current.drawSvgPath('M33 56H63V86H33Z', { ...logo, color: color.parcel });

  const titleX = page.margin + 58;
  write([{ text: 'WMS FALKA CIAKAR', size: 9, bold: true }], titleX, 36, 260, {
    color: color.brand,
  });
  write([{ text: content.title, size: 20, bold: true }], titleX, 47, 290, {
    color: color.brand,
  });
  write([{ text: content.summary, size: 9.5 }], titleX, 72, 290);
  const now = new Date();
  const reopened = now.getTime() - Date.parse(sheet.printed_at) > 60_000;
  const metaX = page.width - page.margin - 180;
  write(
    [{ text: `Cetakan no. ${sheet.id}`, size: 12, bold: true }],
    metaX,
    37,
    180,
    {
      right: true,
      color: color.brand,
    },
  );
  write(
    [
      { text: `Dicetak ${printTime(sheet.printed_at)}`, size: 9 },
      ...(reopened ? [{ text: `Cetak ulang ${printTime(now)}`, size: 9 }] : []),
      ...(sheet.printed_by_name
        ? [{ text: `oleh ${sheet.printed_by_name}`, size: 9 }]
        : []),
    ],
    metaX,
    54,
    180,
    { right: true },
  );
  rule(94, 2.2, color.brand);
  top = 108;

  const flexible =
    inner - content.columns.reduce((sum, { width = 0 }) => sum + width, 0);
  let nextX = page.margin;
  const columns = content.columns.map((column) => {
    const width = column.width ?? flexible;
    const x = nextX + padding.x;
    nextX += width;
    return { ...column, x, width: width - 2 * padding.x };
  });

  function tableHead() {
    current.drawRectangle({
      x: page.margin,
      y: page.height - top - 22,
      width: inner,
      height: 22,
      color: color.tint,
    });
    rule(top, 0.9, color.brand);
    for (const { label, x, width, right } of columns)
      write([{ text: label, size: 9, bold: true }], x, top + 6, width, {
        right,
        color: color.brand,
      });
    top += 22;
    rule(top, 0.9, color.brand);
  }

  function cellHeight(cell: PdfCell, width: number) {
    if (cell.kind === 'text')
      return write(cell.lines, 0, 0, width, { draw: false });
    if (cell.kind === 'write') return 26;
    if (cell.kind === 'deadline') return cell.label ? 31 : 13;
    return 16;
  }

  function drawCell(cell: PdfCell, x: number, width: number, right?: boolean) {
    const y = top + padding.y;
    if (cell.kind === 'check')
      current.drawRectangle({
        x,
        y: page.height - y - 14,
        width: 14,
        height: 14,
        borderColor: color.ink,
        borderWidth: 1.2,
      });
    else if (cell.kind === 'write')
      current.drawRectangle({
        x,
        y: page.height - y - 26,
        width,
        height: 26,
        borderColor: color.soft,
        borderWidth: 0.7,
        borderDashArray: [3, 2],
      });
    else if (cell.kind === 'quantity')
      write(
        [{ text: stockNumber.format(cell.value), size: 15, bold: true }],
        x,
        y - 1,
        width,
        { right },
      );
    else if (cell.kind === 'text') write(cell.lines, x, y + 1, width);
    else {
      let offset = 1;
      if (cell.label) {
        // Terisi untuk terlambat, garis saja untuk hari ini: beda di hitam putih.
        current.drawRectangle({
          x,
          y: page.height - y - 15,
          width: bold.widthOfTextAtSize(cell.label, 9) + 10,
          height: 15,
          color: cell.urgent ? color.ink : color.white,
          borderColor: color.ink,
          borderWidth: 0.9,
        });
        write(
          [{ text: cell.label, size: 9, bold: true }],
          x + 5,
          y + 2.5,
          width,
          {
            color: cell.urgent ? color.white : color.ink,
          },
        );
        offset = 18;
      }
      write([{ text: cell.date }], x, y + offset, width);
    }
  }

  function newPage() {
    current = pdf.addPage([page.width, page.height]);
    top = page.margin;
  }

  tableHead();
  for (const row of content.rows) {
    const height =
      Math.max(
        ...row.map((cell, index) =>
          cellHeight(cell, columns[index]?.width ?? 0),
        ),
      ) +
      2 * padding.y;
    if (top + height > page.height - page.bottom) {
      newPage();
      tableHead();
    }
    row.forEach((cell, index) => {
      const column = columns[index];
      if (column) drawCell(cell, column.x, column.width, column.right);
    });
    top += height;
    rule(top, 0.6, color.line);
  }
  rule(top, 0.9, color.brand);

  top += 14;
  for (const note of content.notes) {
    const text = { size: 9.5, ...note };
    const height = write([text], 0, 0, inner - 16, { draw: false }) + 10;
    if (top + height > page.height - page.bottom) newPage();
    current.drawRectangle({
      x: page.margin,
      y: page.height - top - height,
      width: inner,
      height,
      color: color.note,
    });
    write([text], page.margin + 8, top + 5, inner - 16, { color: color.ink });
    top += height;
  }

  const pages = pdf.getPages();
  pages.forEach((item, index) => {
    current = item;
    write(
      [{ text: `Halaman ${index + 1} dari ${pages.length}`, size: 9 }],
      page.margin,
      page.height - 36,
      inner,
      { right: true },
    );
  });

  return new Blob([(await pdf.save()) as BlobPart], {
    type: 'application/pdf',
  });
}
