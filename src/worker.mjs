import { DurableObject } from "cloudflare:workers";

const DEFAULT_BRAND = "WEBCRAFT";
const DEFAULT_SLOGAN = "Сайты любой сложности. Дизайн, разработка и цифровые решения.";
const MIME_JSON = "application/json; charset=utf-8";

function response(body, status = 200, headers = {}) {
  const out = new Headers(headers);
  out.set("X-Content-Type-Options", "nosniff");
  out.set("Referrer-Policy", "strict-origin-when-cross-origin");
  out.set("X-Frame-Options", "DENY");
  out.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return new Response(body, { status, headers: out });
}
function json(data, status = 200) {
  return response(JSON.stringify(data), status, { "Content-Type": MIME_JSON, "Cache-Control": "no-store" });
}
async function readJson(request, maxBytes = 65536) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > maxBytes) throw Object.assign(new Error("Запрос слишком большой"), { status: 413 });
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) throw Object.assign(new Error("Запрос слишком большой"), { status: 413 });
  if (!text) return {};
  try { return JSON.parse(text); }
  catch { throw Object.assign(new Error("Некорректный JSON"), { status: 400 }); }
}
async function readContent(env) {
  const row = await env.CONTENT_DB.prepare("SELECT content_json, updated_at FROM site_content WHERE id = 1").first();
  if (!row?.content_json) throw new Error("В D1 отсутствует запись site_content");
  return { content: JSON.parse(row.content_json), updatedAt: row.updated_at };
}
function plainText(value) { return typeof value === "string" && !/[<>]/.test(value); }
function validLink(value, email = false) {
  if (typeof value !== "string" || value.length > 2048) return false;
  if (!value) return true;
  return email ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) : /^https:\/\//i.test(value);
}
function safeAsset(value) {
  return typeof value === "string" && value.length <= 2048 && !value.split("/").includes("..") &&
    (/^\/(?:assets|uploads)\/[a-zA-Z0-9_./-]+$/.test(value) || /^https:\/\//i.test(value));
}
function validateSiteContent(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Неверный формат данных");
  if (!plainText(data.brand) || !data.brand.trim() || data.brand.length > 60) throw new Error("Название бренда: от 1 до 60 символов");
  if (!plainText(data.slogan) || !data.slogan.trim() || data.slogan.length > 240) throw new Error("Описание: от 1 до 240 символов");
  if (!Array.isArray(data.services) || data.services.length > 30 || data.services.some(x => !plainText(x) || !x.trim() || x.length > 100)) throw new Error("Проверьте список услуг");
  const contacts = data.contacts || {};
  for (const key of ["max", "whatsapp", "telegram"]) if (!validLink(contacts[key] || "")) throw new Error("Ссылки контактов должны начинаться с https://");
  if (!validLink(contacts.email || "", true)) throw new Error("Некорректный email");
  if (!Array.isArray(data.studies) || data.studies.length < 1 || data.studies.length > 100) throw new Error("В портфолио должно быть от 1 до 100 проектов");
  const slugs = new Set();
  const studies = data.studies.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item) || !plainText(item.name) || !item.name.trim() || item.name.length > 100) throw new Error("У проекта должно быть название");
    if (typeof item.id !== "string" || !/^[a-zA-Z0-9_-]{2,100}$/.test(item.id)) throw new Error("Некорректный ID проекта");
    if (typeof item.slug !== "string" || !/^[a-z0-9-]{2,80}$/.test(item.slug) || slugs.has(item.slug)) throw new Error("Slug проекта должен быть уникальным и содержать латиницу, цифры и дефис");
    slugs.add(item.slug);
    if (!plainText(item.clientName || "") || (item.clientName || "").length > 100) throw new Error("Проверьте название клиента или концепта");
    if (!plainText(item.description) || item.description.length > 1200) throw new Error("Описание проекта слишком длинное");
    if (!plainText(item.tags) || item.tags.length > 200) throw new Error("Проверьте теги проекта");
    if (!/^#?[0-9a-f]{6}$/i.test(item.uiColor || "")) throw new Error("Цвет проекта должен быть в формате #RRGGBB");
    if (typeof item.completionDate !== "string" || !Number.isFinite(Date.parse(item.completionDate))) throw new Error("Проверьте дату проекта");
    if (!item.video || typeof item.video !== "object" || !safeAsset(item.video.thumbnail) || !safeAsset(item.video.url)) throw new Error("Укажите корректные URL обложки и медиа проекта");
    if (!item.projectLogo || typeof item.projectLogo !== "object" || !safeAsset(item.projectLogo.url) ||
        !Number.isFinite(item.projectLogo.width) || !Number.isFinite(item.projectLogo.height) ||
        item.projectLogo.width < 1 || item.projectLogo.width > 2000 || item.projectLogo.height < 1 || item.projectLogo.height > 2000) throw new Error("Укажите корректный логотип и его размеры");
    if (item.projectURL !== "#contact" && !validLink(item.projectURL || "")) throw new Error("Ссылка проекта должна быть https:// или #contact");
    return {
      id: item.id, name: item.name.trim(), slug: item.slug, description: item.description,
      clientName: (item.clientName || (data.brand + " / Концепт")).trim(),
      completionDate: item.completionDate, uiColor: item.uiColor, tags: item.tags.trim(),
      priority: index + 1, projectURL: item.projectURL || "#contact",
      projectLogo: { url: item.projectLogo.url, width: item.projectLogo.width, height: item.projectLogo.height },
      video: { url: item.video.url, thumbnail: item.video.thumbnail }
    };
  });
  return {
    brand: data.brand.trim(), slogan: data.slogan.trim(),
    contacts: { max: contacts.max || "", whatsapp: contacts.whatsapp || "", telegram: contacts.telegram || "", email: contacts.email || "" },
    services: data.services.map(x => x.trim()).filter(Boolean), studies
  };
}
function secureEqual(a, b) {
  const left = new TextEncoder().encode(a), right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}
async function recordAuthFailure(env, ip) {
  const now = Date.now();
  const row = await env.CONTENT_DB.prepare("SELECT window_start, count FROM admin_auth_failures WHERE ip = ?").bind(ip).first();
  if (!row || now - row.window_start >= 60000) {
    await env.CONTENT_DB.prepare(
      "INSERT INTO admin_auth_failures (ip, window_start, count) VALUES (?, ?, 1) ON CONFLICT(ip) DO UPDATE SET window_start = excluded.window_start, count = 1"
    ).bind(ip, now).run();
    return true;
  }
  if (row.count >= 20) return false;
  await env.CONTENT_DB.prepare("UPDATE admin_auth_failures SET count = count + 1 WHERE ip = ?").bind(ip).run();
  return true;
}
async function adminApi(request, env, pathname) {
  const expected = env.ADMIN_TOKEN || "";
  if (expected.length < 24) return json({ error: "Админ API не настроен: задайте ADMIN_TOKEN длиной не менее 24 символов" }, 503);
  const supplied = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!supplied || !secureEqual(expected, supplied)) {
    if (!await recordAuthFailure(env, ip)) return json({ error: "Слишком много неудачных попыток. Повторите через минуту." }, 429);
    return json({ error: "Неверный токен доступа" }, 401);
  }
  await env.CONTENT_DB.prepare("DELETE FROM admin_auth_failures WHERE ip = ?").bind(ip).run();
  if (pathname === "/api/admin/content" && request.method === "GET") {
    const { content } = await readContent(env);
    return json(content);
  }
  if (pathname === "/api/admin/content" && request.method === "PUT") {
    let normalized;
    try { normalized = validateSiteContent(await readJson(request, 512 * 1024)); }
    catch (error) { return json({ error: error.message }, error.status || 400); }
    const savedAt = new Date().toISOString();
    await env.CONTENT_DB.prepare(
      "INSERT INTO site_content (id, content_json, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET content_json = excluded.content_json, updated_at = excluded.updated_at"
    ).bind(JSON.stringify(normalized), savedAt).run();
    return json({ ok: true, savedAt });
  }
  if (pathname === "/api/admin/upload" && request.method === "POST") {
    let body;
    try { body = await readJson(request, 2600000); }
    catch (error) { return json({ error: error.message }, error.status || 400); }
    if (typeof body.data !== "string" || body.data.length > 2500000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.data)) return json({ error: "Некорректный файл" }, 400);
    let binary;
    try { binary = atob(body.data); } catch { return json({ error: "Некорректный файл" }, 400); }
    if (!binary.length || binary.length > 1800000) return json({ error: "Максимальный размер изображения — 1,8 МБ на бесплатном хранилище" }, 413);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    let ext, mimeType;
    if (bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v)) { ext = "png"; mimeType = "image/png"; }
    else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) { ext = "jpg"; mimeType = "image/jpeg"; }
    else if (bytes.length >= 12 && new TextDecoder().decode(bytes.slice(0,4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8,12)) === "WEBP") { ext = "webp"; mimeType = "image/webp"; }
    else return json({ error: "Поддерживаются только PNG, JPEG и WebP" }, 415);
    const id = crypto.randomUUID();
    await env.CONTENT_DB.prepare("INSERT INTO uploads (id, mime, data, created_at) VALUES (?, ?, ?, ?)").bind(id, mimeType, bytes.buffer, new Date().toISOString()).run();
    return json({ url: "/uploads/" + id + "." + ext, mime: mimeType });
  }
  return json({ error: "Метод не поддерживается" }, 405);
}
async function assistant(request, env, action) {
  const data = await readJson(request, 16 * 1024), now = Date.now();
  await env.CONTENT_DB.prepare("DELETE FROM assistant_threads WHERE updated_at < ?").bind(now - 3600000).run();
  if (action === "createThread") {
    const count = await env.CONTENT_DB.prepare("SELECT COUNT(*) AS count FROM assistant_threads WHERE updated_at >= ?").bind(now - 3600000).first();
    if ((count?.count || 0) >= 1000) return json({ error: "Слишком много активных сессий, попробуйте позже" }, 503);
    const id = crypto.randomUUID();
    await env.CONTENT_DB.prepare("INSERT INTO assistant_threads (id, query, project_json, updated_at) VALUES (?, '', NULL, ?)").bind(id, now).run();
    return json({ id });
  }
  if (typeof data.threadId !== "string" || data.threadId.length > 64) return json({ error: "Unknown thread" }, 404);
  const thread = await env.CONTENT_DB.prepare("SELECT id, query, project_json, updated_at FROM assistant_threads WHERE id = ?").bind(data.threadId).first();
  if (!thread || now - thread.updated_at > 3600000) return json({ error: "Unknown thread" }, 404);
  await env.CONTENT_DB.prepare("UPDATE assistant_threads SET updated_at = ? WHERE id = ?").bind(now, thread.id).run();
  if (action === "createMessage") {
    if (typeof data.content !== "string" || data.content.length > 500) return json({ error: "Запрос должен содержать не более 500 символов" }, 400);
    const query = data.content.trim();
    await env.CONTENT_DB.prepare("UPDATE assistant_threads SET query = ?, project_json = NULL, updated_at = ? WHERE id = ?").bind(query, now, thread.id).run();
    return json({ message: query });
  }
  if (action === "createRun") {
    const { content } = await readContent(env);
    const translations = [
      ["недвижимость","real estate"],["магазин","e-commerce"],["интернет-магазин","e-commerce"],
      ["корпоративный сайт","corporate"],["корпоративный","corporate"],["портфолио","portfolio"],
      ["автомобиль","automotive"],["авто","automotive"],["ресторан","restaurant"],["образование","education"],
      ["приложение","mobile app"],["мероприятие","event"],["услуги","digital service"],["лендинг","landing"],
      ["анимация","motion"],["色散","dispersion"],["星环","star ring"],["画廊","gallery"],["环绕","orbit"],
      ["弹弓","slingshot"],["光爆","genesis"],["玻璃","glass"],["动效","motion"],["交互","interaction"]
    ];
    let query = String(thread.query || "").toLowerCase();
    for (const [from,to] of translations) query = query.replaceAll(from, to);
    const stop = new Set(["the","and","for","looking","show","what","are","you","some","projects","can","please","для","или","это","как","мне","нужен","нужна","нужно","сайт","сайты","покажи","есть","под","при","над","без","чтобы","который","которая","которые"]);
    const terms = query.match(/[a-zа-яё0-9]+/gi)?.filter(x => x.length > 2 && !stop.has(x)) || [];
    const ranked = content.studies.map(project => {
      const fields = (project.name + " " + project.clientName + " " + project.tags + " " + project.description).toLowerCase();
      const score = terms.reduce((n,term) => n + (fields.includes(term) ? (project.name.toLowerCase().includes(term) ? 5 : 1) : 0), 0);
      return { project, score };
    }).sort((a,b) => b.score - a.score || a.project.priority - b.project.priority);
    const selected = ranked[0]?.project;
    if (!selected) return json({ error: "Проекты пока не добавлены" }, 404);
    await env.CONTENT_DB.prepare("UPDATE assistant_threads SET project_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(selected), now, thread.id).run();
    return json({ slug: selected.slug });
  }
  if (action === "listMessage") {
    const selected = thread.project_json ? JSON.parse(thread.project_json) : null;
    return json({ text: selected?.description || "Посмотрите демонстрационные концепты WEBCRAFT." });
  }
  return json({ error: "Unsupported operation" }, 404);
}
function escapeHtml(value) { return String(value).replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c])); }
function escapeXml(value) { return String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&apos;" }[c])); }
function toLatin(value) {
  const map = { А:"A",Б:"B",В:"V",Г:"G",Д:"D",Е:"E",Ё:"E",Ж:"ZH",З:"Z",И:"I",Й:"I",К:"K",Л:"L",М:"M",Н:"N",О:"O",П:"P",Р:"R",С:"S",Т:"T",У:"U",Ф:"F",Х:"H",Ц:"TS",Ч:"CH",Ш:"SH",Щ:"SHCH",Ъ:"",Ы:"Y",Ь:"",Э:"E",Ю:"YU",Я:"YA" };
  return String(value).toUpperCase().replace(/[А-ЯЁ]/g, c => map[c] ?? c).replace(/[^A-Z0-9 &.-]/g, "");
}
function contentResponse(body, type = MIME_JSON, cache = "no-store") {
  return response(body, 200, { "Content-Type": type, "Cache-Control": cache });
}
async function dynamicApp(request, env, ctx, content, updatedAt) {
  const url = new URL(request.url);
  const cacheKey = new Request(url.origin + "/__webcraft-cache/app.js/" + encodeURIComponent(updatedAt));
  const cached = await caches.default.match(cacheKey);
  if (cached) return cached;
  const asset = await env.ASSETS.fetch(new URL("/assets/js/app.1780406240914.js", request.url));
  if (!asset.ok) return asset;
  let script = await asset.text();
  const c = content.contacts || {};
  const summary = [["MAX",c.max],["WHATSAPP",c.whatsapp],["TELEGRAM",c.telegram],["EMAIL",c.email]].filter(([,v]) => v).map(([label]) => label).join(" · ") || "CONTACTS COMING SOON";
  const defaultAbout = DEFAULT_BRAND + ". " + DEFAULT_SLOGAN + " We design and build websites and digital products for businesses in Russia.";
  const currentAbout = content.brand + ". " + content.slogan + " We design and build websites and digital products for businesses in Russia.";
  const replacements = new Map([
    [JSON.stringify("CONTACTS COMING SOON"), JSON.stringify(summary)],
    [JSON.stringify("MAX · WHATSAPP · TELEGRAM — CONTACTS COMING SOON"), JSON.stringify(summary)],
    [defaultAbout, currentAbout],
    [JSON.stringify("https://webcraft.invalid/max"), JSON.stringify(c.max || "#contact")],
    [JSON.stringify("https://webcraft.invalid/whatsapp"), JSON.stringify(c.whatsapp || "#contact")],
    [JSON.stringify("https://webcraft.invalid/telegram"), JSON.stringify(c.telegram || "#contact")],
    [JSON.stringify("https://webcraft.invalid/email"), JSON.stringify(c.email ? "mailto:" + c.email : "#contact")]
  ]);
  const escaped = Array.from(replacements.keys()).map(value => value.replace(/[|\\{}()[\]^$+*?.]/g, "\\  let script = await asset.text();
  const c = content.contacts || {};
  const summary = [["MAX",c.max],["WHATSAPP",c.whatsapp],["TELEGRAM",c.telegram],["EMAIL",c.email]].filter(([,v]) => v).map(([label]) => label).join(" · ") || "CONTACTS COMING SOON";
  script = script.replaceAll(JSON.stringify("CONTACTS COMING SOON"), JSON.stringify(summary))
    .replaceAll(JSON.stringify("MAX · WHATSAPP · TELEGRAM — CONTACTS COMING SOON"), JSON.stringify(summary));
  const defaultAbout = DEFAULT_BRAND + ". " + DEFAULT_SLOGAN + " We design and build websites and digital products for businesses in Russia.";
  const currentAbout = content.brand + ". " + content.slogan + " We design and build websites and digital products for businesses in Russia.";
  script = script.replaceAll(defaultAbout, currentAbout);
  const replacements = {
    "https://webcraft.invalid/max": c.max || "#contact",
    "https://webcraft.invalid/whatsapp": c.whatsapp || "#contact",
    "https://webcraft.invalid/telegram": c.telegram || "#contact",
    "https://webcraft.invalid/email": c.email ? "mailto:" + c.email : "#contact"
  };
  for (const [from,to] of Object.entries(replacements)) script = script.replaceAll(JSON.stringify(from), JSON.stringify(to));"));
  script = script.replace(new RegExp(escaped.join("|"), "g"), match => replacements.get(match));
  const result = contentResponse(script, "text/javascript; charset=utf-8", "public, max-age=300");
  ctx.waitUntil(caches.default.put(cacheKey, result.clone()));
  return result;
}
function validRoomId(value) {
  return typeof value === "string" && value.length <= 160 && /^[a-zA-Z0-9_-]{1,48}(?:\/[a-zA-Z0-9_-]{1,100})?$/.test(value);
}

export class GameCenter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sessions = new Map();
    this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, type TEXT NOT NULL, host TEXT, created_at INTEGER NOT NULL)");
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = ws.deserializeAttachment();
      if (attachment) this.sessions.set(ws, attachment);
    }
  }
  roomSockets(roomId) {
    return this.ctx.getWebSockets().filter(ws => ws.deserializeAttachment()?.roomId === roomId);
  }
  roomPlayers(roomId) {
    return this.roomSockets(roomId).map(ws => {
      const a = ws.deserializeAttachment() || {};
      return { id: a.id, data: a.user || {} };
    });
  }
  send(ws, event, data = {}) {
    if (ws.readyState === 1) {
      try { ws.send(JSON.stringify({ ...data, _evt: event })); } catch {}
    }
  }
  sendRoom(roomId, event, data = {}) {
    for (const ws of this.roomSockets(roomId)) this.send(ws, event, data);
  }
  leave(ws) {
    const attachment = ws.deserializeAttachment() || {};
    const roomId = attachment.roomId;
    if (!roomId) return;
    const remaining = this.roomSockets(roomId).filter(member => member !== ws);
    for (const member of remaining) this.send(member, "player_disconnect", { gcID: attachment.id });
    const row = this.ctx.storage.sql.exec("SELECT host FROM rooms WHERE id = ?", roomId).toArray()[0];
    if (row?.host === attachment.id && remaining.length) {
      const next = remaining[0].deserializeAttachment();
      this.ctx.storage.sql.exec("UPDATE rooms SET host = ? WHERE id = ?", next.id, roomId);
      this.send(remaining[0], "become_host");
    }
    if (!remaining.length) this.ctx.storage.sql.exec("DELETE FROM rooms WHERE id = ?", roomId);
    attachment.roomId = null;
    attachment.host = false;
    ws.serializeAttachment(attachment);
    this.sessions.set(ws, attachment);
  }
  async fetch(request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const origin = request.headers.get("Origin");
    if (origin) {
      let host = "";
      try { host = new URL(origin).host.toLowerCase(); } catch {}
      if (!host || host !== (request.headers.get("Host") || new URL(request.url).host).toLowerCase()) return new Response("Origin not allowed", { status: 403 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    const attachment = { id: crypto.randomUUID(), roomId: null, user: {}, windowStarted: Date.now(), messageCount: 0 };
    server.serializeAttachment(attachment);
    this.sessions.set(server, attachment);
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, message) {
    const attachment = ws.deserializeAttachment();
    if (!attachment) return ws.close(1008, "Missing session");
    const now = Date.now();
    if (now - attachment.windowStarted >= 10000) { attachment.windowStarted = now; attachment.messageCount = 0; }
    if (++attachment.messageCount > 1200) { ws.serializeAttachment(attachment); return ws.close(1008, "Rate limit exceeded"); }
    ws.serializeAttachment(attachment);
    const text = typeof message === "string" ? message : (message instanceof ArrayBuffer ? new TextDecoder().decode(message) : "");
    if (text === "ping") return ws.send("pong");
    if (!text || text.length > 256 * 1024) return;
    try {
      if (text.startsWith("binary:")) {
        if (!attachment.roomId) return;
        const data = JSON.parse(text.slice(7));
        const payload = JSON.stringify(Array.isArray(data) ? data : [{ ...data, from: attachment.id }]);
        for (const member of this.roomSockets(attachment.roomId)) if (member.readyState === 1) member.send(payload);
        return;
      }
      const data = JSON.parse(text), event = data._evt;
      if (event === "findAny") {
        const type = typeof data.type === "string" && /^[a-zA-Z0-9_-]{1,48}$/.test(data.type) ? data.type : "";
        if (!type) return this.send(ws, "findAny_response", { id: null, success: false });
        const now = Date.now();
        const candidates = this.ctx.storage.sql.exec("SELECT id, created_at FROM rooms WHERE type = ? ORDER BY created_at ASC", type).toArray();
        let room = null;
        if (!data.forceNewRoom) {
          for (const candidate of candidates) {
            const members = this.roomSockets(candidate.id);
            if (!members.length && now - candidate.created_at > 30000) {
              this.ctx.storage.sql.exec("DELETE FROM rooms WHERE id = ?", candidate.id);
              continue;
            }
            if (members.length < 2) { room = candidate; break; }
          }
        }
        if (!room) {
          const count = this.ctx.storage.sql.exec("SELECT COUNT(*) AS count FROM rooms").toArray()[0]?.count || 0;
          if (count >= 1000) return this.send(ws, "findAny_response", { id: null, success: false });
          const id = type + "/" + crypto.randomUUID();
          this.ctx.storage.sql.exec("INSERT INTO rooms (id, type, host, created_at) VALUES (?, ?, NULL, ?)", id, type, now);
          room = { id };
        }
        return this.send(ws, "findAny_response", { id: room.id });
      }
      if (event === "join" || event === "watch") {
        if (!validRoomId(data.id)) return this.send(ws, event + "_response", { success: false });
        this.leave(ws);
        let room = this.ctx.storage.sql.exec("SELECT id, host FROM rooms WHERE id = ?", data.id).toArray()[0];
        if (!room) {
          const count = this.ctx.storage.sql.exec("SELECT COUNT(*) AS count FROM rooms").toArray()[0]?.count || 0;
          if (count >= 1000) return this.send(ws, event + "_response", { success: false });
          this.ctx.storage.sql.exec("INSERT INTO rooms (id, type, host, created_at) VALUES (?, ?, NULL, ?)", data.id, data.id.split("/")[0], Date.now());
          room = { id: data.id, host: null };
        }
        const previous = this.roomSockets(data.id);
        if (previous.length >= 2) return this.send(ws, event + "_response", { success: false });
        attachment.roomId = data.id;
        attachment.user = data.user && typeof data.user === "object" ? data.user : {};
        const host = room.host || attachment.id;
        this.ctx.storage.sql.exec("UPDATE rooms SET host = ? WHERE id = ?", host, data.id);
        ws.serializeAttachment(attachment);
        this.sessions.set(ws, attachment);
        this.send(ws, event + "_response", { success: true, myID: attachment.id, host: host === attachment.id, players: this.roomPlayers(data.id) });
        for (const member of previous) this.send(member, "open_connection", { gcID: attachment.id, data: attachment.user });
        return;
      }
      if (event === "leave") { this.leave(ws); return this.send(ws, "leave_response", { success: true }); }
      if (event === "update_user_data") {
        attachment.user = data.data && typeof data.data === "object" ? data.data : {};
        ws.serializeAttachment(attachment);
        for (const member of this.roomSockets(attachment.roomId || "")) {
          if (member !== ws) this.send(member, "update_user_data", { data: { gcID: attachment.id, data: attachment.user } });
        }
        return;
      }
      if (event === "request_state" && attachment.roomId) return this.send(ws, "rebroadcast_players", { data: this.roomPlayers(attachment.roomId) });
      if (event === "roomCount") return this.send(ws, "roomCount_response", { count: data.roomId ? this.roomSockets(data.roomId).length : 0 });
      if (["pin","unpin","broadcast","server_data","start_game","end_game"].includes(event)) this.sendRoom(attachment.roomId || "", event, data);
    } catch (error) {
      this.send(ws, "protocol_error", { message: error.message });
    }
  }
  webSocketClose(ws, code, reason) {
    this.leave(ws);
    if (code >= 1000 && code < 5000 && ![1004,1005,1006,1015].includes(code)) ws.close(code, reason);
    else ws.close();
    this.sessions.delete(ws);
  }
  webSocketError(ws) { this.leave(ws); this.sessions.delete(ws); }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), pathname = url.pathname;
    try {
      if (pathname === "/ws") {
        if (request.method !== "GET") return response("Method not allowed", 405);
        if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return response("Expected WebSocket", 426);
        const id = ctx.exports.GameCenter.idFromName("webcraft-sync");
        return ctx.exports.GameCenter.get(id).fetch(request);
      }
      if (pathname === "/__health") return json({ ok: true, storage: "D1", websocket: "Durable Objects" });
      if (pathname.startsWith("/api/admin/")) return await adminApi(request, env, pathname);
      if (pathname.startsWith("/api/assistant/") && request.method === "POST") return await assistant(request, env, pathname.split("/").at(-1));
      if (pathname.startsWith("/uploads/")) {
        const match = pathname.match(/^\/uploads\/([a-f0-9-]{36})\.(png|jpg|webp)$/);
        if (!match) return json({ error: "Forbidden" }, 403);
        const row = await env.CONTENT_DB.prepare("SELECT mime, data FROM uploads WHERE id = ?").bind(match[1]).first();
        if (!row) return json({ error: "Resource not found" }, 404);
        return response(row.data, 200, { "Content-Type": row.mime, "Cache-Control": "public, max-age=31536000, immutable" });
      }
      if (pathname.startsWith("/remote/cms/")) {
        const { content } = await readContent(env);
        if (/^\/remote\/cms\/projects-(?:dev|latest)\.json$/.test(pathname)) return json(content.studies);
        if (/^\/remote\/cms\/services-(?:dev|latest)\.json$/.test(pathname)) return json(content.services);
        if (/^\/remote\/cms\/metadata-(?:dev|latest)\.json$/.test(pathname)) {
          const social = { url: "/assets/daily/hero.jpg" };
          return json({ title: content.brand, description: content.slogan, ogImage: social, twitterImage: social });
        }
        if (/^\/remote\/cms\/contact-(?:dev|latest)\.json$/.test(pathname)) {
          const c = content.contacts || {};
          const links = [["MAX",c.max],["WhatsApp",c.whatsapp],["Telegram",c.telegram],["Email",c.email ? "mailto:" + c.email : ""]].filter(([,link]) => link);
          return json({ links: links.length ? links.map(([title,link]) => ({ title, url: link })) : [{ title: "WEBCRAFT", url: "#contact" }] });
        }
        return json({ error: "Resource not found" }, 404);
      }
      if (pathname === "/" || pathname === "/index.html") {
        const { content } = await readContent(env);
        const asset = await env.ASSETS.fetch(new URL("/index.html", request.url));
        if (!asset.ok) return asset;
        const html = (await asset.text()).replaceAll(DEFAULT_BRAND, escapeHtml(content.brand)).replaceAll(DEFAULT_SLOGAN, escapeHtml(content.slogan));
        return contentResponse(html, "text/html; charset=utf-8");
      }
      if (pathname === "/assets/data/uil.1780406240914.json" || pathname === "/assets/data/uil.json") {
        const { content } = await readContent(env);
        const assetPath = pathname.endsWith("uil.json") ? "/assets/data/uil.json" : "/assets/data/uil.1780406240914.json";
        const asset = await env.ASSETS.fetch(new URL(assetPath, request.url));
        if (!asset.ok) return asset;
        const uil = await asset.json();
        uil.INPUT_Element_3_About_text3d_text = toLatin(content.brand);
        uil.INPUT_Element_4_About_text3d_text = toLatin(content.brand) + "\n" + toLatin(content.slogan);
        uil.INPUT_Element_20_CleanRoom_text3d_text = content.services.map(toLatin).join("\n");
        return json(uil);
      }
      if (pathname === "/assets/daily/wordmark.svg") {
        const { content } = await readContent(env);
        const asset = await env.ASSETS.fetch(new URL(pathname, request.url));
        if (!asset.ok) return asset;
        return contentResponse((await asset.text()).replaceAll(DEFAULT_BRAND, escapeXml(content.brand)), "image/svg+xml");
      }
      if (pathname === "/assets/js/app.1780406240914.js") {
        const { content, updatedAt } = await readContent(env);
        return await dynamicApp(request, env, ctx, content, updatedAt);
      }
      if (pathname === "/admin" || pathname.startsWith("/admin/")) {
        const asset = await env.ASSETS.fetch(request);
        const headers = new Headers(asset.headers);
        headers.set("X-Robots-Tag", "noindex, nofollow");
        return response(asset.body, asset.status, headers);
      }
      return env.ASSETS.fetch(request);
    } catch (error) {
      return json({ error: error?.message || "Internal error" }, error?.status || 500);
    }
  }
};
