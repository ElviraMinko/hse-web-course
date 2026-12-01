import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { handleApi, isApiPath } from './server/api.js';
import { loadDb } from './server/db.js';

const ROOT = import.meta.dirname;
const PORT = Number(process.env.PORT) || 3000;
const START_PAGE = '/html/index.html';
const START_ALIASES = new Set(['/', '/index.html', '/html', '/html/']);
const PUBLIC_DIRS = ['html', 'css', 'js'];
const DOC_FILES = {
  '/api/docs': { file: 'server/docs.html', type: 'text/html; charset=utf-8' },
  '/api/openapi.yaml': { file: 'server/openapi.yaml', type: 'application/yaml; charset=utf-8' },
};

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const TEXT_HEADERS = { 'Content-Type': 'text/plain; charset=utf-8' };

function sendText(response, status, text, headers = {}) {
  response.writeHead(status, { ...TEXT_HEADERS, ...headers }).end(text);
}

function parseUrl(rawUrl) {
  try {
    const url = new URL(rawUrl, 'http://localhost');
    const path = decodeURIComponent(url.pathname);
    return path.includes('\0') ? null : { url, path };
  } catch {
    return null;
  }
}

const isPublicFile = (filePath) => PUBLIC_DIRS.some((dir) => filePath.startsWith(join(ROOT, dir) + sep));

const server = createServer(async (request, response) => {
  const parsed = parseUrl(request.url);
  if (parsed === null) {
    sendText(response, 400, 'Некорректный адрес');
    return;
  }
  const { url, path } = parsed;

  const doc = DOC_FILES[path];
  if (doc && (request.method === 'GET' || request.method === 'HEAD')) {
    const body = await readFile(join(ROOT, doc.file));
    response.writeHead(200, { 'Content-Type': doc.type, 'Cache-Control': 'no-store' });
    response.end(request.method === 'HEAD' ? undefined : body);
    return;
  }

  if (isApiPath(path)) {
    await handleApi(request, response, url);
    return;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    sendText(response, 405, 'Метод не поддерживается', { Allow: 'GET, HEAD' });
    return;
  }

  if (START_ALIASES.has(path)) {
    response.writeHead(302, { Location: START_PAGE }).end();
    return;
  }

  const filePath = normalize(join(ROOT, path));
  if (!isPublicFile(filePath)) {
    sendText(response, 403, 'Доступ запрещён');
    return;
  }

  let body;
  try {
    body = await readFile(filePath);
  } catch {
    sendText(response, 404, 'Не найдено');
    return;
  }

  response.writeHead(200, {
    'Content-Type': CONTENT_TYPES[extname(filePath)] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  response.end(request.method === 'HEAD' ? undefined : body);
});

await loadDb();

server.listen(PORT, () => {
  console.log(`Спринт запущен: http://localhost:${PORT}`);
  console.log(`API: http://localhost:${PORT}/api/board`);
  console.log(`Swagger: http://localhost:${PORT}/api/docs`);
  console.log('Остановить — Ctrl+C');
});
