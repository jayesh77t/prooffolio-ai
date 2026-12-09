import { EDUCATIONAL_DISCLOSURE } from '../shared/types';

export function escapeCsvCell(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  let str = String(value ?? '');
  // Neutralize CSV/Excel formula injection while preserving explicit report preamble lines (#) and plain negative decimals
  const isNegativeDecimal = /^-\d+(\.\d+)?$/.test(str.trim());
  if (!isNegativeDecimal && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function sanitizePdfText(value: unknown): string {
  return String(value ?? '')
    .replace(/₹/g, 'INR ')
    .replace(/[—–]/g, '-')
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/Δ/g, 'Delta ')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/×/g, 'x')
    .replace(/·/g, '|')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/[ \t]+\n/g, '\n');
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<unknown>>,
  meta: { datasetVersion: string; horizon?: string }
): void {
  const timestamp = new Date().toISOString();
  const preamble = [
    ['# Prooffolio AI Export'],
    ['# Dataset Version', meta.datasetVersion],
    ['# Generated At', timestamp],
    ...(meta.horizon ? [['# Forecast Horizon', meta.horizon]] : []),
    ['# Disclaimer', EDUCATIONAL_DISCLOSURE],
    [],
    headers,
    ...rows,
  ];
  const csv = preamble.map((line) => line.map(escapeCsvCell).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, filename);
}

export interface PdfReportOptions {
  filename: string;
  title: string;
  subtitle?: string;
  metadata?: Array<{ label: string; value: string }>;
  kpis?: Array<{ label: string; value: string }>;
  sections?: Array<{ heading: string; body?: string; bullets?: string[] }>;
  tables?: Array<{
    title: string;
    columns: string[];
    rows: Array<Array<string | number>>;
  }>;
  assumptions?: string[];
  sources?: string[];
}

export async function generatePdfBytes(options: PdfReportOptions): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  const bottomMargin = 54;
  let y = 0;

  const drawFooter = (pageNum: number, totalPages: number) => {
    doc.setDrawColor(200, 215, 210);
    doc.line(margin, pageHeight - 36, pageWidth - margin, pageHeight - 36);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(95, 115, 108);
    const footerLines = doc.splitTextToSize(
      sanitizePdfText(EDUCATIONAL_DISCLOSURE),
      contentWidth - 65
    );
    doc.text(footerLines.slice(0, 2), margin, pageHeight - 25);
    doc.text(`Page ${pageNum} of ${totalPages}`, pageWidth - margin, pageHeight - 20, {
      align: 'right',
    });
  };

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - bottomMargin) {
      doc.addPage();
      y = margin;
    }
  };

  // Top institutional header bar
  doc.setFillColor(7, 20, 17);
  doc.rect(0, 0, pageWidth, 88, 'F');
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 85, pageWidth, 3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(94, 234, 212);
  doc.text('PROOFFOLIO AI  |  EVIDENCE-FIRST EQUITY RESEARCH DESK', margin, 28);

  doc.setFontSize(17);
  doc.setTextColor(236, 253, 245);
  doc.text(sanitizePdfText(options.title).slice(0, 80), margin, 52);

  if (options.subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(153, 184, 174);
    doc.text(sanitizePdfText(options.subtitle).slice(0, 110), margin, 70);
  }

  y = 108;

  // Metadata strip
  const metaItems = [
    ...(options.metadata ?? []),
    { label: 'Generated At', value: new Date().toISOString() },
  ];
  if (metaItems.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    const metaLine = metaItems
      .map((m) => `${sanitizePdfText(m.label)}: ${sanitizePdfText(m.value)}`)
      .join('   |   ');
    const wrappedMeta = doc.splitTextToSize(metaLine, contentWidth);
    ensureSpace(wrappedMeta.length * 12 + 10);
    doc.text(wrappedMeta, margin, y);
    y += wrappedMeta.length * 12 + 8;
    doc.setDrawColor(215, 228, 223);
    doc.line(margin, y, pageWidth - margin, y);
    y += 14;
  }

  // KPI strip
  if (options.kpis && options.kpis.length > 0) {
    const cols = Math.min(options.kpis.length, 4);
    const gap = 8;
    const boxWidth = (contentWidth - gap * (cols - 1)) / cols;
    const rowsCount = Math.ceil(options.kpis.length / cols);

    for (let r = 0; r < rowsCount; r++) {
      ensureSpace(50);
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const item = options.kpis[idx];
        if (!item) continue;
        const x = margin + c * (boxWidth + gap);
        doc.setFillColor(242, 248, 246);
        doc.setDrawColor(203, 224, 217);
        doc.roundedRect(x, y, boxWidth, 40, 4, 4, 'FD');

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(75, 95, 88);
        doc.text(sanitizePdfText(item.label).slice(0, 28), x + 8, y + 14);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        doc.text(sanitizePdfText(item.value).slice(0, 24), x + 8, y + 30);
      }
      y += 50;
    }
    y += 4;
  }

  const allSections = [
    ...(options.sections ?? []),
    {
      heading: 'Sources & Modeling Assumptions',
      bullets: [
        ...(options.sources ?? [
          'Primary market quotes & 30-session OHLCV sourced from live Yahoo Finance & Indian financial RSS feeds.',
        ]),
        ...(options.assumptions ?? [
          'Paper portfolio trades and stress tests are deterministic simulations bounded by configured position, sector, and drawdown caps.',
          'All probabilistic forecasts are anchored to dataset cutoff timestamps and verified prior to Judge synthesis.',
        ]),
      ],
    },
  ];

  // Narrative Sections
  for (const section of allSections) {
    ensureSpace(34);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 118, 110);
    doc.text(sanitizePdfText(section.heading), margin, y);
    y += 14;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);

    if (section.body && section.body.trim()) {
      const lines = doc.splitTextToSize(sanitizePdfText(section.body), contentWidth);
      for (const line of lines) {
        ensureSpace(14);
        doc.text(line, margin, y);
        y += 13;
      }
      y += 4;
    }

    if (section.bullets && section.bullets.length > 0) {
      for (const bullet of section.bullets) {
        const lines = doc.splitTextToSize(`- ${sanitizePdfText(bullet)}`, contentWidth - 10);
        for (const line of lines) {
          ensureSpace(14);
          doc.text(line, margin + 6, y);
          y += 13;
        }
      }
      y += 4;
    }
    y += 6;
  }

  // Tabular Sections
  for (const table of options.tables ?? []) {
    ensureSpace(46);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 118, 110);
    doc.text(sanitizePdfText(table.title), margin, y);
    y += 14;

    const colCount = Math.max(table.columns.length, 1);
    const colWidth = contentWidth / colCount;

    const drawTableHeader = () => {
      doc.setFillColor(16, 35, 29);
      doc.rect(margin, y, contentWidth, 20, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(236, 253, 245);
      table.columns.forEach((col, i) => {
        const text = sanitizePdfText(col);
        const clipped = doc.splitTextToSize(text, colWidth - 8)[0] || '';
        doc.text(clipped, margin + i * colWidth + 5, y + 13);
      });
      y += 20;
    };

    drawTableHeader();

    if (table.rows.length === 0) {
      ensureSpace(22);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('No records available.', margin + 5, y + 14);
      y += 24;
      continue;
    }

    table.rows.forEach((row, rIdx) => {
      const cellLines = row.map((cell) =>
        doc.splitTextToSize(sanitizePdfText(cell), colWidth - 8).slice(0, 3)
      );
      const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
      const rowHeight = maxLines * 11 + 8;

      if (y + rowHeight > pageHeight - bottomMargin) {
        doc.addPage();
        y = margin;
        drawTableHeader();
      }

      if (rIdx % 2 === 1) {
        doc.setFillColor(246, 250, 248);
        doc.rect(margin, y, contentWidth, rowHeight, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(30, 41, 59);
      cellLines.forEach((lines, cIdx) => {
        doc.text(lines, margin + cIdx * colWidth + 5, y + 12);
      });
      y += rowHeight;
    });

    y += 14;
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawFooter(p, totalPages);
  }

  const arrayBuffer = doc.output('arraybuffer');
  return new Uint8Array(arrayBuffer);
}

export async function downloadPdfReport(options: PdfReportOptions): Promise<void> {
  const bytes = await generatePdfBytes(options);
  const safeName = options.filename.toLowerCase().endsWith('.pdf')
    ? options.filename
    : `${options.filename}.pdf`;
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  triggerBlobDownload(blob, safeName);
}
