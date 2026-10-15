import https from 'node:https';
import { pipeline } from 'node:stream';

const hosts = { dexscreener: 'api.dexscreener.com', geckoterminal: 'api.geckoterminal.com' };

// Nginx owns public path/argument validation and the sole five-second cache.
// This Unix-socket-only relay owns fixed-host TLS connections; no client headers pass upstream.
export function createMarketRelay({ transport = https.request, timeoutMs = 10000, connectTimeoutMs = 3000 } = {}) {
  const agent = new https.Agent({ keepAlive: true, maxSockets: 32, maxTotalSockets: 32, maxFreeSockets: 4, timeout: 10000 });
  const handle = (req, res) => new Promise((resolve) => {
    const match = /^\/market\/(dexscreener|geckoterminal)(\/.*)$/.exec(req.url);
    if (!match || req.method !== 'GET') { res.writeHead(match ? 405 : 404);res.end();resolve();return; }
    // Concatenation keeps even //... paths on the fixed host; no URL supplied by the client.
    const url = new URL(`https://${hosts[match[1]]}${match[2]}`);
    let settled = false, upstream, response;
    const finish = () => {
      if (settled) return;settled = true;
      clearTimeout(deadline);clearTimeout(connectDeadline);res.removeListener('close', cancel);resolve();
    };
    const fail = (status) => {
      if (settled) return;
      if (res.headersSent) res.destroy();else { res.writeHead(status);res.end(); }
      finish();upstream?.destroy();response?.destroy();
    };
    const cancel = () => { if (!res.writableEnded) fail(499); };
    const deadline = setTimeout(() => fail(504), timeoutMs);
    const connectDeadline = setTimeout(() => fail(504), connectTimeoutMs);
    res.on('close', cancel);
    upstream = transport(url, { method: 'GET', agent, family: 4,
      headers: { accept: 'application/json', 'accept-encoding': 'identity', 'user-agent': 'MuskSwap-MarketData/1' } }, (incoming) => {
      response = incoming;clearTimeout(connectDeadline);
      const headers = {};
      for (const name of ['content-type', 'content-encoding', 'content-length', 'retry-after'])
        if (incoming.headers[name] !== undefined) headers[name] = incoming.headers[name];
      if (incoming.statusCode >= 400) {
        // Do not buffer or expose upstream error bodies; drain to reuse the connection.
        res.writeHead(incoming.statusCode, headers['retry-after'] ? { 'retry-after': headers['retry-after'] } : {});
        res.end();incoming.resume();incoming.on('end', finish);incoming.on('error', () => fail(502));return;
      }
      res.writeHead(incoming.statusCode, headers);
      pipeline(incoming, res, (error) => { if (error) upstream.destroy();finish(); });
    });
    upstream.on('socket', (socket) => {
      if (upstream.reusedSocket) clearTimeout(connectDeadline);
      else socket.once('secureConnect', () => clearTimeout(connectDeadline));
    });
    upstream.on('error', () => fail(502));upstream.end();
  });
  handle.close = () => agent.destroy();
  return handle;
}
