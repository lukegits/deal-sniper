require("dotenv").config();

// Quick verification for the Best Buy API path — no browser, no GPU.
// Usage: node scripts/bestbuy-smoke.js "DDR5 32GB"
// Requires BESTBUY_API_KEY in the environment.

const { checkBestBuySearch, buildProductsUrl } = require("../src/stores/bestbuy");

async function main() {
  const query = process.argv[2] ?? "DDR5 32GB";
  const watch = {
    name: "bestbuy-smoke",
    store: "bestbuy",
    query,
    categoryId: "abcat0506000",
    pageSize: 50,
    maxPages: 1,
    targetPrice: null,
  };

  // Show the constructed URL with the key redacted so the request is debuggable.
  const url = buildProductsUrl({
    apiKey: "REDACTED",
    search: watch.query,
    categoryId: watch.categoryId,
    page: 1,
    pageSize: watch.pageSize,
  });
  console.log("Request URL:", url);

  if (!process.env.BESTBUY_API_KEY) {
    console.log("\nBESTBUY_API_KEY not set — skipping live fetch (URL build OK).");
    return;
  }

  const listings = await checkBestBuySearch(null, watch);
  console.log(`\nFetched ${listings.length} listings. First 5:`);
  for (const item of listings.slice(0, 5)) {
    console.log(`  $${item.price}  [sku ${item.sku}]  ${item.title}`);
  }
}

main().catch((error) => {
  console.error("Smoke test failed:", error.message);
  process.exit(1);
});
