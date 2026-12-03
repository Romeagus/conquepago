/**
 * Cloudflare Worker para ConQuéPago (/api/barcode)
 * - Los archivos estáticos (React/PWA) se sirven gratis e ilimitados vía Workers Static Assets.
 * - /api/barcode usa caché en el borde de Cloudflare (4 horas) para responder en ~15ms y proteger
 *   a los supermercados de múltiples consultas por el mismo código cuando la app se viraliza.
 * - Incluye rate limit liviano por IP + validación estricta contra abuso de bots.
 */

import { lookupSupermarketProduct, SUPERMARKET_HOSTS } from '../api/barcode.js';

const CACHE_TTL_SECONDS = 60 * 60 * 4; // 4 horas por (cadena + código)
const RATE_LIMIT_MAX_PER_MIN = 45;

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

/**
 * Rate limit básico en el borde usando la Cache API por minuto e IP (sin estado global mutable).
 */
async function checkRateLimit(cache, request, ctx) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const minuteBucket = Math.floor(Date.now() / 60000);
  const rlKey = new Request(`https://rl.conquepago.internal/${encodeURIComponent(ip)}/${minuteBucket}`);

  const cached = await cache.match(rlKey);
  const count = cached ? Number(await cached.text()) || 0 : 0;

  if (count >= RATE_LIMIT_MAX_PER_MIN) {
    return false;
  }

  const nextResp = new Response(String(count + 1), {
    headers: { 'Cache-Control': 'max-age=65' },
  });
  ctx.waitUntil(cache.put(rlKey, nextResp));
  return true;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/api/barcode') {
      if (request.method !== 'GET') {
        return jsonResponse({ found: false, error: 'Método no permitido.' }, 405, {
          Allow: 'GET',
        });
      }

      const rawQuery = (url.searchParams.get('q') || url.searchParams.get('ean') || '').trim();
      const store = (url.searchParams.get('store') || 'carrefour').toLowerCase().trim();

      if (!rawQuery || rawQuery.length > 60 || !SUPERMARKET_HOSTS[store]) {
        return jsonResponse(
          { found: false, error: 'Parámetros inválidos (código o cadena no soportada).' },
          400
        );
      }

      const cache = caches.default;
      const normalizedKey = rawQuery.toLowerCase().replace(/\s+/g, ' ');
      const cacheKey = new Request(
        `https://cache.conquepago.internal/v1/barcode?store=${encodeURIComponent(store)}&q=${encodeURIComponent(normalizedKey)}`,
        { method: 'GET' }
      );

      // 1. Si ya fue escaneado en las últimas 4 horas en esta cadena, respondemos al instante desde caché
      const cachedRes = await cache.match(cacheKey);
      if (cachedRes) {
        const hitHeaders = new Headers(cachedRes.headers);
        hitHeaders.set('X-ConQuePago-Cache', 'HIT');
        return new Response(cachedRes.body, {
          status: cachedRes.status,
          headers: hitHeaders,
        });
      }

      // 2. Rate limit solo en misses (no frena productos populares ya cacheados)
      const allowed = await checkRateLimit(cache, request, ctx);
      if (!allowed) {
        console.log(JSON.stringify({ event: 'rate_limited', store }));
        return jsonResponse(
          { found: false, error: 'Demasiadas consultas seguidas. Esperá unos segundos.' },
          429,
          { 'Retry-After': '60' }
        );
      }

      try {
        const result = await lookupSupermarketProduct(rawQuery, store);
        const cacheHeader = result.found
          ? `public, max-age=1800, s-maxage=${CACHE_TTL_SECONDS}`
          : 'public, max-age=120, s-maxage=300';

        const response = jsonResponse(result, 200, {
          'Cache-Control': cacheHeader,
          'X-ConQuePago-Cache': 'MISS',
        });

        ctx.waitUntil(cache.put(cacheKey, response.clone()));

        console.log(
          JSON.stringify({
            event: 'barcode_lookup',
            store,
            found: Boolean(result.found),
            hasPromo: Boolean(result.promoGondola),
          })
        );

        return response;
      } catch (err) {
        console.error(
          JSON.stringify({
            event: 'barcode_error',
            store,
            error: err instanceof Error ? err.message : String(err),
          })
        );
        return jsonResponse(
          { found: false, error: 'El catálogo del supermercado no respondió a tiempo.' },
          502
        );
      }
    }

    // Fallback a assets estáticos si por alguna razón llega otra ruta al Worker
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
