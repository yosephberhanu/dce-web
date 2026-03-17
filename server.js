const path = require("path");
const express = require("express");
const cors = require("cors");
const Database = require("better-sqlite3");

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "data.sqlite");

const app = express();

app.use(cors());
app.use(express.json({ limit: "2mb" }));

// Serve the existing static frontend (index.html, css/, js/)
app.use(express.static(__dirname));

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS responses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_submission_id TEXT NOT NULL UNIQUE,
    client_id TEXT,
    created_at TEXT,
    received_at TEXT NOT NULL DEFAULT (datetime('now')),
    payload_json TEXT NOT NULL
  );
`);

const insertResponse = db.prepare(`
  INSERT INTO responses (client_submission_id, client_id, created_at, payload_json)
  VALUES (@client_submission_id, @client_id, @created_at, @payload_json)
`);

const countResponses = db.prepare(`SELECT COUNT(*) AS n FROM responses`);
const listResponses = db.prepare(`
  SELECT id, client_submission_id, client_id, created_at, received_at, payload_json
  FROM responses
  ORDER BY id DESC
  LIMIT @limit OFFSET @offset
`);
const listAllResponses = db.prepare(`
  SELECT id, client_submission_id, client_id, created_at, received_at, payload_json
  FROM responses
  ORDER BY id DESC
`);

function normalizeSubmission(body) {
  const client_submission_id = String(body.client_submission_id || "").trim();
  if (!client_submission_id) {
    const err = new Error("client_submission_id is required");
    err.statusCode = 400;
    throw err;
  }
  const client_id = body.client_id ? String(body.client_id) : null;
  const created_at = body.created_at ? String(body.created_at) : null;
  const payload_json = JSON.stringify(body.payload ?? body.data ?? body, null, 0);
  return { client_submission_id, client_id, created_at, payload_json };
}

function csvEscape(v) {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

// Accept a single submission
app.post("/api/responses", (req, res) => {
  try {
    const row = normalizeSubmission(req.body || {});
    insertResponse.run(row);
    res.status(201).json({ ok: true });
  } catch (e) {
    if (e && e.code === "SQLITE_CONSTRAINT_UNIQUE") {
      // Idempotent: already stored.
      return res.status(200).json({ ok: true, deduped: true });
    }
    const status = e.statusCode || 500;
    res.status(status).json({ ok: false, error: e.message || "Server error" });
  }
});

// Bulk sync endpoint: accepts { submissions: [...] }
app.post("/api/sync", (req, res) => {
  try {
    const submissions = Array.isArray(req.body?.submissions) ? req.body.submissions : [];
    const insertMany = db.transaction((items) => {
      let stored = 0;
      let deduped = 0;
      for (const item of items) {
        try {
          const row = normalizeSubmission(item);
          insertResponse.run(row);
          stored++;
        } catch (e) {
          if (e && e.code === "SQLITE_CONSTRAINT_UNIQUE") deduped++;
          else throw e;
        }
      }
      return { stored, deduped };
    });
    const result = insertMany(submissions);
    res.json({ ok: true, ...result });
  } catch (e) {
    const status = e.statusCode || 500;
    res.status(status).json({ ok: false, error: e.message || "Server error" });
  }
});

// --- Admin (no auth by default) ---
app.get("/api/admin/responses", (req, res) => {
  const limitRaw = Number(req.query.limit ?? 50);
  const offsetRaw = Number(req.query.offset ?? 0);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(500, Math.floor(limitRaw))) : 50;
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.floor(offsetRaw)) : 0;

  const total = countResponses.get().n;
  const rows = listResponses.all({ limit, offset }).map((r) => {
    let payload = null;
    try {
      payload = JSON.parse(r.payload_json);
    } catch (_) {
      payload = null;
    }
    return {
      id: r.id,
      client_submission_id: r.client_submission_id,
      client_id: r.client_id,
      created_at: r.created_at,
      received_at: r.received_at,
      payload,
    };
  });

  res.json({ ok: true, total, limit, offset, rows });
});

app.get("/api/admin/responses.csv", (_req, res) => {
  const rows = listAllResponses.all();
  const parsed = rows.map((r) => {
    let payload = {};
    try {
      const v = JSON.parse(r.payload_json);
      payload = v && typeof v === "object" ? v : {};
    } catch (_) {
      payload = {};
    }
    return { r, payload };
  });

  // Build a stable header: metadata columns + union of payload keys
  const keySet = new Set();
  for (const it of parsed) {
    for (const k of Object.keys(it.payload)) keySet.add(k);
  }
  const payloadKeys = Array.from(keySet).sort((a, b) => a.localeCompare(b));

  const header = [
    "id",
    "client_submission_id",
    "client_id",
    "created_at",
    "received_at",
    ...payloadKeys,
  ];

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="responses.csv"');
  res.write("\uFEFF"); // UTF-8 BOM for Excel
  res.write(header.map(csvEscape).join(",") + "\n");

  for (const it of parsed) {
    const { r, payload } = it;
    const line = [
      r.id,
      r.client_submission_id,
      r.client_id ?? "",
      r.created_at ?? "",
      r.received_at ?? "",
      ...payloadKeys.map((k) => (payload[k] ?? "")),
    ];
    res.write(line.map(csvEscape).join(",") + "\n");
  }
  res.end();
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`DB: ${DB_PATH}`);
});

