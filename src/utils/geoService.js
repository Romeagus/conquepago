import { KNOWN_MERCHANTS } from '../data/defaultData.js';

const OVERPASS_MIRRORS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

export function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function getBrowserCoordinates() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Tu navegador no soporta ubicación.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        }),
      (firstErr) => {
        if (firstErr.code === 1) {
          reject(new Error('Permiso de ubicación denegado en el navegador.'));
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          () => reject(new Error('No pudimos detectar tu ubicación.')),
          { enableHighAccuracy: true, timeout: 4000, maximumAge: 300000 }
        );
      },
      { enableHighAccuracy: false, timeout: 2800, maximumAge: 300000 }
    );
  });
}

export async function fetchFastNeighborhoodName(lat, lng) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2200);
  try {
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=es`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) return 'Tu zona actual';
    const data = await res.json();
    const parts = [data.locality, data.city || data.principalSubdivision]
      .filter(Boolean)
      .filter((v, idx, arr) => arr.indexOf(v) === idx);
    return parts.slice(0, 2).join(', ') || 'Tu zona actual';
  } catch {
    clearTimeout(timer);
    return 'Tu zona actual';
  }
}

function stripAccents(str = '') {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Filtra ESTRICTAMENTE los datos de OpenStreetMap:
 * 1. Descarta locales marcados como cerrados, abandonados o fuera de uso (`disused:*`, `abandoned:*`, `closed`).
 * 2. Respeta primero la etiqueta real de OSM (`shop=supermarket`, `amenity=fuel`, `amenity=pharmacy`)
 *    y SOLO muestra cadenas verificadas (Carrefour, Coto, YPF, Shell, Farmacity, etc.) o estaciones/farmacias/súpers reales,
 *    evitando mostrar restaurantes barriales desactualizados en OSM que pueden haber cerrado hace años.
 */
function classifyVerifiedOsmPlace(tags = {}) {
  // Descartar locales cerrados o dados de baja en OSM
  const tagKeys = Object.keys(tags);
  if (
    tagKeys.some((k) => k.startsWith('disused:') || k.startsWith('abandoned:') || k.startsWith('was:')) ||
    tags.closed === 'yes' ||
    tags.opening_hours === 'closed'
  ) {
    return null;
  }

  const rawName = (tags.brand || tags.name || '').trim();
  if (!rawName) return null;

  const cleanName = stripAccents(rawName);
  const shop = tags.shop || '';
  const amenity = tags.amenity || '';

  // 1. Verificar si es una cadena oficial conocida (Coto, Carrefour, YPF, Farmacity, McDonald's, etc.)
  for (const m of KNOWN_MERCHANTS) {
    if (m.patterns.some((rx) => rx.test(cleanName))) {
      // Validación cruzada: si OSM dice que es un restaurante, nunca puede clasificarse como supermercado o combustible
      if ((amenity === 'restaurant' || amenity === 'cafe' || amenity === 'fast_food') && m.rubro !== 'gastronomia') {
        continue;
      }
      return { nombre: rawName, slug: m.slug, rubro: m.rubro };
    }
  }

  // 2. Si no es cadena nacional, SOLO aceptamos infraestructura estable (Estaciones de servicio, Farmacias y Supermercados reales)
  // No listamos restaurantes individuales ni kioscos sin marca de OSM porque suelen estar desactualizados.
  if (amenity === 'fuel') {
    return { nombre: rawName, slug: null, rubro: 'combustible' };
  }
  if (amenity === 'pharmacy' || shop === 'chemist') {
    return { nombre: rawName, slug: null, rubro: 'farmacia' };
  }
  if (shop === 'supermarket') {
    return { nombre: rawName, slug: null, rubro: 'supermercado' };
  }

  return null;
}

export async function fetchFastNearbyStores(lat, lng) {
  const dLat = 0.0045; // ~450m
  const dLng = 0.0055;
  const south = (lat - dLat).toFixed(5);
  const west = (lng - dLng).toFixed(5);
  const north = (lat + dLat).toFixed(5);
  const east = (lng + dLng).toFixed(5);

  const fastQuery = `[out:json][timeout:3][bbox:${south},${west},${north},${east}];(node["shop"="supermarket"];node["amenity"~"fuel|pharmacy|fast_food"];node["brand"];);out 60;`;

  const fetchMirror = async (mirrorUrl) => {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(mirrorUrl, {
        method: 'POST',
        body: `data=${encodeURIComponent(fastQuery)}`,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        signal: controller.signal,
      });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!Array.isArray(json.elements)) throw new Error('Invalid');
      return json.elements;
    } catch (e) {
      clearTimeout(t);
      throw e;
    }
  };

  const elements = await Promise.any(OVERPASS_MIRRORS.map((url) => fetchMirror(url)));

  const seen = new Set();
  const comercios = [];

  for (const el of elements) {
    if (el.lat === undefined || el.lon === undefined) continue;
    const classified = classifyVerifiedOsmPlace(el.tags || {});
    if (!classified) continue;

    const distancia = calculateDistanceMeters(lat, lng, el.lat, el.lon);
    const key = `${classified.nombre.toLowerCase()}-${Math.round(distancia / 60)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    comercios.push({
      id: `osm-${el.id}`,
      nombre: classified.nombre,
      slug: classified.slug,
      rubro: classified.rubro,
      distancia,
      lat: el.lat,
      lng: el.lon,
    });
  }

  comercios.sort((a, b) => a.distancia - b.distancia);
  return comercios.slice(0, 6);
}
