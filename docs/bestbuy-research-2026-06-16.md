# Best Buy support — research & design (2026-06-16)

## Why this exists

Best Buy is the boss-level target for Deal Sniper. The browser approach we use for
Newegg only works against Best Buy if the runner is told it has a monitor, which forces
the Mac mini's GPU to engage and burns extra electricity around the clock. This document
captures the investigation into *why* that hack is required and lays out the
official-API-first design that removes the browser, the GPU, and the anti-bot arms race
for **price/deal monitoring**.

## Root cause of the GPU/monitor hack

Best Buy is fronted by **Akamai Bot Manager**. Its `sensor.js` (~50KB+) fingerprints the
browser *before* page content loads, and **canvas + WebGL GPU rendering** are core
signals (alongside audio context, WebRTC, navigator props, and mouse/timing). A
headless/monitorless Mac mini produces a software/null GPU fingerprint that reads as a
bot, so Akamai returns `403 "Access Denied" / "Pardon Our Interruption"` and
sets/poisons the `_abck` and `bm_sz` cookies. Telling Deal Sniper it has a monitor forces
a real GPU context, making the canvas/WebGL fingerprint look human — hence the extra
electricity.

**The official Developer API has no browser, so none of this applies.** That is the whole
reason the implementation prefers the API.

## Findings — the 7 questions

1. **Can Playwright access search/category pages normally?**
   Not reliably. Akamai intercepts fresh IPs / cookieless sessions with a country/splash
   screen and 403s on a failed fingerprint. It only works with a valid GPU fingerprint +
   warmed `_abck`/`bm_sz` cookies, ideally on residential IPs (datacenter IPs are
   heavily penalized).

2. **Are prices in page HTML or only after JS rendering?**
   JS-rendered only — raw HTML has no product data. Listings/prices/pagination render
   client-side, but the rendered DOM embeds JSON in `<script type="application/json">`
   tags; parse that JSON rather than CSS selectors.

3. **Is inventory store-specific?**
   Yes. In-store availability is per-store (Stores API + Products API). Online/shipping
   availability is separate from store stock.

4. **Does changing store location alter displayed prices?**
   No for the sticker price (national pricing); location changes availability/fulfillment.
   Open-box/clearance prices can vary by location (Buying Options API).

5. **Can category URLs be queried like Newegg searches?**
   Scraping: yes, category URLs paginate via the `cp=` query param (`cp=1,2,3…`). Cleaner:
   the official **Categories API** queries by category id/name with attribute/price
   filters (e.g. "DDR5 memory under $X") and returns structured results, no browser.

6. **How many products on a DDR5 RAM category page?**
   ~18+ per page, **lazy-loaded on scroll** (without scrolling you get only the first
   item). The full DDR5 set spans multiple `cp=` pages. The API returns the full set via
   pagination params with no scroll dance.

7. **Any anti-bot protections?**
   Yes — Akamai Bot Manager (`sensor.js`, `_abck`/`bm_sz`, JA3/TLS fingerprinting, IP
   reputation, GPU/canvas/WebGL + audio + WebRTC + mouse-timing), plus geo/IP
   restrictions and session-dependent routing. The hardest part of the browser path, and
   the reason to prefer the API.

## Design implemented in this PR

Official **Developer API** first (free key at https://developer.bestbuy.com):

- **Products API** — catalog with near-real-time prices + availability, SKU/model/specs.
- **Categories API** — category navigation + attribute/price filters.
- **Stores API** — store metadata; combine with Products API for per-store availability.
- **Buying Options API** — open-box / clearance pricing (future use).

Constraints designed around: ~5 req/s per key (we throttle to ~4.5 req/s and back off on
429/5xx), free registered key required, "near real-time" freshness — good for price/deal
monitoring (drops/restock sniping is out of scope here).

`src/stores/bestbuy.js` implements the contract `scan-pipeline.js` expects
(`check<Store>Search(page, watch)` returning the shared listing shape) but **ignores the
Playwright `page`** and uses `axios` against the REST API. Everything downstream
(validation, identity/dedupe, baselines, alerts) is store-agnostic and reused unchanged.

### Watch config

```json
{
  "name": "DDR5 32GB Best Buy",
  "store": "bestbuy",
  "query": "DDR5 32GB",
  "categoryId": "abcat0506000",
  "pageSize": 100,
  "maxPages": 1,
  "targetPrice": 80,
  "requirements": { "generation": "DDR5", "totalCapacityGB": 32, "allowedKitLayouts": ["2x16"] }
}
```

`categoryId` `abcat0506000` is Best Buy's Memory (RAM) category; confirm/refine via the
Categories API during rollout.

### Browser fallback (not in this PR)

If a future need exceeds the API (a field it lacks, or instant drop detection), add a
clearly isolated, dormant-by-default Playwright fallback that parses the embedded
`<script type="application/json">` JSON, paginates via `cp=`, scrolls to trigger lazy
load, and survives Akamai (residential proxy, real GPU/canvas fingerprint, persisted
`_abck`/`bm_sz`). This is the electricity-hungry path the API is meant to avoid.

## Sources

- https://developer.bestbuy.com/apis
- https://bestbuyapis.github.io/api-documentation/
- https://github.com/BestBuyAPIs/bestbuy-sdk-js
- https://scrape.do/blog/best-buy-scraping/
- https://scrapfly.io/blog/posts/how-to-scrape-bestbuy-product-offer-and-review-data
- https://scrapfly.io/blog/posts/how-to-bypass-akamai-anti-scraping
