import { describe, expect, it } from 'vitest';
import {
  compareCountries,
  getCountryMacroSnapshot,
  getIndicatorData,
  InputError,
  listCountries,
  listIndicators,
} from '../src/core.js';
import worker, { normalizeProtocolVersion } from '../src/worker.js';
import type { FetchText } from '../src/types.js';

const mockFetch = (payload: unknown): FetchText => async () => JSON.stringify(payload);

describe('IMF DataMapper core tools', () => {
  it('lists and filters IMF indicators', async () => {
    const res = await listIndicators(
      mockFetch({
        indicators: {
          NGDP_RPCH: { label: 'Real GDP growth', unit: 'Annual percent change', dataset: 'WEO' },
          PCPIPCH: { label: 'Inflation rate', unit: 'Annual percent change', dataset: 'WEO' },
        },
      }),
      { query: 'inflation' }
    );
    expect(res.total_matches).toBe(1);
    expect(res.indicators[0].code).toBe('PCPIPCH');
  });

  it('lists and filters IMF countries', async () => {
    const res = await listCountries(
      mockFetch({
        countries: {
          USA: { label: 'United States' },
          DEU: { label: 'Germany' },
          JPN: { label: 'Japan' },
        },
      }),
      { query: 'germany' }
    );
    expect(res.total_matches).toBe(1);
    expect(res.countries[0].code).toBe('DEU');
  });

  it('fetches filtered indicator time series for one country', async () => {
    const res = await getIndicatorData(
      mockFetch({
        values: {
          NGDP_RPCH: {
            USA: { '2022': 2.4, '2023': 2.9, '2024': 3.0, '2025': 2.3 },
            DEU: { '2024': -0.2 },
          },
        },
      }),
      { indicator: 'ngdp_rpch', country: 'usa', start_year: 2023, end_year: 2025 }
    );
    expect(res.count).toBe(3);
    expect(res.series[0]).toEqual({ year: 2023, value: 2.9 });
    expect(res.series[2]).toEqual({ year: 2025, value: 2.3 });
  });

  it('rejects invalid indicators, countries, and inverted year ranges', async () => {
    await expect(getIndicatorData(mockFetch({}), { indicator: 'bad code!', country: 'USA' })).rejects.toThrow(InputError);
    await expect(getIndicatorData(mockFetch({}), { indicator: 'NGDP_RPCH', country: 'U' })).rejects.toThrow(InputError);
    await expect(
      getIndicatorData(mockFetch({}), { indicator: 'NGDP_RPCH', country: 'USA', start_year: 2026, end_year: 2024 })
    ).rejects.toThrow(InputError);
  });

  it('builds a 5-indicator macro snapshot for a country', async () => {
    const fetchText: FetchText = async (url) => {
      const code = url.split('/').pop() ?? '';
      return JSON.stringify({
        values: {
          [code]: {
            USA: { '2024': code === 'NGDP_RPCH' ? 3.0 : 2.5, '2025': code === 'NGDP_RPCH' ? 2.3 : 2.2 },
          },
        },
      });
    };
    const res = await getCountryMacroSnapshot(fetchText, { country: 'USA', start_year: 2024, end_year: 2025 });
    expect(res.indicators).toHaveLength(5);
    expect(res.summary).toContain('USA');
    expect(res.summary).toContain('2.3%');
  });

  it('compares multiple countries and sorts descending by latest value', async () => {
    await expect(compareCountries(mockFetch({}), { indicator: 'NGDP_RPCH', countries: ['USA'] })).rejects.toThrow(InputError);

    const res = await compareCountries(
      mockFetch({
        values: {
          NGDP_RPCH: {
            USA: { '2025': 2.3 },
            IND: { '2025': 6.5 },
            DEU: { '2025': 0.8 },
          },
        },
      }),
      { indicator: 'NGDP_RPCH', countries: ['USA', 'IND', 'DEU'], year: 2025 }
    );
    expect(res.comparison[0].country).toBe('IND');
    expect(res.comparison[1].country).toBe('USA');
    expect(res.comparison[2].country).toBe('DEU');
  });

  it('throws on invalid JSON from upstream', async () => {
    await expect(listCountries(async () => 'not-json', {})).rejects.toThrow(/invalid JSON/i);
  });
});

describe('Worker HTTP and MCP protocol', () => {
  it('normalizes future MCP protocol version 2026-07-28 to 2025-11-25', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    expect(normalizeProtocolVersion(req).headers.get('mcp-protocol-version')).toBe('2025-11-25');
  });

  it('serves /health, /, OPTIONS, and 405 on GET /mcp', async () => {
    const health = await worker.fetch(new Request('https://example.com/health'));
    expect(health.status).toBe(200);
    expect(((await health.json()) as { name: string }).name).toBe('imf-global-macro-datamapper-mcp');

    const home = await worker.fetch(new Request('https://example.com/'));
    expect(home.status).toBe(200);

    const opt = await worker.fetch(new Request('https://example.com/mcp', { method: 'OPTIONS' }));
    expect(opt.status).toBe(204);

    const getMcp = await worker.fetch(new Request('https://example.com/mcp', { method: 'GET' }));
    expect(getMcp.status).toBe(405);
  });

  it('handles initialize and tools/list over Streamable HTTP with Grade A annotations', async () => {
    const initRes = await worker.fetch(
      new Request('https://example.com/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2026-07-28',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'vitest', version: '1.0' } },
        }),
      })
    );
    expect(initRes.status).toBe(200);

    const listRes = await worker.fetch(
      new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { result: { tools: Array<{ annotations?: { readOnlyHint?: boolean } }> } };
    expect(listJson.result.tools).toHaveLength(5);
    expect(listJson.result.tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });
});
