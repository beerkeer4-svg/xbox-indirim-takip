// deals.js - tam katalog görünümü (isteğe bağlı gelişmiş panel)
const XS = window.XS;
const PRODUCTS_URL = "https://emerald.xboxservices.com/xboxcomfd/products?locale=tr-TR";

const DEFAULT_FILTERS = {
  q: "",
  cat: "",
  minDisc: 0,
  minPrice: null,
  maxPrice: null,
  pegi: "",
  rating: 0,
  platform: "",
  publisher: "",
  onlyMnk: false,
  onlySteamTr: false,
  onlyEstimates: false,
  onlyPriced: false,
  onlyDealSoon: false,
  onlyGamePass: false,
  active: true,
};

const state = {
  products: {},
  watchlist: {},
  hidden: {},
  history: {},
  steam: {},
  steamByPid: {},
  reviews: {},
  reviewsByPid: {},
  playtime: {},
  playtimeByPid: {},
  config: {},
  salesCalendar: null,
  passes: null,
  mnkIndex: null,
  status: {},
  sortKeys: [{ id: "discount", dir: -1 }],
  filters: { ...DEFAULT_FILTERS },
  tab: "deals",
  current: null,
  descCache: {},
  steamReq: {},
  steamTimer: null,
  steamLastBatch: 0,
  reviewReq: {},
  reviewTimer: null,
  reviewLastBatch: 0,
  ptReq: {},
  ptTimer: null,
  ptLastBatch: 0,
  cart: {},          // pid -> { addedAt, addPrice }
  cartBudget: null,  // TL
};

const el = (id) => document.getElementById(id);
const fmt = (n) => (n == null ? "-" : new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n));
const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function load() {
  const d = await chrome.storage.local.get(["products", "watchlist", "hidden", "history", "mnk", "steam", "reviews", "playtime", "config", "salesCalendar", "status", "uiSort", "dealsFilters", "dealsTab", "passes", "cart", "cartBudget"]);
  state.products = d.products || {};
  state.cart = d.cart || {};
  state.cartBudget = typeof d.cartBudget === "number" && d.cartBudget > 0 ? d.cartBudget : null;
  state.watchlist = d.watchlist || {};
  state.hidden = d.hidden || {};
  state.history = d.history || {};
  state.steam = d.steam || {};
  state.reviews = d.reviews || {};
  state.playtime = d.playtime || {};
  state.config = d.config || {};
  state.salesCalendar = d.salesCalendar || null;
  state.passes = (d.passes && d.passes.passes) || null;
  state.mnkIndex = XS.buildMnkIndex(d.mnk || null);
  state.status = d.status || {};
  buildSteamIndex();
  buildReviewIndex();
  buildPlaytimeIndex();
  if (Array.isArray(d.uiSort) && d.uiSort.length) state.sortKeys = d.uiSort;
  if (d.dealsFilters) state.filters = { ...DEFAULT_FILTERS, ...d.dealsFilters };
  if (d.dealsTab) state.tab = d.dealsTab;
  buildOptions();
  renderAll();
}

function buildSteamIndex() {
  const byPid = {};
  for (const rec of Object.values(state.steam || {})) {
    if (rec && rec.pid) byPid[rec.pid] = rec;
  }
  state.steamByPid = byPid;
}

function steamRecFor(p) {
  const key = XS.steamKey(p.title);
  return (key && state.steam[key]) || state.steamByPid[p.productId] || null;
}

function buildReviewIndex() {
  const byPid = {};
  for (const rec of Object.values(state.reviews || {})) {
    if (rec && rec.pid) byPid[rec.pid] = rec;
  }
  state.reviewsByPid = byPid;
}

function reviewRecFor(p) {
  const key = XS.reviewKey(p.title);
  return (key && state.reviews[key]) || state.reviewsByPid[p.productId] || null;
}

function buildPlaytimeIndex() {
  const byPid = {};
  for (const rec of Object.values(state.playtime || {})) {
    if (rec && rec.pid) byPid[rec.pid] = rec;
  }
  state.playtimeByPid = byPid;
}

function playtimeRecFor(p) {
  const key = XS.reviewKey(p.title);
  return (key && state.playtime[key]) || state.playtimeByPid[p.productId] || null;
}

function allProducts() {
  return Object.values(state.products).map((p) => {
    const steamRec = steamRecFor(p);
    const estimate = (state.config.showEstimates === false || (p.discount || 0) > 0)
      ? null
      : XS.estimateDiscount(p, state.history[p.productId], state.salesCalendar);
    const estimateDays = estimate && estimate.date
      ? Math.ceil((estimate.date.getTime() - Date.now()) / 86400000)
      : null;
    const dealInfo = p.dealEnd ? XS.dealEndInfo(p.dealEnd) : null;
    const soon = !!(dealInfo && !dealInfo.expired && dealInfo.left <= 24 * 3600 * 1000 && (p.discount || 0) > 0);
    return {
      ...p,
      watched: !!state.watchlist[p.productId],
      hidden: !!state.hidden[p.productId],
      inCart: !!state.cart[p.productId],
      mnk: XS.hasMnk(p.productId, p.title, state.mnkIndex),
      steamRec,
      xboxTr: p.xboxTr !== false,
      // "Gizli Türkçe": Xbox detayında TR yok, Steam'de var.
      steamTr: p.xboxTr === false && !!(steamRec && steamRec.turkish),
      estimate,
      estimateDays,
      dealInfo,
      soon,
      gp: XS.gamePassShort(p, state.passes),
      scores: reviewRecFor(p),
      playtime: playtimeRecFor(p),
    };
  });
}

function parseDealEnd(s) {
  // Ortak yardımcı UTC'ye göre ayrıştırır ("10/20/2026 09:59:59").
  return XS.parseDealEnd(s);
}

function isExpired(p) {
  if (!p.dealEnd) return false;
  const d = parseDealEnd(p.dealEnd);
  return d ? d.getTime() < Date.now() : false;
}

function matches(p) {
  const f = state.filters;
  if (state.tab === "hidden") {
    if (!p.hidden) return false;
  } else if (p.hidden) return false;

  if (state.tab === "deals" && !(p.discount > 0)) return false;
  if (state.tab === "watch" && !p.watched) return false;
  if (state.tab === "secret" && !p.steamTr) return false;
  if (state.tab === "upcoming") {
    if ((p.discount || 0) > 0) return false;
    if (!p.estimate || p.estimateDays == null || p.estimateDays < 0 || p.estimateDays > 150) return false;
  }

  if (f.q) {
    const hay = (p.title + " " + p.publisher + " " + p.developer + " " + (p.categories || []).join(" ")).toLowerCase();
    if (!hay.includes(f.q.toLowerCase())) return false;
  }
  if (f.cat && !(p.categories || []).includes(f.cat)) return false;
  if ((p.discount || 0) < (f.minDisc || 0)) return false;
  if (f.minPrice != null && (p.listPrice == null || p.listPrice < f.minPrice)) return false;
  if (f.maxPrice != null && (p.listPrice == null || p.listPrice > f.maxPrice)) return false;
  if (f.pegi && p.pegi !== f.pegi) return false;
  if (f.rating && (p.rating || 0) < f.rating) return false;
  if (f.platform && !(p.availableOn || []).includes(f.platform)) return false;
  if (f.publisher && p.publisher !== f.publisher) return false;
  if (f.onlyMnk && !p.mnk) return false;
  if (f.onlySteamTr && !p.steamTr) return false;
  if (f.onlyGamePass && !p.gp) return false;
  if (f.onlyDealSoon && !p.soon) return false;
  if (f.onlyEstimates) {
    if (!p.estimate || p.estimateDays == null || p.estimateDays < 0 || p.estimateDays > 120) return false;
  }
  if (f.onlyPriced && p.listPrice == null) return false;
  if (f.active && p.discount > 0 && isExpired(p)) return false;
  return true;
}

function renderAll() {
  const all = allProducts();
  const deals = all.filter((p) => (p.discount || 0) > 0);
  const shown = all.filter(matches).sort((a, b) => XS.compareItems(a, b, state.sortKeys));

  el("sCount").textContent = all.length;
  el("sDeals").textContent = deals.length;
  el("sWatch").textContent = Object.keys(state.watchlist).length;
  el("sGP").textContent = all.filter((p) => p.gp).length;
  el("sShown").textContent = shown.length;
  el("sUpdate").textContent = state.status.lastUpdate
    ? new Date(state.status.lastUpdate).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : "-";
  const st = state.status || {};
  el("status").textContent = st.refreshing ? st.phase || "Yenileniyor..." : st.lastError ? "Hata: " + st.lastError : "Hazır";
  el("status").classList.toggle("err", !!st.lastError);

  // Aktif gelişmiş filtre sayısı
  const f = state.filters;
  let adv = 0;
  if (f.cat) adv++;
  if (f.pegi) adv++;
  if (f.platform) adv++;
  if (f.publisher) adv++;
  if (f.minPrice != null) adv++;
  if (f.maxPrice != null) adv++;
  if (f.rating) adv++;
  if (f.onlyMnk) adv++;
  if (f.onlySteamTr) adv++;
  if (f.onlyGamePass) adv++;
  if (f.onlyDealSoon) adv++;
  if (f.onlyEstimates) adv++;
  if (f.onlyPriced) adv++;
  el("filterToggle").textContent = adv ? `Filtreler (${adv})` : "Filtreler";
  el("filterToggle").classList.toggle("on", adv > 0);

  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === state.tab));

  const grid = el("grid");
  grid.innerHTML = shown.map(cardHTML).join("");
  // Satir ici onerror eklenti sayfalarinda calismaz (MV3 guvenlik kurali): dinleyiciyle bagla.
  grid.querySelectorAll(".imgwrap img").forEach((img) => img.addEventListener("error", () => { img.style.opacity = "0.15"; }, { once: true }));
  el("empty").style.display = shown.length ? "none" : "block";

  renderSort();
  renderCart();
  requestSteamChecks(shown.slice(0, 40));
  requestReviewChecks(shown.slice(0, 40));
  requestPlaytimeChecks(shown.slice(0, 40));
}

// Görünen kartların Steam Türkçe durumunu arka plandan (hız sınırlı) iste.
function requestSteamChecks(list) {
  if (state.config.steamCheckEnabled === false) return;
  if (state.steamTimer) return;
  const now = Date.now();
  if (now - (state.steamLastBatch || 0) < 15000) return;
  const need = [];
  for (const p of list) {
    if (!p || !p.title) continue;
    if (p.steamRec && now - (p.steamRec.checkedAt || 0) < 6 * 3600 * 1000) continue;
    if (state.steamReq[p.productId] && now - state.steamReq[p.productId] < 60000) continue;
    need.push({ title: p.title, pid: p.productId });
    if (need.length >= 8) break;
  }
  if (!need.length) return;
  state.steamTimer = setTimeout(() => {
    state.steamTimer = null;
    state.steamLastBatch = Date.now();
    for (const it of need) state.steamReq[it.pid] = Date.now();
    try {
      const r = chrome.runtime.sendMessage({ type: "steamCheck", items: need });
      if (r && r.catch) r.catch(() => {});
    } catch (e) {}
  }, 500);
}

// Görünen kartların inceleme puanlarını arka plandan (hız sınırlı) iste.
function requestReviewChecks(list) {
  if (state.config.showScores === false) return;
  if (state.reviewTimer) return;
  const now = Date.now();
  if (now - (state.reviewLastBatch || 0) < 15000) return;
  const need = [];
  for (const p of list) {
    if (!p || !p.title) continue;
    const key = XS.reviewKey(p.title);
    if (!key) continue;
    const rec = p.scores;
    const ttl = rec && rec.found ? 30 * 24 * 3600 * 1000 : 7 * 24 * 3600 * 1000;
    if (rec && rec.schema === XS.REVIEW_SCHEMA && now - (rec.checkedAt || 0) < ttl) continue;
    if (state.reviewReq[key] && now - state.reviewReq[key] < 10 * 60000) continue;
    need.push({ title: p.title, pid: p.productId });
    if (need.length >= 8) break;
  }
  if (!need.length) return;
  state.reviewTimer = setTimeout(() => {
    state.reviewTimer = null;
    state.reviewLastBatch = Date.now();
    for (const it of need) state.reviewReq[XS.reviewKey(it.title)] = Date.now();
    try {
      const r = chrome.runtime.sendMessage({ type: "reviewCheck", items: need });
      if (r && r.catch) r.catch(() => {});
    } catch (e) {}
  }, 600);
}

// Görünen kartların oynanış sürelerini arka plandan (hız sınırlı) iste.
function requestPlaytimeChecks(list) {
  if (state.config.showPlaytime === false) return;
  if (state.ptTimer) return;
  const now = Date.now();
  if (now - (state.ptLastBatch || 0) < 10000) return;
  const need = [];
  for (const p of list) {
    if (!p || !p.title) continue;
    const key = XS.reviewKey(p.title);
    if (!key) continue;
    const rec = p.playtime;
    const ttl = rec && rec.found ? 90 * 24 * 3600 * 1000 : 14 * 24 * 3600 * 1000;
    if (rec && now - (rec.checkedAt || 0) < ttl) continue;
    if (state.ptReq[key] && now - state.ptReq[key] < 10 * 60000) continue;
    need.push({ title: p.title, pid: p.productId, year: (p.releaseDate || "").slice(0, 4) || null });
    if (need.length >= 12) break;
  }
  if (!need.length) return;
  state.ptTimer = setTimeout(() => {
    state.ptTimer = null;
    state.ptLastBatch = Date.now();
    for (const it of need) state.ptReq[XS.reviewKey(it.title)] = Date.now();
    try {
      const r = chrome.runtime.sendMessage({ type: "playtimeCheck", items: need });
      if (r && r.catch) r.catch(() => {});
    } catch (e) {}
  }, 600);
}

function cardHTML(p) {
  const disc = p.discount || 0;
  const fe = p.estimate ? XS.fmtEstimate(p.estimate) : null;
  const badges = state.config.showScores === false ? [] : XS.scoreBadges(p.scores, state.config.reviewSources || {});
  const stars = XS.xboxStars(p.rating);
  const pt = state.config.showPlaytime === false ? null : XS.playtimeBadge(p.playtime);
  const rel = XS.fmtReleaseDate(p.releaseDate);
  const srec = p.steamRec;
  const low = disc > 0 ? XS.lowBadge(XS.priceStats(p, state.history[p.productId])) : null;
  const steamTitle = srec && srec.found
    ? (srec.turkish ? "Steam sürümünde Türkçe destek var" : "Steam sürümünde Türkçe görünmüyor") + (srec.languages ? " — " + srec.languages : "")
    : "";
  return `<div class="card" data-pid="${p.productId}">
    <div class="imgwrap">
      <img loading="lazy" src="${esc(p.poster || p.boxArt || "")}" alt="" />
      ${disc > 0 ? `<span class="badge">-%${Math.round(disc)}</span>` : ""}
      ${low ? `<span class="low-badge ${low.kind}" title="${esc(low.title)}">${esc(low.label)}</span>` : ""}
      ${disc <= 0 && fe ? `<span class="est-badge" title="${esc(fe.title)}">⏳ ${esc(fe.badge)}${fe.exp ? ` · %${fe.exp}` : ""}</span>` : ""}
      ${p.mnk ? `<span class="mnk-badge" title="Klavye ve fare desteği var">⌨ 🖱</span>` : ""}
      ${p.steamTr ? `<span class="steam-badge on" title="Xbox detaylarında Türkçe yok; Steam'de Türkçe var — muhtemelen Türkçe, deneyin">TR? Steam</span>` : ""}
      ${p.gp ? `<span class="gp-badge" title="Abonelikte var: ${esc(XS.gamePassLabels(p, state.passes).join(", "))}">${esc(p.gp)}</span>` : ""}
      ${p.soon ? `<span class="soon-badge" title="İndirim bitişi: ${esc(p.dealInfo ? new Date(p.dealInfo.ms).toLocaleString("tr-TR") : "")}">⏳ ${esc(p.dealInfo ? p.dealInfo.text : "")}</span>` : ""}
      <button class="star ${p.watched ? "on" : ""}" data-watch="${p.productId}" title="${p.watched ? "Takipten çıkar" : "Takip et"}">${p.watched ? "★" : "☆"}</button>
      <button class="hidebtn" data-hide="${p.productId}" title="${p.hidden ? "Göster" : "Gizle"}">${p.hidden ? "👁" : "🙈"}</button>
      <button class="cartb ${p.inCart ? "on" : ""}" data-cart="${p.productId}" title="${p.inCart ? "Sepetten çıkar" : "Sepete ekle"}" aria-pressed="${p.inCart}">🛒</button>
    </div>
    <div class="body">
      <div class="title">${esc(p.title)}</div>
      <div class="cats">${esc([p.pegi, ...(p.categories || []).slice(0, 2)].filter(Boolean).join(" · "))}</div>
      ${badges.length ? `<div class="score-badges">${badges.map((b) => `<span class="score ${b.id}" title="${esc(b.title)}"><i>${esc(b.label)}</i>${esc(b.value)}</span>`).join("")}</div>` : ""}
      ${stars || pt || rel ? `<div class="cardmeta">
        <span class="cm-left">${stars ? `<span class="stars" title="Xbox puanı: ${esc(p.rating)} / 5${p.ratingCount ? ` (${p.ratingCount} oy)` : ""}"><span class="stars-fill" style="width:${stars.pct}%">★★★★★</span><span class="stars-base">★★★★★</span></span><span class="rating">${esc(String(stars.value).replace(".", ","))}</span>` : ""}</span>
        ${pt || rel ? `<span class="cm-right">${pt ? `<span class="pt" title="${esc(pt.title)}">⏱ ${esc(pt.value)}</span>` : ""}${rel ? `<span class="rel" title="Çıkış tarihi: ${esc(rel)}">${esc(rel)}</span>` : ""}</span>` : ""}
      </div>` : ""}
      <div class="prices">
        <span class="new">${fmt(p.listPrice)} ${p.currency || "TRY"}</span>
        ${disc > 0 && p.msrp ? `<span class="old">${fmt(p.msrp)}</span>` : ""}
      </div>
    </div>
  </div>`;
}

function renderSort() {
  const first = state.sortKeys[0] || { id: "discount", dir: -1 };
  if (el("fSortPrimary")) el("fSortPrimary").value = first.id;
  if (el("fSortDir")) {
    el("fSortDir").textContent = first.dir === 1 ? "↑" : "↓";
    el("fSortDir").title = first.dir === 1 ? "Artan sıralama" : "Azalan sıralama";
  }

  const fields = el("sortFields");
  fields.innerHTML = XS.FIELDS.map((f) => {
    const a = state.sortKeys.find((k) => k.id === f.id);
    return `<button type="button" class="sort-field ${a ? "active" : ""}" data-id="${f.id}">${f.label}${a ? ` <b>${a.dir === 1 ? "↑" : "↓"}</b>` : ""}</button>`;
  }).join("");
  fields.querySelectorAll(".sort-field").forEach((b) => {
    b.addEventListener("click", () => {
      const ex = state.sortKeys.find((k) => k.id === b.dataset.id);
      if (ex) ex.dir = ex.dir === 1 ? -1 : 1;
      else state.sortKeys.push({ id: b.dataset.id, dir: (XS.FIELDS.find((f) => f.id === b.dataset.id) || {}).dir || 1 });
      chrome.storage.local.set({ uiSort: state.sortKeys });
      renderAll();
    });
  });

  const active = el("sortActive");
  active.innerHTML = state.sortKeys.map((k, i) => {
    const f = XS.FIELDS.find((x) => x.id === k.id);
    return `<span class="sort-chip" data-id="${k.id}"><b>${i + 1}.</b> ${f ? f.label : k.id} ${k.dir === 1 ? "↑" : "↓"}<button type="button" class="sort-x" data-remove="${k.id}">×</button></span>`;
  }).join("");
  active.querySelectorAll(".sort-chip").forEach((chip) => {
    chip.addEventListener("click", (e) => {
      if (e.target.classList.contains("sort-x")) return;
      const k = state.sortKeys.find((x) => x.id === chip.dataset.id);
      if (k) k.dir = k.dir === 1 ? -1 : 1;
      chrome.storage.local.set({ uiSort: state.sortKeys });
      renderAll();
    });
  });
  active.querySelectorAll(".sort-x").forEach((b) => {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      state.sortKeys = state.sortKeys.filter((k) => k.id !== b.dataset.remove);
      chrome.storage.local.set({ uiSort: state.sortKeys });
      renderAll();
    });
  });
}

function buildOptions() {
  const all = allProducts();
  const cats = new Set();
  const pegis = new Set();
  const platforms = new Set();
  const pubs = new Set();
  all.forEach((p) => {
    (p.categories || []).forEach((c) => cats.add(c));
    if (p.pegi) pegis.add(p.pegi);
    (p.availableOn || []).forEach((x) => platforms.add(x));
    if (p.publisher) pubs.add(p.publisher);
  });

  const fill = (id, values, placeholder) => {
    const cur = el(id).value;
    el(id).innerHTML = `<option value="">${placeholder}</option>` + [...values].sort((a, b) => String(a).localeCompare(String(b), "tr")).map((v) => `<option ${v === cur ? "selected" : ""}>${esc(v)}</option>`).join("");
    el(id).value = cur;
  };
  fill("fCat", cats, "Tüm kategoriler");
  fill("fPegi", pegis, "Tüm PEGI");
  fill("fPlatform", platforms, "Tüm platformlar");
  fill("fPublisher", pubs, "Tüm yayıncılar");

  if (!el("fDisc").options.length) {
    el("fDisc").innerHTML = [["0", "Tüm indirimler"], ["10", "%10+"], ["25", "%25+"], ["40", "%40+"], ["50", "%50+"], ["60", "%60+"], ["70", "%70+"], ["80", "%80+"], ["90", "%90+"]].map(([v, t]) => `<option value="${v}">${t}</option>`).join("");
  }
  if (!el("fSortPrimary").options.length) {
    el("fSortPrimary").innerHTML = XS.FIELDS.map((f) => `<option value="${f.id}">${f.label}</option>`).join("");
  }
  if (!el("fRating").options.length) {
    el("fRating").innerHTML = [["0", "Tüm puanlar"], ["3", "★ 3+"], ["3.5", "★ 3.5+"], ["4", "★ 4+"], ["4.5", "★ 4.5+"]].map(([v, t]) => `<option value="${v}">${t}</option>`).join("");
  }
  syncFilterInputs();
}

function syncFilterInputs() {
  const f = state.filters;
  el("fSearch").value = f.q || "";
  el("fCat").value = f.cat || "";
  el("fDisc").value = String(f.minDisc || 0);
  el("fMinPrice").value = f.minPrice == null ? "" : f.minPrice;
  el("fMaxPrice").value = f.maxPrice == null ? "" : f.maxPrice;
  el("fPegi").value = f.pegi || "";
  el("fRating").value = String(f.rating || 0);
  el("fPlatform").value = f.platform || "";
  el("fPublisher").value = f.publisher || "";
  el("fOnlyMnk").checked = !!f.onlyMnk;
  el("fOnlySteamTr").checked = !!f.onlySteamTr;
  el("fOnlyGamePass").checked = !!f.onlyGamePass;
  el("fOnlyDealSoon").checked = !!f.onlyDealSoon;
  el("fOnlyEstimates").checked = !!f.onlyEstimates;
  el("fOnlyPriced").checked = !!f.onlyPriced;
  el("fActive").checked = !!f.active;
}

function readFilters() {
  const f = state.filters;
  f.q = el("fSearch").value.trim();
  f.cat = el("fCat").value;
  f.minDisc = Number(el("fDisc").value) || 0;
  f.minPrice = el("fMinPrice").value === "" ? null : Number(el("fMinPrice").value);
  f.maxPrice = el("fMaxPrice").value === "" ? null : Number(el("fMaxPrice").value);
  f.pegi = el("fPegi").value;
  f.rating = Number(el("fRating").value) || 0;
  f.platform = el("fPlatform").value;
  f.publisher = el("fPublisher").value;
  f.onlyMnk = el("fOnlyMnk").checked;
  f.onlySteamTr = el("fOnlySteamTr").checked;
  f.onlyGamePass = el("fOnlyGamePass").checked;
  f.onlyDealSoon = el("fOnlyDealSoon").checked;
  f.onlyEstimates = el("fOnlyEstimates").checked;
  f.onlyPriced = el("fOnlyPriced").checked;
  f.active = el("fActive").checked;
  if (f.onlyEstimates && state.tab === "deals") {
    state.tab = "upcoming";
    chrome.storage.local.set({ dealsTab: state.tab });
  }
  chrome.storage.local.set({ dealsFilters: f });
  renderAll();
}

// ---------------------------------------------------------------------------
// Etkileşimler
// ---------------------------------------------------------------------------
document.querySelectorAll(".tab").forEach((t) => {
  t.addEventListener("click", () => {
    state.tab = t.dataset.tab;
    chrome.storage.local.set({ dealsTab: state.tab });
    renderAll();
  });
});

el("filterToggle").addEventListener("click", () => {
  el("advFilters").classList.toggle("open");
});
el("fSortPrimary").addEventListener("change", () => {
  const id = el("fSortPrimary").value;
  const f = XS.FIELDS.find((x) => x.id === id);
  state.sortKeys = [{ id, dir: f ? f.dir : 1 }];
  chrome.storage.local.set({ uiSort: state.sortKeys });
  renderAll();
});
el("fSortDir").addEventListener("click", () => {
  if (!state.sortKeys.length) state.sortKeys = [{ id: "discount", dir: -1 }];
  state.sortKeys[0].dir = state.sortKeys[0].dir === 1 ? -1 : 1;
  chrome.storage.local.set({ uiSort: state.sortKeys });
  renderAll();
});
document.addEventListener("click", (e) => {
  const d = document.querySelector(".sort-adv");
  if (d && d.open && !d.contains(e.target)) d.open = false;
});

["fSearch", "fCat", "fDisc", "fMinPrice", "fMaxPrice", "fPegi", "fRating", "fPlatform", "fPublisher", "fOnlyMnk", "fOnlySteamTr", "fOnlyEstimates", "fOnlyPriced", "fActive"].forEach((id) => {
  el(id).addEventListener("input", readFilters);
  el(id).addEventListener("change", readFilters);
});

el("refreshBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "refresh" });
  el("status").textContent = "Yenileme başlatıldı...";
});
el("optionsBtn").addEventListener("click", () => chrome.runtime.openOptionsPage());

el("grid").addEventListener("click", async (e) => {
  const watchBtn = e.target.closest("[data-watch]");
  if (watchBtn) {
    e.stopPropagation();
    await toggleWatch(watchBtn.dataset.watch);
    return;
  }
  const hideBtn = e.target.closest("[data-hide]");
  if (hideBtn) {
    e.stopPropagation();
    await toggleHide(hideBtn.dataset.hide);
    return;
  }
  const cartBtn = e.target.closest("[data-cart]");
  if (cartBtn) {
    e.stopPropagation();
    await toggleCart(cartBtn.dataset.cart);
    return;
  }
  const card = e.target.closest(".card");
  if (card) openDetail(card.dataset.pid);
});

async function toggleWatch(pid) {
  const w = { ...state.watchlist };
  if (w[pid]) delete w[pid];
  else w[pid] = true;
  await chrome.storage.local.set({ watchlist: w });
  state.watchlist = w;
  renderAll();
  if (state.current === pid) updateModalButtons();
}

async function toggleHide(pid) {
  const h = { ...state.hidden };
  if (h[pid]) delete h[pid];
  else h[pid] = true;
  await chrome.storage.local.set({ hidden: h });
  state.hidden = h;
  renderAll();
  if (state.current === pid) updateModalButtons();
}

// ---------------------------------------------------------------------------
// Detay
// ---------------------------------------------------------------------------
async function openDetail(pid) {
  const p = allProducts().find((x) => x.productId === pid);
  if (!p) return;
  state.current = pid;

  el("mHero").style.backgroundImage = p.hero ? `url('${p.hero}')` : p.poster ? `url('${p.poster}')` : "none";
  el("mPoster").src = p.poster || p.boxArt || "";
  el("mTitle").textContent = p.title;
  el("mPrice").innerHTML = `${fmt(p.listPrice)} ${p.currency || "TRY"} ${p.discount > 0 ? `<span style="color:var(--muted);font-size:14px;font-weight:400"> <s>${fmt(p.msrp)}</s> · -%${Math.round(p.discount)}</span>` : ""} ${p.mnk ? `<span class="mnk-badge" style="position:static;display:inline-block;margin-left:8px">⌨ 🖱 Klavye/Fare</span>` : ""}`;

  const kv = [
    ["Yayıncı", p.publisher],
    ["Geliştirici", p.developer],
    ["Çıkış", (p.releaseDate || "").slice(0, 10)],
    ["PEGI", p.pegi],
    ["Puan", p.rating ? `${p.rating} (${p.ratingCount} oy)` : ""],
    ["Platformlar", (p.availableOn || []).join(", ")],
    ["İndirim bitiş", p.dealEnd ? new Date(XS.dealEndMs(p.dealEnd)).toLocaleString("tr-TR") + (p.dealInfo && !p.dealInfo.expired ? " (" + p.dealInfo.text + " kaldı)" : "") : ""],
    ["Xbox dil listesi", p.xboxTr === false ? "Türkçe yazmıyor — Steam'den kontrol edildi" : ""],
    ["Kategoriler", (p.categories || []).join(", ")],
  ].filter(([, v]) => v);

  const srec = p.steamRec;
  const fe = p.estimate ? XS.fmtEstimate(p.estimate) : null;
  const extras = [];
  const scoreBadges = state.config.showScores === false ? [] : XS.scoreBadges(p.scores, state.config.reviewSources || {});
  if (scoreBadges.length) {
    const links = scoreBadges
      .map((b) =>
        b.url
          ? `<a href="${esc(b.url)}" target="_blank" rel="noopener" title="${esc(b.title)}"><b>${esc(b.label)}</b> ${esc(b.value)}</a>`
          : `<span title="${esc(b.title)}"><b>${esc(b.label)}</b> ${esc(b.value)}</span>`
      )
      .join(" · ");
    extras.push(`<div class="kv"><b>İnceleme puanları:</b> ${links} <span class="muted">— MC/OC/IGN/EG</span></div>`);
  }
  const ptBadge = state.config.showPlaytime === false ? null : XS.playtimeBadge(p.playtime);
  if (ptBadge) {
    const pr = p.playtime || {};
    const parts = [];
    if (pr.main) parts.push(`Ana hikâye <b>${esc(XS.fmtDuration(pr.main))}</b>`);
    if (pr.mainExtra) parts.push(`Ana+yan <b>${esc(XS.fmtDuration(pr.mainExtra))}</b>`);
    if (pr.completionist) parts.push(`%100 <b>${esc(XS.fmtDuration(pr.completionist))}</b>`);
    const link = pr.url ? ` <a href="${esc(pr.url)}" target="_blank" rel="noopener">HowLongToBeat ↗</a>` : "";
    extras.push(`<div class="kv"><b>Oynanış süresi:</b> ${parts.join(" · ")}${link}</div>`);
  }
  const gpLabels = XS.gamePassLabels(p, state.passes);
  if (gpLabels.length) {
    extras.push(
      `<div class="kv"><b>Abonelik:</b> ${esc(gpLabels.join(", "))} <span class="muted">— ek ücret ödemeden oynanabilir</span></div>`
    );
  }
  if (srec && srec.found && p.xboxTr === false) {
    extras.push(
      `<div class="kv"><b>Steam:</b> <a href="https://store.steampowered.com/app/${srec.appId}/" target="_blank" rel="noopener">${srec.turkish ? "Türkçe var ✓" : "Türkçe yok ✗"}</a>${srec.languages ? ` <span class="muted">${esc(srec.languages)}</span>` : ""}${srec.turkish ? ` <span class="muted">— Xbox listesinde Türkçe yok, muhtemelen Türkçe</span>` : ""}</div>`
    );
  }
  if (fe) {
    const conf = fe.confidence === "yuksek" ? "yüksek" : fe.confidence === "orta" ? "orta" : "düşük";
    extras.push(
      `<div class="kv"><b>Tahmini indirim:</b> ${esc(fe.long)}${p.estimate.sale ? " (" + esc(p.estimate.sale) + ")" : ""} <span class="muted">—${fe.exp ? ` beklenen ~%${fe.exp} •` : ""} güven: ${conf} • garanti değil</span></div>`
    );
  }
  el("mKv").innerHTML = kv.map(([k, v]) => `<div class="kv"><b>${k}:</b> ${esc(v)}</div>`).join("") + extras.join("");

  el("mDesc").textContent = p.shortDesc || "Açıklama yükleniyor...";
  el("mBuy").href = p.storeUrl;
  updateModalButtons();
  el("modal").classList.add("open");

  // Fiyat geçmişi: özet + basamaklı grafik + son kayıtlar
  const h = state.history[pid] || [];
  const ps = XS.priceStats(p, h);
  el("mHistoryWrap").style.display = h.length ? "block" : "none";
  const lb = XS.lowBadge(ps);
  const summary = ps
    ? `<div class="psum">
        <span>Kayıtlı en düşük: <b>${esc(XS.fmtMoney(ps.min, ps.currency))}</b> <span class="muted">(${esc(new Date(ps.minT).toLocaleDateString("tr-TR"))})</span></span>
        ${ps.msrp != null ? `<span>Normal fiyat: <b>${esc(XS.fmtMoney(ps.msrp, ps.currency))}</b></span>` : ""}
        <span class="muted">Kayıt başlangıcı: ${esc(new Date(ps.since).toLocaleDateString("tr-TR"))}</span>
        ${lb ? `<span class="low-badge inline ${lb.kind}" title="${esc(lb.title)}">${esc(lb.label)}</span>` : ""}
      </div>`
    : "";
  el("mHistory").innerHTML =
    summary +
    XS.priceChartSvg(ps) +
    `<div class="pnote muted">Fiyat yalnızca değiştiğinde kaydedilir; grafik eklentinin gördüğü dönemi kapsar.</div>` +
    h.slice(-12).reverse().map((x) => `<div class="hrow"><span>${new Date(x.t).toLocaleString("tr-TR")}</span><span>${fmt(x.price)} ${esc(p.currency || "TRY")} · %${Math.round(x.discount || 0)}</span></div>`).join("");

  // Açıklamayı API'den al (depoda tutulmuyor)
  if (state.descCache[pid]) {
    el("mDesc").textContent = state.descCache[pid];
  } else {
    fetchDescription(pid).then((desc) => {
      state.descCache[pid] = desc || p.shortDesc || "";
      if (state.current === pid) el("mDesc").textContent = state.descCache[pid];
    });
  }
}

async function fetchDescription(pid) {
  try {
    const res = await fetch(PRODUCTS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-MS-API-Version": "1.0",
        "MS-CV": "1.0",
        "X-XBL-Contract-Version": "1.0",
      },
      body: JSON.stringify({ productIds: [pid] }),
    });
    if (!res.ok) return "";
    const data = await res.json();
    const ps = (data.productSummaries || [])[0];
    return (ps && ps.description) || "";
  } catch (e) {
    return "";
  }
}

function updateModalButtons() {
  const pid = state.current;
  if (!pid) return;
  const watched = !!state.watchlist[pid];
  const hidden = !!state.hidden[pid];
  el("mWatch").textContent = watched ? "★ Takipte" : "☆ Takip et";
  el("mWatch").classList.toggle("on", watched);
  el("mHide").textContent = hidden ? "👁 Göster" : "🙈 Gizle";
  el("mWatch").onclick = () => toggleWatch(pid);
  el("mHide").onclick = () => toggleHide(pid);
  const inCart = !!state.cart[pid];
  el("mCart").textContent = inCart ? "🛒 Sepette" : "🛒 Sepete ekle";
  el("mCart").classList.toggle("on", inCart);
  el("mCart").onclick = () => toggleCart(pid);
}

// ---------------------------------------------------------------------------
// Sepet bütçesi
// ---------------------------------------------------------------------------
// Sepet takip listesinden ayrıdır; eklenirken o anki fiyat da saklanır
// (sonradan "eklediğinden beri ucuzladı/pahalandı" gösterilir).
async function toggleCart(pid) {
  const c = { ...state.cart };
  if (c[pid]) delete c[pid];
  else {
    const p = state.products[pid];
    c[pid] = { addedAt: new Date().toISOString(), addPrice: p && typeof p.listPrice === "number" ? p.listPrice : null };
  }
  await chrome.storage.local.set({ cart: c });
  state.cart = c;
  renderAll();
  if (state.current === pid) updateModalButtons();
}

// Bütçe aşılırsa öncelik: abonelikte OLMAYANLAR (aboneliktekiler satın almadan oynanabilir),
// sonra indirimi en erken bitecek olanlar, sonra en yüksek indirim, sonra ucuz olan.
function cartPlan(items, budget) {
  const order = items
    .filter((x) => typeof x.listPrice === "number")
    .slice()
    .sort((a, b) => {
      const ga = a.gp ? 1 : 0, gb = b.gp ? 1 : 0;
      const ea = a.dealInfo && !a.dealInfo.expired && (a.discount || 0) > 0 ? a.dealInfo.left : Infinity;
      const eb = b.dealInfo && !b.dealInfo.expired && (b.discount || 0) > 0 ? b.dealInfo.left : Infinity;
      return ga - gb || ea - eb || (b.discount || 0) - (a.discount || 0) || a.listPrice - b.listPrice;
    });
  const fits = new Set();
  let used = 0;
  if (budget) {
    for (const x of order) {
      if (used + x.listPrice <= budget + 0.001) { fits.add(x.productId); used += x.listPrice; }
    }
  }
  return { order, fits, used };
}

function renderCart() {
  const ids = Object.keys(state.cart);
  el("cartCount").textContent = ids.length;
  const panel = el("cartPanel");
  if (panel.hidden) return;
  const byId = {};
  for (const p of allProducts()) byId[p.productId] = p;
  const items = ids.map((id) => byId[id]).filter(Boolean);
  const missing = ids.length - items.length;   // katalogdan düşmüş oyunlar
  const cur = (items[0] && items[0].currency) || "TRY";
  const sum = (arr, f) => arr.reduce((s, x) => s + (typeof f(x) === "number" ? f(x) : 0), 0);
  const priced = items.filter((x) => typeof x.listPrice === "number");
  const total = sum(priced, (x) => x.listPrice);
  const normal = sum(priced, (x) => (typeof x.msrp === "number" && x.msrp > 0 ? x.msrp : x.listPrice));
  const saving = Math.max(0, normal - total);
  const onSale = priced.filter((x) => (x.discount || 0) > 0);
  const notOnSale = priced.filter((x) => !((x.discount || 0) > 0));
  const gpItems = priced.filter((x) => x.gp);
  const budget = state.cartBudget;
  const plan = cartPlan(priced, budget);
  const m = (n) => esc(XS.fmtMoney(n, cur));

  const lines = [];
  lines.push(`<div class="cp-big"><span>Toplam</span><b>${m(total)}</b></div>`);
  if (saving > 0.005) lines.push(`<div class="cp-row"><span>Normal fiyatla</span><span class="old">${m(normal)}</span></div><div class="cp-row save"><span>Tasarruf</span><b>${m(saving)} <span class="muted">(%${Math.round((saving / normal) * 100)})</span></b></div>`);
  if (budget) {
    const left = budget - total;
    lines.push(left >= 0
      ? `<div class="cp-row ok"><span>Bütçe (${m(budget)})</span><b>${m(left)} kalıyor</b></div>`
      : `<div class="cp-row over"><span>Bütçe (${m(budget)})</span><b>${m(-left)} aşıyor</b></div>`);
    if (left < 0 && plan.fits.size) lines.push(`<div class="cp-tip">Bütçeye sığanlar ✓ ile işaretli (${plan.fits.size} oyun, ${m(plan.used)}): önce abonelikte olmayanlar, sonra indirimi erken bitenler, sonra en yüksek indirimliler.</div>`);
  }
  const parts = [];
  if (onSale.length) parts.push(`${onSale.length} indirimde`);
  if (notOnSale.length) parts.push(`${notOnSale.length} indirimde değil`);
  if (gpItems.length) parts.push(`${gpItems.length} abonelikte (satın almadan oynanabilir: ${m(sum(gpItems, (x) => x.listPrice))})`);
  if (missing) parts.push(`${missing} oyun artık katalogda değil`);
  if (parts.length) lines.push(`<div class="cp-tip">${esc(parts.join(" • "))}</div>`);
  el("cartSummary").innerHTML = items.length ? lines.join("") : `<div class="cp-tip">Sepet boş. Kartlardaki 🛒 düğmesiyle oyun ekle.</div>`;

  const showOrder = budget && total > budget ? plan.order.concat(items.filter((x) => typeof x.listPrice !== "number")) : items.slice().sort((a, b) => (b.discount || 0) - (a.discount || 0));
  el("cartList").innerHTML = showOrder.map((p) => {
    const c = state.cart[p.productId] || {};
    const disc = p.discount || 0;
    const delta = typeof c.addPrice === "number" && typeof p.listPrice === "number" ? p.listPrice - c.addPrice : 0;
    const deltaHtml = Math.abs(delta) > 0.005
      ? `<span class="cp-delta ${delta < 0 ? "down" : "up"}" title="Sepete eklediğinde ${esc(XS.fmtMoney(c.addPrice, cur))} idi">${delta < 0 ? "↓" : "↑"} ${m(Math.abs(delta))}</span>`
      : "";
    const fit = budget && total > budget ? (plan.fits.has(p.productId) ? `<span class="cp-fit" title="Bütçeye sığıyor">✓</span>` : `<span class="cp-nofit" title="Bütçeye sığmıyor">—</span>`) : "";
    const ends = disc > 0 && p.dealInfo && !p.dealInfo.expired ? `<span class="muted">⏳ ${esc(p.dealInfo.text)}</span>` : "";
    const est = disc <= 0 && p.estimate ? `<span class="muted" title="${esc(XS.fmtEstimate(p.estimate).title)}">tahmini indirim: ${esc(XS.fmtEstimate(p.estimate).badge)}</span>` : "";
    const lb = disc > 0 ? XS.lowBadge(XS.priceStats(p, state.history[p.productId])) : null;
    return `<div class="cp-item" data-open="${esc(p.productId)}">
      ${fit}
      <img src="${esc(p.boxArt || p.poster || "")}" alt="" />
      <div class="cp-info">
        <div class="cp-title">${esc(p.title)}</div>
        <div class="cp-meta">${disc > 0 ? `<span class="cp-disc">-%${Math.round(disc)}</span>` : ""}${lb ? `<span class="cp-low" title="${esc(lb.title)}">${esc(lb.label)}</span>` : ""}${p.gp ? `<span class="cp-gp">${esc(p.gp)}</span>` : ""}${ends}${est}</div>
      </div>
      <div class="cp-price"><b>${typeof p.listPrice === "number" ? m(p.listPrice) : "fiyat yok"}</b>${disc > 0 && p.msrp ? `<span class="old">${m(p.msrp)}</span>` : ""}${deltaHtml}</div>
      <button class="cp-x" type="button" data-uncart="${esc(p.productId)}" title="Sepetten çıkar" aria-label="${esc(p.title)} sepetten çıkar">✕</button>
    </div>`;
  }).join("");
  el("cartList").querySelectorAll("img").forEach((img) => img.addEventListener("error", () => { img.style.opacity = "0.15"; }, { once: true }));
}

function setCartOpen(open) {
  el("cartPanel").hidden = !open;
  el("cartBtn").setAttribute("aria-expanded", String(open));
  if (open) {
    el("cartBudget").value = state.cartBudget || "";
    renderCart();
  }
}
el("cartBtn").addEventListener("click", () => setCartOpen(el("cartPanel").hidden));
el("cartClose").addEventListener("click", () => setCartOpen(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !el("cartPanel").hidden && !el("modal").classList.contains("open")) setCartOpen(false); });
let budgetT = null;
el("cartBudget").addEventListener("input", () => {
  const v = Number(String(el("cartBudget").value).replace(",", "."));
  state.cartBudget = v > 0 ? v : null;
  clearTimeout(budgetT);
  budgetT = setTimeout(() => chrome.storage.local.set({ cartBudget: state.cartBudget }), 400);
  renderCart();
});
el("cartList").addEventListener("click", async (e) => {
  const x = e.target.closest("[data-uncart]");
  if (x) { e.stopPropagation(); await toggleCart(x.dataset.uncart); return; }
  const row = e.target.closest("[data-open]");
  if (row) openDetail(row.dataset.open);
});
el("cartClear").addEventListener("click", async () => {
  if (!Object.keys(state.cart).length) return;
  if (!confirm("Sepetteki tüm oyunlar çıkarılsın mı?")) return;
  state.cart = {};
  await chrome.storage.local.set({ cart: {} });
  renderAll();
});
el("cartCopy").addEventListener("click", async () => {
  const byId = {};
  for (const p of allProducts()) byId[p.productId] = p;
  const items = Object.keys(state.cart).map((id) => byId[id]).filter(Boolean);
  if (!items.length) return;
  const cur = items[0].currency || "TRY";
  const total = items.reduce((s, x) => s + (typeof x.listPrice === "number" ? x.listPrice : 0), 0);
  const text = items.map((p) => `• ${p.title} — ${XS.fmtMoney(p.listPrice, cur)}${(p.discount || 0) > 0 ? ` (-%${Math.round(p.discount)})` : ""}\n  ${p.storeUrl}`).join("\n") +
    `\nToplam: ${XS.fmtMoney(total, cur)}`;
  try {
    await navigator.clipboard.writeText(text);
    el("cartCopy").textContent = "Kopyalandı ✓";
  } catch (e) {
    el("cartCopy").textContent = "Kopyalanamadı";
  }
  setTimeout(() => (el("cartCopy").textContent = "Listeyi kopyala"), 1500);
});

el("mClose").addEventListener("click", () => el("modal").classList.remove("open"));
el("modal").addEventListener("click", (e) => {
  if (e.target.id === "modal") el("modal").classList.remove("open");
});

// ---------------------------------------------------------------------------
// Başlat
// ---------------------------------------------------------------------------
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const keys = Object.keys(changes);
  if (keys.length === 1 && keys[0] === "status") {
    state.status = changes.status.newValue || {};
    el("status").textContent = state.status.refreshing
      ? state.status.phase || "Yenileniyor..."
      : state.status.lastError
      ? "Hata: " + state.status.lastError
      : "Hazır";
    return;
  }
  if (changes.products || changes.watchlist || changes.hidden || changes.mnk) {
    load();
    return;
  }
  if (changes.cart || changes.cartBudget) {
    // başka bir sekmede değişti
    if (changes.cart) state.cart = changes.cart.newValue || {};
    if (changes.cartBudget) {
      const v = changes.cartBudget.newValue;
      state.cartBudget = typeof v === "number" && v > 0 ? v : null;
      if (document.activeElement !== el("cartBudget")) el("cartBudget").value = state.cartBudget || "";
    }
    renderAll();
    if (state.current) updateModalButtons();
  }
  let rerender = false;
  if (changes.steam) {
    state.steam = changes.steam.newValue || {};
    buildSteamIndex();
    rerender = true;
  }
  if (changes.reviews) {
    state.reviews = changes.reviews.newValue || {};
    buildReviewIndex();
    rerender = true;
  }
  if (changes.playtime) {
    state.playtime = changes.playtime.newValue || {};
    buildPlaytimeIndex();
    rerender = true;
  }
  if (changes.history) {
    state.history = changes.history.newValue || {};
    rerender = true;
  }
  if (changes.salesCalendar) {
    state.salesCalendar = changes.salesCalendar.newValue || null;
    rerender = true;
  }
  if (changes.config) {
    state.config = changes.config.newValue || {};
    rerender = true;
  }
  if (rerender) renderAll();
});

load();
setInterval(async () => {
  if (state.status.refreshing) {
    const d = await chrome.storage.local.get("status");
    state.status = d.status || {};
    el("status").textContent = state.status.phase || "Yenileniyor...";
  }
}, 1500);
