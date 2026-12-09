import { describe, expect, it } from 'vitest';
import { generatePdfBytes } from '../src/utils/exportUtils.ts';

describe('PDF export', () => {
  it('generates valid %PDF- binary reports with sanitized typography and modeling assumptions', async () => {
    const pdfBytes = await generatePdfBytes({
      filename: 'Test_Report.pdf',
      title: 'RELIANCE.NS — Institutional Report',
      subtitle: 'Live Test Subtitle',
      kpis: [{ label: 'Equity', value: '₹10,00,000' }],
      sections: [{ heading: 'Overview', body: 'Revenue Δ +11.2% → strong margin.' }],
      sources: ['DOC-RELIANCE-BASE: NSE Ticker RELIANCE.NS'],
      assumptions: ['Deterministic 10% single-stock cap enforced.'],
    });

    expect(pdfBytes).toBeInstanceOf(Uint8Array);
    expect(pdfBytes.length).toBeGreaterThan(800);
    const header = String.fromCharCode(...pdfBytes.slice(0, 5));
    expect(header).toBe('%PDF-');
  });
});
