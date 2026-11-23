// Local fixture server. No served page makes external requests.
// Every page/subresource URL carries the run id `r`, so the first navigation of
// a run is cold (nothing cached) and the second navigation to the same URL is
// warm (all fixture responses are cacheable for an hour).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.BENCH_PORT ?? 8765);
const IMAGE_COUNT = 40;
const FILLER_TARGET_BYTES = 200 * 1024;

function filler(bytes) {
  const words = 'tinyshield bench fixture paragraph content filler lorem ipsum dolor sit amet'.split(' ');
  const out = [];
  let size = 0;
  for (let i = 0; size < bytes; i++) {
    const p = `<p id="p${i}">${Array.from({ length: 40 }, (_, j) => words[(i * 7 + j) % words.length]).join(' ')} ${i}</p>\n`;
    out.push(p);
    size += Buffer.byteLength(p);
  }
  return out.join('');
}
const FILLER = filler(FILLER_TARGET_BYTES);

function image(index) {
  const hue = (index * 37) % 360;
  const rects = Array.from({ length: 30 }, (_, i) =>
    `<rect x="${(i * 13) % 300}" y="${(i * 29) % 200}" width="40" height="30" fill="hsl(${(hue + i * 11) % 360},60%,50%)"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="hsl(${hue},40%,85%)"/>${rects}<text x="10" y="190">${index}</text></svg>`;
}

function heavy(search) {
  const q = new URLSearchParams(search);
  const r = encodeURIComponent(q.get('r') ?? '0');
  const imgs = Array.from({ length: IMAGE_COUNT }, (_, i) =>
    `<img src="/img/${i}.svg?r=${r}" width="320" height="200" alt="">`).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>tinyShield bench heavy</title>
<style>body{font:14px system-ui;margin:8px}img{display:inline-block}iframe{width:45%;height:200px}</style>
<script src="/pages/app.js?r=${r}"></script></head><body>
<h1>tinyShield bench fixture</h1>
<img src="/img/hero.svg?r=${r}" width="960" height="600" alt="hero">
<iframe src="/pages/frame.html?r=${r}&f=1"></iframe><iframe src="/pages/frame.html?r=${r}&f=2"></iframe>
${imgs}
${FILLER}
</body></html>`;
}

function frame(search) {
  const q = new URLSearchParams(search);
  const f = Number(q.get('f')) || 0;
  return `<!doctype html><html><head><meta charset="utf-8"><title>frame ${f}</title></head>
<body><p>iframe ${f}</p><img src="/img/f${f}.svg?r=${encodeURIComponent(q.get('r') ?? '0')}" width="320" height="200" alt=""></body></html>`;
}

// A small fixed amount of page script work, so page scripts exist as on real sites.
const APP_JS = '(()=>{let x=0;for(let i=0;i<200000;i++){x=(x*31+i)|0}window.__fxApp=x;})();';

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const send = (type, body, cache = 'public, max-age=3600') => {
    res.writeHead(200, { 'content-type': type, 'cache-control': cache });
    res.end(body);
  };
  try {
    if (url.pathname === '/pages/heavy.html') return send('text/html; charset=utf-8', heavy(url.search));
    if (url.pathname === '/pages/frame.html') return send('text/html; charset=utf-8', frame(url.search));
    if (url.pathname === '/pages/app.js') return send('text/javascript', APP_JS);
    const img = url.pathname.match(/^\/img\/(hero|f\d|\d+)\.svg$/);
    if (img) {
      const id = img[1] === 'hero' ? 99 : img[1].startsWith('f') ? 90 + Number(img[1].slice(1)) : Number(img[1]);
      return send('image/svg+xml', image(id));
    }
    const dist = url.pathname.match(/^\/dist\/(empty|old|new)\/tinyShield\.user\.js$/);
    if (dist) {
      return send('text/javascript; charset=utf-8',
        await readFile(join(ROOT, 'dist', dist[1], 'tinyShield.user.js')), 'no-store');
    }
    if (url.pathname === '/') return send('text/html; charset=utf-8', '<p>tinyShield bench server</p>', 'no-store');
    res.writeHead(404, { 'cache-control': 'no-store' });
    res.end('not found');
  } catch (error) {
    res.writeHead(500, { 'cache-control': 'no-store' });
    res.end(String(error));
  }
});
server.listen(PORT, 'localhost', () => console.log(`bench server on http://localhost:${PORT}`));
