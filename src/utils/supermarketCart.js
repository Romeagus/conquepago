import { DAYS_OF_WEEK } from '../data/defaultData.js';
import { calculateBestPayment, formatARS } from './paymentAdvisor.js';

export const SUPERMARKET_CHAINS = [
  { id: 'carrefour', nombre: 'Carrefour', color: '#3b82f6' },
  { id: 'coto', nombre: 'Coto', color: '#dc2626' },
  { id: 'dia', nombre: 'Día', color: '#ef4444' },
  { id: 'jumbo', nombre: 'Jumbo', color: '#10b981' },
  { id: 'disco', nombre: 'Disco', color: '#f43f5e' },
  { id: 'vea', nombre: 'Vea', color: '#f97316' },
  { id: 'changomas', nombre: 'ChangoMÁS', color: '#eab308' },
];

/**
 * Calcula el subtotal exacto de un ítem del changuito aplicando promos de góndola
 * ("2da unidad al 50%/70%/80%", "2x1", "3x2", "4x3", "% llevando N+")
 * y detecta oportunidades si al usuario le falta 1 unidad para activar la promo.
 */
export function calculateCartItemTotals(item) {
  const qty = Math.max(1, Number(item.cantidad) || 1);
  const unitPrice = Math.max(0, Number(item.precioUnitario) || 0);
  const listPrice = Math.max(unitPrice, Number(item.precioLista) || unitPrice);
  const promo = item.promoGondola;

  const brutoLista = listPrice * qty;
  let subtotalCaja = unitPrice * qty;
  let ahorroGondola = (listPrice - unitPrice) * qty;
  let avisoOportunidad = null;

  if (promo) {
    if (promo.type === 'second_unit') {
      const pairs = Math.floor(qty / 2);
      const descuentoPorPar = unitPrice * (promo.pct / 100);
      const ahorroMulti = pairs * descuentoPorPar;
      subtotalCaja = unitPrice * qty - ahorroMulti;
      ahorroGondola += ahorroMulti;

      if (qty % 2 === 1) {
        const precioSegunda = Math.round(unitPrice * (1 - promo.pct / 100));
        avisoOportunidad = `Sumando 1 más, esa unidad te sale ${formatARS(precioSegunda)} (${promo.label})`;
      }
    } else if (promo.type === 'nxm') {
      const groups = Math.floor(qty / promo.take);
      const freeUnits = groups * (promo.take - promo.pay);
      const ahorroMulti = freeUnits * unitPrice;
      subtotalCaja = unitPrice * qty - ahorroMulti;
      ahorroGondola += ahorroMulti;

      const remainder = qty % promo.take;
      if (remainder === promo.take - 1) {
        avisoOportunidad = `¡Tenés ${promo.label}! Sumando 1 más te la llevás GRATIS`;
      }
    } else if (promo.type === 'bulk_pct') {
      if (qty >= promo.minQty) {
        const ahorroMulti = unitPrice * qty * (promo.pct / 100);
        subtotalCaja = unitPrice * qty - ahorroMulti;
        ahorroGondola += ahorroMulti;
      } else if (qty === promo.minQty - 1) {
        avisoOportunidad = `Sumando 1 más activás ${promo.label}`;
      }
    }
  }

  return {
    brutoLista: Math.round(brutoLista),
    subtotalCaja: Math.round(subtotalCaja),
    ahorroGondola: Math.round(ahorroGondola),
    avisoOportunidad,
  };
}

/**
 * Devuelve las promociones bancarias/billeteras vigentes HOY en la cadena elegida,
 * separando las billeteras que el usuario tiene activas de las del resto de bancos.
 */
export function getChainBankPromosToday({
  chainId,
  diaSemana = new Date().getDay(),
  wallets = [],
  promos = [],
  usedByPromoId = {},
}) {
  const walletMap = new Map(wallets.map((w) => [w.id, w]));
  const misPromosHoy = [];
  const otrosBancosHoy = [];

  for (const p of promos) {
    if (p.esUniversal) continue; // Mostramos aparte o como respaldo las promos específicas de súper
    if (!p.dias.includes(diaSemana)) continue;
    if (!p.rubros.includes('supermercado')) continue;

    const tieneFiltro = p.comerciosEspecificos && p.comerciosEspecificos.length > 0;
    if (tieneFiltro && !p.comerciosEspecificos.includes(chainId)) continue;

    const w = walletMap.get(p.walletId);
    if (!w) continue;

    const usado = Number(usedByPromoId[p.id] || 0);
    const topeRestante = p.tope ? Math.max(0, p.tope - usado) : null;
    const compraMaxima =
      p.tope && p.porcentaje > 0 ? Math.round(topeRestante / (p.porcentaje / 100)) : null;

    const info = {
      id: p.id,
      wallet: w,
      porcentaje: p.porcentaje,
      titulo: p.titulo,
      tope: p.tope,
      topeRestante,
      compraMaxima,
      periodo: p.periodo,
    };

    if (w.activa) {
      misPromosHoy.push(info);
    } else {
      otrosBancosHoy.push(info);
    }
  }

  misPromosHoy.sort((a, b) => b.porcentaje - a.porcentaje);
  otrosBancosHoy.sort((a, b) => b.porcentaje - a.porcentaje);

  return {
    diaNombre: DAYS_OF_WEEK.find((d) => d.id === diaSemana)?.nombre || 'Hoy',
    misPromosHoy,
    otrosBancosHoy,
  };
}

/**
 * Recomienda a qué supermercado conviene ir HOY cruzando tus billeteras activas y topes disponibles.
 * Detecta si una o dos cadenas destacan hoy (por ej. Carrefour el jueves con MP sin tope + Galicia 25%,
 * o Carrefour/Coto el fin de semana), o avisa honestamente si hoy rinden todas igual.
 */
export function getRecommendedSupermarketToday({
  diaSemana = new Date().getDay(),
  wallets = [],
  promos = [],
  usedByPromoId = {},
}) {
  const diaNombre = DAYS_OF_WEEK.find((d) => d.id === diaSemana)?.nombre || 'Hoy';

  const evaluated = SUPERMARKET_CHAINS.map((chain) => {
    const { misPromosHoy } = getChainBankPromosToday({
      chainId: chain.id,
      diaSemana,
      wallets,
      promos,
      usedByPromoId,
    });

    const usablePromos = misPromosHoy.filter((p) => p.tope === null || p.topeRestante > 0);
    const maxPct = usablePromos[0]?.porcentaje || 0;
    const hasNoCap = usablePromos.some((p) => p.tope === null);
    const totalCapPool = usablePromos.reduce(
      (acc, p) => acc + (p.tope === null ? 25000 : p.topeRestante),
      0
    );

    // Puntaje ponderado: prioriza mayor %, luego tener opción sin tope, luego mayor margen combinado
    const score = maxPct * 100000 + (hasNoCap ? 50000 : 0) + usablePromos.length * 5000 + totalCapPool;

    return {
      chain,
      usablePromos,
      maxPct,
      hasNoCap,
      score,
    };
  });

  evaluated.sort((a, b) => b.score - a.score);
  const topScore = evaluated[0]?.score || 0;

  if (topScore === 0) {
    return {
      diaNombre,
      allEqual: true,
      hasSpecialPromo: false,
      recommendedChains: [],
      headline: `Hoy ${diaNombre} no tenés promos bancarias especiales de súper`,
      detail: 'Te rinde igual en cualquier cadena usando tu mejor cashback universal (Lemon / Belo).',
    };
  }

  const winners = evaluated.filter((e) => e.score === topScore);
  const allEqual = winners.length === SUPERMARKET_CHAINS.length;
  const top = winners[0];
  const topNames = winners.map((w) => w.chain.nombre);

  const bestWalletNames = top.usablePromos
    .slice(0, 2)
    .map((p) => `${p.wallet.corto} ${p.porcentaje}%${p.tope === null ? ' sin tope' : ''}`)
    .join(' · ');

  const extraNoCap =
    top.hasNoCap && !top.usablePromos.slice(0, 2).some((p) => p.tope === null)
      ? ` + ${top.usablePromos.find((p) => p.tope === null)?.wallet.corto} sin tope`
      : '';

  if (allEqual) {
    return {
      diaNombre,
      allEqual: true,
      hasSpecialPromo: true,
      recommendedChains: winners.map((w) => w.chain),
      headline: `Hoy ${diaNombre} te rinde igual en todos los súpers`,
      detail: `Tenés hasta ${top.maxPct}% OFF (${bestWalletNames}${extraNoCap}).`,
    };
  }

  const listLabel =
    topNames.length === 1
      ? topNames[0]
      : topNames.slice(0, -1).join(', ') + ' o ' + topNames[topNames.length - 1];

  return {
    diaNombre,
    allEqual: false,
    hasSpecialPromo: true,
    recommendedChains: winners.map((w) => w.chain),
    headline: `Hoy ${diaNombre} te conviene ir a ${listLabel}`,
    detail: `Tenés ${bestWalletNames}${extraNoCap}.`,
  };
}

/**
 * Calcula el resumen integral del changuito:
 * Góndola -> Subtotal Caja -> Mejor Tarjeta/Billetera -> Margen restante del tope
 */
export function calculateFullCartSummary({
  items = [],
  chainId = 'carrefour',
  diaSemana = new Date().getDay(),
  wallets = [],
  promos = [],
  usedByPromoId = {},
  selectedWalletId = null,
}) {
  let totalSinPromos = 0;
  let totalCajaSuper = 0;
  let ahorroGondolaTotal = 0;

  const detailedItems = items.map((it) => {
    const calc = calculateCartItemTotals(it);
    totalSinPromos += calc.brutoLista;
    totalCajaSuper += calc.subtotalCaja;
    ahorroGondolaTotal += calc.ahorroGondola;
    return { ...it, ...calc };
  });

  const paymentAnalysis = calculateBestPayment({
    monto: totalCajaSuper,
    rubro: 'supermercado',
    comercioSlug: chainId,
    diaSemana,
    wallets,
    promos,
    usedByPromoId,
  });

  const recomendado = paymentAnalysis.ganador;
  const elegida =
    selectedWalletId === 'none'
      ? null
      : selectedWalletId
        ? paymentAnalysis.opciones.find((o) => o.wallet.id === selectedWalletId) || recomendado
        : recomendado;

  const segundaOpcion =
    paymentAnalysis.opciones.find((o) => o.wallet.id !== elegida?.wallet?.id) || null;
  const ahorroBanco = elegida ? Math.round(elegida.ahorroReal) : 0;
  const totalBolsillo = Math.max(0, totalCajaSuper - ahorroBanco);

  let alertaTope = null;
  if (elegida && elegida.tieneTope && elegida.compraMaximaCubierta && totalCajaSuper > 0) {
    const margenCompraRestante = elegida.compraMaximaCubierta - totalCajaSuper;
    if (margenCompraRestante < 0) {
      const excedente = Math.abs(margenCompraRestante);
      alertaTope = {
        tipo: 'excedido',
        texto:
          segundaOpcion && segundaOpcion.ahorroReal > 0
            ? `Te pasaste por ${formatARS(excedente)} del tope de ${elegida.wallet.corto}. Si pagás esos ${formatARS(excedente)} aparte con ${segundaOpcion.wallet.corto} (${segundaOpcion.porcentajeNominal}%), seguís ahorrando.`
            : `Alcanzaste el tope máximo de ${elegida.wallet.corto} (${formatARS(elegida.topeRestante)}). El excedente de ${formatARS(excedente)} ya no suma reintegro.`,
      };
    } else if (margenCompraRestante <= 8000) {
      alertaTope = {
        tipo: 'cerca',
        texto: `Estás cerca del límite: podés sumar hasta ${formatARS(margenCompraRestante)} más antes de llenar el tope de ${elegida.wallet.corto}.`,
      };
    } else {
      alertaTope = {
        tipo: 'ok',
        texto: `Podés sumar ${formatARS(margenCompraRestante)} más al changuito manteniendo el ${elegida.porcentajeNominal}% de ${elegida.wallet.corto}.`,
      };
    }
  }

  return {
    detailedItems,
    totalSinPromos,
    totalCajaSuper,
    ahorroGondolaTotal,
    ahorroBanco,
    ahorroTotalCombinado: ahorroGondolaTotal + ahorroBanco,
    totalBolsillo,
    ganador: elegida,
    recomendado,
    opciones: paymentAnalysis.opciones,
    segundaOpcion,
    alertaTope,
  };
}
