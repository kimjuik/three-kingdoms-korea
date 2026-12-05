// 의존성 없는 정적 파일 서버. PC/모바일이 같은 네트워크에서 접속해 모바일에서 플레이할 수 있다.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
    }
  }
  return out;
}

/** 그 포트에 이미 다른 서버가 떠 있는가. 와일드카드로 묶어도 실제로는 기존 서버가 요청을 받으므로 직접 접속해 확인한다 */
function portInUse(port) {
  const hosts = ['127.0.0.1', '::1', ...lanAddresses()];
  return new Promise((done) => {
    let used = false;
    let pending = hosts.length;
    const step = () => { if (--pending === 0) done(used); };
    for (const host of hosts) {
      const s = net.connect({ port, host });
      s.setTimeout(400);
      s.once('connect', () => { used = true; s.destroy(); step(); });
      s.once('error', () => { s.destroy(); step(); });
      s.once('timeout', () => { s.destroy(); step(); });
    }
  });
}

async function findPort(start, tries = 30) {
  for (let p = start; p < start + tries; p++) {
    if (!(await portInUse(p))) return p;
  }
  throw new Error(`${start}~${start + tries - 1} 포트가 모두 사용 중입니다.`);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const filePath = normalize(join(ROOT, pathname));
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    const info = await stat(filePath).catch(() => null);
    if (!info || !info.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 Not Found');
      return;
    }
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(body);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('500 ' + err.message);
  }
});

const actualPort = await findPort(PORT);
server.listen(actualPort, HOST, () => {
  console.log(`\n  삼국지도(三國志圖) 개발 서버`);
  if (actualPort !== PORT) console.log(`  (${PORT} 포트가 다른 프로그램에 쓰이고 있어 ${actualPort} 포트를 사용합니다)`);
  console.log(`  - PC      : http://localhost:${actualPort}`);
  for (const ip of lanAddresses()) {
    console.log(`  - 모바일  : http://${ip}:${actualPort}  (같은 와이파이)`);
  }
  console.log('');
});
