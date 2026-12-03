import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  ChevronDown,
  Loader2,
  Minus,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import { formatARS } from '../utils/paymentAdvisor.js';
import {
  calculateFullCartSummary,
  getChainBankPromosToday,
  getRecommendedSupermarketToday,
  SUPERMARKET_CHAINS,
} from '../utils/supermarketCart.js';
import BarcodeCameraModal from './BarcodeCameraModal.jsx';

const SAMPLE_BARCODES = [
  { label: 'Coca-Cola 2.25L', code: '7790895000997' },
  { label: 'Yerba Playadito', code: 'yerba playadito 1kg' },
  { label: 'Leche Serenísima', code: 'leche la serenisima 1l' },
];

export default function SupermarketScannerView({
  diaSemana,
  wallets,
  promos,
  usedByPromoId,
  onRegisterPayment,
}) {
  const todayRecommendation = useMemo(
    () =>
      getRecommendedSupermarketToday({
        diaSemana,
        wallets,
        promos,
        usedByPromoId,
      }),
    [diaSemana, wallets, promos, usedByPromoId]
  );

  const [chainId, setChainId] = useState(
    () => todayRecommendation.recommendedChains[0]?.id || 'carrefour'
  );
  const [cartItems, setCartItems] = useState([]);
  const [selectedWalletId, setSelectedWalletId] = useState(null); // null = automática (#1)
  const [showWalletPicker, setShowWalletPicker] = useState(false);
  const [queryInput, setQueryInput] = useState('');
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [lookupError, setLookupError] = useState(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [showOtherBanks, setShowOtherBanks] = useState(false);
  const [editingPriceId, setEditingPriceId] = useState(null);
  const [checkoutDoneMsg, setCheckoutDoneMsg] = useState(null);

  const selectedChain = SUPERMARKET_CHAINS.find((c) => c.id === chainId) || SUPERMARKET_CHAINS[0];

  const promosToday = useMemo(
    () =>
      getChainBankPromosToday({
        chainId,
        diaSemana,
        wallets,
        promos,
        usedByPromoId,
      }),
    [chainId, diaSemana, wallets, promos, usedByPromoId]
  );

  const summary = useMemo(
    () =>
      calculateFullCartSummary({
        items: cartItems,
        chainId,
        diaSemana,
        wallets,
        promos,
        usedByPromoId,
        selectedWalletId,
      }),
    [cartItems, chainId, diaSemana, wallets, promos, usedByPromoId, selectedWalletId]
  );

  const handleSelectChain = async (newChainId) => {
    setChainId(newChainId);
    setSelectedWalletId(null);
    setShowWalletPicker(false);
    setLookupError(null);
    if (cartItems.length === 0) return;

    setLoadingLookup(true);
    try {
      const updated = await Promise.all(
        cartItems.map(async (item) => {
          if (!/^\d{8,14}$/.test(item.ean)) return item;
          const res = await fetch(
            `/api/barcode?q=${encodeURIComponent(item.ean)}&store=${encodeURIComponent(newChainId)}`
          );
          if (!res.ok) return item;
          const data = await res.json();
          if (!data.found) return item;
          return {
            ...item,
            precioUnitario: data.precioUnitario,
            precioLista: data.precioLista,
            promoGondola: data.promoGondola,
          };
        })
      );
      setCartItems(updated);
    } catch {
      // Mantener precios previos si falla red
    } finally {
      setLoadingLookup(false);
    }
  };

  const handleLookupAndAdd = async (rawQuery) => {
    const q = String(rawQuery || '').trim();
    if (!q || loadingLookup) return;

    setLoadingLookup(true);
    setLookupError(null);
    setCheckoutDoneMsg(null);

    try {
      const res = await fetch(
        `/api/barcode?q=${encodeURIComponent(q)}&store=${encodeURIComponent(chainId)}`
      );
      const data = await res.json();

      if (res.status === 429) {
        setLookupError(data.error || 'Hiciste muchas consultas seguidas. Esperá unos segundos.');
        return;
      }

      if (!res.ok || !data.found) {
        setLookupError(
          `No encontramos "${q}" en ${selectedChain.nombre}. Probá con otro nombre o código.`
        );
        return;
      }

      setCartItems((prev) => {
        const existingIndex = prev.findIndex((it) => it.ean === data.ean);
        if (existingIndex >= 0) {
          return prev.map((it, idx) =>
            idx === existingIndex ? { ...it, cantidad: it.cantidad + 1 } : it
          );
        }
        return [
          {
            id: `${data.ean}-${Date.now()}`,
            ean: data.ean,
            nombre: data.nombre,
            imagen: data.imagen,
            precioUnitario: data.precioUnitario,
            precioLista: data.precioLista,
            promoGondola: data.promoGondola,
            cantidad: 1,
          },
          ...prev,
        ];
      });
      setQueryInput('');
    } catch {
      setLookupError('No se pudo consultar el precio ahora. Revisá tu conexión.');
    } finally {
      setLoadingLookup(false);
    }
  };

  const updateQty = (id, delta) => {
    setCartItems((prev) =>
      prev
        .map((it) => (it.id === id ? { ...it, cantidad: it.cantidad + delta } : it))
        .filter((it) => it.cantidad > 0)
    );
  };

  const updateUnitPrice = (id, newPrice) => {
    const val = Math.max(0, Number(newPrice) || 0);
    setCartItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, precioUnitario: val, precioLista: val } : it))
    );
  };

  const handleFinishCart = () => {
    if (summary.totalCajaSuper <= 0) return;

    if (summary.ganador && summary.ahorroBanco > 0) {
      onRegisterPayment({
        comercio: selectedChain.nombre,
        monto: summary.totalCajaSuper,
        ahorro: summary.ahorroBanco,
        walletId: summary.ganador.wallet.id,
        walletNombre: summary.ganador.wallet.corto,
        promoId: summary.ganador.promoId,
      });
      setCheckoutDoneMsg(
        `Descontamos ${formatARS(summary.ahorroBanco)} del tope de ${summary.ganador.wallet.corto}.`
      );
    } else {
      setCheckoutDoneMsg('Changuito cerrado sin descontar topes.');
    }

    setCartItems([]);
    setSelectedWalletId(null);
    setShowWalletPicker(false);
  };

  const brandColor = summary.ganador?.wallet?.color || '#10b981';
  const recommendedChainIds = new Set(todayRecommendation.recommendedChains.map((c) => c.id));
  const isViewingRecommended =
    todayRecommendation.allEqual || recommendedChainIds.has(chainId);

  return (
    <div className="space-y-4">
      {/* 0. Recomendación automática de a qué supermercado conviene ir HOY (solo con changuito vacío) */}
      {cartItems.length === 0 ? (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>{todayRecommendation.headline}</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                {todayRecommendation.detail}
              </p>
            </div>
            {!isViewingRecommended && todayRecommendation.recommendedChains[0] ? (
              <button
                type="button"
                onClick={() => handleSelectChain(todayRecommendation.recommendedChains[0].id)}
                className="shrink-0 whitespace-nowrap rounded-xl bg-emerald-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                Ir a {todayRecommendation.recommendedChains[0].nombre}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* 1. Selector horizontal limpio de Cadena (sin scrollbar visible en mobile) */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {SUPERMARKET_CHAINS.map((chain) => {
          const active = chain.id === chainId;
          const isBestToday = !todayRecommendation.allEqual && recommendedChainIds.has(chain.id);
          return (
            <button
              key={chain.id}
              type="button"
              onClick={() => handleSelectChain(chain.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                  : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white'
              }`}
            >
              {chain.nombre}
              {isBestToday && !active ? (
                <span
                  title="Recomendado hoy"
                  className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* 2. Tarjeta Superior: Promos de Hoy o Resumen Vivo del Changuito */}
      {cartItems.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
            Promos hoy ({promosToday.diaNombre}) en {selectedChain.nombre}
          </span>

          {promosToday.misPromosHoy.length > 0 ? (
            <div className="mt-2.5 space-y-2">
              {promosToday.misPromosHoy.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/70 px-3 py-2.5 text-xs tabular-nums"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: p.wallet.color }}
                    />
                    <strong className="truncate text-white">{p.wallet.corto}</strong>
                    <span className="shrink-0 font-bold text-emerald-400">{p.porcentaje}%</span>
                  </div>
                  <span className="shrink-0 text-slate-400">
                    {p.tope === null ? 'Sin tope' : `Hasta ${formatARS(p.compraMaxima)}`}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Hoy no tenés descuento bancario especial en tus tarjetas activas para{' '}
              {selectedChain.nombre} (se aplicará tu mejor cashback universal como Lemon / Belo).
            </p>
          )}

          {promosToday.otrosBancosHoy.length > 0 ? (
            <div className="mt-2.5 border-t border-slate-800/70 pt-2">
              <button
                type="button"
                onClick={() => setShowOtherBanks((v) => !v)}
                className="inline-flex items-center gap-1 py-1 text-xs text-slate-400 hover:text-slate-200"
              >
                {showOtherBanks
                  ? 'Ocultar otros bancos'
                  : `Otros bancos hoy (${promosToday.otrosBancosHoy.length})`}
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${showOtherBanks ? 'rotate-180' : ''}`}
                />
              </button>
              {showOtherBanks ? (
                <div className="mt-1.5 space-y-1.5 text-xs tabular-nums text-slate-400">
                  {promosToday.otrosBancosHoy.map((p) => (
                    <div key={p.id} className="flex justify-between gap-2">
                      <span>{p.wallet.corto}</span>
                      <span>
                        {p.porcentaje}% {p.tope ? `(tope ${formatARS(p.tope)})` : '(sin tope)'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div
          className="relative overflow-hidden rounded-2xl border p-4 shadow-xl"
          style={{
            borderColor: `${brandColor}55`,
            background: `radial-gradient(120% 120% at 0% 0%, ${brandColor}1f 0%, rgba(15, 23, 42, 0.96) 68%)`,
          }}
        >
          <div
            className="absolute inset-x-0 top-0 h-[3px]"
            style={{ backgroundColor: brandColor }}
          />

          <div className="flex items-start justify-between gap-3 tabular-nums">
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Caja {selectedChain.nombre}: {formatARS(summary.totalCajaSuper)}
              </span>
              <h3 className="mt-0.5 text-2xl font-black text-white">
                Final: {formatARS(summary.totalBolsillo)}
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                {summary.ganador ? (
                  <span>
                    Con <strong style={{ color: brandColor }}>{summary.ganador.wallet.corto}</strong>{' '}
                    ({summary.ganador.porcentajeNominal}%)
                  </span>
                ) : (
                  <span>Efectivo / otra sin promo</span>
                )}
                <button
                  type="button"
                  onClick={() => setShowWalletPicker((v) => !v)}
                  className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border border-slate-700 bg-slate-900/90 px-2 py-0.5 text-[11px] font-medium text-slate-300 hover:border-slate-500 hover:text-white"
                >
                  Cambiar
                  <ChevronDown
                    className={`h-3 w-3 transition-transform ${showWalletPicker ? 'rotate-180' : ''}`}
                  />
                </button>
              </div>
            </div>

            {summary.ahorroTotalCombinado > 0 ? (
              <div className="shrink-0 rounded-xl bg-emerald-500/15 px-3 py-1.5 text-right">
                <div className="text-[10px] font-bold uppercase text-emerald-300">Ahorro</div>
                <div className="text-base font-black text-emerald-400">
                  -{formatARS(summary.ahorroTotalCombinado)}
                </div>
              </div>
            ) : null}
          </div>

          {/* Selector desplegable para pagar con otra billetera distinta a la #1 */}
          {showWalletPicker ? (
            <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-800/80 pt-3">
              {summary.opciones.map((opt) => {
                const isPicked = summary.ganador?.wallet?.id === opt.wallet.id;
                return (
                  <button
                    key={opt.wallet.id}
                    type="button"
                    onClick={() => {
                      setSelectedWalletId(opt.wallet.id);
                      setShowWalletPicker(false);
                    }}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                      isPicked
                        ? 'border-emerald-500 bg-emerald-500/20 text-white'
                        : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: opt.wallet.color }}
                    />
                    {opt.wallet.corto} ({opt.porcentajeNominal}%)
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setSelectedWalletId('none');
                  setShowWalletPicker(false);
                }}
                className={`whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                  selectedWalletId === 'none'
                    ? 'border-slate-500 bg-slate-800 text-white'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
                }`}
              >
                Otra / Sin promo
              </button>
            </div>
          ) : null}

          {summary.ahorroGondolaTotal > 0 || summary.ahorroBanco > 0 ? (
            <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums text-slate-400">
              {summary.ahorroGondolaTotal > 0 ? (
                <span>Góndola: -{formatARS(summary.ahorroGondolaTotal)}</span>
              ) : null}
              {summary.ahorroBanco > 0 ? (
                <span>
                  {summary.ganador?.wallet?.corto}: -{formatARS(summary.ahorroBanco)}
                </span>
              ) : null}
            </div>
          ) : null}

          {summary.ganador?.tieneTope ? (
            <div className="mt-3 space-y-1.5">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${summary.ganador.pctTopeConsumido}%`,
                    backgroundColor:
                      summary.alertaTope?.tipo === 'excedido' ? '#f59e0b' : brandColor,
                  }}
                />
              </div>
              {summary.alertaTope ? (
                <p
                  className={`text-[11px] leading-snug ${
                    summary.alertaTope.tipo === 'excedido'
                      ? 'font-medium text-amber-300'
                      : 'text-slate-400'
                  }`}
                >
                  {summary.alertaTope.texto}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
            <button
              type="button"
              onClick={() => {
                setCartItems([]);
                setSelectedWalletId(null);
              }}
              className="whitespace-nowrap py-1.5 text-xs font-medium text-slate-400 hover:text-rose-300"
            >
              Vaciar
            </button>

            <button
              type="button"
              onClick={handleFinishCart}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.98]"
            >
              <Check className="h-3.5 w-3.5 stroke-[2.5]" />
              {summary.ganador && summary.ahorroBanco > 0 ? 'Descontar tope' : 'Finalizar compra'}
            </button>
          </div>
        </div>
      )}

      {checkoutDoneMsg ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          ✓ {checkoutDoneMsg}
        </div>
      ) : null}

      {/* 3. Barra de Escáner + Búsqueda (16px text-base para evitar auto-zoom en iPhone) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleLookupAndAdd(queryInput);
        }}
        className="flex items-center gap-2"
      >
        <button
          type="button"
          onClick={() => setIsCameraOpen(true)}
          className="inline-flex h-12 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.98]"
        >
          <Camera className="h-4 w-4" />
          Escanear
        </button>

        <div className="relative flex-1">
          <input
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Código o producto..."
            className="h-12 w-full rounded-2xl border border-slate-800 bg-slate-900 pl-3.5 pr-10 text-base text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loadingLookup || !queryInput.trim()}
            aria-label="Buscar producto"
            className="absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:text-white disabled:opacity-40"
          >
            {loadingLookup ? (
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
            ) : (
              <Search className="h-4 w-4" />
            )}
          </button>
        </div>
      </form>

      {lookupError ? (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{lookupError}</span>
        </div>
      ) : null}

      {cartItems.length === 0 ? (
        <div className="pt-1 text-center">
          <p className="text-xs text-slate-500">
            Escaneá con la cámara en el pasillo o probá un producto real ahora:
          </p>
          <div className="mt-2.5 flex flex-wrap justify-center gap-2">
            {SAMPLE_BARCODES.map((s) => (
              <button
                key={s.code}
                type="button"
                disabled={loadingLookup}
                onClick={() => handleLookupAndAdd(s.code)}
                className="rounded-full border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-xs text-slate-300 hover:border-slate-700 hover:text-white disabled:opacity-50"
              >
                + {s.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* 4. Lista del Changuito con botones táctiles cómodos para el pulgar */}
      {summary.detailedItems.length > 0 ? (
        <div className="space-y-2.5">
          {summary.detailedItems.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-3.5"
            >
              <div className="flex items-start gap-3">
                {item.imagen ? (
                  <img
                    src={item.imagen}
                    alt={item.nombre}
                    className="h-12 w-12 shrink-0 rounded-xl bg-white object-contain p-1"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-xs text-slate-400">
                    EAN
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="line-clamp-2 text-xs font-semibold leading-snug text-white sm:text-sm">
                      {item.nombre}
                    </h4>
                    <button
                      type="button"
                      onClick={() => updateQty(item.id, -item.cantidad)}
                      aria-label="Quitar producto"
                      className="-mr-1.5 -mt-1 rounded-lg p-1.5 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {item.promoGondola ? (
                    <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                      <Tag className="h-3 w-3" /> {item.promoGondola.label}
                    </span>
                  ) : null}

                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    {editingPriceId === item.id ? (
                      <input
                        type="number"
                        autoFocus
                        defaultValue={item.precioUnitario}
                        onBlur={(e) => {
                          updateUnitPrice(item.id, e.target.value);
                          setEditingPriceId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            updateUnitPrice(item.id, e.currentTarget.value);
                            setEditingPriceId(null);
                          }
                        }}
                        className="w-24 rounded-lg border border-emerald-500 bg-slate-950 px-2 py-1 text-base text-white focus:outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingPriceId(item.id)}
                        title="Tocá para corregir si difiere en tu góndola"
                        className="py-1 text-xs tabular-nums text-slate-400 hover:text-slate-200"
                      >
                        {formatARS(item.precioUnitario)} c/u
                      </button>
                    )}

                    <div className="flex items-center gap-2.5 tabular-nums">
                      <div className="flex items-center rounded-xl border border-slate-800 bg-slate-950">
                        <button
                          type="button"
                          onClick={() => updateQty(item.id, -1)}
                          aria-label="Restar unidad"
                          className="flex h-8 w-8 items-center justify-center text-slate-400 hover:text-white active:bg-slate-800"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-[22px] text-center text-xs font-bold text-white">
                          {item.cantidad}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(item.id, 1)}
                          aria-label="Sumar unidad"
                          className="flex h-8 w-8 items-center justify-center text-slate-400 hover:text-white active:bg-slate-800"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="min-w-[68px] text-right">
                        {item.ahorroGondola > 0 ? (
                          <div className="text-[10px] text-slate-500 line-through">
                            {formatARS(item.brutoLista)}
                          </div>
                        ) : null}
                        <div className="text-sm font-extrabold text-white">
                          {formatARS(item.subtotalCaja)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {item.avisoOportunidad ? (
                <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    {item.avisoOportunidad}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateQty(item.id, 1)}
                    className="shrink-0 whitespace-nowrap rounded-lg bg-amber-500/20 px-2.5 py-1 font-bold text-amber-200 hover:bg-amber-500/30"
                  >
                    +1
                  </button>
                </div>
              ) : null}
            </div>
          ))}
          <p className="pt-1 text-center text-[11px] text-slate-500">
            Precios de referencia online · tocá el monto de cualquier producto si difiere en tu góndola.
          </p>
        </div>
      ) : null}

      <BarcodeCameraModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onDetected={(code) => {
          setIsCameraOpen(false);
          handleLookupAndAdd(code);
        }}
      />
    </div>
  );
}
