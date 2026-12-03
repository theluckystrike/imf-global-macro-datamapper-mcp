// Core IMF DataMapper API logic shared by stdio and Cloudflare Worker entries.
import type { FetchText } from './types.js';

export const REPO = 'imf-global-macro-datamapper-mcp';
export const BASE_URL = 'https://www.imf.org/external/datamapper/api/v1';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

interface ImfIndicatorMeta {
  label?: string;
  description?: string;
  source?: string;
  unit?: string;
  dataset?: string;
}

interface ImfIndicatorsResponse {
  indicators?: Record<string, ImfIndicatorMeta>;
}

interface ImfCountriesResponse {
  countries?: Record<string, { label?: string }>;
}

interface ImfValuesResponse {
  values?: Record<string, Record<string, Record<string, number>> | null>;
}

const SNAPSHOT_INDICATORS: Array<{ code: string; name: string; unit: string }> = [
  { code: 'NGDP_RPCH', name: 'Real GDP growth', unit: 'Annual percent change' },
  { code: 'PCPIPCH', name: 'Inflation rate, average consumer prices', unit: 'Annual percent change' },
  { code: 'LUR', name: 'Unemployment rate', unit: 'Percent of total labor force' },
  { code: 'GGXWDG_NGDP', name: 'General government gross debt', unit: 'Percent of GDP' },
  { code: 'BCA_NGDPD', name: 'Current account balance', unit: 'Percent of GDP' },
];

function validateIndicator(code: string): string {
  const c = code.trim().toUpperCase();
  if (!/^[A-Z0-9_]{2,32}$/.test(c)) {
    throw new InputError('indicator must be an IMF indicator code (e.g. "NGDP_RPCH", "PCPIPCH", "LUR").');
  }
  return c;
}

function validateCountry(code: string): string {
  const c = code.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,12}$/.test(c)) {
    throw new InputError('country must be an ISO-3 or IMF region code (e.g. "USA", "DEU", "JPN", "WEOWORLD").');
  }
  return c;
}

function validateYear(y: number | undefined, label: string): number | undefined {
  if (y === undefined) return undefined;
  if (!Number.isInteger(y) || y < 1950 || y > 2050) {
    throw new InputError(`${label} must be an integer year between 1950 and 2050.`);
  }
  return y;
}

async function fetchJson<T>(fetchText: FetchText, path: string, cacheTtl = 3600): Promise<T> {
  const raw = await fetchText(`${BASE_URL}${path}`, { cacheTtl });
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error('upstream IMF DataMapper API returned invalid JSON');
  }
}

function filterSeries(series: Record<string, number> | undefined, startYear: number, endYear: number): Array<{ year: number; value: number }> {
  if (!series) return [];
  return Object.entries(series)
    .map(([yr, val]) => ({ year: Number(yr), value: Number(val) }))
    .filter((pt) => Number.isInteger(pt.year) && Number.isFinite(pt.value) && pt.year >= startYear && pt.year <= endYear)
    .sort((a, b) => a.year - b.year);
}

export interface ListIndicatorsArgs {
  query?: string;
  limit?: number;
}

export async function listIndicators(fetchText: FetchText, args: ListIndicatorsArgs = {}) {
  const limit = args.limit ?? 25;
  if (!Number.isInteger(limit) || limit < 1 || limit > 150) {
    throw new InputError('limit must be an integer between 1 and 150.');
  }
  const q = args.query?.trim().toLowerCase() ?? '';
  const data = await fetchJson<ImfIndicatorsResponse>(fetchText, '/indicators', 86400);
  const all = Object.entries(data.indicators ?? {})
    .filter(([code]) => Boolean(code))
    .map(([code, meta]) => ({
      code,
      label: meta.label ?? '',
      unit: meta.unit ?? '',
      dataset: meta.dataset ?? '',
      source: meta.source ?? '',
      description: meta.description ?? '',
    }));

  const filtered = q
    ? all.filter(
        (i) =>
          i.code.toLowerCase().includes(q) ||
          i.label.toLowerCase().includes(q) ||
          i.description.toLowerCase().includes(q)
      )
    : all;

  const returned = filtered.slice(0, limit);
  const summary =
    returned.length === 0
      ? `No IMF DataMapper indicators matched "${args.query}".`
      : `Found ${filtered.length} IMF DataMapper indicators (showing ${returned.length}). First: ${returned[0].code} (${returned[0].label}).`;

  return {
    summary,
    source: 'IMF DataMapper API (imf.org/external/datamapper/api/v1/indicators)',
    total_matches: filtered.length,
    returned: returned.length,
    indicators: returned,
  };
}

export interface ListCountriesArgs {
  query?: string;
  limit?: number;
}

export async function listCountries(fetchText: FetchText, args: ListCountriesArgs = {}) {
  const limit = args.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 300) {
    throw new InputError('limit must be an integer between 1 and 300.');
  }
  const q = args.query?.trim().toLowerCase() ?? '';
  const data = await fetchJson<ImfCountriesResponse>(fetchText, '/countries', 86400);
  const all = Object.entries(data.countries ?? {})
    .filter(([code]) => Boolean(code))
    .map(([code, meta]) => ({
      code,
      label: meta.label ?? code,
    }))
    .sort((a, b) => a.code.localeCompare(b.code));

  const filtered = q
    ? all.filter((c) => c.code.toLowerCase().includes(q) || c.label.toLowerCase().includes(q))
    : all;

  const returned = filtered.slice(0, limit);
  const summary =
    returned.length === 0
      ? `No IMF countries matched "${args.query}".`
      : `Found ${filtered.length} IMF country codes (showing ${returned.length}). First: ${returned[0].code} (${returned[0].label}).`;

  return {
    summary,
    source: 'IMF DataMapper API (imf.org/external/datamapper/api/v1/countries)',
    total_matches: filtered.length,
    returned: returned.length,
    countries: returned,
  };
}

export interface GetIndicatorDataArgs {
  indicator: string;
  country: string;
  start_year?: number;
  end_year?: number;
}

export async function getIndicatorData(fetchText: FetchText, args: GetIndicatorDataArgs) {
  const indicator = validateIndicator(args.indicator);
  const country = validateCountry(args.country);
  const startYear = validateYear(args.start_year, 'start_year') ?? 2018;
  const endYear = validateYear(args.end_year, 'end_year') ?? 2030;
  if (startYear > endYear) throw new InputError('start_year must be less than or equal to end_year.');

  const data = await fetchJson<ImfValuesResponse>(fetchText, `/${encodeURIComponent(indicator)}`, 3600);
  const indicatorMap = data.values?.[indicator];
  if (!indicatorMap || typeof indicatorMap !== 'object') {
    throw new InputError(`No IMF DataMapper series found for indicator "${indicator}".`);
  }

  const points = filterSeries(indicatorMap[country], startYear, endYear);
  const latest = points[points.length - 1];
  const summary =
    points.length === 0
      ? `No observations for IMF indicator ${indicator} in ${country} between ${startYear} and ${endYear}.`
      : `IMF ${indicator} for ${country} (${points[0].year}-${latest.year}, ${points.length} annual points). Latest (${latest.year}): ${latest.value}.`;

  return {
    summary,
    source: `IMF DataMapper API (imf.org/external/datamapper/api/v1/${indicator})`,
    indicator,
    country,
    start_year: startYear,
    end_year: endYear,
    count: points.length,
    series: points,
  };
}

export interface GetCountryMacroSnapshotArgs {
  country: string;
  start_year?: number;
  end_year?: number;
}

export async function getCountryMacroSnapshot(fetchText: FetchText, args: GetCountryMacroSnapshotArgs) {
  const country = validateCountry(args.country);
  const startYear = validateYear(args.start_year, 'start_year') ?? 2022;
  const endYear = validateYear(args.end_year, 'end_year') ?? 2028;
  if (startYear > endYear) throw new InputError('start_year must be less than or equal to end_year.');

  const results = await Promise.all(
    SNAPSHOT_INDICATORS.map(async (ind) => {
      const data = await fetchJson<ImfValuesResponse>(fetchText, `/${encodeURIComponent(ind.code)}`, 3600);
      const map = data.values?.[ind.code] ?? undefined;
      const series = filterSeries(map?.[country], startYear, endYear);
      return {
        code: ind.code,
        name: ind.name,
        unit: ind.unit,
        latest: series[series.length - 1] ?? null,
        series,
      };
    })
  );

  const gdp = results.find((r) => r.code === 'NGDP_RPCH')?.latest;
  const cpi = results.find((r) => r.code === 'PCPIPCH')?.latest;
  const summary = `IMF macro snapshot for ${country} (${startYear}-${endYear}): Real GDP growth ${gdp ? `${gdp.value}% (${gdp.year})` : 'n/a'}, CPI inflation ${cpi ? `${cpi.value}% (${cpi.year})` : 'n/a'}.`;

  return {
    summary,
    source: 'IMF DataMapper API (World Economic Outlook indicators)',
    country,
    start_year: startYear,
    end_year: endYear,
    indicators: results,
  };
}

export interface CompareCountriesArgs {
  indicator: string;
  countries: string[];
  year?: number;
  start_year?: number;
  end_year?: number;
}

export async function compareCountries(fetchText: FetchText, args: CompareCountriesArgs) {
  const indicator = validateIndicator(args.indicator);
  if (!Array.isArray(args.countries) || args.countries.length < 2 || args.countries.length > 15) {
    throw new InputError('countries must be an array of 2 to 15 ISO-3 or IMF country codes.');
  }
  const codes = Array.from(new Set(args.countries.map(validateCountry)));
  const year = validateYear(args.year, 'year');
  const startYear = year ?? validateYear(args.start_year, 'start_year') ?? 2023;
  const endYear = year ?? validateYear(args.end_year, 'end_year') ?? 2027;
  if (startYear > endYear) throw new InputError('start_year must be less than or equal to end_year.');

  const data = await fetchJson<ImfValuesResponse>(fetchText, `/${encodeURIComponent(indicator)}`, 3600);
  const indicatorMap = data.values?.[indicator];
  if (!indicatorMap || typeof indicatorMap !== 'object') {
    throw new InputError(`No IMF DataMapper series found for indicator "${indicator}".`);
  }

  const comparison = codes
    .map((country) => {
      const series = filterSeries(indicatorMap[country], startYear, endYear);
      const latest = series[series.length - 1] ?? null;
      return { country, latest, series };
    })
    .sort((a, b) => (b.latest?.value ?? -Infinity) - (a.latest?.value ?? -Infinity));

  const top = comparison[0];
  const summary = `Compared ${codes.length} economies on IMF ${indicator} (${startYear}-${endYear}). Highest latest value: ${top.country} (${top.latest ? `${top.latest.value} in ${top.latest.year}` : 'n/a'}).`;

  return {
    summary,
    source: `IMF DataMapper API (imf.org/external/datamapper/api/v1/${indicator})`,
    indicator,
    start_year: startYear,
    end_year: endYear,
    comparison,
  };
}
