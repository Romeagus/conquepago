import React, { useState } from 'react';
import { Check, CheckCircle2, ChevronDown } from 'lucide-react';
import { formatARS } from '../utils/paymentAdvisor.js';

export default function RecommendationCard({ data, onRegisterPayment }) {
  const [registeredWalletName, setRegisteredWalletName] = useState(null);
  const [showOthers, setShowOthers] = useState(false);

  if (!data || !data.ganador) return null;

  const { comercioNombre, montoOriginal, opciones, ganador } = data;
  const alternativas = opciones.slice(1, 5);
  const brandColor = ganador.wallet.color || '#10b981';

  const handleConfirm = (option) => {
    if (registeredWalletName) return;
    onRegisterPayment({
      comercio: comercioNombre,
      monto: montoOriginal,
      ahorro: option.ahorroReal,
      walletId: option.wallet.id,
      walletNombre: option.wallet.corto,
      promoId: option.promoId,
    });
    setRegisteredWalletName(option.wallet.corto);
  };

  return (
    <div
      className="relative mt-2.5 overflow-hidden rounded-2xl border p-4 shadow-xl transition-all"
      style={{
        borderColor: `${brandColor}55`,
        background: `radial-gradient(120% 120% at 0% 0%, ${brandColor}1f 0%, rgba(15, 23, 42, 0.96) 65%)`,
        boxShadow: `0 12px 32px -12px ${brandColor}30`,
      }}
    >
      <div
        className="absolute inset-x-0 top-0 h-[3px]"
        style={{ backgroundColor: brandColor }}
      />

      <div className="flex items-start justify-between gap-3 pt-0.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: brandColor, boxShadow: `0 0 8px ${brandColor}` }}
            />
            <span
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: brandColor }}
            >
              Mejor opción hoy
            </span>
          </div>
          <h3 className="mt-1 text-base font-extrabold text-white sm:text-lg">
            {ganador.wallet.nombre}
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">{ganador.wallet.metodo}</p>
        </div>

        {ganador.ahorroReal > 0 ? (
          <div className="shrink-0 text-right tabular-nums">
            <div className="text-xl font-black text-emerald-400">
              +{formatARS(ganador.ahorroReal)}
            </div>
            <div className="text-[11px] text-slate-400">
              Pagás {formatARS(ganador.montoFinal)}
            </div>
          </div>
        ) : null}
      </div>

      <p className="mt-2.5 text-xs leading-relaxed text-slate-300">{ganador.explicacion}</p>

      {/* Barra fina de cobertura de tope */}
      {ganador.ahorroReal > 0 ? (
        <div className="mt-3 space-y-1.5">
          {ganador.tieneTope ? (
            <>
              <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-slate-400">
                <span>
                  {ganador.limitadoPorTope
                    ? 'Alcanzás el 100% de tu tope'
                    : `Consume ${ganador.pctTopeConsumido}% de tu tope`}
                </span>
                {ganador.compraMaximaCubierta ? (
                  <span className="shrink-0 font-medium text-slate-300">
                    Hasta {formatARS(ganador.compraMaximaCubierta)}
                  </span>
                ) : null}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${ganador.pctTopeConsumido}%`,
                    backgroundColor: ganador.limitadoPorTope ? '#f59e0b' : brandColor,
                  }}
                />
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Sin tope de reintegro</span>
                <span className="font-medium text-emerald-300">Cubre el 100%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
                <div
                  className="h-full w-full rounded-full"
                  style={{ backgroundColor: brandColor }}
                />
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* Acciones limpias sin desbordar en pantallas chicas */}
      {ganador.ahorroReal > 0 ? (
        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
          {registeredWalletName ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> Descontado en {registeredWalletName}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => handleConfirm(ganador)}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.98]"
            >
              <Check className="h-3.5 w-3.5 stroke-[2.5]" />
              Descontar tope
            </button>
          )}

          {alternativas.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowOthers((v) => !v)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap py-1 text-xs text-slate-400 hover:text-slate-200"
            >
              {showOthers ? 'Ocultar' : `Usar otra (${alternativas.length})`}
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${showOthers ? 'rotate-180' : ''}`}
              />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Permite registrar el pago con cualquiera de las alternativas si no usaste la #1 */}
      {showOthers && alternativas.length > 0 ? (
        <div className="mt-2.5 space-y-2 border-t border-slate-800/60 pt-2.5">
          {alternativas.map((alt, i) => (
            <div
              key={alt.promoId || alt.wallet.id}
              className="flex items-center justify-between gap-2 text-xs text-slate-300"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: alt.wallet.color || '#64748b' }}
                />
                <span className="truncate">
                  #{i + 2} <strong>{alt.wallet.corto}</strong> ({alt.porcentajeNominal}%)
                </span>
              </span>

              <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                <span className="font-semibold text-slate-200">+{formatARS(alt.ahorroReal)}</span>
                {!registeredWalletName && alt.ahorroReal > 0 ? (
                  <button
                    type="button"
                    onClick={() => handleConfirm(alt)}
                    className="whitespace-nowrap rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 transition hover:border-emerald-500/50 hover:text-white"
                  >
                    Usé esta
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
