// popup.js - mini panel filtrelerine göre en son eklenen oyunlar
const XS = window.XS;
const DEFAULT_FILTERS = {
  q: "",
  minDisc: 0,
  maxPrice: null,
  onlyDeals: true,
  onlyMnk: false,
  onlyWatch: false,
  onlySteamTr: false,
  onlyEstimates: false,
  onlyDealSoon: false,
  onlyGamePass: false,
};
const state = {
  products: {},
  watchlist: {},
  hidden: {},
  status: {},
  config: {},
  filters: { ...DEFAULT_FILTERS },
  mnkIndex: null,
  steam: {},
  steamByPid: {},
  history: {},
  calendar: null,
};

const el = (id) => document.getElementById(id);
const fmt = (n) => (n == null ? "-" : new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n));

async function load() {
  const d = await chrome.storage.local.get([
    "products", "watchlist", "hidden", "uiFilters", "mnk", "steam",
    "history", "salesCalendar", "status", "config",
  ]);
  state.products = d.products || {};
  state.watchlist = d.watchlist || {};
  state.hidden = d.hidden || {};
  state.config = d.config || {};
  state.status = d.status || {};
  state.filters = { ...DEFAULT_FILTERS, ...(d.uiFilters || {}) };
  state.mnkIndex = XS.buildMnkIndex(d.mnk || null);
  state.steam = d.steam || {};
  state.history = d.history || {};
  state.calendar = d.salesCalendar || null;

  const byPid = {};
  for (const rec of Object.values(state.steam)) {
    if (rec && rec.pid) byPid[rec.pid] = rec;
  }
  state.steamByPid = byPid;
  render();
}

function steamRecFor(p) {
  const key = XS.steamKey(p.title);
  return (key && state.steam[key]) || state.steamByPid[p.productId] || null;
}

function matches(p) {
  const f = state.filters;
  if (state.hidden[p.productId]) return false;
  if (f.onlyWatch && !state.watchlist[p.productId]) return false;
  if (f.onlyMnk && !XS.hasMnk(p.productId, p.title, state.mnkIndex)) return false;
  if (f.onlySteamTr) {
    const rec = steamRecFor(p);
    if (!(p.xboxTr === false && rec && rec.turkish)) return false;
  }
  if (f.onlyGamePass && !(p.gamePass || []).length) return false;

  const disc = p.discount || 0;
  if (f.onlyDealSoon) {
    const info = p.dealEnd ? XS.dealEndInfo(p.dealEnd) : null;
    if (!(info && !info.expired && info.left <= 24 * 3600 * 1000 && disc > 0)) return false;
  }
  if (f.onlyDeals && !(disc > 0)) return false;
  if (f.onlyEstimates) {
    const est = XS.estimateDiscount(p, state.history[p.productId], state.calendar);
    if (!est || !est.date) return false;
    const days = Math.ceil((est.date.getTime() - Date.now()) / 86400000);
    if (days < 0 || days > 120) return false;
  }
  if (disc < (f.minDisc || 0)) return false;
  if (f.maxPrice != null && p.listPrice != null && p.listPrice > f.maxPrice) return false;
  const q = String(f.q || "").toLowerCase();
  if (q) {
    const hay = (p.title + " " + (p.publisher || "") + " " + (p.categories || []).join(" ")).toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

function timeOf(s) {
  const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const t = Date.parse(s || "");
  return isNaN(t) ? 0 : t;
}

function releaseOf(p) {
  const m = String(p.releaseDate || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : 0;
}

function render() {
  const all = Object.values(state.products);
  const deals = all.filter((p) => (p.discount || 0) > 0);
  const gp = all.filter((p) => (p.gamePass || []).length).length;

  el("sTotal").textContent = all.length;
  el("sDeals").textContent = deals.length;
  el("sWatch").textContent = Object.keys(state.watchlist).length;
  el("sGP").textContent = gp;
  el("sGPWrap").hidden = gp === 0;

  const st = state.status || {};
  el("status").textContent = st.refreshing
    ? "yenileniyor…"
    : st.lastUpdate
      ? new Date(st.lastUpdate).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })
      : "veri yok";

  // Mini panelde seçilen filtreleri kısa bir satırda göster.
  const f = state.filters;
  const parts = [];
  if (f.q) parts.push(`"${f.q}"`);
  if (f.minDisc) parts.push(`%${f.minDisc}+`);
  if (f.maxPrice != null) parts.push(`maks ${f.maxPrice} ₺`);
  if (f.onlyWatch) parts.push("takip");
  if (f.onlyMnk) parts.push("klavye/fare");
  if (f.onlySteamTr) parts.push("gizli TR");
  if (f.onlyGamePass) parts.push("GP");
  if (f.onlyDealSoon) parts.push("24s");
  if (f.onlyEstimates) parts.push("yakında");
  if (f.onlyDeals === false) parts.push("tüm oyunlar");
  const hint = el("filterHint");
  hint.hidden = !parts.length;
  hint.textContent = parts.join(" · ");

  // Mini panel filtrelerine uyan oyunlar; en yeni eklenen / en yeni çıkış önce.
  const list = all.filter(matches).sort(
    (a, b) =>
      timeOf(b.firstSeen) - timeOf(a.firstSeen) ||
      releaseOf(b) - releaseOf(a) ||
      (b.discount || 0) - (a.discount || 0)
  );
  const top = list.slice(0, 5);
  const box = el("list");
  if (!top.length) {
    box.innerHTML = `<div class="empty">Filtrene uygun yeni oyun yok.</div>`;
    return;
  }
  box.innerHTML = top
    .map((p) => {
      const disc = p.discount || 0;
      return `
      <div class="item" data-pid="${p.productId}" title="${escapeHtml(p.title)}">
        <img src="${escapeHtml(p.poster || p.boxArt || "")}" alt="" />
        <div class="info">
          <div class="name">${escapeHtml(p.title)}</div>
          <div class="price"><b>${fmt(p.listPrice)} ${p.currency || "TRY"}</b>${disc > 0 && p.msrp ? ` · ${fmt(p.msrp)} ${p.currency || "TRY"}` : ""}</div>
        </div>
        ${disc > 0 ? `<span class="off">-%${Math.round(disc)}</span>` : ""}
      </div>`;
    })
    .join("");

  // Satir ici onerror eklenti sayfalarinda (MV3 guvenlik kurali) calismaz; dinleyiciyle bagla.
  box.querySelectorAll("img").forEach((img) => img.addEventListener("error", () => { img.style.opacity = "0.15"; }, { once: true }));
  box.querySelectorAll(".item").forEach((row) => {
    row.addEventListener("click", () => {
      const p = state.products[row.dataset.pid];
      if (p) chrome.tabs.create({ url: p.storeUrl });
    });
  });
}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

el("openDeals").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("deals.html") });
  window.close();
});
el("options").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
  window.close();
});
el("refresh").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "refresh" });
  el("status").textContent = "yenileniyor…";
  setTimeout(load, 1500);
});

// Arka plan Steam/puan verisini sik yazar: her yazimda tum depoyu bastan okumak yerine
// yalnizca bu pencereyi etkileyen degisikliklerde, kisa bir beklemeyle yenile.
const RELEVANT = ["products", "watchlist", "hidden", "uiFilters", "mnk", "steam", "history", "salesCalendar", "status", "config"];
let loadT = null;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !RELEVANT.some((k) => k in changes)) return;
  clearTimeout(loadT);
  loadT = setTimeout(load, 300);
});

load();
