// A KR display size may cover multiple Nike sizes with independent inventory.
export class StockDataError extends Error {}

function labelFor(sku, footwearCatalog) {
  const local = sku.countrySpecifications?.find(c => c.country === 'KR')?.localizedSize;
  if (!local) return;
  if (footwearCatalog) return local.match(/\b\d{3}\b/)?.[0] || local;
  if (['MISC', 'OS', '원 사이즈'].includes(local)) return 'ONE SIZE';
  return local.match(/^KR\s+([A-Z0-9]+)\s*\//)?.[1] || local;
}

function upcFor(gtin) {
  const code = String(gtin || '').replace(/^00(?=\d{12}$)/, '');
  if (!/^\d{12}$/.test(code)) return '';
  const sum = [...code].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 1 : 3), 0);
  return sum % 10 === 0 ? code : '';
}

export function krStockSizes(product, {footwearCatalog = false} = {}) {
  const {styleColor, status, channels} = product.merchProduct;
  if (!styleColor || !status || !Array.isArray(channels)) {
    throw new StockDataError('Incomplete product status for ' + styleColor);
  }
  const active = status === 'ACTIVE' && channels.includes('Nike.com');
  const inventory = new Map(product.availableSkus?.map(row => [row.id, row]));
  if (active && inventory.size !== product.availableSkus?.length) {
    throw new StockDataError('Missing or duplicate inventory records for ' + styleColor);
  }
  const sizes = new Map();
  for (const sku of product.skus || []) {
    const label = labelFor(sku, footwearCatalog);
    const stock = inventory.get(sku.id);
    if (!label || !sku.id || (active && typeof stock?.available !== 'boolean')) {
      throw new StockDataError('Incomplete KR stock for ' + styleColor + ' ' + sku.id);
    }
    const avail = active && stock.available;
    if (active && (!stock.level || avail !== (stock.level !== 'OOS'))) {
      throw new StockDataError('Inconsistent stock level for ' + styleColor + ' ' + sku.id);
    }
    const upc = upcFor(sku.gtin);
    const current = sizes.get(label);
    // Prefer a sellable variant. Preserve the first valid UPC and original label order on ties.
    if (!current || (avail && !current.avail) || (avail === current.avail && !current.upc && upc)) {
      sizes.set(label, {label, upc, avail, level: avail ? stock.level : 'OOS'});
    }
  }
  const result = [...sizes.values()];
  if (active && (!result.length || result.some(size => !size.upc))) {
    throw new StockDataError('Missing KR size or invalid UPC-A for ' + styleColor);
  }
  return result;
}

export function orderableFootwearSizes(product) {
  return krStockSizes(product, {footwearCatalog: true})
    .filter(size => size.avail)
    .map(({label, upc}) => [label, upc]);
}
