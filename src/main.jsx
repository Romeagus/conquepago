import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';

// Service Worker para instalación PWA y soporte offline en pasillos sin señal
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// Cloudflare Web Analytics (100% gratis, sin cookies). Se activa al definir VITE_CF_ANALYTICS_TOKEN.
const cfAnalyticsToken = import.meta.env.VITE_CF_ANALYTICS_TOKEN;
if (cfAnalyticsToken) {
  const script = document.createElement('script');
  script.defer = true;
  script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  script.setAttribute('data-cf-beacon', JSON.stringify({ token: cfAnalyticsToken }));
  document.head.appendChild(script);
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
