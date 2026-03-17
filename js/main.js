/* Extracted from index.html inline <script> */
let current = -1;
let isSubmitting = false;

function shuffle(array) {
  let currentIndex = array.length,
    randomIndex;
  while (currentIndex > 0) {
    randomIndex = Math.floor(Math.random() * currentIndex);
    currentIndex--;
    [array[currentIndex], array[randomIndex]] = [array[randomIndex], array[currentIndex]];
  }
  return array;
}

function buildTabOrderFromDom() {
  const tabEls = Array.from(document.querySelectorAll('.tab[id]'));
  const idsInDomOrder = tabEls.map((el) => el.id).filter(Boolean);

  const isRandomized = (el) => el.getAttribute("data-random") !== "false";

  const randomIdsInDomOrder = tabEls.filter(isRandomized).map((el) => el.id);
  const shuffledRandomIds = shuffle([...randomIdsInDomOrder]);
  let ri = 0;

  // Preserve the position of non-random tabs, shuffle only the randomized ones.
  return tabEls.map((el) => (isRandomized(el) ? shuffledRandomIds[ri++] : el.id)).filter(Boolean);
}

let tabs = buildTabOrderFromDom();

const API_BASE = ""; // same-origin when served by server.js

function getClientId() {
  const key = "dce_client_id";
  let v = localStorage.getItem(key);
  if (!v) {
    v = (crypto && typeof crypto.randomUUID === "function")
      ? crypto.randomUUID()
      : String(Date.now()) + "-" + Math.random().toString(16).slice(2);
    localStorage.setItem(key, v);
  }
  return v;
}

function newSubmissionId() {
  return (crypto && typeof crypto.randomUUID === "function")
    ? crypto.randomUUID()
    : String(Date.now()) + "-" + Math.random().toString(16).slice(2);
}

// --- IndexedDB queue (offline cache) ---
const IDB_NAME = "dce_offline";
const IDB_VERSION = 1;
const STORE = "outbox";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const s = db.createObjectStore(STORE, { keyPath: "client_submission_id" });
        s.createIndex("created_at", "created_at");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(item) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGetAll() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbDelete(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function postJson(url, body, timeoutMs = 8000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ac.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch (_) {
      json = null;
    }
    if (!res.ok) {
      const msg = json?.error || `HTTP ${res.status}`;
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return json;
  } finally {
    clearTimeout(t);
  }
}

async function trySendSubmission(submission) {
  return await postJson(`${API_BASE}/api/responses`, submission);
}

async function syncOutbox() {
  const pending = await idbGetAll();
  if (!pending.length) return { synced: 0 };

  // Prefer bulk endpoint for efficiency
  try {
    await postJson(`${API_BASE}/api/sync`, { submissions: pending });
    for (const item of pending) await idbDelete(item.client_submission_id);
    return { synced: pending.length };
  } catch (e) {
    // Fallback: try individual sends (some servers may not support bulk)
    let ok = 0;
    for (const item of pending) {
      try {
        await trySendSubmission(item);
        await idbDelete(item.client_submission_id);
        ok++;
      } catch (_) {
        // stop early if we're offline/unreachable
        break;
      }
    }
    return { synced: ok };
  }
}

function toggleButtons() {
  let prevBtn = document.getElementById("prevBtn");
  let nextBtn = document.getElementById("nextBtn");
  let submitBtn = document.getElementById("submitBtn");

  if (current > 0) {
    prevBtn.style.display = "inline";
  } else {
    prevBtn.style.display = "none";
  }

  if (current >= tabs.length - 1) {
    nextBtn.style.display = "none";
  } else {
    nextBtn.style.display = "inline";
  }
  if (current == tabs.length - 1) {
    submitBtn.style.display = "inline";
  } else {
    submitBtn.style.display = "none";
  }
}

function fixStepIndicator(n) {
  var i,
    x = document.getElementsByClassName("step");
  for (i = 0; i < x.length; i++) {
    x[i].className = x[i].className.replace(" active", "");
  }
  x[n].className += " active";
}

function showTab(tabIndex) {
  document.querySelectorAll(".tab").forEach(function (div) {
    div.style.display = "none";
  });
  document.getElementById(tabs[current]).style.display = "block";
  let steps = document.querySelectorAll(".step");

  for (var i = 0; i < steps.length; i++) {
    steps[i].classList.remove("finish");
    steps[i].classList.remove("active");
  }
  for (var i = 0; i < current; i++) {
    steps[i].classList.add("finish");
  }
  steps[current].classList.add("active");
}

function isEmptyValue(v) {
  return v === null || v === undefined || String(v).trim() === "";
}

function cssEscapeSafe(s) {
  if (window.CSS && typeof CSS.escape === "function") return CSS.escape(s);
  return String(s).replace(/([^\w-])/g, "\\$1");
}

window.__lastValidationMessage = "";

function validateTab(tabId) {
  const tab = document.getElementById(tabId);
  if (!tab) {
    window.__lastValidationMessage = "";
    return true;
  }

  window.__lastValidationMessage = "";

  const inputs = tab.querySelectorAll("input, select, textarea");
  const radioNames = new Set();

  inputs.forEach((el) => {
    if (el.disabled) return;
    const type = (el.type || "").toLowerCase();
    if (type === "radio") radioNames.add(el.name);
  });

  for (const name of radioNames) {
    if (!name) continue;
    const group = tab.querySelectorAll('input[type="radio"][name="' + cssEscapeSafe(name) + '"]');
    const anyChecked = Array.from(group).some((r) => r.checked);
    if (!anyChecked) {
      window.__lastValidationMessage =
        tabId === "tab1"
          ? "እባክዎ ሁሉንም ጥያቄ ይሙሉ ከዚያ ቀጥሎ Next ይጫኑ።"
          : tabId === "tab2"
            ? "እባክዎ የመግቢያውን ጥያቄ ይመልሱ።"
            : "እባክዎ ከአማራጮቹ አንዱን ይምረጡ።";
      return false;
    }
  }

  for (const el of inputs) {
    if (el.disabled) continue;

    const type = (el.type || "").toLowerCase();
    if (type === "radio") continue;

    if (type === "checkbox") {
      if (!el.checked) {
        window.__lastValidationMessage =
          tabId === "tab1"
            ? "እባክዎ ሁሉንም ጥያቄ ይሙሉ ከዚያ ቀጥሎ Next ይጫኑ።"
            : "እባክዎ በዚህ ገጽ ላይ ያሉ ሁሉንም ጥያቄዎች መሙላት አለብዎት።";
        return false;
      }
      continue;
    }

    if (el.tagName.toLowerCase() === "select") {
      if (isEmptyValue(el.value)) {
        window.__lastValidationMessage =
          tabId === "tab1"
            ? "እባክዎ ሁሉንም ጥያቄ ይሙሉ ከዚያ ቀጥሎ Next ይጫኑ።"
            : "እባክዎ በዚህ ገጽ ላይ ያሉ ሁሉንም ጥያቄዎች መሙላት አለብዎት።";
        return false;
      }
      continue;
    }

    if (isEmptyValue(el.value)) {
      window.__lastValidationMessage =
        tabId === "tab1"
          ? "እባክዎ ሁሉንም ጥያቄ ይሙሉ ከዚያ ቀጥሎ Next ይጫኑ።"
          : "እባክዎ በዚህ ገጽ ላይ ያሉ ሁሉንም ጥያቄዎች መሙላት አለብዎት።";
      return false;
    }
  }

  if (tabId === "tab2") {
    const checked = document.querySelector('input[name="heard_intro"]:checked');
    if (!checked) {
      window.__lastValidationMessage = "እባክዎ የመግቢያውን ጥያቄ ይመልሱ።";
      return false;
    }
  }

  window.__lastValidationMessage = "";
  return true;
}

function step(direction) {
  if (direction === 1 && current >= 0) {
    const currentTabId = tabs[current];
    if (!validateTab(currentTabId)) {
      alert(window.__lastValidationMessage || "እባክዎ በዚህ ገጽ ላይ ያሉ ሁሉንም ጥያቄዎች መሙላት አለብዎት።");
      return;
    }
  }
  current += direction;
  showTab(current);
  toggleButtons();
}

function start() {
  const formEl = document.getElementById("myForm");
  if (formEl) {
    formEl.addEventListener("submit", function (e) {
      e.preventDefault();
    });
  }

  const navSteps = document.getElementById("navSteps");
  for (var i = 0; i < tabs.length; i++) {
    let s = document.createElement("span");
    s.className = "step";
    navSteps.appendChild(s);
  }
  step(1);
}

function submitForm() {
  if (isSubmitting) return;
  isSubmitting = true;

  const submitBtn = document.getElementById("submitBtn");
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.style.opacity = "0.6";
    submitBtn.style.cursor = "not-allowed";
  }

  const formEl = document.getElementById("myForm");
  const data = Object.fromEntries(new FormData(formEl).entries());

  const submission = {
    client_submission_id: newSubmissionId(),
    client_id: getClientId(),
    created_at: new Date().toISOString(),
    payload: data,
  };

  (async () => {
    try {
      await trySendSubmission(submission);
    } catch (e) {
      // Offline or server unreachable: cache locally then continue UX.
      await idbPut(submission);
    }

    // Always attempt a background sync when online.
    if (navigator.onLine) {
      try {
        await syncOutbox();
      } catch (_) {
        // ignore
      }
    }

    formEl.style.display = "none";
    const btns = document.getElementById("buttons");
    if (btns) btns.style.display = "none";
    const nav = document.getElementById("navSteps");
    if (nav) nav.style.display = "none";
    const finalPage = document.getElementById("finalPage");
    if (finalPage) finalPage.style.display = "block";
  })()
    .catch(() => {
      isSubmitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.style.opacity = "1";
        submitBtn.style.cursor = "pointer";
      }
      alert("Submit failed. Saved locally. Will sync when online.");
    });
}

function updateScientificParagraph() {
  const yes = document.getElementById("heardYes");
  const sci = document.getElementById("scientificParagraph");
  if (!sci) return;
  sci.style.display = yes && yes.checked ? "block" : "none";
}

const heardYesEl = document.getElementById("heardYes");
const heardNoEl = document.getElementById("heardNo");
if (heardYesEl) heardYesEl.addEventListener("change", updateScientificParagraph);
if (heardNoEl) heardNoEl.addEventListener("change", updateScientificParagraph);

// Keep these functions available for inline onclick handlers.
window.step = step;
window.submitForm = submitForm;

start();

// Try syncing any cached responses on load and when online.
window.addEventListener("load", () => {
  if (navigator.onLine) syncOutbox().catch(() => {});
});
window.addEventListener("online", () => {
  syncOutbox().catch(() => {});
});

