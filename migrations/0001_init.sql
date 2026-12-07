-- WEBCRAFT Cloudflare D1 schema
-- Apply once with: npx wrangler d1 migrations apply webcraft-content --remote

CREATE TABLE IF NOT EXISTS site_content (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  content_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  token TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS uploads (
  filename TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  body_b64 TEXT NOT NULL,
  created_at TEXT NOT NULL
);
