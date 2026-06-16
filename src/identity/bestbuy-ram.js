function normalizeBestBuyUrl(url) {
  if (!url) return null;

  try {
    const parsed = new URL(url);
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return null;
  }
}

function buildProductIdentity({ sku, modelNumber, url }) {
  const normalizedUrl = normalizeBestBuyUrl(url);

  let productKey = null;
  let productKeySource = "none";
  let identityConfidence = "low";

  if (sku) {
    // SKU is Best Buy's stable per-product id — the strongest key available.
    productKey = `bestbuy:sku:${sku}`;
    productKeySource = "bestbuy_sku";
    identityConfidence = "high";
  } else if (modelNumber) {
    productKey = `bestbuy:model:${String(modelNumber).toUpperCase()}`;
    productKeySource = "model_number";
    identityConfidence = "medium";
  } else if (normalizedUrl) {
    productKey = `bestbuy:url:${normalizedUrl}`;
    productKeySource = "normalized_url";
    identityConfidence = "low";
  }

  return {
    normalizedUrl,
    productKey,
    productKeySource,
    identityConfidence,
  };
}

function enrichBestBuyListingIdentity(listing) {
  if (listing.store !== "bestbuy") {
    return listing;
  }

  return Object.assign(listing, buildProductIdentity(listing));
}

module.exports = {
  enrichBestBuyListingIdentity,
  buildProductIdentity,
  normalizeBestBuyUrl,
};
