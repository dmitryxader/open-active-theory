// 静态资源、视频 Range、SPA 深链接及本地作品查询服务。
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const port = Number(process.env.PORT || 4199);
const missing = new Map();
const threads = new Map();
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mp3': 'audio/mpeg', '.woff': 'font/woff', '.woff2': 'font/woff2', '.otf': 'font/otf',
  '.wasm': 'application/wasm', '.ktx2': 'image/ktx2', '.txt': 'text/plain; charset=utf-8', '.vs': 'text/plain', '.bin': 'application/octet-stream'
};
function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': mime['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
async function readBody(req, maxBytes = 65536) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > maxBytes) { const error = new Error('请求过大'); error.statusCode = 413; throw error; }
    chunks.push(bytes);
  }
  const body = Buffer.concat(chunks).toString('utf8');
  if (!body) return {};
  try { return JSON.parse(body); }
  catch { const error = new Error('Некорректный JSON'); error.statusCode = 400; throw error; }
}
async function assistant(req, res, action) {
  const data = await readBody(req, 16 * 1024);
  const now = Date.now();
  // Keep the in-memory assistant bounded on a long-running public process.
  for (const [id, thread] of threads) if (now - thread.updatedAt > 60 * 60 * 1000) threads.delete(id);
  if (action === 'createThread') {
    if (threads.size >= 1000) return json(res, { error: 'Слишком много активных сессий, попробуйте позже' }, 503);
    const id = crypto.randomUUID(); threads.set(id, { query: '', project: null, updatedAt: now }); return json(res, { id });
  }
  const thread = threads.get(data.threadId);
  if (!thread) return json(res, { error: 'Unknown thread' }, 404);
  thread.updatedAt = now;
  if (action === 'createMessage') {
    if (typeof data.content !== 'string' || data.content.length > 500) return json(res, { error: 'Запрос должен содержать не более 500 символов' }, 400);
    thread.query = data.content.trim();
    return json(res, { message: thread.query });
  }
  if (action === 'createRun') {
    const projects = JSON.parse(await fsp.readFile(path.join(publicDir, 'remote/cms/projects-dev.json'), 'utf8'));
    const translations = [
      ['недвижимость', 'real estate'], ['магазин', 'e-commerce'], ['интернет-магазин', 'e-commerce'],
      ['корпоративный сайт', 'corporate'], ['корпоративный', 'corporate'], ['портфолио', 'portfolio'],
      ['автомобиль', 'automotive'], ['авто', 'automotive'], ['ресторан', 'restaurant'],
      ['образование', 'education'], ['приложение', 'mobile app'], ['мероприятие', 'event'],
      ['услуги', 'digital service'], ['лендинг', 'landing'], ['анимация', 'motion'],
      ['色散', 'dispersion'], ['星环', 'star ring'], ['画廊', 'gallery'], ['环绕', 'orbit'],
      ['弹弓', 'slingshot'], ['光爆', 'genesis'], ['玻璃', 'glass'], ['动效', 'motion'], ['交互', 'interaction']
    ];
    let query = thread.query.toLowerCase();
    translations.forEach(([a, b]) => { query = query.replaceAll(a, b); });
    const terms = query.match(/[a-zа-яё0-9]+/gi)?.filter(x => x.length > 2 && ![
      'the', 'and', 'for', 'looking', 'show', 'what', 'are', 'you', 'some', 'projects', 'can', 'please',
      'для', 'или', 'это', 'как', 'мне', 'нужен', 'нужна', 'нужно', 'сайт', 'сайты', 'покажи', 'есть',
      'под', 'при', 'над', 'без', 'чтобы', 'который', 'которая', 'которые'
    ].includes(x)) || [];
    const ranked = projects.map(project => {
      const fields = `${project.name} ${project.clientName} ${project.tags} ${project.description}`.toLowerCase();
      return { project, score: terms.reduce((n, term) => n + (fields.includes(term) ? (project.name.toLowerCase().includes(term) ? 5 : 1) : 0), 0) };
    }).sort((a, b) => b.score - a.score || a.project.priority - b.project.priority);
    thread.project = ranked[0].project;
    return json(res, { slug: thread.project.slug });
  }
  if (action === 'listMessage') return json(res, { text: thread.project?.description || 'Посмотрите демонстрационные концепты WEBCRAFT.' });
  return json(res, { error: 'Unsupported operation' }, 404);
}


const storageDir = path.resolve(process.env.WEBCRAFT_STORAGE_DIR || path.join(root, 'data'));
const contentFile = path.join(storageDir, 'site-content.json');
const uploadDir = path.join(storageDir, 'uploads');
const cloudflareAccount = process.env.CLOUDFLARE_ACCOUNT_ID || '';
const cloudflareToken = process.env.CLOUDFLARE_API_TOKEN || '';
const cloudflareDatabase = process.env.CLOUDFLARE_D1_DATABASE_ID || '';
const cloudflareKV = process.env.CLOUDFLARE_KV_NAMESPACE_ID || '';
const hasRemoteContent = !!(cloudflareAccount && cloudflareToken && cloudflareDatabase);
const hasRemoteUploads = !!(cloudflareAccount && cloudflareToken && cloudflareKV);
if (process.env.WEBCRAFT_REQUIRE_REMOTE_STORAGE === 'true' && (!hasRemoteContent || !hasRemoteUploads)) {
  throw new Error('Для этого хостинга обязательны CLOUDFLARE_API_TOKEN, D1 и KV: локальная файловая система не постоянная');
}
const cloudflareApi = path => `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccount}${path}`;
let contentCache = null, contentCacheAt = 0;
async function cloudflareFetch(pathname, options = {}) {
  const response = await fetch(cloudflareApi(pathname), {
    ...options,
    headers: { Authorization: `Bearer ${cloudflareToken}`, ...(options.headers || {}) }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    const message = payload?.errors?.map(item => item.message).join('; ') || `Cloudflare API HTTP ${response.status}`;
    throw new Error(message);
  }
  return payload;
}
async function d1Query(sql, params = []) {
  const payload = await cloudflareFetch(`/d1/database/${cloudflareDatabase}/query`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql, params })
  });
  const result = payload.result?.[0];
  if (!result?.success) throw new Error(result?.error || 'D1 query failed');
  return result.results || [];
}
async function readSiteContent() {
  if (hasRemoteContent) {
    if (contentCache && Date.now() - contentCacheAt < 5000) return structuredClone(contentCache);
    const rows = await d1Query('SELECT content_json FROM site_content WHERE id = 1');
    if (rows.length) contentCache = JSON.parse(rows[0].content_json);
    else {
      contentCache = JSON.parse(await fsp.readFile(path.join(root, 'data/site-content.json'), 'utf8'));
      await d1Query('INSERT OR REPLACE INTO site_content (id, content_json, updated_at) VALUES (1, ?, ?)', [JSON.stringify(contentCache), new Date().toISOString()]);
    }
    contentCacheAt = Date.now();
    return structuredClone(contentCache);
  }
  try { return JSON.parse(await fsp.readFile(contentFile, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await fsp.mkdir(storageDir, { recursive: true });
    const fallback = path.join(root, 'data/site-content.json');
    await fsp.copyFile(fallback, contentFile);
    return JSON.parse(await fsp.readFile(contentFile, 'utf8'));
  }
}
async function writeSiteContent(data) {
  const serialized = JSON.stringify(data, null, 2);
  if (hasRemoteContent) {
    await d1Query('INSERT OR REPLACE INTO site_content (id, content_json, updated_at) VALUES (1, ?, ?)', [JSON.stringify(data), new Date().toISOString()]);
    contentCache = structuredClone(data); contentCacheAt = Date.now();
    return;
  }
  await fsp.mkdir(path.dirname(contentFile), { recursive: true });
  const temp = contentFile + '.tmp';
  await fsp.writeFile(temp, serialized + '\n', { mode: 0o600 });
  await fsp.rename(temp, contentFile);
}
async function storeUpload(filename, bytes, mimeType) {
  if (hasRemoteUploads) {
    await cloudflareFetch(`/storage/kv/namespaces/${cloudflareKV}/values/${encodeURIComponent('uploads:' + filename)}`, {
      method: 'PUT', headers: { 'Content-Type': mimeType }, body: bytes
    });
    return;
  }
  await fsp.mkdir(uploadDir, { recursive: true });
  await fsp.writeFile(path.join(uploadDir, filename), bytes, { flag: 'wx' });
}
async function readUpload(filename) {
  if (hasRemoteUploads) {
    const response = await fetch(cloudflareApi(`/storage/kv/namespaces/${cloudflareKV}/values/${encodeURIComponent('uploads:' + filename)}`), {
      headers: { Authorization: `Bearer ${cloudflareToken}` }
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Cloudflare KV HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }
  try { return await fsp.readFile(path.join(uploadDir, filename)); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function validLink(value, { email = false } = {}) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  if (!value) return true;
  if (email) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  return /^https:\/\//i.test(value);
}
function safeAsset(value) {
  return typeof value === 'string' && value.length <= 2048 && !value.split('/').includes('..') &&
    (/^\/(?:assets|uploads)\/[a-zA-Z0-9_./-]+$/.test(value) || /^https:\/\//i.test(value));
}
function plainText(value) { return typeof value === 'string' && !/[<>]/.test(value); }
function validateSiteContent(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Неверный формат данных');
  if (!plainText(data.brand) || !data.brand.trim() || data.brand.length > 60) throw new Error('Название бренда: от 1 до 60 символов');
  if (!plainText(data.slogan) || !data.slogan.trim() || data.slogan.length > 240) throw new Error('Описание: от 1 до 240 символов');
  if (!Array.isArray(data.services) || data.services.length > 30 || data.services.some(x => !plainText(x) || !x.trim() || x.length > 100)) throw new Error('Проверьте список услуг');
  const contacts = data.contacts || {};
  for (const key of ['max', 'whatsapp', 'telegram']) if (!validLink(contacts[key] || '')) throw new Error('Ссылки контактов должны начинаться с https://');
  if (!validLink(contacts.email || '', { email: true })) throw new Error('Некорректный email');
  if (!Array.isArray(data.studies) || data.studies.length < 1 || data.studies.length > 100) throw new Error('В портфолио должно быть от 1 до 100 проектов');
  const slugs = new Set();
  for (const item of data.studies) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || !plainText(item.name) || !item.name.trim() || item.name.length > 100) throw new Error('У проекта должно быть название');
    if (typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]{2,100}$/.test(item.id)) throw new Error('Некорректный ID проекта');
    if (typeof item.slug !== 'string' || !/^[a-z0-9-]{2,80}$/.test(item.slug) || slugs.has(item.slug)) throw new Error('Slug проекта должен быть уникальным и содержать латиницу, цифры и дефис');
    slugs.add(item.slug);
    if (!plainText(item.clientName || '') || (item.clientName || '').length > 100) throw new Error('Проверьте название клиента или концепта');
    if (!plainText(item.description) || item.description.length > 1200) throw new Error('Описание проекта слишком длинное');
    if (!plainText(item.tags) || item.tags.length > 200) throw new Error('Проверьте теги проекта');
    if (!/^#?[0-9a-f]{6}$/i.test(item.uiColor || '')) throw new Error('Цвет проекта должен быть в формате #RRGGBB');
    if (typeof item.completionDate !== 'string' || !Number.isFinite(Date.parse(item.completionDate))) throw new Error('Проверьте дату проекта');
    if (!item.video || typeof item.video !== 'object' || !safeAsset(item.video.thumbnail) || !safeAsset(item.video.url)) throw new Error('Укажите корректные URL обложки и медиа проекта');
    if (!item.projectLogo || typeof item.projectLogo !== 'object' || !safeAsset(item.projectLogo.url) ||
        !Number.isFinite(item.projectLogo.width) || !Number.isFinite(item.projectLogo.height) ||
        item.projectLogo.width < 1 || item.projectLogo.width > 2000 || item.projectLogo.height < 1 || item.projectLogo.height > 2000) throw new Error('Укажите корректный логотип и его размеры');
    if (item.projectURL !== '#contact' && !validLink(item.projectURL || '')) throw new Error('Ссылка проекта должна быть https:// или #contact');
  }
  return {
    brand: data.brand.trim(), slogan: data.slogan.trim(),
    contacts: { max: contacts.max || '', whatsapp: contacts.whatsapp || '', telegram: contacts.telegram || '', email: contacts.email || '' },
    services: data.services.map(x => x.trim()).filter(Boolean),
    studies: data.studies.map((item, index) => ({
      id: item.id, name: item.name.trim(), slug: item.slug, description: item.description,
      clientName: (item.clientName || data.brand + ' / Концепт').trim(), completionDate: item.completionDate,
      uiColor: item.uiColor, tags: item.tags.trim(), priority: index + 1, projectURL: item.projectURL || '#contact',
      projectLogo: { url: item.projectLogo.url, width: item.projectLogo.width, height: item.projectLogo.height },
      video: { url: item.video.url, thumbnail: item.video.thumbnail }
    }))
  };
}
const authFailures = new Map();
function recordAuthFailure(req) {
  const now = Date.now(), key = req.socket.remoteAddress || 'unknown';
  if (authFailures.size >= 5000) {
    for (const [ip, entry] of authFailures) if (now - entry.startedAt > 60_000) authFailures.delete(ip);
    if (authFailures.size >= 5000) authFailures.delete(authFailures.keys().next().value);
  }
  const entry = authFailures.get(key);
  if (!entry || now - entry.startedAt >= 60_000) { authFailures.set(key, { startedAt: now, count: 1 }); return true; }
  if (entry.count >= 20) return false;
  entry.count++;
  return true;
}
function authorized(req) {
  const expected = process.env.WEBCRAFT_ADMIN_TOKEN || '';
  const supplied = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (expected.length < 24 || !supplied) return false;
  const a = Buffer.from(expected), b = Buffer.from(supplied);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
async function adminApi(req, res, pathname) {
  if (!process.env.WEBCRAFT_ADMIN_TOKEN || process.env.WEBCRAFT_ADMIN_TOKEN.length < 24) {
    return json(res, { error: 'Админ API не настроен: задайте WEBCRAFT_ADMIN_TOKEN длиной не менее 24 символов' }, 503);
  }
  if (!authorized(req)) {
    if (!recordAuthFailure(req)) return json(res, { error: 'Слишком много неудачных попыток. Повторите через минуту.' }, 429);
    return json(res, { error: 'Неверный токен доступа' }, 401);
  }
  authFailures.delete(req.socket.remoteAddress || 'unknown');
  if (pathname === '/api/admin/content' && req.method === 'GET') return json(res, await readSiteContent());
  if (pathname === '/api/admin/content' && req.method === 'PUT') {
    let data;
    try { data = validateSiteContent(await readBody(req, 512 * 1024)); }
    catch (error) { return json(res, { error: error.message }, error.statusCode || 400); }
    await writeSiteContent(data);
    return json(res, { ok: true, savedAt: new Date().toISOString() });
  }
  if (pathname === '/api/admin/upload' && req.method === 'POST') {
    const body = await readBody(req, 12 * 1024 * 1024);
    if (typeof body.data !== 'string' || body.data.length > 11 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.data)) return json(res, { error: 'Некорректный файл' }, 400);
    const bytes = Buffer.from(body.data, 'base64');
    if (!bytes.length || bytes.length > 8 * 1024 * 1024) return json(res, { error: 'Максимальный размер изображения — 8 МБ' }, 413);
    let ext, mimeType;
    if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) { ext = 'png'; mimeType = 'image/png'; }
    else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) { ext = 'jpg'; mimeType = 'image/jpeg'; }
    else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') { ext = 'webp'; mimeType = 'image/webp'; }
    else return json(res, { error: 'Поддерживаются только PNG, JPEG и WebP' }, 415);
    const filename = crypto.randomUUID() + '.' + ext;
    await storeUpload(filename, bytes, mimeType);
    return json(res, { url: '/uploads/' + filename, mime: mimeType });
  }
  return json(res, { error: 'Метод не поддерживается' }, 405);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  try {
    const pathname = decodeURIComponent(new URL('http://localhost' + req.url).pathname).replace(/^\/+/, '/');
    if (pathname === '/__health') return json(res, { ok: true, storage: { content: hasRemoteContent ? 'cloudflare-d1' : 'local', uploads: hasRemoteUploads ? 'cloudflare-kv' : 'local' }, missing: [...missing.entries()].map(([path, count]) => ({ path, count })) });
    if (pathname === '/admin' || pathname.startsWith('/admin/')) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (pathname.startsWith('/api/admin/')) return await adminApi(req, res, pathname);
    if (pathname === '/remote/cms/projects-dev.json' || pathname === '/remote/cms/projects-latest.json') return json(res, (await readSiteContent()).studies);
    if (pathname === '/remote/cms/metadata-dev.json' || pathname === '/remote/cms/metadata-latest.json') {
      const content = await readSiteContent(); const social = { url: '/assets/daily/hero.jpg' };
      return json(res, { title: content.brand, description: content.slogan, ogImage: social, twitterImage: social });
    }
    if (pathname === '/remote/cms/contact-dev.json' || pathname === '/remote/cms/contact-latest.json') {
      const c = (await readSiteContent()).contacts;
      const links = [['MAX', c.max], ['WhatsApp', c.whatsapp], ['Telegram', c.telegram], ['Email', c.email ? 'mailto:' + c.email : '']].filter(([, url]) => url);
      return json(res, { links: links.length ? links.map(([title, url]) => ({ title, url })) : [{ title: 'WEBCRAFT', url: '#contact' }] });
    }
    if (pathname === '/remote/cms/services-dev.json' || pathname === '/remote/cms/services-latest.json') return json(res, (await readSiteContent()).services);
    if (pathname === '/' || pathname === '/index.html') {
      const content = await readSiteContent();
      const escape = value => String(value).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
      let html = await fsp.readFile(path.join(publicDir, 'index.html'), 'utf8');
      html = html.replaceAll('WEBCRAFT', escape(content.brand)).replaceAll('Сайты любой сложности. Дизайн, разработка и цифровые решения.', escape(content.slogan));
      res.writeHead(200, { 'Content-Type': mime['.html'], 'Cache-Control': 'no-store' }); return res.end(html);
    }
    if (pathname === '/assets/data/uil.1780406240914.json' || pathname === '/assets/data/uil.json') {
      const content = await readSiteContent();
      const file = pathname.endsWith('uil.json') ? 'uil.json' : 'uil.1780406240914.json';
      const uil = JSON.parse(await fsp.readFile(path.join(publicDir, 'assets/data', file), 'utf8'));
      const transliteration = { А:'A', Б:'B', В:'V', Г:'G', Д:'D', Е:'E', Ё:'E', Ж:'ZH', З:'Z', И:'I', Й:'I', К:'K', Л:'L', М:'M', Н:'N', О:'O', П:'P', Р:'R', С:'S', Т:'T', У:'U', Ф:'F', Х:'H', Ц:'TS', Ч:'CH', Ш:'SH', Щ:'SHCH', Ъ:'', Ы:'Y', Ь:'', Э:'E', Ю:'YU', Я:'YA' };
      const toLatin = value => String(value).toUpperCase().replace(/[А-ЯЁ]/g, char => transliteration[char] ?? char).replace(/[^A-Z0-9 &.-]/g, '');
      uil.INPUT_Element_3_About_text3d_text = toLatin(content.brand);
      uil.INPUT_Element_4_About_text3d_text = toLatin(content.brand) + '\n' + toLatin(content.slogan);
      uil.INPUT_Element_20_CleanRoom_text3d_text = content.services.map(toLatin).join('\n');
      return json(res, uil);
    }
    if (pathname === '/assets/daily/wordmark.svg') {
      const content = await readSiteContent();
      const escapeXml = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
      const svg = (await fsp.readFile(path.join(publicDir, 'assets/daily/wordmark.svg'), 'utf8')).replaceAll('WEBCRAFT', escapeXml(content.brand));
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(svg) }); return res.end(svg);
    }
    if (pathname === '/assets/js/app.1780406240914.js') {
      const content = await readSiteContent();
      const c = content.contacts;
      let script = await fsp.readFile(path.join(publicDir, pathname.slice(1)), 'utf8');
      const summary = [['MAX', c.max], ['WHATSAPP', c.whatsapp], ['TELEGRAM', c.telegram], ['EMAIL', c.email]].filter(([, value]) => value).map(([label]) => label).join(' · ') || 'CONTACTS COMING SOON';
      script = script.replaceAll(JSON.stringify('CONTACTS COMING SOON'), JSON.stringify(summary))
        .replaceAll(JSON.stringify('MAX · WHATSAPP · TELEGRAM — CONTACTS COMING SOON'), JSON.stringify(summary));
      const defaults = JSON.parse(await fsp.readFile(path.join(root, 'data/site-content.json'), 'utf8'));
      const defaultAbout = `${defaults.brand}. ${defaults.slogan} We design and build websites and digital products for businesses in Russia.`;
      const currentAbout = `${content.brand}. ${content.slogan} We design and build websites and digital products for businesses in Russia.`;
      script = script.replaceAll(defaultAbout, currentAbout);
      const replacements = {
        'https://webcraft.invalid/max': c.max || '#contact',
        'https://webcraft.invalid/whatsapp': c.whatsapp || '#contact',
        'https://webcraft.invalid/telegram': c.telegram || '#contact',
        'https://webcraft.invalid/email': c.email ? 'mailto:' + c.email : '#contact'
      };
      for (const [from, to] of Object.entries(replacements)) script = script.replaceAll(JSON.stringify(from), JSON.stringify(to));
      res.writeHead(200, { 'Content-Type': mime['.js'], 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(script) }); return res.end(script);
    }
    if (pathname.startsWith('/api/assistant/') && req.method === 'POST') return await assistant(req, res, pathname.split('/').at(-1));
    const isUpload = pathname.startsWith('/uploads/');
    const uploadName = pathname.slice('/uploads/'.length);
    if (isUpload && (!/^[a-f0-9-]+\.(?:png|jpg|webp)$/.test(uploadName) || path.basename(uploadName) !== uploadName)) return json(res, { error: 'Forbidden' }, 403);
    if (isUpload && hasRemoteUploads) {
      const bytes = await readUpload(uploadName);
      if (!bytes) return json(res, { error: 'Resource not found', path: pathname }, 404);
      const contentType = mime['.' + uploadName.split('.').pop()] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': bytes.length, 'Cache-Control': 'public, max-age=31536000, immutable' });
      if (req.method === 'HEAD') return res.end();
      return res.end(bytes);
    }
    let file = isUpload ? path.join(uploadDir, uploadName) : path.resolve(publicDir, '.' + pathname);
    if (!isUpload && !file.startsWith(publicDir + path.sep) && file !== publicDir) return json(res, { error: 'Forbidden' }, 403);
    let stat;
    try { stat = await fsp.stat(file); } catch {}
    if (stat?.isDirectory()) { file = path.join(file, 'index.html'); try { stat = await fsp.stat(file); } catch { stat = null; } }
    if (!stat?.isFile()) {
      if (!path.extname(pathname) && !pathname.startsWith('/assets/') && !pathname.startsWith('/remote/')) {
        file = path.join(publicDir, 'index.html'); stat = await fsp.stat(file);
      } else { missing.set(pathname, (missing.get(pathname) || 0) + 1); return json(res, { error: 'Resource not found', path: pathname }, 404); }
    }
    const headers = { 'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
    const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
    let start = 0, end = stat.size - 1, status = 200;
    if (range) {
      start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
      end = range[1] && range[2] ? Math.min(Number(range[2]), end) : end;
      if (start > end || start >= stat.size) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end(); }
      status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
    }
    headers['Content-Length'] = end - start + 1;
    res.writeHead(status, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file, { start, end }).pipe(res);
  } catch (error) { if (!res.headersSent) json(res, { error: error.message }, error.statusCode || 500); else res.destroy(); }
});

// 原站 GameCenter 社区房间协议的本地实现，支持两端滚动、指针和详情同步。
const rooms = new Map();
function send(socket, event, data = {}) {
  if (socket.readyState === 1) socket.send(JSON.stringify({ ...data, _evt: event }));
}
function players(room) { return [...room.members].map(socket => ({ id: socket.playerId, data: socket.user || {} })); }
function leave(socket) {
  const room = socket.room;
  if (!room) return;
  room.members.delete(socket);
  for (const member of room.members) send(member, 'player_disconnect', { gcID: socket.playerId });
  if (room.host === socket.playerId && room.members.size) {
    const next = [...room.members][0]; room.host = next.playerId; send(next, 'become_host');
  }
  if (!room.members.size) rooms.delete(room.id);
  socket.room = null;
}
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024, perMessageDeflate: false });
wss.on('connection', (socket, request) => {
  // Reject cross-site browser WebSocket handshakes; non-browser clients may omit Origin.
  const origin = request.headers.origin;
  if (origin) {
    let originHost = '';
    try { originHost = new URL(origin).host.toLowerCase(); } catch {}
    if (!originHost || originHost !== String(request.headers.host || '').toLowerCase()) {
      socket.close(1008, 'Origin not allowed');
      return;
    }
  }
  socket.playerId = crypto.randomUUID();
  let messageWindowStarted = Date.now(), messageCount = 0;
  socket.on('message', (buffer, binary) => {
    // Bound per-connection event volume without changing normal interactive sync.
    const now = Date.now();
    if (now - messageWindowStarted >= 10000) { messageWindowStarted = now; messageCount = 0; }
    if (++messageCount > 1200) { socket.close(1008, 'Rate limit exceeded'); return; }
    const text = binary ? null : buffer.toString();
    if (text === 'ping') return socket.send('pong');
    if (!text) return;
    try {
      if (text.startsWith('binary:')) {
        if (!socket.room) return;
        const data = JSON.parse(text.slice(7));
        const payload = JSON.stringify(Array.isArray(data) ? data : [{ ...data, from: socket.playerId }]);
        for (const member of socket.room.members) if (member.readyState === 1) member.send(payload);
        return;
      }
      const data = JSON.parse(text), event = data._evt;
      if (event === 'findAny') {
        const type = typeof data.type === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(data.type) ? data.type : '';
        if (!type) return send(socket, 'findAny_response', { id: null, success: false });
        let room = !data.forceNewRoom && [...rooms.values()].find(r => r.type === type && r.members.size < r.max);
        if (!room) {
          if (rooms.size >= 1000) return send(socket, 'findAny_response', { id: null, success: false });
          room = { id: `${type}/${crypto.randomUUID()}`, type, members: new Set(), max: 2 };
          rooms.set(room.id, room);
          const pendingId = room.id;
          const expiry = setTimeout(() => {
            const pending = rooms.get(pendingId);
            if (pending && pending.members.size === 0) rooms.delete(pendingId);
          }, 30000);
          expiry.unref?.();
        }
        return send(socket, 'findAny_response', { id: room.id });
      }
      if (event === 'join' || event === 'watch') {
        if (typeof data.id !== 'string' || data.id.length > 160 || !/^[a-zA-Z0-9_-]{1,48}(?:\/[a-zA-Z0-9_-]{1,100})?$/.test(data.id)) {
          return send(socket, `${event}_response`, { success: false });
        }
        leave(socket);
        let room = rooms.get(data.id);
        if (!room) {
          if (rooms.size >= 1000) return send(socket, `${event}_response`, { success: false });
          room = { id: data.id, type: data.id.split('/')[0], members: new Set(), max: 2 };
          rooms.set(room.id, room);
        }
        if (room.members.size >= room.max) return send(socket, `${event}_response`, { success: false });
        const previous = [...room.members];
        socket.user = data.user || {}; socket.room = room; room.members.add(socket); room.host ||= socket.playerId;
        send(socket, `${event}_response`, { success: true, myID: socket.playerId, host: room.host === socket.playerId, players: players(room) });
        for (const member of previous) send(member, 'open_connection', { gcID: socket.playerId, data: socket.user });
        return;
      }
      if (event === 'leave') { leave(socket); return send(socket, 'leave_response', { success: true }); }
      if (event === 'update_user_data') {
        socket.user = data.data || {};
        for (const member of socket.room?.members || []) if (member !== socket) send(member, 'update_user_data', { data: { gcID: socket.playerId, data: socket.user } });
        return;
      }
      if (event === 'request_state' && socket.room) return send(socket, 'rebroadcast_players', { data: players(socket.room) });
      if (event === 'roomCount') return send(socket, 'roomCount_response', { count: rooms.get(data.roomId)?.members.size || 0 });
      if (['pin', 'unpin', 'broadcast', 'server_data', 'start_game', 'end_game'].includes(event)) {
        for (const member of socket.room?.members || []) send(member, event, data);
      }
    } catch (error) { send(socket, 'protocol_error', { message: error.message }); }
  });
  socket.on('close', () => leave(socket));
  socket.on('error', () => leave(socket));
});
async function startServer() {
  if (process.env.WEBCRAFT_REQUIRE_REMOTE_STORAGE === 'true') {
    await d1Query('SELECT 1 AS storage_ready');
    await cloudflareFetch(`/storage/kv/namespaces/${cloudflareKV}/keys?limit=1`);
  }
  server.listen(port, '0.0.0.0', () => console.log(`WEBCRAFT · сайт：http://localhost:${server.address().port}`));
}
startServer().catch(error => { console.error('WEBCRAFT startup failed:', error.message); process.exitCode = 1; });
