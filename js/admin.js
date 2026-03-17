function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: "no-store" });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (_) {
    json = null;
  }
  if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
  return json;
}

function fmt(v) {
  if (!v) return "";
  return String(v);
}

let state = {
  limit: 50,
  offset: 0,
  total: 0,
};

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(value);
}

function setLoading(tbody, message) {
  tbody.innerHTML = `<tr><td colspan="5">${escapeHtml(message)}</td></tr>`;
}

function rowHtml(r) {
  const payloadPretty = r.payload ? JSON.stringify(r.payload, null, 2) : "";
  const submissionId = fmt(r.client_submission_id);
  const clientId = fmt(r.client_id);

  return `
    <tr>
      <td><code>${escapeHtml(r.id)}</code></td>
      <td>
        <div><strong>${escapeHtml(fmt(r.received_at))}</strong></div>
        <div style="color:var(--muted); font-weight:700;">created: ${escapeHtml(fmt(r.created_at))}</div>
      </td>
      <td><code>${escapeHtml(clientId)}</code></td>
      <td><code>${escapeHtml(submissionId)}</code></td>
      <td>
        <details>
          <summary>View JSON</summary>
          <pre>${escapeHtml(payloadPretty)}</pre>
        </details>
      </td>
    </tr>
  `;
}

async function load() {
  const tbody = document.getElementById("rowsTbody");
  const limit = Math.max(1, Math.min(500, Number(state.limit) || 50));
  const offset = Math.max(0, Number(state.offset) || 0);
  state.limit = limit;
  state.offset = offset;

  setLoading(tbody, "Loading…");

  try {
    const q = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    const data = await fetchJson(`/api/admin/responses?${q.toString()}`);
    if (!data.ok) throw new Error("Failed to load");

    state.total = Number(data.total) || 0;
    setText("totalCount", state.total);
    setText("showingCount", (data.rows || []).length);
    setText("offsetLabel", state.offset);

    const rows = Array.isArray(data.rows) ? data.rows : [];
    if (!rows.length) {
      setLoading(tbody, "No responses yet.");
      return;
    }
    tbody.innerHTML = rows.map(rowHtml).join("\n");
  } catch (e) {
    setLoading(tbody, `Error: ${e.message || e}`);
  }
}

function init() {
  const limitInput = document.getElementById("limitInput");
  const prevBtn = document.getElementById("prevPageBtn");
  const nextBtn = document.getElementById("nextPageBtn");
  const refreshBtn = document.getElementById("refreshBtn");

  if (limitInput) {
    limitInput.value = String(state.limit);
    limitInput.addEventListener("change", () => {
      state.limit = Number(limitInput.value) || 50;
      state.offset = 0;
      load();
    });
  }

  if (prevBtn) {
    prevBtn.addEventListener("click", () => {
      state.offset = Math.max(0, state.offset - state.limit);
      load();
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      const next = state.offset + state.limit;
      if (next >= state.total) return;
      state.offset = next;
      load();
    });
  }

  if (refreshBtn) refreshBtn.addEventListener("click", load);

  load();
}

init();

