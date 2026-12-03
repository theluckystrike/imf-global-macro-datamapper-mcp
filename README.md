# imf-global-macro-datamapper-mcp

Live International Monetary Fund macroeconomic indicators, World Economic Outlook forecasts, country macro snapshots, and cross-country comparisons over Model Context Protocol (MCP). Economists, investment analysts, and FinTech engineers can query `www.imf.org/external/datamapper/api/v1/` directly with zero API keys and zero sign-up. It works right out of the box.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://imf-global-macro-datamapper-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `list_indicators` | List or search official IMF DataMapper indicator codes, labels, units, and datasets |
| `get_indicator_data` | Fetch annual historical observations and WEO projections for any IMF indicator and country code |
| `get_country_macro_snapshot` | Pull a 5-indicator macro snapshot (GDP growth, CPI inflation, unemployment, public debt, current account) |
| `compare_countries` | Compare 2 to 15 economies side-by-side on any IMF indicator ranked descending by latest value |
| `list_countries` | List or search IMF ISO-3 country codes and economic region identifiers |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "imf-global-macro-datamapper": {
      "url": "https://imf-global-macro-datamapper-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream request to `www.imf.org` sends a clear `User-Agent` header (`McpStamp-IMF/1.0 (hello@mcpstamp.com)`). Cloudflare edge caching applies only to HTTP 2xx responses, so upstream errors don't stick in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` cleanly to `2025-11-25`.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.imf-global-macro-datamapper-mcp) with hosted commercial servers and priority endpoints.
