import { DAYS_OF_WEEK } from '../data/defaultData.js';
import {
  calculateBestPayment,
  detectMerchantAndCategory,
  formatARS,
} from './paymentAdvisor.js';

export function extractAmountFromText(text = '') {
  const clean = text.toLowerCase().replace(/\$/g, ' ');

  const multiplierMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(k|mil|lucas|luca)\b/i);
  if (multiplierMatch) {
    const base = parseFloat(multiplierMatch[1].replace(',', '.'));
    if (!Number.isNaN(base) && base > 0) {
      return Math.round(base * 1000);
    }
  }

  const thousandDotMatch = clean.match(/\b(\d{1,3}(?:\.\d{3})+)\b/);
  if (thousandDotMatch) {
    const val = parseInt(thousandDotMatch[1].replace(/\./g, ''), 10);
    if (!Number.isNaN(val) && val > 0) return val;
  }

  const rawMatch = clean.match(/\b(\d{3,8})\b/);
  if (rawMatch) {
    const val = parseInt(rawMatch[1], 10);
    if (!Number.isNaN(val) && val > 0) return val;
  }

  return null;
}

export function findPlaceInText(text = '') {
  // Quitamos números y palabras de monto para quedarnos con el comercio limpio
  const withoutAmount = text
    .replace(/\$?\s*\d+(?:[.,]\d+)?\s*(k|mil|lucas|luca)?\b/gi, ' ')
    .replace(/\b(estoy|en|por|gastar|pagar|pago|compro|comprar|cargo|cargar|de|pesos|con|que|me|conviene|aca|hoy)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!withoutAmount) return null;

  const detected = detectMerchantAndCategory(withoutAmount, null);
  if (detected.rubro === 'cualquiera' && !detected.comercioSlug) {
    // El usuario nombró un comercio puntual que no es cadena bancaria (ej: una ferretería o tienda local)
    return {
      nombre: withoutAmount,
      slug: null,
      rubro: 'cualquiera',
    };
  }

  return {
    nombre: detected.comercioSlug ? detected.comercioNombre : withoutAmount || detected.comercioNombre,
    slug: detected.comercioSlug,
    rubro: detected.rubro,
  };
}

export function processBotTurn({
  userText,
  context = {},
  diaSemana = new Date().getDay(),
  wallets = [],
  promos = [],
  usedByPromoId = {},
}) {
  const norm = userText
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  if (norm.includes('tope') || norm.includes('disponible') || norm.includes('limite')) {
    const activeIds = new Set(wallets.filter((w) => w.activa).map((w) => w.id));
    const resumenTopes = promos
      .filter((p) => activeIds.has(p.walletId) && p.tope > 0 && (usedByPromoId[p.id] || 0) > 0)
      .map((p) => {
        const w = wallets.find((x) => x.id === p.walletId);
        const usado = Number(usedByPromoId[p.id] || 0);
        return {
          id: p.id,
          billetera: w?.corto || p.walletId,
          titulo: p.titulo,
          usado,
          restante: Math.max(0, p.tope - usado),
          tope: p.tope,
        };
      });

    return {
      replyText:
        resumenTopes.length === 0
          ? 'Tenés el **100% de tus topes disponibles** este mes ($0 usados).'
          : 'Estos son los topes donde ya registraste consumos este mes:',
      cardType: resumenTopes.length ? 'caps-summary' : null,
      capsData: resumenTopes,
      nextContext: context,
    };
  }

  const amountInMsg = extractAmountFromText(userText);
  const placeInMsg = findPlaceInText(userText);

  const finalAmount = amountInMsg || context.pendingAmount || null;
  const finalPlace =
    placeInMsg ||
    context.pendingPlace ||
    (finalAmount ? { nombre: 'Cualquier comercio', slug: null, rubro: 'cualquiera' } : null);

  if (finalPlace && !finalAmount) {
    return {
      replyText: `¿Cuánto vas a pagar en **${finalPlace.nombre}**? *(Ej: escribí 25000 o 25k)*`,
      cardType: null,
      nextContext: { pendingPlace: finalPlace, pendingAmount: null },
    };
  }

  if (finalPlace && finalAmount) {
    const analysis = calculateBestPayment({
      monto: finalAmount,
      rubro: finalPlace.rubro,
      comercioSlug: finalPlace.slug,
      diaSemana,
      wallets,
      promos,
      usedByPromoId,
    });

    const winner = analysis.ganador;
    const replyText =
      winner && winner.ahorroReal > 0
        ? `Para **${formatARS(finalAmount)}** en **${finalPlace.nombre}** (${DAYS_OF_WEEK.find((d) => d.id === diaSemana)?.nombre}):`
        : `Para **${formatARS(finalAmount)}** en **${finalPlace.nombre}**:`;

    return {
      replyText,
      cardType: 'recommendation',
      recommendationData: {
        comercioNombre: finalPlace.nombre,
        rubro: finalPlace.rubro,
        ...analysis,
      },
      nextContext: { pendingPlace: null, pendingAmount: null },
    };
  }

  return {
    replyText: 'Escribí dónde estás y el monto. Por ejemplo: **coto 35k**, **ypf 20000** o solo **15000**.',
    cardType: null,
    nextContext: context,
  };
}
