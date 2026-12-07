import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reference = path.join(root, 'vendor/activetheory');
const source = reference;
const publicDir = path.join(root, 'public');
const report = JSON.parse(await fs.readFile(path.join(root, '.artifacts/adaptation-manifest.json')));
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const app = await fs.readFile(path.join(publicDir, 'assets/js/app.1780406240914.js'), 'utf8');
assert.equal(sha(app), report.runtimeSHA256);
for (const legacy of ['Daily Design', 'DAILY DESIGN', 'https://github.com/Snychng', 'Active Theory', 'activetheory', 'active-theory', 'active_theory', 'hello@activetheory.net', 'jobs.lever.co/activetheory', 'instagram.com/activetheory', 'Cannes Lions', 'Awwwards', 'Golden Globe', '126 FWA']) assert.ok(!app.includes(legacy), `Старый бренд или контакт остался в runtime: ${legacy}`);
const generatedHtml = await fs.readFile(path.join(publicDir, 'index.html'), 'utf8');
assert.ok(generatedHtml.includes('<html lang="ru">'));
assert.ok(generatedHtml.includes('WEBCRAFT'));
assert.ok(!generatedHtml.includes('Daily Design'));
const webManifest = JSON.parse(await fs.readFile(path.join(publicDir, 'assets/meta/manifest.json'), 'utf8'));
assert.equal(webManifest.name, 'WEBCRAFT');
assert.equal(webManifest.short_name, 'WEBCRAFT');
const files = await fs.readdir(path.join(source, 'modules'));
for (const module of report.preservedModules) {
  const original = (await fs.readFile(path.join(source, 'modules', files.find(file => file.endsWith(`-${module.name}.js`))), 'utf8')).trim();
  assert.ok(app.includes(original), module.name);
}
// 原版的全部相机、网格变换、粒子行为、材质参数与文字动画样式均逐字段比较。
const originalUIL = JSON.parse(await fs.readFile(path.join(source, 'uil.1780406240914.json')));
const brandedUIL = JSON.parse(await fs.readFile(path.join(publicDir, 'assets/data/uil.1780406240914.json')));
const allowed = new Set(report.contentFields.map(field => field.key));
function verifyMotionFields(candidate) {
  assert.deepEqual(Object.keys(candidate), Object.keys(originalUIL));
  let count = 0;
  for (const key of Object.keys(originalUIL)) {
    if (allowed.has(key)) continue;
    assert.deepEqual(candidate[key], originalUIL[key], key); count++;
  }
  return count;
}
// 检查器必须拒绝被改动的相机参数，不只是接受自己的输出。
const invalidUIL = structuredClone(brandedUIL);
const cameraKey = Object.keys(originalUIL).find(key => key.startsWith('CAMERA_'));
invalidUIL[cameraKey] = [9, 9, 9];
assert.throws(() => verifyMotionFields(invalidUIL));
const preservedFields = verifyMotionFields(brandedUIL);
assert.equal(sha(await fs.readFile(path.join(publicDir, 'assets/shaders/compiled.vs'))), report.shaders.sha256);
const projects = JSON.parse(await fs.readFile(path.join(publicDir, 'remote/cms/projects-dev.json')));
assert.equal(projects.length, 14); assert.equal(new Set(projects.map(p => p.slug)).size, 14); assert.equal(new Set(projects.map(p => p.clientName)).size, 14, 'концепты должны иметь разные названия'); for (const project of projects) assert.match(project.clientName, /концепт/i, 'демонстрационные проекты должны быть явно обозначены как концепты');
assert.equal(new Set(projects.map(p => p.video.url)).size, 14, '当前卡片媒体标识必须独立');
for (const project of projects) {
  assert.equal(project.projectURL, '#contact');
  for (const url of [project.video.url, project.video.thumbnail, project.projectLogo.url]) {
    if (url.startsWith('/')) assert.ok((await fs.stat(path.join(publicDir, url.slice(1)))).isFile(), url);
    else assert.match(url, /^https:\/\//, url);
    assert.ok(!/\.mp4|remote\/media/.test(url));
  }
}
for (const filename of ['scripts/build.mjs', 'scripts/server.mjs', 'public/assets/js/app.1780406240914.js']) execFileSync(process.execPath, ['--check', path.join(root, filename)]);
const base = process.env.PREVIEW_URL || 'http://localhost:4199';
const homepage = await fetch(base + '/');
assert.equal(homepage.status, 200);
assert.equal(homepage.headers.get('x-content-type-options'), 'nosniff');
assert.equal(homepage.headers.get('x-frame-options'), 'DENY');
assert.equal(homepage.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
assert.equal((await fetch(base + '/work/brand-experience')).status, 200);
const response = await fetch(base + '/assets/geometry/daily/monogram-home.json'); assert.equal(response.status, 200);
assert.ok((await response.json()).position.length > 1000);
const referenceShader = await fetch(base + '/assets/shaders/compiled.vs'); assert.equal(sha(Buffer.from(await referenceShader.arrayBuffer())), report.shaders.sha256);
const worker = await fetch(base + '//assets/geometry/home/jellyfish.bin', { headers: { Range: 'bytes=0-63' } });
assert.equal(worker.status, 206); assert.equal((await worker.arrayBuffer()).byteLength, 64);
const post = async (action, data) => {
  const r = await fetch(base + '/api/assistant/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  assert.equal(r.status, 200); return r.json();
};
const { id } = await post('createThread');
await post('createMessage', { threadId: id, content: 'Brand Experience' });
const oversizedQuery = await fetch(base + '/api/assistant/createMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ threadId: id, content: 'x'.repeat(501) }) });
assert.equal(oversizedQuery.status, 400);
assert.equal((await post('createRun', { threadId: id } )).slug, 'brand-experience');
assert.ok((await post('listMessage', { threadId: id })).text.length > 30);

// Проверка панели администратора и защищённого API; тестовые изменения откатываются.
const adminToken = process.env.WEBCRAFT_ADMIN_TOKEN;
assert.ok(adminToken && adminToken.length >= 24, 'test token is required');
const adminPage = await fetch(base + '/admin/');
assert.equal(adminPage.status, 200);
assert.equal(adminPage.headers.get('x-robots-tag'), 'noindex, nofollow');
assert.match(await adminPage.text(), /Панель управления/);
const robots = await fetch(base + '/robots.txt');
assert.equal(robots.status, 200);
assert.match(robots.headers.get('content-type'), /text\/plain/);
assert.match(await robots.text(), /Disallow: \/admin\//);
assert.match(await robots.text(), /Disallow: \/api\//);
const unauthorized = await fetch(base + '/api/admin/content');
assert.equal(unauthorized.status, 401);
const adminHeaders = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken };
const adminRead = await fetch(base + '/api/admin/content', { headers: adminHeaders });
assert.equal(adminRead.status, 200);
const originalContent = await adminRead.json();
const testContent = structuredClone(originalContent);
testContent.brand += ' ТЕСТ';
testContent.slogan += ' ТЕСТ';
testContent.contacts.max = 'https://max.ru/webcraft_test';
testContent.contacts.whatsapp = 'https://wa.me/79990000000';
testContent.contacts.telegram = 'https://t.me/webcraft_test';
testContent.contacts.email = 'test@example.com';
try {
  const saved = await fetch(base + '/api/admin/content', { method: 'PUT', headers: adminHeaders, body: JSON.stringify(testContent) });
  assert.equal(saved.status, 200);
  assert.equal((await fetch(base + '/remote/cms/projects-dev.json').then(r => r.json())).length, originalContent.studies.length);
  const liveContacts = await fetch(base + '/remote/cms/contact-dev.json').then(r => r.json());
  const liveContactJSON = JSON.stringify(liveContacts);
  for (const link of ['https://max.ru/webcraft_test', 'https://wa.me/79990000000', 'https://t.me/webcraft_test', 'mailto:test@example.com']) assert.ok(liveContactJSON.includes(link));
  assert.ok((await fetch(base + '/').then(r => r.text())).includes('WEBCRAFT ТЕСТ'));
  const liveUIL = await fetch(base + '/assets/data/uil.1780406240914.json').then(r => r.json());
  assert.ok(liveUIL.INPUT_Element_3_About_text3d_text.includes('WEBCRAFT TEST'));
  assert.ok(liveUIL.INPUT_Element_4_About_text3d_text.includes('TEST'));
  assert.ok(liveUIL.INPUT_Element_20_CleanRoom_text3d_text.includes('RAZRABOTKA'));
  assert.ok((await fetch(base + '/assets/daily/wordmark.svg').then(r => r.text())).includes('WEBCRAFT TEST'));
  const liveScript = await fetch(base + '/assets/js/app.1780406240914.js').then(r => r.text());
  for (const link of ['https://max.ru/webcraft_test', 'https://wa.me/79990000000', 'https://t.me/webcraft_test', 'mailto:test@example.com']) assert.ok(liveScript.includes(link));
  assert.ok(liveScript.includes('Сайты любой сложности. Дизайн, разработка и цифровые решения. ТЕСТ'));
} finally {
  const restored = await fetch(base + '/api/admin/content', { method: 'PUT', headers: adminHeaders, body: JSON.stringify(originalContent) });
  assert.equal(restored.status, 200);
}
const upload = await fetch(base + '/api/admin/upload', { method: 'POST', headers: adminHeaders, body: JSON.stringify({ name: 'test.png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=' }) });
assert.equal(upload.status, 200);
const uploaded = await upload.json();
assert.match(uploaded.url, /^\/uploads\/[a-f0-9-]+\.png$/);
assert.equal((await fetch(base + uploaded.url)).status, 200);

// Invalid admin content must be a client error and must not overwrite saved data.
const invalidContent = structuredClone(originalContent);
invalidContent.brand = '<script>alert(1)</script>';
const invalidSave = await fetch(base + '/api/admin/content', { method: 'PUT', headers: adminHeaders, body: JSON.stringify(invalidContent) });
assert.equal(invalidSave.status, 400);
const invalidProject = structuredClone(originalContent);
invalidProject.studies[0].clientName = '<script>alert(1)</script>';
assert.equal((await fetch(base + '/api/admin/content', { method: 'PUT', headers: adminHeaders, body: JSON.stringify(invalidProject) })).status, 400);
const malformedSave = await fetch(base + '/api/admin/content', { method: 'PUT', headers: adminHeaders, body: '{' });
assert.equal(malformedSave.status, 400);
assert.deepEqual(await fetch(base + '/api/admin/content', { headers: adminHeaders }).then(r => r.json()), originalContent);

// Same-origin WebSocket connections remain available; cross-origin browser handshakes are rejected.
async function websocketClose(origin, closeOnOpen = false) {
  return await new Promise((resolve, reject) => {
    const socket = new WebSocket(base.replace(/^http/, 'ws') + '/ws', { headers: { Origin: origin } });
    let opened = false;
    const timeout = setTimeout(() => { socket.terminate(); reject(new Error('WebSocket test timed out')); }, 5000);
    socket.on('open', () => { opened = true; if (closeOnOpen) socket.close(1000); });
    socket.on('close', code => { clearTimeout(timeout); resolve({ opened, code }); });
    socket.on('error', error => { if (!opened) { clearTimeout(timeout); reject(error); } });
  });
}
const allowedSocket = await websocketClose(base, true);
assert.equal(allowedSocket.opened, true);
assert.equal(allowedSocket.code, 1000);
const blockedSocket = await websocketClose('https://attacker.example');
assert.equal(blockedSocket.code, 1008);

// Exercise the two-peer room handshake and broadcast path used by synchronized sessions.
const connectSocket = () => new Promise((resolve, reject) => {
  const socket = new WebSocket(base.replace(/^http/, 'ws') + '/ws', { headers: { Origin: base } });
  const timeout = setTimeout(() => { socket.terminate(); reject(new Error('WebSocket open timed out')); }, 5000);
  socket.once('open', () => { clearTimeout(timeout); resolve(socket); });
  socket.once('error', error => { clearTimeout(timeout); reject(error); });
});
const waitEvent = (socket, event) => new Promise((resolve, reject) => {
  const timeout = setTimeout(() => { socket.off('message', onMessage); reject(new Error('WebSocket event timed out: ' + event)); }, 5000);
  const onMessage = buffer => {
    let message; try { message = JSON.parse(buffer.toString()); } catch { return; }
    if (message._evt !== event) return;
    clearTimeout(timeout); socket.off('message', onMessage); resolve(message);
  };
  socket.on('message', onMessage);
});
const peerA = await connectSocket(), peerB = await connectSocket();
try {
  peerA.send(JSON.stringify({ _evt: 'findAny', type: 'webcraft-check' }));
  peerB.send(JSON.stringify({ _evt: 'findAny', type: 'webcraft-check' }));
  const [roomA, roomB] = await Promise.all([waitEvent(peerA, 'findAny_response'), waitEvent(peerB, 'findAny_response')]);
  assert.equal(roomA.id, roomB.id);
  peerA.send(JSON.stringify({ _evt: 'join', id: roomA.id, user: { label: 'A' } }));
  peerB.send(JSON.stringify({ _evt: 'join', id: roomA.id, user: { label: 'B' } }));
  const [joinedA, joinedB] = await Promise.all([waitEvent(peerA, 'join_response'), waitEvent(peerB, 'join_response')]);
  assert.equal(joinedA.success, true); assert.equal(joinedB.success, true);
  peerA.send(JSON.stringify({ _evt: 'broadcast', value: 'webcraft-sync-check' }));
  const broadcast = await waitEvent(peerB, 'broadcast');
  assert.equal(broadcast.value, 'webcraft-sync-check');
} finally {
  peerA.close(); peerB.close();
}
for (let i = 0; i < 20; i++) {
  const failed = await fetch(base + '/api/admin/content', { headers: { Authorization: 'Bearer invalid-token' } });
  assert.equal(failed.status, 401);
}
const throttled = await fetch(base + '/api/admin/content', { headers: { Authorization: 'Bearer invalid-token' } });
assert.equal(throttled.status, 429);
assert.equal((await fetch(base + '/api/admin/content', { headers: adminHeaders })).status, 200);
await fs.writeFile(path.join(root, '.artifacts/static-verification.json'), JSON.stringify({ passed: true, preservedModules: report.preservedModules.length, preservedUILFields: preservedFields, replacedContentFields: allowed.size, shadersIdentical: true, projectMedia: 14, services: ['deep-link', 'geometry', 'shader-readback', 'worker-range', 'local-search'] }, null, 2));
console.log(`通过：${report.preservedModules.length} 个原版模块、${preservedFields} 项原版参数、GLSL 回读、14 项媒体、深链接、worker 资源与本地检索。`);
