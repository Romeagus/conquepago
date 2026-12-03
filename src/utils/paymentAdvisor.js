import { CATEGORIES, DAYS_OF_WEEK, KNOWN_MERCHANTS } from '../data/defaultData.js';

export function formatARS(amount) {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(Math.round(amount || 0));
}

function stripAccents(str = '') {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

const RUBRO_REGEX_RULES = [
  { rubro: 'supermercado', nombre: 'Supermercado', regex: /\b(supermercado|super|mayorista|autoservicio)\b/i },
  { rubro: 'carniceria', nombre: 'Carnicería / Granja', regex: /\b(carniceria|polleria|pescaderia|granja|verduleria|asado)\b/i },
  { rubro: 'combustible', nombre: 'Combustible', regex: /\b(combustible|nafta|gasoil|estacion de servicio|gnc)\b/i },
  { rubro: 'farmacia', nombre: 'Farmacia', regex: /\b(farmacia|perfumeria|remedios)\b/i },
  { rubro: 'gastronomia', nombre: 'Gastronomía', regex: /\b(restaurante|resto|bodegon|parrilla|pizzeria|pizza|hamburgueseria|cafeteria|cafe|heladeria|bar|cerveceria|farola)\b/i },
  { rubro: 'indumentaria', nombre: 'Indumentaria', regex: /\b(indumentaria|ropa|zapatillas|calzado|adidas|nike|dexter|zara|shopping)\b/i },
  { rubro: 'cercania', nombre: 'Comercio de Cercanía', regex: /\b(kiosco|almacen|panaderia|despensa|fiambreria|dietetica)\b/i },
];

/**
 * Detecta marca verificada o rubro usando palabras completas (\b),
 * sin confundir jamás nombres como "La Farola Express" con un supermercado.
 */
export function detectMerchantAndCategory(inputText = '', explicitCategory = null) {
  const cleanText = stripAccents(inputText).trim();

  // Caso especial: si el usuario escribe solo "dia" / "en dia" refiriéndose al súper Día
  if (/\b(en\s+dia|super\s+dia)\b/i.test(cleanText)) {
    return { comercioNombre: 'Supermercados Día', comercioSlug: 'dia', rubro: 'supermercado' };
  }

  for (const merchant of KNOWN_MERCHANTS) {
    if (merchant.patterns.some((rx) => rx.test(cleanText))) {
      return {
        comercioNombre: merchant.nombre,
        comercioSlug: merchant.slug,
        rubro: explicitCategory || merchant.rubro,
      };
    }
  }

  if (explicitCategory) {
    const cat = CATEGORIES.find((c) => c.id === explicitCategory);
    return {
      comercioNombre: inputText.trim() || cat?.nombre || 'Comercio',
      comercioSlug: null,
      rubro: explicitCategory,
    };
  }

  for (const rule of RUBRO_REGEX_RULES) {
    if (rule.regex.test(cleanText)) {
      return {
        comercioNombre: inputText.trim() || rule.nombre,
        comercioSlug: null,
        rubro: rule.rubro,
      };
    }
  }

  return {
    comercioNombre: inputText.trim() || 'Cualquier compra (QR / Tarjeta)',
    comercioSlug: null,
    rubro: 'cualquiera',
  };
}

export function calculateBestPayment({
  monto,
  rubro = 'cualquiera',
  comercioSlug = null,
  diaSemana = new Date().getDay(),
  wallets = [],
  promos = [],
  usedByPromoId = {},
}) {
  const safeAmount = Math.max(0, Number(monto) || 0);
  const activeWallets = wallets.filter((w) => w.activa);
  const walletMap = new Map(activeWallets.map((w) => [w.id, w]));

  const resultados = [];
  const alertasTopes = [];

  for (const promo of promos) {
    const wallet = walletMap.get(promo.walletId);
    if (!wallet) continue;
    if (!promo.dias.includes(diaSemana)) continue;

    let aplicaLugar = false;
    if (promo.esUniversal) {
      aplicaLugar = true;
    } else if (rubro !== 'cualquiera') {
      const aplicaRubro = promo.rubros.includes(rubro);
      const tieneFiltroComercio = promo.comerciosEspecificos && promo.comerciosEspecificos.length > 0;
      const aplicaComercio =
        !tieneFiltroComercio || (comercioSlug && promo.comerciosEspecificos.includes(comercioSlug));
      aplicaLugar = aplicaRubro && aplicaComercio;
    }

    if (!aplicaLugar) continue;

    const usadoActual = Number(usedByPromoId[promo.id] ?? promo.usado ?? 0);
    const descuentoTeorico = (safeAmount * promo.porcentaje) / 100;
    const tieneTope = promo.tope !== null && promo.tope !== undefined && promo.tope > 0;
    const topeRestante = tieneTope ? Math.max(0, promo.tope - usadoActual) : Infinity;

    const ahorroReal = Math.min(descuentoTeorico, topeRestante);
    const limitadoPorTope = tieneTope && descuentoTeorico > topeRestante;
    const topeAgotado = tieneTope && topeRestante <= 0;

    if (topeAgotado) {
      alertasTopes.push({
        walletNombre: wallet.corto,
        porcentaje: promo.porcentaje,
        motivo: `Tope ${promo.periodo} agotado en ${wallet.corto}.`,
      });
      continue;
    }

    const compraMaximaCubierta =
      tieneTope && promo.porcentaje > 0
        ? Math.round(topeRestante / (promo.porcentaje / 100))
        : null;
    const pctTopeConsumido =
      tieneTope && topeRestante > 0
        ? Math.min(100, Math.round((ahorroReal / topeRestante) * 100))
        : 0;

    resultados.push({
      tipo: promo.esUniversal ? 'universal' : 'promo',
      promoId: promo.id,
      wallet,
      promo,
      ahorroReal,
      montoFinal: Math.max(0, safeAmount - ahorroReal),
      porcentajeNominal: promo.porcentaje,
      tieneTope,
      topeRestante: tieneTope ? topeRestante : null,
      compraMaximaCubierta,
      pctTopeConsumido,
      limitadoPorTope,
      explicacion: limitadoPorTope
        ? `Da ${promo.porcentaje}%, limitado a los ${formatARS(topeRestante)} que te quedan de tope ${promo.periodo}.`
        : promo.esUniversal
          ? promo.detalle
          : tieneTope
            ? `${promo.porcentaje}% de reintegro · Tope disponible: ${formatARS(topeRestante)} (${promo.periodo}).`
            : `${promo.porcentaje}% directo sin tope de reintegro.`,
    });
  }

  const bestByWallet = new Map();
  for (const item of resultados) {
    const prev = bestByWallet.get(item.wallet.id);
    if (!prev || item.ahorroReal > prev.ahorroReal) {
      bestByWallet.set(item.wallet.id, item);
    }
  }

  const rankingPromos = Array.from(bestByWallet.values()).sort((a, b) => {
    if (Math.round(b.ahorroReal) !== Math.round(a.ahorroReal)) {
      return b.ahorroReal - a.ahorroReal;
    }
    return (b.wallet.tna || 0) - (a.wallet.tna || 0);
  });

  if (rankingPromos.length === 0 && activeWallets.length > 0) {
    const mejorBase = [...activeWallets].sort((a, b) => (b.tna || 0) - (a.tna || 0))[0];
    rankingPromos.push({
      tipo: 'base',
      promoId: null,
      wallet: mejorBase,
      promo: null,
      ahorroReal: 0,
      montoFinal: safeAmount,
      porcentajeNominal: 0,
      tieneTope: false,
      topeRestante: null,
      limitadoPorTope: false,
      explicacion:
        mejorBase.tna > 0
          ? `Sin descuento directo hoy; conviene por rendimiento diario (${mejorBase.tna}% TNA).`
          : `Sin promociones activas hoy para este comercio.`,
    });
  }

  return {
    montoOriginal: safeAmount,
    diaNombre: DAYS_OF_WEEK.find((d) => d.id === diaSemana)?.nombre || 'Hoy',
    opciones: rankingPromos,
    ganador: rankingPromos[0] || null,
    alertasTopes,
  };
}
