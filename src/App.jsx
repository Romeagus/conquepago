import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, CreditCard, Loader2, MapPin, ShoppingCart, Wallet } from 'lucide-react';
import { CATALOG_PROMOS, DAYS_OF_WEEK, DEFAULT_WALLETS } from './data/defaultData.js';
import {
  fetchFastNearbyStores,
  fetchFastNeighborhoodName,
  getBrowserCoordinates,
} from './utils/geoService.js';
import { formatARS } from './utils/paymentAdvisor.js';
import { processBotTurn } from './utils/botEngine.js';
import RecommendationCard from './components/RecommendationCard.jsx';
import SupermarketScannerView from './components/SupermarketScannerView.jsx';
import WalletsModal from './components/WalletsModal.jsx';

const STORAGE_KEYS = {
  activeWalletIds: 'conquepago_active_wallets_v2',
  usedByPromoId: 'conquepago_used_caps_v2',
};

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function FormattedText({ text }) {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return (
    <span>
      {parts.map((p, idx) => {
        if (p.startsWith('**') && p.endsWith('**')) {
          return (
            <strong key={idx} className="font-semibold text-white">
              {p.slice(2, -2)}
            </strong>
          );
        }
        if (p.startsWith('*') && p.endsWith('*')) {
          return (
            <span key={idx} className="text-slate-400">
              {p.slice(1, -1)}
            </span>
          );
        }
        return <React.Fragment key={idx}>{p}</React.Fragment>;
      })}
    </span>
  );
}

export default function App() {
  const todayIndex = new Date().getDay();
  const todayName = DAYS_OF_WEEK.find((d) => d.id === todayIndex)?.nombre || 'Hoy';

  const [mode, setMode] = useState('chat'); // 'chat' | 'super'
  const [isWalletsOpen, setIsWalletsOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    setIsStandalone(
      window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true
    );
    const handler = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallPWA = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  const [activeWalletIds, setActiveWalletIds] = useState(() =>
    loadJSON(
      STORAGE_KEYS.activeWalletIds,
      DEFAULT_WALLETS.filter((w) => w.activa).map((w) => w.id)
    )
  );
  const [usedByPromoId, setUsedByPromoId] = useState(() => loadJSON(STORAGE_KEYS.usedByPromoId, {}));

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.activeWalletIds, JSON.stringify(activeWalletIds));
    } catch {}
  }, [activeWalletIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.usedByPromoId, JSON.stringify(usedByPromoId));
    } catch {}
  }, [usedByPromoId]);

  const wallets = useMemo(() => {
    const set = new Set(activeWalletIds);
    return DEFAULT_WALLETS.map((w) => ({ ...w, activa: set.has(w.id) }));
  }, [activeWalletIds]);

  const [messages, setMessages] = useState([]);
  const [inputValue, setInputValue] = useState('');
  const [botContext, setBotContext] = useState({});
  const [gpsLoading, setGpsLoading] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  const sendMessage = (rawText) => {
    const clean = rawText.trim();
    if (!clean) return;

    const userMsg = { id: `u-${Date.now()}`, sender: 'user', text: clean };
    const res = processBotTurn({
      userText: clean,
      context: botContext,
      diaSemana: todayIndex,
      wallets,
      promos: CATALOG_PROMOS,
      usedByPromoId,
    });

    const botMsg = {
      id: `b-${Date.now() + 1}`,
      sender: 'bot',
      text: res.replyText,
      cardType: res.cardType,
      recommendationData: res.recommendationData || null,
      capsData: res.capsData || null,
    };

    setBotContext(res.nextContext || {});
    setMessages((prev) => [...prev, userMsg, botMsg]);
    setInputValue('');
  };

  const handleAskNearbyGPS = async () => {
    if (gpsLoading) return;
    setGpsLoading(true);

    try {
      const coords = await getBrowserCoordinates();
      const [barrioRes, storesRes] = await Promise.allSettled([
        fetchFastNeighborhoodName(coords.lat, coords.lng),
        fetchFastNearbyStores(coords.lat, coords.lng),
      ]);

      const barrio = barrioRes.status === 'fulfilled' ? barrioRes.value : 'tu ubicación';
      const stores = storesRes.status === 'fulfilled' ? storesRes.value : [];

      if (stores.length === 0) {
        setMessages((prev) => [
          ...prev,
          {
            id: `b-gps-${Date.now()}`,
            sender: 'bot',
            text: `Estás en **${barrio}**. No veo cadenas grandes verificadas en esta cuadra, así que escribime directo el monto (ej: **15000**) o el comercio donde estés.`,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `b-gps-${Date.now()}`,
            sender: 'bot',
            text: `Cerca tuyo en **${barrio}** detecté estos locales verificados. Tocá dónde estás o escribí directo abajo:`,
            cardType: 'nearby-verified',
            nearbyStores: stores,
          },
        ]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `b-gps-err-${Date.now()}`,
          sender: 'bot',
          text: `No pude leer el GPS (${err.message}). Escribime directo comercio y monto abajo (ej: **coto 35k**).`,
        },
      ]);
    } finally {
      setGpsLoading(false);
    }
  };

  const handleRegisterPayment = ({ ahorro, promoId }) => {
    if (promoId && ahorro > 0) {
      setUsedByPromoId((prev) => ({
        ...prev,
        [promoId]: (Number(prev[promoId]) || 0) + ahorro,
      }));
    }
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-slate-950 text-slate-100">
      {/* HEADER MINIMALISTA RESPONSIVE (sin saltos de línea ni botones aplastados en 360px) */}
      <header className="sticky top-0 z-20 border-b border-slate-900 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950">
              <Wallet className="h-4 w-4 stroke-[2.5]" />
            </div>
            <div className="leading-tight">
              <span className="text-sm font-extrabold tracking-tight text-white sm:text-base">
                ConQuéPago
              </span>
              <span className="hidden pl-2 text-xs text-slate-500 sm:inline">{todayName}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div className="flex rounded-full border border-slate-800 bg-slate-900 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMode('chat')}
                className={`whitespace-nowrap rounded-full px-2.5 py-1.5 font-semibold transition sm:px-3 ${
                  mode === 'chat' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                Pagar
              </button>
              <button
                type="button"
                onClick={() => setMode('super')}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 font-semibold transition sm:px-3 ${
                  mode === 'super' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                <ShoppingCart className="h-3.5 w-3.5 shrink-0" />
                Súper
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsWalletsOpen(true)}
              title="Mis tarjetas y billeteras"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-700 hover:bg-slate-800 sm:px-3"
            >
              <CreditCard className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Tarjetas</span>
              <span className="tabular-nums">{activeWalletIds.length}</span>
            </button>
          </div>
        </div>
      </header>

      {/* CONTENIDO CENTRAL */}
      <main
        className={`mx-auto flex w-full max-w-xl flex-1 flex-col px-4 pt-5 ${
          mode === 'chat' ? 'pb-28' : 'pb-12'
        }`}
      >
        {mode === 'super' ? (
          <SupermarketScannerView
            diaSemana={todayIndex}
            wallets={wallets}
            promos={CATALOG_PROMOS}
            usedByPromoId={usedByPromoId}
            onRegisterPayment={handleRegisterPayment}
          />
        ) : messages.length === 0 ? (
          <div className="my-auto py-12 text-center">
            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              ¿Dónde estás y cuánto vas a pagar?
            </h1>
            <p className="mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-slate-400">
              Escribilo abajo como un mensaje y te digo con qué tarjeta o billetera ahorrás más hoy
              según tus topes.
            </p>

            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {['coto 35k', 'ypf 22000', '15000'].map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => sendMessage(example)}
                  className="rounded-full border border-slate-800 bg-slate-900/70 px-3.5 py-1.5 text-xs text-slate-300 transition hover:border-slate-700 hover:text-white"
                >
                  "{example}"
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {messages.map((msg) => {
              const isUser = msg.sender === 'user';
              return (
                <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div className={isUser ? 'max-w-[80%]' : 'w-full'}>
                    <div
                      className={
                        isUser
                          ? 'inline-block rounded-2xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950'
                          : 'text-sm leading-relaxed text-slate-200'
                      }
                    >
                      <FormattedText text={msg.text} />
                    </div>

                    {msg.cardType === 'recommendation' && msg.recommendationData ? (
                      <RecommendationCard
                        data={msg.recommendationData}
                        onRegisterPayment={handleRegisterPayment}
                      />
                    ) : null}

                    {msg.cardType === 'nearby-verified' && msg.nearbyStores ? (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {msg.nearbyStores.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => sendMessage(st.nombre)}
                            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-white"
                          >
                            {st.nombre} <span className="text-slate-500">({st.distancia}m)</span>
                          </button>
                        ))}
                      </div>
                    ) : null}

                    {msg.cardType === 'caps-summary' && msg.capsData ? (
                      <div className="mt-2.5 space-y-1.5 rounded-2xl border border-slate-800 bg-slate-900 p-3.5 text-xs">
                        {msg.capsData.map((c) => (
                          <div key={c.id} className="flex justify-between">
                            <span className="text-slate-300">
                              <strong>{c.billetera}</strong> · {c.titulo}
                            </span>
                            <span className="font-semibold text-emerald-400">
                              Quedan {formatARS(c.restante)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}
      </main>

      {/* BARRA INFERIOR (solo visible en modo Pago rápido) */}
      {mode === 'chat' ? (
        <div
          className="fixed bottom-0 left-0 right-0 z-20 border-t border-slate-900 bg-slate-950/95 px-4 pt-3 backdrop-blur"
          style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(inputValue);
            }}
            className="mx-auto flex max-w-xl items-center gap-2"
          >
            <button
              type="button"
              onClick={handleAskNearbyGPS}
              disabled={gpsLoading}
              title="Detectar comercios cercanos con GPS"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900 text-slate-300 transition hover:border-slate-700 hover:text-emerald-400 disabled:opacity-50"
            >
              {gpsLoading ? (
                <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              ) : (
                <MapPin className="h-4 w-4" />
              )}
            </button>

            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Ej: coto 35k, ypf 20000 o 15000..."
              className="h-11 flex-1 rounded-2xl border border-slate-800 bg-slate-900 px-4 text-base text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />

            <button
              type="submit"
              disabled={!inputValue.trim()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-30"
            >
              <ArrowUp className="h-5 w-5 stroke-[2.5]" />
            </button>
          </form>
        </div>
      ) : null}

      <WalletsModal
        isOpen={isWalletsOpen}
        onClose={() => setIsWalletsOpen(false)}
        wallets={wallets}
        promos={CATALOG_PROMOS}
        usedByPromoId={usedByPromoId}
        canInstallPWA={Boolean(installPrompt)}
        isStandalone={isStandalone}
        onInstallPWA={handleInstallPWA}
        onToggleWallet={(id) =>
          setActiveWalletIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
          )
        }
        onZeroAllUsage={() => setUsedByPromoId({})}
      />
    </div>
  );
}
