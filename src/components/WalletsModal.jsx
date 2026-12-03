import React, { useState } from 'react';
import { Check, Download, Flag, RotateCcw, Smartphone, X } from 'lucide-react';
import { CATALOG_VERSION } from '../data/defaultData.js';
import { formatARS } from '../utils/paymentAdvisor.js';

const WALLET_GROUPS = [
  'Cashback Cripto / Universal',
  'Billeteras Virtuales',
  'Bancos con MODO',
];

export default function WalletsModal({
  isOpen,
  onClose,
  wallets,
  promos,
  usedByPromoId,
  canInstallPWA = false,
  isStandalone = false,
  onInstallPWA,
  onToggleWallet,
  onZeroAllUsage,
}) {
  const [showReportBox, setShowReportBox] = useState(false);
  const [reportText, setReportText] = useState('');
  const [reportSent, setReportSent] = useState(false);

  if (!isOpen) return null;

  const activeSet = new Set(wallets.filter((w) => w.activa).map((w) => w.id));
  const usedPromos = promos.filter(
    (p) => activeSet.has(p.walletId) && p.tope > 0 && (Number(usedByPromoId[p.id]) || 0) > 0
  );

  const externalReportUrl = import.meta.env.VITE_REPORT_URL || '';

  const handleReportSubmit = (e) => {
    e.preventDefault();
    if (!reportText.trim()) return;
    if (externalReportUrl) {
      window.open(externalReportUrl, '_blank', 'noopener,noreferrer');
    }
    setReportSent(true);
    setReportText('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-slate-800 bg-slate-900 shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-white">Mis tarjetas y billeteras</h2>
            <p className="text-xs text-slate-400">Marcá solo las que tenés para que el bot las use</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-full p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {WALLET_GROUPS.map((group) => (
            <div key={group}>
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {group}
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {wallets
                  .filter((w) => w.grupo === group)
                  .map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => onToggleWallet(w.id)}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                        w.activa
                          ? 'border-emerald-500/50 bg-slate-950 font-semibold text-white'
                          : 'border-slate-800 bg-slate-950/40 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      <span className="truncate pr-2">{w.corto}</span>
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                          w.activa ? 'bg-emerald-500 text-slate-950' : 'border border-slate-700'
                        }`}
                      >
                        {w.activa ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          ))}

          {/* Topes consumidos */}
          <div className="border-t border-slate-800 pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-300">Topes consumidos este mes</span>
              {usedPromos.length > 0 ? (
                <button
                  type="button"
                  onClick={onZeroAllUsage}
                  className="inline-flex items-center gap-1 py-1 text-xs text-slate-400 hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" /> Reiniciar a $0
                </button>
              ) : null}
            </div>

            {usedPromos.length === 0 ? (
              <p className="mt-1.5 text-xs text-slate-500">
                Todavía no descontaste ningún pago este mes (todos tus topes están al 100%).
              </p>
            ) : (
              <div className="mt-2.5 space-y-2 tabular-nums">
                {usedPromos.map((p) => {
                  const w = wallets.find((x) => x.id === p.walletId);
                  const usado = Number(usedByPromoId[p.id]) || 0;
                  const restante = Math.max(0, p.tope - usado);
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <strong className="text-white">{w?.corto}</strong> ·{' '}
                        <span className="text-slate-400">{p.titulo}</span>
                      </div>
                      <span className="shrink-0 font-semibold text-emerald-400">
                        Quedan {formatARS(restante)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Aviso discreto para reportar promos desactualizadas o sugerir un banco */}
          <div className="border-t border-slate-800 pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">Catálogo {CATALOG_VERSION}</span>
              {externalReportUrl ? (
                <a
                  href={externalReportUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-emerald-300"
                >
                  <Flag className="h-3.5 w-3.5" /> ¿Cambió una promo? Avisame
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setShowReportBox((v) => !v);
                    setReportSent(false);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-emerald-300"
                >
                  <Flag className="h-3.5 w-3.5" /> ¿Cambió una promo o falta un banco?
                </button>
              )}
            </div>

            {showReportBox ? (
              reportSent ? (
                <p className="mt-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                  ¡Gracias por avisar! Tip para producción: podés poner tu Google Form en{' '}
                  <code>VITE_REPORT_URL</code> para recibir los reportes directo en tu mail.
                </p>
              ) : (
                <form onSubmit={handleReportSubmit} className="mt-2.5 flex gap-2">
                  <input
                    type="text"
                    value={reportText}
                    onChange={(e) => setReportText(e.target.value)}
                    placeholder="Ej: Galicia pasó a los viernes..."
                    className="h-10 flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3 text-base text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none sm:text-xs"
                  />
                  <button
                    type="submit"
                    className="shrink-0 rounded-xl bg-slate-800 px-3 text-xs font-semibold text-emerald-300 hover:bg-slate-700"
                  >
                    Enviar
                  </button>
                </form>
              )
            ) : null}
          </div>

          {/* Modo App instalable */}
          {!isStandalone ? (
            <div className="border-t border-slate-800 pt-4">
              {canInstallPWA ? (
                <button
                  type="button"
                  onClick={onInstallPWA}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 py-2.5 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/20"
                >
                  <Download className="h-4 w-4" />
                  Instalar ConQuéPago como App
                </button>
              ) : (
                <p className="flex items-center gap-2 text-xs text-slate-400">
                  <Smartphone className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>
                    En el celular: abrí el menú del navegador y tocá{' '}
                    <strong className="text-slate-200">Agregar a pantalla de inicio</strong> para
                    usarla a pantalla completa.
                  </span>
                </p>
              )}
            </div>
          ) : null}
        </div>

        <div
          className="border-t border-slate-800 p-4"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
