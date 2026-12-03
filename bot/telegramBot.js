/**
 * BOT OFICIAL DE TELEGRAM — ConQuéPago
 * 100% Gratuito · Usa Long Polling (no requiere servidor pago ni dominio público).
 *
 * Cómo arrancarlo:
 *  1. Hablá con @BotFather en Telegram -> /newbot -> copiá tu token gratis.
 *  2. Creá un archivo .env en la raíz con: TELEGRAM_BOT_TOKEN=tu_token_aqui
 *  3. Ejecutá: npm run bot
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG_PROMOS, CATEGORIES, DEFAULT_WALLETS } from '../src/data/defaultData.js';
import { calculateBestPayment, formatARS } from '../src/utils/paymentAdvisor.js';
import { extractAmountFromText, findPlaceInText } from '../src/utils/botEngine.js';
import { fetchFastNearbyStores, fetchFastNeighborhoodName } from '../src/utils/geoService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT_DIR, '.env');
const USERS_DB_PATH = path.join(__dirname, 'telegram-users.json');

// Lectura liviana de .env sin dependencias externas
function loadEnvToken() {
  if (process.env.TELEGRAM_BOT_TOKEN) return process.env.TELEGRAM_BOT_TOKEN.trim();
  if (fs.existsSync(ENV_PATH)) {
    const content = fs.readFileSync(ENV_PATH, 'utf-8');
    const match = content.match(/^\s*TELEGRAM_BOT_TOKEN\s*=\s*(.+)\s*$/m);
    if (match) return match[1].trim().replace(/^['"]|['"]$/g, '');
  }
  return '';
}

function loadUsersDB() {
  try {
    if (fs.existsSync(USERS_DB_PATH)) {
      return JSON.parse(fs.readFileSync(USERS_DB_PATH, 'utf-8'));
    }
  } catch {
    // Si está corrupto, iniciar limpio
  }
  return {};
}

function saveUsersDB(db) {
  fs.writeFileSync(USERS_DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

function getUserState(db, chatId) {
  if (!db[chatId]) {
    db[chatId] = {
      activeWalletIds: DEFAULT_WALLETS.filter((w) => w.activa).map((w) => w.id),
      usedByPromoId: {},
      pendingPlace: null,
    };
  }
  return db[chatId];
}

function buildUserWallets(userState) {
  const set = new Set(userState.activeWalletIds);
  return DEFAULT_WALLETS.map((w) => ({ ...w, activa: set.has(w.id) }));
}

const TOKEN = loadEnvToken();

if (!TOKEN || TOKEN === 'PEGA_TU_TOKEN_DE_BOTFATHER_AQUI') {
  console.log('\n=======================================================');
  console.log('🤖 ConQuéPago — Configuración rápida de Telegram (30 seg)');
  console.log('=======================================================');
  console.log('1. Abrí Telegram y buscá @BotFather');
  console.log('2. Mandale /newbot y elegí un nombre');
  console.log('3. Copiá el Token que te da y creá un archivo .env con:');
  console.log('   TELEGRAM_BOT_TOKEN=123456789:ABCdefGHIjklMNO...');
  console.log('4. Volvé a correr: npm run bot\n');
  process.exit(0);
}

const API_BASE = `https://api.telegram.org/bot${TOKEN}`;

async function tgCall(method, body) {
  const res = await fetch(`${API_BASE}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

function formatRecommendationTelegram(placeName, res) {
  const winner = res.ganador;
  if (!winner) {
    return '⚠️ No tenés ninguna billetera activa. Escribí /billeteras para elegir cuáles usás.';
  }

  const lines = [
    `🧾 *Compra en ${placeName}* — Ticket: *${formatARS(res.montoOriginal)}* (${res.diaNombre})`,
    '',
    `🥇 *#1 MEJOR OPCIÓN: ${winner.wallet.nombre}*`,
  ];

  if (winner.ahorroReal > 0) {
    lines.push(`💰 Te devuelve: *+${formatARS(winner.ahorroReal)}* _(Pagás neto ${formatARS(winner.montoFinal)})_`);
  }
  lines.push(`📲 Cómo pagar: _${winner.wallet.metodo}_`);
  lines.push(`ℹ️ ${winner.explicacion}`);

  const others = res.opciones.slice(1, 4);
  if (others.length > 0) {
    lines.push('', '📊 *Otras opciones en tu bolsillo:*');
    others.forEach((alt, i) => {
      lines.push(
        `  #${i + 2} *${alt.wallet.corto}* (${alt.porcentajeNominal}%): +${formatARS(alt.ahorroReal)}`
      );
    });
  }

  if (res.tipMejorDia) {
    lines.push(
      '',
      `💡 _Tip: El ${res.tipMejorDia.diasTexto} con ${res.tipMejorDia.walletNombre} (${res.tipMejorDia.porcentaje}%) ahorrarías ${formatARS(res.tipMejorDia.posibleAhorro)}._`
    );
  }

  return lines.join('\n');
}

function buildWalletsKeyboard(userState) {
  const activeSet = new Set(userState.activeWalletIds);
  const rows = [];
  for (let i = 0; i < DEFAULT_WALLETS.length; i += 2) {
    const pair = DEFAULT_WALLETS.slice(i, i + 2).map((w) => ({
      text: `${activeSet.has(w.id) ? '✅' : '⬜'} ${w.corto}`,
      callback_data: `toggle_w:${w.id}`,
    }));
    rows.push(pair);
  }
  return { inline_keyboard: rows };
}

async function handleUpdate(update, db) {
  // 1. Botones interactivos (Inline Keyboards)
  if (update.callback_query) {
    const cb = update.callback_query;
    const chatId = cb.message.chat.id;
    const userState = getUserState(db, chatId);
    const data = cb.data || '';

    if (data.startsWith('toggle_w:')) {
      const wId = data.slice('toggle_w:'.length);
      const exists = userState.activeWalletIds.includes(wId);
      userState.activeWalletIds = exists
        ? userState.activeWalletIds.filter((x) => x !== wId)
        : [...userState.activeWalletIds, wId];
      saveUsersDB(db);

      await tgCall('editMessageReplyMarkup', {
        chat_id: chatId,
        message_id: cb.message.message_id,
        reply_markup: buildWalletsKeyboard(userState),
      });
      await tgCall('answerCallbackQuery', { callback_query_id: cb.id, text: 'Billeteras actualizadas' });
      return;
    }

    if (data.startsWith('pick_rubro:')) {
      const [, rubro, nombre] = data.split(':');
      userState.pendingPlace = { nombre: nombre || rubro, slug: null, rubro };
      saveUsersDB(db);
      await tgCall('answerCallbackQuery', { callback_query_id: cb.id });
      await tgCall('sendMessage', {
        chat_id: chatId,
        text: `📍 Seleccionaste *${userState.pendingPlace.nombre}*.\n¿Cuánto vas a gastar? _(Escribí ej: 25k o 25000)_`,
        parse_mode: 'Markdown',
      });
      return;
    }

    if (data.startsWith('spend:')) {
      const [, promoId, ahorroStr] = data.split(':');
      const ahorro = Number(ahorroStr) || 0;
      if (promoId && ahorro > 0) {
        userState.usedByPromoId[promoId] = (Number(userState.usedByPromoId[promoId]) || 0) + ahorro;
        saveUsersDB(db);
      }
      await tgCall('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: `¡Anotado! Se descontaron ${formatARS(ahorro)} de tu tope.`,
      });
      await tgCall('sendMessage', {
        chat_id: chatId,
        text: `✅ *Pago registrado.* Descontamos *${formatARS(ahorro)}* de tu tope para tus próximas compras. (/topes para revisar)`,
        parse_mode: 'Markdown',
      });
      return;
    }
  }

  const msg = update.message;
  if (!msg) return;
  const chatId = msg.chat.id;
  const userState = getUserState(db, chatId);

  // 2. Si el usuario manda su UBICACIÓN GPS desde el clip de Telegram
  if (msg.location) {
    const { latitude, longitude } = msg.location;
    await tgCall('sendMessage', {
      chat_id: chatId,
      text: '📡 _Buscando comercios a tu alrededor..._',
      parse_mode: 'Markdown',
    });

    try {
      const [barrio, stores] = await Promise.all([
        fetchFastNeighborhoodName(latitude, longitude),
        fetchFastNearbyStores(latitude, longitude),
      ]);

      if (!stores.length) {
        await tgCall('sendMessage', {
          chat_id: chatId,
          text: `📍 Estás en *${barrio}*. Escribime directo el comercio y monto (ej: *"coto 35k"* o *"15000"*).`,
          parse_mode: 'Markdown',
        });
        return;
      }

      const buttons = stores.slice(0, 6).map((st) => [
        {
          text: `🏪 ${st.nombre} (${st.distancia}m)`,
          callback_data: `pick_rubro:${st.rubro}:${st.nombre.slice(0, 22)}`,
        },
      ]);
      buttons.push([{ text: '⚡ Cualquier compra (QR / Tarjeta)', callback_data: 'pick_rubro:cualquiera:Cualquier local' }]);

      await tgCall('sendMessage', {
        chat_id: chatId,
        text: `📍 *Ubicación: ${barrio}*\nTocá en qué negocio estás o escribí directo ej: *"carrefour 30k"*:`,
        parse_mode: 'Markdown',
        reply_markup: { inline_keyboard: buttons },
      });
    } catch {
      await tgCall('sendMessage', {
        chat_id: chatId,
        text: '📍 Recibí tu GPS. Escribime en qué rubro o local estás y cuánto gastás (ej: *"ypf 25k"* o *"18000"*).',
        parse_mode: 'Markdown',
      });
    }
    return;
  }

  const text = (msg.text || '').trim();
  if (!text) return;

  // 3. Comandos rápidos de Telegram
  if (text.startsWith('/start')) {
    await tgCall('sendMessage', {
      chat_id: chatId,
      parse_mode: 'Markdown',
      text: [
        '👋 *¡Bienvenido a ConQuéPago Bot!*',
        '',
        'Decime dónde estás y cuánto vas a pagar y te digo en 1 segundo qué billetera, banco o tarjeta cripto (*Lemon, Belo, BNA+, Cuenta DNI, Mercado Pago, Personal Pay...*) te devuelve más plata según tus topes:',
        '',
        '• Escribí corto: `"coto 35k"`, `"ypf 22000"` o solo `"15000"`',
        '• Mandame tu *📍 Ubicación* con el clip de abajo para ver locales a pasos tuyo',
        '• Usá /billeteras para marcar cuáles tenés',
        '• Usá /topes para ver tus límites disponibles y /reset para reiniciar el mes',
      ].join('\n'),
    });
    return;
  }

  if (text.startsWith('/billeteras')) {
    await tgCall('sendMessage', {
      chat_id: chatId,
      parse_mode: 'Markdown',
      text: '💳 *Tus Billeteras y Bancos*\nTocá para activar (✅) o desactivar (⬜) las que uses:',
      reply_markup: buildWalletsKeyboard(userState),
    });
    return;
  }

  if (text.startsWith('/reset')) {
    userState.usedByPromoId = {};
    saveUsersDB(db);
    await tgCall('sendMessage', {
      chat_id: chatId,
      text: '🔄 ¡Listo! Todos tus topes volvieron a estar 100% disponibles en $0 usados.',
    });
    return;
  }

  if (text.startsWith('/topes')) {
    const activeSet = new Set(userState.activeWalletIds);
    const usedEntries = CATALOG_PROMOS.filter(
      (p) => activeSet.has(p.walletId) && (userState.usedByPromoId[p.id] || 0) > 0
    );
    if (usedEntries.length === 0) {
      await tgCall('sendMessage', {
        chat_id: chatId,
        text: '✨ Todavía tenés el *100% de tus topes intactos* este mes ($0 consumidos).',
        parse_mode: 'Markdown',
      });
      return;
    }
    const lines = ['📊 *Topes que ya usaste este mes:*', ''];
    for (const p of usedEntries) {
      const w = DEFAULT_WALLETS.find((x) => x.id === p.walletId);
      const u = userState.usedByPromoId[p.id] || 0;
      const rest = p.tope ? Math.max(0, p.tope - u) : Infinity;
      lines.push(
        `• *${w?.corto}* (${p.titulo}): Usaste ${formatARS(u)} → *Quedan ${formatARS(rest)}*`
      );
    }
    await tgCall('sendMessage', { chat_id: chatId, text: lines.join('\n'), parse_mode: 'Markdown' });
    return;
  }

  // 4. Consulta directa de pago ("coto 35k", "20000", etc.)
  const amount = extractAmountFromText(text);
  const place = findPlaceInText(text) || userState.pendingPlace;

  if (place && !amount) {
    userState.pendingPlace = place;
    saveUsersDB(db);
    await tgCall('sendMessage', {
      chat_id: chatId,
      text: `👍 Estás en *${place.nombre}*. ¿Cuánto vas a gastar? _(Ej: 30k o 30000)_`,
      parse_mode: 'Markdown',
    });
    return;
  }

  if (amount) {
    const targetPlace = place || { nombre: 'Cualquier comercio (QR / Tarjeta)', slug: null, rubro: 'cualquiera' };
    userState.pendingPlace = null;
    saveUsersDB(db);

    const res = calculateBestPayment({
      monto: amount,
      rubro: targetPlace.rubro,
      comercioSlug: targetPlace.slug,
      diaSemana: new Date().getDay(),
      wallets: buildUserWallets(userState),
      promos: CATALOG_PROMOS,
      usedByPromoId: userState.usedByPromoId,
    });

    const msgText = formatRecommendationTelegram(targetPlace.nombre, res);
    const inlineButtons = [];
    if (res.ganador && res.ganador.promoId && res.ganador.ahorroReal > 0) {
      inlineButtons.push([
        {
          text: `✅ Pagué con ${res.ganador.wallet.corto} (Descontar ${formatARS(res.ganador.ahorroReal)})`,
          callback_data: `spend:${res.ganador.promoId}:${Math.round(res.ganador.ahorroReal)}`,
        },
      ]);
    }
    if (!place) {
      inlineButtons.push(
        CATEGORIES.slice(1, 5).map((c) => ({
          text: `${c.icono} ${c.nombre.split(' ')[0]}`,
          callback_data: `pick_rubro:${c.id}:${c.nombre}`,
        }))
      );
    }

    await tgCall('sendMessage', {
      chat_id: chatId,
      text: msgText,
      parse_mode: 'Markdown',
      reply_markup: inlineButtons.length ? { inline_keyboard: inlineButtons } : undefined,
    });
    return;
  }

  await tgCall('sendMessage', {
    chat_id: chatId,
    parse_mode: 'Markdown',
    text: 'Escribime directo comercio y monto (ej: *"carrefour 35k"*, *"ypf 20000"* o solo *"12000"* para cashback general), o mandame tu *📍 Ubicación*.',
  });
}

async function startPolling() {
  const me = await tgCall('getMe', {});
  if (!me.ok) {
    console.error('❌ Token de Telegram inválido. Revisá TELEGRAM_BOT_TOKEN en tu archivo .env');
    process.exit(1);
  }

  console.log(`\n🚀 Bot de Telegram conectado exitosamente como @${me.result.username}`);
  console.log(`👉 Abrilo en Telegram: https://t.me/${me.result.username}\n`);

  const db = loadUsersDB();
  let offset = 0;

  while (true) {
    try {
      const res = await tgCall('getUpdates', { offset, timeout: 25 });
      if (res.ok && Array.isArray(res.result)) {
        for (const update of res.result) {
          offset = update.update_id + 1;
          await handleUpdate(update, db);
        }
      }
    } catch (err) {
      console.error('Reintentando conexión con Telegram...', err.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

startPolling();
