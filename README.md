# 💳 ConQuéPago — Escáner de Súper + Copiloto de Pagos (PWA)

**ConQuéPago** te dice cuánto vas a pagar realmente antes de llegar a la caja, combinando:
- **🛒 Modo Súper:** Escaneá códigos de barras con la cámara en **Carrefour, Coto, Día, Jumbo, Disco, Vea y ChangoMÁS**, detectando promos reales de góndola (*2da al 50%/70%, 3x2, 2x1*) y cruzándolas en vivo con los topes de tus bancos/billeteras.
- **⚡ Modo Pagar:** Escribí comercio y monto (ej: `coto 35k`, `ypf 20000` o `15000`) y elegí con qué tarjeta pagar (incluso si terminás usando otra billetera distinta a la #1 recomendada).
- **🤖 Bot de Telegram opcional:** Corré `npm run bot` con tu token gratuito de `@BotFather`.

---

## ☁️ Cómo publicarlo 100% GRATIS en Cloudflare Workers (sin tarjeta ni cobros sorpresa)

El proyecto ya incluye [wrangler.jsonc](wrangler.jsonc) y [worker/index.js](worker/index.js) con **caché de 4 horas** y **rate limit** en `/api/barcode`:

### Opción A — Automático desde GitHub (Recomendado)
1. Subí esta carpeta a un repositorio en tu cuenta de **GitHub**.
2. Creá una cuenta gratuita en [dash.cloudflare.com](https://dash.cloudflare.com) (no pide tarjeta).
3. Andá a **Workers & Pages → Create → Import a repository** y elegí tu repo.
4. Dejá Build command: `npm run build` y Deploy command: `npx wrangler deploy`.
5. ¡Listo! Cada `git push` publica automáticamente tu app con `https://` real (habilitando cámara en vivo, GPS y PWA instalable).

### Opción B — Directo desde tu terminal
```bash
npm run deploy
```
*(La primera vez te abrirá el navegador para iniciar sesión en tu cuenta gratuita de Cloudflare).*

### Variables opcionales (en Cloudflare Dashboard → Settings → Build variables)
- `VITE_CF_ANALYTICS_TOKEN`: Token gratuito de **Cloudflare Web Analytics** (sin cookies).
- `VITE_REPORT_URL`: Link a tu Google Form para que los usuarios te avisen si un banco cambió una promo.

---

## 💻 Desarrollo local
```bash
npm install
npm run dev
```
