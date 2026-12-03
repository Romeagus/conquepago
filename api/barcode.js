/**
 * Consulta en tiempo real el catálogo público de las 7 grandes cadenas de supermercados de Argentina:
 * - VTEX: Carrefour, Día, Jumbo, Disco, Vea y ChangoMÁS
 * - Endeca JSON: Coto Digital
 * Funciona tanto en desarrollo local (Vite) como en Cloudflare Workers (/api/barcode).
 */

export const SUPERMARKET_HOSTS = {
  carrefour: { nombre: 'Carrefour', engine: 'vtex', base: 'https://www.carrefour.com.ar' },
  coto: { nombre: 'Coto', engine: 'coto', base: 'https://www.cotodigital.com.ar' },
  dia: { nombre: 'Supermercados Día', engine: 'vtex', base: 'https://diaonline.supermercadosdia.com.ar' },
  jumbo: { nombre: 'Jumbo', engine: 'vtex', base: 'https://www.jumbo.com.ar' },
  disco: { nombre: 'Disco', engine: 'vtex', base: 'https://www.disco.com.ar' },
  vea: { nombre: 'Vea', engine: 'vtex', base: 'https://www.vea.com.ar' },
  changomas: { nombre: 'ChangoMÁS', engine: 'vtex', base: 'https://www.masonline.com.ar' },
};

async function fetchWithTimeout(url, headers, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { headers, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function parseGondolaPromo(teaserNames = []) {
  const joined = teaserNames.join(' | ');
  const norm = joined
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const secondUnitMatch =
    norm.match(/(?:2d[oa](?:\s+unidad)?\s+al\s+|(\d{2})%\s+en\s+la\s+2d[oa])(\d{2})?%?/i) ||
    norm.match(/reg-2-(\d{2})\b/i);

  if (secondUnitMatch) {
    const pct = Number(secondUnitMatch[1] || secondUnitMatch[2]);
    if ([50, 60, 70, 75, 80, 85].includes(pct)) {
      return {
        type: 'second_unit',
        pct,
        minQty: 2,
        label: `2da unidad al ${pct}%`,
      };
    }
  }

  if (/\b2\s*x\s*1\b|llevando\s+2\s+pagas\s+1/i.test(norm)) {
    return { type: 'nxm', take: 2, pay: 1, minQty: 2, label: '2x1 en góndola' };
  }
  if (/\b3\s*x\s*2\b|llevando\s+3\s+pagas\s+2/i.test(norm)) {
    return { type: 'nxm', take: 3, pay: 2, minQty: 3, label: '3x2 en góndola' };
  }
  if (/\b4\s*x\s*3\b|llevando\s+4\s+pagas\s+3/i.test(norm)) {
    return { type: 'nxm', take: 4, pay: 3, minQty: 4, label: '4x3 en góndola' };
  }

  const bulkPctMatch = norm.match(/(\d{2})%\s*(?:de\s+descuento\s+)?llevando\s+(\d+)/i);
  if (bulkPctMatch) {
    const pct = Number(bulkPctMatch[1]);
    const minQty = Number(bulkPctMatch[2]);
    if (pct > 0 && pct < 90 && minQty >= 2) {
      return {
        type: 'bulk_pct',
        pct,
        minQty,
        label: `${pct}% OFF llevando ${minQty}+`,
      };
    }
  }

  return null;
}

function extractCotoRecords(obj, out = []) {
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj.records)) {
    for (const r of obj.records) {
      if (r.attributes && Object.keys(r.attributes).length > 3) {
        out.push(r.attributes);
      }
      if (Array.isArray(r.records)) {
        for (const sub of r.records) {
          if (sub.attributes && Object.keys(sub.attributes).length > 3) {
            out.push(sub.attributes);
          }
        }
      }
    }
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') extractCotoRecords(val, out);
  }
  return out;
}

async function lookupCotoProduct(q, isBarcode, headers) {
  const endpoint = isBarcode
    ? `https://www.cotodigital.com.ar/sitios/cdigi/browse?Nr=product.eanPrincipal:${encodeURIComponent(q)}&format=json`
    : `https://www.cotodigital.com.ar/sitios/cdigi/browse?Ntt=${encodeURIComponent(q)}&format=json`;

  const res = await fetchWithTimeout(endpoint, headers);
  if (!res.ok) return { found: false, query: q, store: 'Coto' };

  const json = await res.json();
  const records = extractCotoRecords(json);
  const rec = records.find((r) => Number(r['sku.activePrice']?.[0]) > 0) || records[0];

  if (!rec) return { found: false, query: q, store: 'Coto' };

  const activePrice = Math.round(Number(rec['sku.activePrice']?.[0] || 0));
  if (activePrice <= 0) return { found: false, query: q, store: 'Coto' };

  let precioUnitario = activePrice;
  const precioLista = activePrice;
  let promoGondola = null;
  const teasersRaw = [];

  try {
    const rawDtos = rec['product.dtoDescuentos']?.[0];
    const parsedDtos = rawDtos ? JSON.parse(rawDtos) : [];
    if (Array.isArray(parsedDtos) && parsedDtos.length > 0) {
      for (const dto of parsedDtos) {
        const label = String(dto.textoDescuento || '').trim();
        if (label) teasersRaw.push(label);

        const multiPromo = parseGondolaPromo([label]);
        if (multiPromo) {
          promoGondola = multiPromo;
        } else {
          const directDiscountPrice = Math.round(Number(dto.precioDesc || 0));
          if (directDiscountPrice > 0 && directDiscountPrice < precioUnitario) {
            precioUnitario = directDiscountPrice;
          }
        }
      }
    }
  } catch {
    // Si dtoDescuentos viene vacío o no parseable, usamos el activePrice normal
  }

  const nombre = String(rec['product.displayName']?.[0] || rec['sku.displayName']?.[0] || q)
    .replace(/\s+/g, ' ')
    .trim();

  return {
    found: true,
    ean: String(rec['product.eanPrincipal']?.[0] || (isBarcode ? q : `coto-${Date.now()}`)),
    nombre,
    marca: String(rec['product.brand']?.[0] || ''),
    imagen: rec['product.mediumImage.url']?.[0] || rec['product.largeImage.url']?.[0] || null,
    precioUnitario,
    precioLista,
    promoGondola,
    teasersRaw,
  };
}

export async function lookupSupermarketProduct(queryRaw = '', storeId = 'carrefour') {
  const q = String(queryRaw).trim().slice(0, 60);
  if (!q) throw new Error('Ingresá un código de barras o nombre de producto.');

  const store = SUPERMARKET_HOSTS[storeId];
  if (!store) throw new Error('Cadena de supermercado no soportada.');

  const isBarcode = /^\d{8,14}$/.test(q);

  // Etiquetas de balanza de carnicería/fiambrería/verdulería (códigos internos 20... / 21...)
  if (isBarcode && q.length === 13 && (q.startsWith('20') || q.startsWith('21'))) {
    const embeddedValue = parseInt(q.slice(7, 12), 10);
    if (embeddedValue > 0) {
      return {
        found: true,
        ean: q,
        nombre: 'Producto pesable de balanza (Fiambrería / Carnicería)',
        marca: store.nombre,
        imagen: null,
        precioUnitario: embeddedValue,
        precioLista: embeddedValue,
        promoGondola: null,
        teasersRaw: [],
      };
    }
  }

  const headers = {
    Accept: 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  };

  if (store.engine === 'coto') {
    return lookupCotoProduct(q, isBarcode, headers);
  }

  let products = [];

  if (isBarcode) {
    const eanUrl = `${store.base}/api/catalog_system/pub/products/search?fq=alternateIds_Ean:${encodeURIComponent(q)}`;
    const res = await fetchWithTimeout(eanUrl, headers);
    if (res.ok) {
      products = await res.json();
    }
  }

  if (!Array.isArray(products) || products.length === 0) {
    const ftUrl = `${store.base}/api/catalog_system/pub/products/search?ft=${encodeURIComponent(q)}&_from=0&_to=4`;
    const res = await fetchWithTimeout(ftUrl, headers);
    if (res.ok) {
      products = await res.json();
    }
  }

  if (!Array.isArray(products) || products.length === 0) {
    return { found: false, query: q, store: store.nombre };
  }

  let chosenProduct = products[0];
  let chosenItem = chosenProduct?.items?.[0];
  let chosenOffer = chosenItem?.sellers?.[0]?.commertialOffer;

  for (const p of products) {
    for (const it of p.items || []) {
      const off = it.sellers?.[0]?.commertialOffer;
      if (off && off.Price > 0) {
        if (!isBarcode || it.ean === q) {
          chosenProduct = p;
          chosenItem = it;
          chosenOffer = off;
          break;
        }
      }
    }
    if (chosenOffer?.Price > 0) break;
  }

  const price = Number(chosenOffer?.Price || 0);
  const rawListPrice = Number(chosenOffer?.ListPrice || price);
  const listPrice =
    rawListPrice > price && rawListPrice <= price * 2.5 ? rawListPrice : price;

  const teasersRaw = [
    ...(chosenOffer?.PromotionTeasers || []).map((t) => t.Name),
    ...(chosenOffer?.Teasers || []).map((t) => t.Name || t['<Name>k__BackingField']),
  ].filter(Boolean);

  const promoGondola = parseGondolaPromo(teasersRaw);

  return {
    found: price > 0,
    ean: chosenItem?.ean || (isBarcode ? q : `sku-${chosenItem?.itemId || Date.now()}`),
    nombre: chosenProduct?.productName || chosenItem?.nameComplete || q,
    marca: chosenProduct?.brand || '',
    imagen: chosenItem?.images?.[0]?.imageUrl || null,
    precioUnitario: price,
    precioLista: listPrice,
    promoGondola,
    teasersRaw,
  };
}

// Middleware para desarrollo local en Vite
export default async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    const q = (url.searchParams.get('q') || url.searchParams.get('ean') || '').trim();
    const store = (url.searchParams.get('store') || 'carrefour').toLowerCase();

    if (!q || q.length > 60 || !SUPERMARKET_HOSTS[store]) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ found: false, error: 'Parámetros inválidos.' }));
      return;
    }

    const result = await lookupSupermarketProduct(q, store);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.end(JSON.stringify(result));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ found: false, error: err.message }));
  }
}
