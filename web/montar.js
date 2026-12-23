'use strict';
/* Gera a pasta docs/, publicada pelo GitHub Pages, a partir de src/ e web/. */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const raiz = path.join(__dirname, '..');
const destino = process.env.DESTINO || path.join(raiz, 'docs');
const ler = (...p) => fs.readFileSync(path.join(raiz, ...p), 'utf8');

const config = JSON.parse(ler('web', 'config.json'));
if (/secret|service_role/i.test(config.chave) || ehChaveDeServico(config.chave)) {
  throw new Error('A chave informada é secreta. Use somente a chave publishable ou anon.');
}
function ehChaveDeServico(chave) {
  const partes = String(chave).split('.');
  if (partes.length !== 3) return false;
  return Buffer.from(partes[1], 'base64url').toString().includes('service_role');
}
config.url = String(config.url).replace(/\/(rest\/v1)?\/?$/, '');

/* Ícone em PNG: carteira branca sobre verde. */
function png(lado) {
  const crcTabela = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = b => {
    let c = 0xffffffff;
    for (const x of b) c = crcTabela[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const pedaco = (tipo, dados) => {
    const corpo = Buffer.concat([Buffer.from(tipo), dados]);
    const saida = Buffer.alloc(corpo.length + 8);
    saida.writeUInt32BE(dados.length, 0);
    corpo.copy(saida, 4);
    saida.writeUInt32BE(crc(corpo), corpo.length + 4);
    return saida;
  };
  const dentro = (x, y, x0, y0, x1, y1, r) => {
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    const dx = x - Math.min(Math.max(x, x0 + r), x1 - r), dy = y - Math.min(Math.max(y, y0 + r), y1 - r);
    return dx * dx + dy * dy <= r * r;
  };
  const cor = (x, y) => {
    const verde = [22, 138, 67], branco = [255, 255, 255], claro = [203, 240, 215];
    if (Math.hypot(x - 0.69, y - 0.575) < 0.035) return verde;
    if (dentro(x, y, 0.56, 0.49, 0.82, 0.66, 0.05)) return claro;
    if (dentro(x, y, 0.2, 0.35, 0.78, 0.76, 0.07)) return branco;
    if (dentro(x, y, 0.24, 0.24, 0.68, 0.4, 0.05)) return claro;
    return verde;
  };
  const linhas = Buffer.alloc(lado * (lado * 3 + 1));
  for (let y = 0; y < lado; y++) {
    for (let x = 0; x < lado; x++) {
      const soma = [0, 0, 0];
      for (const sx of [0.25, 0.75]) {
        for (const sy of [0.25, 0.75]) cor((x + sx) / lado, (y + sy) / lado).forEach((v, i) => { soma[i] += v; });
      }
      soma.forEach((v, i) => { linhas[y * (lado * 3 + 1) + 1 + x * 3 + i] = Math.round(v / 4); });
    }
  }
  const cabecalho = Buffer.alloc(13);
  cabecalho.writeUInt32BE(lado, 0);
  cabecalho.writeUInt32BE(lado, 4);
  cabecalho.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pedaco('IHDR', cabecalho),
    pedaco('IDAT', zlib.deflateSync(linhas)), pedaco('IEND', Buffer.alloc(0))]);
}

const cabeca = `<head>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Planner">
<meta name="theme-color" content="#168a43">
<meta name="referrer" content="no-referrer">
<title>Planner financeiro</title>
<link rel="apple-touch-icon" href="icone-180.png">
<link rel="icon" href="icone-192.png">
<link rel="manifest" href="manifest.webmanifest">
<style>
#login { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: 20px; background: var(--fundo); }
#login form { width: 100%; max-width: 360px; }
#login img { align-self: center; border-radius: 18px; }
#login h1 { text-align: center; font-size: 22px; }
</style>`;

const scripts = '<script>window.CONFIG = ' + JSON.stringify(config).replace(/</g, '\\u003c') + ';</script>\n' +
  '<script>\n' + ler('src', 'Regras.js') + '</script>\n<script>\n' + ler('web', 'supabase.js') + '</script>\n';

const pagina = ler('src', 'Index.html')
  .replace('<head>', () => cabeca)
  .replace(/<\?!=\s*incluir\('(\w+)'\);?\s*\?>/g, (_, nome) => (nome === 'App' ? scripts : '') + ler('src', nome + '.html'));

const versao = crypto.createHash('sha256').update(pagina).digest('hex').slice(0, 10);
const sw = `/* Guarda a tela para abrir sem demora; os dados sempre vêm do banco. */
const CACHE = 'planner-${versao}';
const ARQUIVOS = ['./', 'manifest.webmanifest', 'icone-180.png', 'icone-192.png', 'icone-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(n => Promise.all(n.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
`;

const manifesto = {
  name: 'Planner financeiro', short_name: 'Planner', lang: 'pt-BR', start_url: './', scope: './', display: 'standalone',
  background_color: '#f1f5f2', theme_color: '#168a43',
  icons: [192, 512].map(n => ({ src: `icone-${n}.png`, sizes: `${n}x${n}`, type: 'image/png' }))
};

fs.mkdirSync(destino, { recursive: true });
fs.writeFileSync(path.join(destino, 'index.html'), pagina);
fs.writeFileSync(path.join(destino, 'sw.js'), sw);
fs.writeFileSync(path.join(destino, 'manifest.webmanifest'), JSON.stringify(manifesto, null, 2));
fs.writeFileSync(path.join(destino, '.nojekyll'), '');
for (const n of [180, 192, 512]) fs.writeFileSync(path.join(destino, `icone-${n}.png`), png(n));
console.log('Versão web gerada em ' + destino + (config.url && config.chave ? '' : ' (falta preencher web/config.json)'));
