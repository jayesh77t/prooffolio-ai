// @vitest-environment jsdom
import axe from 'axe-core';
import { cleanup, render } from '@testing-library/react';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import App from '../src/App.tsx';
import { AuditLogsView, EvaluationCenterView, SettingsView } from '../src/components/EvaluationAuditSettings.tsx';
import { EvidenceCenterView, ForecastIntelligenceView } from '../src/components/ForecastAndEvidence.tsx';
import { ManipulationMonitorView } from '../src/components/ManipulationAndShock.tsx';
import { CompanyExplorerView } from '../src/components/OverviewAndCompanies.tsx';
import { PaperPortfolioView } from '../src/components/PortfolioAndRisk.tsx';
import { defaultConfig, emptyPortfolioMetrics, providerProbe, sampleCompany, sampleForecast } from './helpers/fixtures.ts';

/**
 * Runs axe-core on a rendered fragment. Colour contrast is excluded because jsdom has no layout/CSS engine,
 * and the page-level "region" rule is excluded because single views are rendered without the app shell.
 */
async function auditAccessibility(container: HTMLElement) {
  const results = await axe.run(container, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length} node(s))`);
}

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
  // jsdom has no canvas implementation; axe only probes it for optional icon-ligature checks.
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
});

afterEach(() => {
  cleanup();
});

describe('Accessibility (axe-core, WCAG 2.2 AA rules) for rendered views', () => {
  it('harness detects real violations (negative control)', async () => {
    const { container } = render(
      <div>
        {/* Intentionally inaccessible markup: proves the axe harness reports violations. */}
        {/* oxlint-disable-next-line jsx-a11y/alt-text */}
        <img src="chart.png" />
        {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label */}
        <button />
      </div>
    );
    const violations = await auditAccessibility(container);
    expect(violations.some((v) => v.startsWith('image-alt'))).toBe(true);
    expect(violations.some((v) => v.startsWith('button-name'))).toBe(true);
  });

  it('Company Explorer has no axe violations', async () => {
    const { container } = render(
      <CompanyExplorerView
        companies={[sampleCompany]}
        selectedCode="RELIANCE.NS"
        isRefreshingMarket={false}
        onSelectCompany={() => {}}
        onRunResearch={() => {}}
        onRefreshMarket={() => {}}
        onSearchTickers={async () => []}
        onTrackTicker={async () => {}}
      />
    );
    expect(await auditAccessibility(container)).toEqual([]);
  });

  it('Forecast Intelligence has no axe violations', async () => {
    const { container } = render(<ForecastIntelligenceView forecasts={[sampleForecast]} onResolveOutcome={async () => {}} />);
    expect(await auditAccessibility(container)).toEqual([]);
  });

  it('Evidence Center has no axe violations', async () => {
    const { container } = render(<EvidenceCenterView claims={[]} documents={[]} />);
    expect(await auditAccessibility(container)).toEqual([]);
  });

  it('Paper Portfolio has no axe violations', async () => {
    const { container } = render(
      <PaperPortfolioView
        companies={[sampleCompany]}
        positions={[]}
        metrics={emptyPortfolioMetrics}
        config={defaultConfig}
        trades={[]}
        onSubmitTrade={async () => ({ status: 'ACCEPTED', risk_check: { summary: 'ok', violations: [] } })}
      />
    );
    expect(await auditAccessibility(container)).toEqual([]);
  });

  it('Settings has no axe violations', async () => {
    const { container } = render(
      <SettingsView
        datasets={[]}
        providerHealth={null}
        portfolioConfig={defaultConfig}
        onUploadDataset={async () => {}}
        onResetDemo={async () => {}}
        onUpdateConfig={async () => {}}
        onTestProviders={async () => providerProbe}
      />
    );
    expect(await auditAccessibility(container)).toEqual([]);
  });

  it('Manipulation Monitor, Audit Logs and Evaluation Center have no axe violations', async () => {
    const monitor = render(<ManipulationMonitorView alerts={[]} />);
    expect(await auditAccessibility(monitor.container)).toEqual([]);
    monitor.unmount();

    const audit = render(<AuditLogsView logs={[]} />);
    expect(await auditAccessibility(audit.container)).toEqual([]);
    audit.unmount();

    const evaluation = render(<EvaluationCenterView evaluation={null} />);
    expect(await auditAccessibility(evaluation.container)).toEqual([]);
  });
});

describe('Accessibility of the full application shell', () => {
  it('has no axe violations including landmark rules', async () => {
    const { container, findByRole } = render(<App />);
    await findByRole('main');
    const results = await axe.run(container, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});

describe('Accessibility markup of the app shell', () => {
  it('renders landmarks, a skip link and a labelled navigation', () => {
    const html = renderToStaticMarkup(React.createElement(App));
    expect(html).toContain('href="#main-content"');
    expect(html).toContain('Skip to main content');
    expect(html).toContain('<main id="main-content"');
    expect(html).toContain('<nav');
    expect(html).not.toContain('bg-[#0D9488]');
  });

  it('exposes captions, column scopes and descriptive button labels on data tables', () => {
    const explorer = renderToStaticMarkup(
      React.createElement(CompanyExplorerView, {
        companies: [sampleCompany],
        selectedCode: 'RELIANCE.NS',
        isRefreshingMarket: false,
        onSelectCompany: () => {},
        onRunResearch: () => {},
        onRefreshMarket: () => {},
        onSearchTickers: async () => [],
        onTrackTicker: async () => {},
      })
    );
    expect(explorer).toContain('<caption class="sr-only">');
    expect(explorer).toContain('scope="col"');
    expect(explorer).toContain('aria-label="Inspect RELIANCE.NS details"');
    expect(explorer).toContain('aria-label="Run research for RELIANCE.NS"');

    const forecast = renderToStaticMarkup(
      React.createElement(ForecastIntelligenceView, { forecasts: [sampleForecast], onResolveOutcome: async () => {} })
    );
    expect(forecast).toContain('aria-label="Record Beat (1) outcome for RELIANCE.NS forecast FCST-TEST-1"');
    expect(forecast).toContain('aria-label="Record Miss (0) outcome for RELIANCE.NS forecast FCST-TEST-1"');
  });
});
