// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  compareCountries,
  getCountryMacroSnapshot,
  getIndicatorData,
  InputError,
  listCountries,
  listIndicators,
  REPO,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'imf-global-macro-datamapper',
  metaDescription:
    'Live IMF DataMapper MCP server for global macroeconomic indicators, World Economic Outlook forecasts, country macro snapshots, and cross-country comparisons.',
  intro:
    'Live global macroeconomic time series, World Economic Outlook (WEO) forecasts, multi-indicator country snapshots, and cross-country comparisons read directly from the official IMF DataMapper API.',
};

export const TOOL_INFO = [
  {
    name: 'list_indicators',
    blurb: 'List or search official IMF DataMapper macroeconomic indicator codes, labels, units, and sources.',
  },
  {
    name: 'get_indicator_data',
    blurb: 'Fetch annual historical and forecast time series for any IMF indicator and ISO-3 country or region code.',
  },
  {
    name: 'get_country_macro_snapshot',
    blurb: 'Retrieve a 5-indicator macro snapshot (GDP growth, CPI inflation, unemployment, public debt, current account) for one country.',
  },
  {
    name: 'compare_countries',
    blurb: 'Compare 2 to 15 economies side-by-side on any IMF indicator across a year or year range, ranked descending.',
  },
  {
    name: 'list_countries',
    blurb: 'List or search IMF DataMapper ISO-3 country codes and economic region identifiers.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream IMF API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'list_indicators',
    {
      title: 'List IMF DataMapper indicators',
      description:
        'List or search official IMF DataMapper macroeconomic indicator codes (such as NGDP_RPCH, PCPIPCH, LUR, GGXWDG_NGDP, BCA_NGDPD) with labels and units.',
      inputSchema: {
        query: z.string().optional().describe('Optional keyword filter across code, label, and description (e.g. "inflation", "debt", "GDP").'),
        limit: z.number().int().min(1).max(150).optional().describe('Maximum indicators to return (1 to 150). Default 25.'),
      },
      annotations: { title: 'List IMF DataMapper indicators', ...RO },
    },
    wrap((a: any) => listIndicators(fetchText, a))
  );

  server.registerTool(
    'get_indicator_data',
    {
      title: 'Get IMF indicator time series',
      description:
        'Fetch annual historical observations and IMF World Economic Outlook projections for a single indicator and ISO-3 country or region code.',
      inputSchema: {
        indicator: z.string().describe('IMF indicator code (e.g. "NGDP_RPCH" for real GDP growth, "PCPIPCH" for CPI inflation, "GGXWDG_NGDP" for gross debt % GDP).'),
        country: z.string().describe('ISO-3 country code or IMF region code (e.g. "USA", "DEU", "CHN", "JPN", "WEOWORLD").'),
        start_year: z.number().int().min(1950).max(2050).optional().describe('Start year (inclusive). Default 2018.'),
        end_year: z.number().int().min(1950).max(2050).optional().describe('End year (inclusive). Default 2030.'),
      },
      annotations: { title: 'Get IMF indicator time series', ...RO },
    },
    wrap((a: any) => getIndicatorData(fetchText, a))
  );

  server.registerTool(
    'get_country_macro_snapshot',
    {
      title: 'Get IMF country macro snapshot',
      description:
        'Fetch a five-indicator IMF World Economic Outlook macro dashboard (Real GDP growth, CPI inflation, unemployment rate, government gross debt % GDP, and current account balance % GDP) for one economy.',
      inputSchema: {
        country: z.string().describe('ISO-3 country code (e.g. "USA", "GBR", "IND", "BRA", "DEU").'),
        start_year: z.number().int().min(1950).max(2050).optional().describe('Start year (inclusive). Default 2022.'),
        end_year: z.number().int().min(1950).max(2050).optional().describe('End year (inclusive). Default 2028.'),
      },
      annotations: { title: 'Get IMF country macro snapshot', ...RO },
    },
    wrap((a: any) => getCountryMacroSnapshot(fetchText, a))
  );

  server.registerTool(
    'compare_countries',
    {
      title: 'Compare countries on an IMF indicator',
      description:
        'Compare 2 to 15 economies side-by-side on any IMF DataMapper macroeconomic indicator across a single year or year range, ranked descending by latest value.',
      inputSchema: {
        indicator: z.string().describe('IMF indicator code (e.g. "NGDP_RPCH", "PCPIPCH", "GGXWDG_NGDP").'),
        countries: z.array(z.string()).min(2).max(15).describe('Array of 2 to 15 ISO-3 country codes (e.g. ["USA", "CHN", "DEU", "JPN", "IND"]).'),
        year: z.number().int().min(1950).max(2050).optional().describe('Optional single year to compare (overrides start_year/end_year).'),
        start_year: z.number().int().min(1950).max(2050).optional().describe('Start year if comparing a range. Default 2023.'),
        end_year: z.number().int().min(1950).max(2050).optional().describe('End year if comparing a range. Default 2027.'),
      },
      annotations: { title: 'Compare countries on an IMF indicator', ...RO },
    },
    wrap((a: any) => compareCountries(fetchText, a))
  );

  server.registerTool(
    'list_countries',
    {
      title: 'List IMF DataMapper country codes',
      description:
        'List or search official ISO-3 country codes and IMF economic group identifiers supported by the IMF DataMapper API.',
      inputSchema: {
        query: z.string().optional().describe('Optional search string matching country code or name (e.g. "Germany", "USA", "Japan").'),
        limit: z.number().int().min(1).max(300).optional().describe('Maximum countries to return (1 to 300). Default 50.'),
      },
      annotations: { title: 'List IMF DataMapper country codes', ...RO },
    },
    wrap((a: any) => listCountries(fetchText, a))
  );

  return server;
}
