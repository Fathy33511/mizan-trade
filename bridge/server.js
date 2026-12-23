/**
 * Mizan Trade — Optional Local Execution Bridge
 * تشغيل اختياري على جهازك لربط التطبيق بمنصات التداول الحقيقية بأمان وتجاوز قيود CORS.
 * الاستخدام:
 *   node bridge/server.js
 */
const http = require('http');
const PORT = process.env.PORT || 3001;
const BRIDGE_TOKEN = process.env.BRIDGE_TOKEN || '';

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Bridge-Token');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === '/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'mizan-trade-bridge', time: Date.now() }));
    return;
  }

  if (req.url === '/order' && req.method === 'POST') {
    if (BRIDGE_TOKEN && req.headers['x-bridge-token'] !== BRIDGE_TOKEN) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
      return;
    }
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const order = JSON.parse(body || '{}');
        console.log('[Mizan Bridge] Order received:', order);
        // TODO: Plug in your official ccxt / Binance / Bybit / OKX / MT5 execution SDK here
        // using server-side environment variables for API keys (never commit keys to git!).
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, status: 'queued_for_broker', received: order }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: false, error: 'Not found' }));
});

server.listen(PORT, () => {
  console.log(`Mizan Trade Bridge listening on http://localhost:${PORT}`);
});
