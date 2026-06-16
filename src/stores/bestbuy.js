const axios = require("axios");

// Best Buy is fronted by Akamai Bot Manager, whose sensor.js fingerprints
// canvas/WebGL GPU rendering. A headless/monitorless box renders a null GPU
// signature that Akamai flags as a bot (403 "Access Denied"), which is why the
// browser path needs a real GPU context (the "pretend it has a monitor" hack)
// and burns extra electricity. The official Developer API has no browser, so it
// sidesteps Akamai, the GPU, and the splash/geo interception entirely. This
// module therefore ignores the Playwright `page` and talks to the REST API.
//
// See docs/bestbuy-research-2026-06-16.md for the full investigation.

const API_BASE = "https://api.bestbuy.com/v1";

// Approved API keys are limited to ~5 requests/sec. Stay comfortably under it.
const MIN_REQUEST_INTERVAL_MS = 220; // ~4.5 req/s
const MAX_RETRIES = 3;

const PRODUCT_FIELDS = [
  "sku",
  "name",
  "salePrice",
  "regularPrice",
  "onSale",
  "url",
  "manufacturer",
  "modelNumber",
  "onlineAvailability",
].join(",");

let lastRequestAt = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Process-wide throttle so concurrent watches still respect the rate limit.
async function throttle() {
  const wait = lastRequestAt + MIN_REQUEST_INTERVAL_MS - Date.now();
  if (wait > 0) {
    await sleep(wait);
  }
  lastRequestAt = Date.now();
}

// Best Buy filter syntax puts comma/ampersand-joined filters inside parens,
// e.g. products(categoryPath.id=abcat0506000&search=ddr5&search=32gb).
// Multiple search= terms are ANDed, which is what we want for keyword matching.
function buildProductsUrl({ apiKey, search, categoryId, page, pageSize }) {
  const filters = [];

  if (categoryId) {
    filters.push(`categoryPath.id=${categoryId}`);
  }

  if (search) {
    for (const term of String(search).trim().split(/\s+/).filter(Boolean)) {
      filters.push(`search=${encodeURIComponent(term.toLowerCase())}`);
    }
  }

  const filterExpr = filters.length ? `(${filters.join("&")})` : "";

  const params = new URLSearchParams({
    apiKey,
    format: "json",
    show: PRODUCT_FIELDS,
    pageSize: String(pageSize),
    page: String(page),
    sort: "salePrice.asc",
  });

  return `${API_BASE}/products${filterExpr}?${params.toString()}`;
}

async function fetchPage(url) {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    await throttle();

    try {
      const response = await axios.get(url, { timeout: 30000 });
      return response.data;
    } catch (error) {
      const status = error.response?.status;
      const retryable = status === 429 || (status >= 500 && status <= 599);

      if (!retryable || attempt === MAX_RETRIES) {
        throw error;
      }

      const backoff = Math.min(2000 * 2 ** attempt, 15000);
      await sleep(backoff);
    }
  }
}

function toListing(product, watch) {
  return {
    checkedAt: new Date().toISOString(),
    watchName: watch.name,
    store: "bestbuy",
    title: product.name ?? null,
    url: product.url ?? null,
    price: typeof product.salePrice === "number" ? product.salePrice : null,
    regularPrice:
      typeof product.regularPrice === "number" ? product.regularPrice : null,
    onSale: Boolean(product.onSale),
    targetPrice: watch.targetPrice ?? null,
    shippingText: product.onlineAvailability === false ? "Unavailable online" : "",
    sku: product.sku != null ? String(product.sku) : null,
    modelNumber: product.modelNumber ?? null,
  };
}

// Signature matches checkNeweggSearch(page, watch) so scrapeWatch can dispatch
// uniformly, but `page` is intentionally unused — the API needs no browser.
async function checkBestBuySearch(_page, watch) {
  const apiKey = process.env.BESTBUY_API_KEY;
  if (!apiKey) {
    throw new Error(
      "BESTBUY_API_KEY is not set; register a free key at https://developer.bestbuy.com"
    );
  }

  const search = watch.query ?? watch.search ?? null;
  const categoryId = watch.categoryId ?? null;
  const pageSize = watch.pageSize ?? 100;
  const maxPages = watch.maxPages ?? 1;

  if (!search && !categoryId) {
    throw new Error(
      `Best Buy watch "${watch.name}" needs a "query" and/or "categoryId"`
    );
  }

  const listings = [];
  let page = 1;
  let totalPages = 1;

  do {
    const url = buildProductsUrl({ apiKey, search, categoryId, page, pageSize });
    const data = await fetchPage(url);
    totalPages = data.totalPages ?? 1;

    for (const product of data.products ?? []) {
      listings.push(toListing(product, watch));
    }

    page += 1;
  } while (page <= Math.min(totalPages, maxPages));

  return listings;
}

module.exports = { checkBestBuySearch, buildProductsUrl, toListing };
