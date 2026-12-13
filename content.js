// content.js - xbox.com sayfasına bindirilmiş panel: çoklu sıralama, filtreler,
// takip yıldızı ve klavye/fare rozeti. Sayfanın kendi DOM'unu yeniden kurmaz;
// yalnızca grid öğelerine CSS "order" ve "display" uygular.

(function () {
  if (window.__xsContentLoaded) return;
  window.__xsContentLoaded = true;

  const XS = window.XS;
  const state = {
    products: {},
    watchlist: {},
    hidden: {},
    history: {},
    mnk: null,
    mnkIndex: null,
    steam: {},
    steamByPid: {},
    steamReq: {},
    steamTimer: null,
    steamLastBatch: 0,
    reviews: {},
    reviewsByPid: {},
    reviewReq: {},
    reviewTimer: null,
    reviewLastBatch: 0,
    playtime: {},
    playtimeByPid: {},
    ptReq: {},
    ptTimer: null,
    ptLastBatch: 0,
    config: {},
    salesCalendar: null,
    passes: null,
    status: {},
    sortKeys: [{ id: "discount", dir: -1 }],
    filters: { q: "", minDisc: 0, maxPrice: null, onlyDeals: true, onlyMnk: false, onlyWatch: false, onlySteamTr: false, onlyEstimates: false, onlyDealSoon: false, onlyGamePass: false },
    dark: false,
    hideFilters: false,
    ready: false,
    lastPid: null,
    loadAllRunning: false,
    loadAllStop: false,
    loadAllCount: 0,
  };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
  const escAttr = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function findGrid() {
    return document.querySelector('ol[class*="SearchProductGrid-module__container"]');
  }

  // -------------------------------------------------------------------------
  // "Daha fazla yükle" otomatiği — tek tıkla tüm sonuçları getirir.
  // -------------------------------------------------------------------------
  function findLoadMore() {
    const buttons = [...document.querySelectorAll("button")];
    // 1. aria-label içinde "daha fazla" geçenler
    let b = buttons.find((x) => /daha fazla/i.test(x.getAttribute("aria-label") || ""));
    if (b) return b;
    // 2. Görünen metni içinde "daha fazla" geçenler (tam eşleşme değil)
    b = buttons.find((x) => /daha fazla/i.test((x.textContent || "").trim()));
    if (b) return b;
    // 3. Class veya data-m içinde loadmore/daha-fazla geçenler
    b = buttons.find((x) =>
      /load.?more|daha.?fazla/i.test((x.className || "") + " " + (x.getAttribute("data-m") || ""))
    );
    return b || null;
  }

  function gridCount() {
    const g = findGrid();
    return g ? g.children.length : 0;
  }

  function wait(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  // Yeni kartların gelmesini bekle (en fazla timeoutMs).
  async function waitGrow(before, timeoutMs) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      await wait(500);
      if (gridCount() > before) return true;
    }
    return false;
  }

  function updateLoadAllBtn() {
    const b = $("#xs-loadall");
    if (!b) return;
    if (state.loadAllRunning) {
      b.textContent = `⏹ Durdur (${state.loadAllCount || gridCount()})`;
      b.classList.add("on");
      b.title = "Tüm sonuçlar yükleniyor — durdurmak için tıkla";
    } else {
      b.textContent = "⏬ Tümünü yükle";
      b.classList.remove("on");
      b.title = "'Daha fazla yükle' düğmesine tek tek basmak yerine tüm sonuçları yükler";
    }
  }

  function loadAllResults() {
    if (state.loadAllRunning) {
      state.loadAllRunning = false;
      state.loadAllStop = true;
      try {
        chrome.runtime.sendMessage({ type: "loadAllStop" });
      } catch (e) {}
      updateLoadAllBtn();
      return;
    }
    if (!findGrid()) return;
    state.loadAllRunning = true;
    state.loadAllStop = false;
    state.loadAllCount = gridCount();
    updateLoadAllBtn();
    try {
      chrome.runtime.sendMessage({ type: "loadAllStart" });
    } catch (e) {
      state.loadAllRunning = false;
      updateLoadAllBtn();
    }
  }

  // -------------------------------------------------------------------------
  // Depo
  // -------------------------------------------------------------------------
  async function loadStorage() {
    const d = await chrome.storage.local.get([
      "products", "watchlist", "hidden", "history", "mnk", "steam", "reviews", "playtime",
      "status", "uiSort", "uiFilters", "config", "salesCalendar", "uiDark", "uiHideFilters", "passes",
    ]);
    state.products = d.products || {};
    state.watchlist = d.watchlist || {};
    state.hidden = d.hidden || {};
    state.history = d.history || {};
    state.mnk = d.mnk || null;
    state.steam = d.steam || {};
    state.reviews = d.reviews || {};
    state.playtime = d.playtime || {};
    state.status = d.status || {};
    state.config = d.config || {};
    state.salesCalendar = d.salesCalendar || null;
    state.passes = (d.passes && d.passes.passes) || null;
    state.mnkIndex = XS.buildMnkIndex(state.mnk);
    buildSteamIndex();
    buildReviewIndex();
    buildPlaytimeIndex();
    if (Array.isArray(d.uiSort) && d.uiSort.length) state.sortKeys = d.uiSort;
    if (d.uiFilters && typeof d.uiFilters === "object") state.filters = { ...state.filters, ...d.uiFilters };
    state.dark = !!d.uiDark;
    state.hideFilters = !!d.uiHideFilters;
    applyDark();
    applyFilterRail();
    state.ready = true;
    renderPanel();
    applyToPage();
  }

  function buildSteamIndex() {
    const byPid = {};
    for (const rec of Object.values(state.steam || {})) {
      if (rec && rec.pid) byPid[rec.pid] = rec;
    }
    state.steamByPid = byPid;
  }

  function steamRecFor(title, pid) {
    const key = XS.steamKey(title);
    if (key && state.steam[key]) return state.steam[key];
    if (pid && state.steamByPid[pid]) return state.steamByPid[pid];
    return null;
  }

  function buildReviewIndex() {
    const byPid = {};
    for (const rec of Object.values(state.reviews || {})) {
      if (rec && rec.pid) byPid[rec.pid] = rec;
    }
    state.reviewsByPid = byPid;
  }

  function reviewRecFor(title, pid) {
    const key = XS.reviewKey(title);
    if (key && state.reviews[key]) return state.reviews[key];
    if (pid && state.reviewsByPid[pid]) return state.reviewsByPid[pid];
    return null;
  }

  function buildPlaytimeIndex() {
    const byPid = {};
    for (const rec of Object.values(state.playtime || {})) {
      if (rec && rec.pid) byPid[rec.pid] = rec;
    }
    state.playtimeByPid = byPid;
  }

  function playtimeRecFor(title, pid) {
    const key = XS.reviewKey(title);
    if (key && state.playtime[key]) return state.playtime[key];
    if (pid && state.playtimeByPid[pid]) return state.playtimeByPid[pid];
    return null;
  }

  // Koyu mod: yalnızca sayfa gövdesini ters çevirir; panel gövde dışında kalır.
  function applyDark() {
    document.documentElement.classList.toggle("xs-dark", !!state.dark);
    const btn = $("#xs-dark");
    if (btn) {
      btn.textContent = state.dark ? "☀" : "🌙";
      btn.title = state.dark ? "Koyu modu kapat" : "Koyu modu aç";
      btn.classList.toggle("on", !!state.dark);
    }
  }

  async function toggleDark() {
    state.dark = !state.dark;
    applyDark();
    await chrome.storage.local.set({ uiDark: state.dark });
  }

  // Xbox "Tüm oyunlar" sayfasındaki sol filtre rayını gizle/göster.
  function applyFilterRail() {
    document.documentElement.classList.toggle("xs-hide-filters", !!state.hideFilters);
    const btn = $("#xs-filters");
    if (btn) {
      btn.classList.toggle("on", !!state.hideFilters);
      btn.title = state.hideFilters ? "Xbox filtre panelini göster" : "Xbox filtre panelini gizle";
    }
  }

  async function toggleFilters() {
    state.hideFilters = !state.hideFilters;
    applyFilterRail();
    try {
      window.dispatchEvent(new Event("resize"));
    } catch (e) {}
    await chrome.storage.local.set({ uiHideFilters: state.hideFilters });
  }

  function saveSort() {
    chrome.storage.local.set({ uiSort: state.sortKeys });
  }
  function saveFilters() {
    chrome.storage.local.set({ uiFilters: state.filters });
  }

  // -------------------------------------------------------------------------
  // Panel
  // -------------------------------------------------------------------------
  function buildPanel() {
    const root = document.createElement("div");
    root.id = "xs-root";
    root.className = "xs-collapsed";
    root.innerHTML = `
      <button id="xs-fab" class="xs-fab" type="button" title="Xbox İndirim: sıralama ve filtreler">
        <span class="xs-fab-icon">⇅</span><span id="xs-fab-count" class="xs-fab-count"></span>
      </button>
      <div id="xs-panel" class="xs-panel" role="dialog" aria-label="Xbox İndirim paneli">
        <div class="xs-head">
          <span class="xs-logo"></span>
          <span class="xs-title">Xbox İndirim</span>
          <span class="xs-ver" id="xs-ver" title="Eklenti sürümü"></span>
          <span class="xs-spacer"></span>
          <button id="xs-filters" class="xs-icon" type="button" title="Xbox filtre panelini gizle">▤</button>
          <button id="xs-dark" class="xs-icon" type="button" title="Koyu modu aç">🌙</button>
          <button id="xs-collapse" class="xs-icon" type="button" title="Küçült">—</button>
        </div>
        <div class="xs-body">
          <input id="xs-q" class="xs-input" type="text" placeholder="Oyun ara…" />
          <div class="xs-row">
            <select id="xs-disc" class="xs-input">
              <option value="0">Tüm indirimler</option>
              <option value="10">%10+</option>
              <option value="25">%25+</option>
              <option value="40">%40+</option>
              <option value="50">%50+</option>
              <option value="60">%60+</option>
              <option value="70">%70+</option>
              <option value="80">%80+</option>
              <option value="90">%90+</option>
            </select>
            <input id="xs-max" class="xs-input" type="number" min="0" placeholder="Maks ₺" />
          </div>
          <label class="xs-check"><input type="checkbox" id="xs-onlydeals" checked> Sadece indirimli</label>

          <div class="xs-sortrow">
            <select id="xs-sort" class="xs-input">
              ${XS.FIELDS.map((f) => `<option value="${f.id}">${f.label}</option>`).join("")}
            </select>
            <button id="xs-dir" class="xs-dirbtn" type="button" title="Sıralama yönü">↓</button>
          </div>

          <details class="xs-details" id="xs-sort-box">
            <summary>Çoklu sıralama</summary>
            <div id="xs-fields" class="xs-fields"></div>
            <div id="xs-active" class="xs-active"></div>
          </details>

          <details class="xs-details" id="xs-filter-box">
            <summary id="xs-filter-summary">Diğer filtreler</summary>
            <div class="xs-checks">
              <label><input type="checkbox" id="xs-onlymnk"> Klavye/fare</label>
              <label><input type="checkbox" id="xs-onlywatch"> Sadece takip</label>
              <label><input type="checkbox" id="xs-steamtr"> Steam'de TR</label>
              <label><input type="checkbox" id="xs-estimates"> Yakında indirim</label>
              <label><input type="checkbox" id="xs-dealsoon"> 24s içinde biten</label>
              <label><input type="checkbox" id="xs-gamepass"> Abonelikte</label>
            </div>
          </details>

          <div id="xs-current" class="xs-current" style="display:none"></div>
          <button id="xs-loadall" class="xs-loadall" type="button">⏬ Tümünü yükle</button>
        </div>
        <div class="xs-foot">
          <span id="xs-count">0 oyun</span>
          <span class="xs-spacer"></span>
          <button id="xs-refresh" class="xs-link" type="button">Yenile</button>
          <button id="xs-advanced" class="xs-link" type="button">Gelişmiş</button>
        </div>
        <div id="xs-note" class="xs-note" hidden></div>
      </div>`;
    document.documentElement.appendChild(root);

    $("#xs-fab").addEventListener("click", () => root.classList.toggle("xs-collapsed"));
    $("#xs-collapse").addEventListener("click", () => root.classList.add("xs-collapsed"));
    $("#xs-loadall").addEventListener("click", () => loadAllResults());

    $("#xs-q").addEventListener("input", (e) => {
      state.filters.q = e.target.value.trim().toLowerCase();
      saveFilters();
      applyToPage();
    });
    $("#xs-disc").addEventListener("change", (e) => {
      state.filters.minDisc = Number(e.target.value) || 0;
      saveFilters();
      applyToPage();
    });
    $("#xs-max").addEventListener("input", (e) => {
      const v = e.target.value.trim();
      state.filters.maxPrice = v === "" ? null : Number(v);
      saveFilters();
      applyToPage();
    });
    $("#xs-onlydeals").addEventListener("change", (e) => {
      state.filters.onlyDeals = e.target.checked;
      if (state.filters.onlyDeals) state.filters.onlyEstimates = false;
      saveFilters();
      renderPanel();
      applyToPage();
    });
    $("#xs-sort").addEventListener("change", (e) => {
      const id = e.target.value;
      const f = XS.FIELDS.find((x) => x.id === id);
      state.sortKeys = [{ id, dir: f ? f.dir : 1 }];
      saveSort();
      renderPanel();
      applyToPage();
    });
    $("#xs-dir").addEventListener("click", () => {
      if (!state.sortKeys.length) state.sortKeys = [{ id: "discount", dir: -1 }];
      state.sortKeys[0].dir = state.sortKeys[0].dir === 1 ? -1 : 1;
      saveSort();
      renderPanel();
      applyToPage();
    });
    $("#xs-onlymnk").addEventListener("change", (e) => {
      state.filters.onlyMnk = e.target.checked;
      saveFilters();
      renderPanel();
      applyToPage();
    });
    $("#xs-onlywatch").addEventListener("change", (e) => {
      state.filters.onlyWatch = e.target.checked;
      saveFilters();
      renderPanel();
      applyToPage();
    });
    $("#xs-steamtr").addEventListener("change", (e) => {
      state.filters.onlySteamTr = e.target.checked;
      saveFilters();
      renderPanel();
      applyToPage();
    });
    $("#xs-estimates").addEventListener("change", (e) => {
      state.filters.onlyEstimates = e.target.checked;
      if (state.filters.onlyEstimates) state.filters.onlyDeals = false;
      saveFilters();
      renderPanel();
      applyToPage();
    });
    $("#xs-dealsoon").addEventListener("change", (e) => {
      state.filters.onlyDealSoon = e.target.checked;
      saveFilters();
      renderPanel();
      applyToPage();
    });
    $("#xs-gamepass").addEventListener("change", (e) => {
      state.filters.onlyGamePass = e.target.checked;
      saveFilters();
      renderPanel();
      applyToPage();
    });
    $("#xs-dark").addEventListener("click", toggleDark);
    $("#xs-filters").addEventListener("click", toggleFilters);

    $("#xs-refresh").addEventListener("click", async () => {
      $("#xs-note").hidden = false;
      $("#xs-note").textContent = "Yenileme başlatıldı…";
      await chrome.runtime.sendMessage({ type: "refresh" });
    });
    $("#xs-advanced").addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "openDeals" });
    });

    renderPanel();
  }

  function renderPanel() {
    if (!$("#xs-fields")) return;

    // Alan düğmeleri
    const fields = $("#xs-fields");
    fields.innerHTML = XS.FIELDS.map((f) => {
      const active = state.sortKeys.find((k) => k.id === f.id);
      return `<button type="button" class="xs-field ${active ? "active" : ""}" data-id="${f.id}">${f.label}${active ? `<span class="xs-dir">${active.dir === 1 ? "↑" : "↓"}</span>` : ""}</button>`;
    }).join("");
    $$(".xs-field", fields).forEach((b) => {
      b.addEventListener("click", () => toggleField(b.dataset.id));
    });

    // Aktif sıralama zinciri
    const active = $("#xs-active");
    active.innerHTML = state.sortKeys.map((k, i) => {
      const f = XS.FIELDS.find((x) => x.id === k.id);
      return `<span class="xs-chip" data-id="${k.id}" title="Yönü değiştir">
        <b>${i + 1}.</b> ${f ? f.label : k.id} <span class="xs-dir">${k.dir === 1 ? "↑" : "↓"}</span>
        <button type="button" class="xs-x" data-remove="${k.id}" title="Kaldır">×</button>
      </span>`;
    }).join("") || `<span class="xs-empty">Varsayılan: İndirim ↓</span>`;
    $$(".xs-chip", active).forEach((chip) => {
      chip.addEventListener("click", (e) => {
        if (e.target.classList.contains("xs-x")) return;
        const id = chip.dataset.id;
        const k = state.sortKeys.find((x) => x.id === id);
        if (k) k.dir = k.dir === 1 ? -1 : 1;
        saveSort();
        renderPanel();
        applyToPage();
      });
    });
    $$(".xs-x", active).forEach((b) => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        state.sortKeys = state.sortKeys.filter((k) => k.id !== b.dataset.remove);
        saveSort();
        renderPanel();
        applyToPage();
      });
    });

    // Form değerleri
    if ($("#xs-q") && document.activeElement !== $("#xs-q")) $("#xs-q").value = state.filters.q || "";
    if ($("#xs-disc")) $("#xs-disc").value = String(state.filters.minDisc || 0);
    if ($("#xs-max") && document.activeElement !== $("#xs-max")) $("#xs-max").value = state.filters.maxPrice == null ? "" : state.filters.maxPrice;
    if ($("#xs-onlydeals")) $("#xs-onlydeals").checked = !!state.filters.onlyDeals;
    if ($("#xs-onlymnk")) $("#xs-onlymnk").checked = !!state.filters.onlyMnk;
    if ($("#xs-onlywatch")) $("#xs-onlywatch").checked = !!state.filters.onlyWatch;
    if ($("#xs-steamtr")) $("#xs-steamtr").checked = !!state.filters.onlySteamTr;
    if ($("#xs-estimates")) $("#xs-estimates").checked = !!state.filters.onlyEstimates;
    if ($("#xs-dealsoon")) $("#xs-dealsoon").checked = !!state.filters.onlyDealSoon;
    if ($("#xs-gamepass")) $("#xs-gamepass").checked = !!state.filters.onlyGamePass;

    const first = state.sortKeys[0] || { id: "discount", dir: -1 };
    if ($("#xs-sort")) $("#xs-sort").value = first.id;
    if ($("#xs-dir")) {
      $("#xs-dir").textContent = first.dir === 1 ? "↑" : "↓";
      $("#xs-dir").title = first.dir === 1 ? "Artan sıralama" : "Azalan sıralama";
    }
    const advCount = ["onlyMnk", "onlyWatch", "onlySteamTr", "onlyEstimates", "onlyDealSoon", "onlyGamePass"].filter(
      (k) => state.filters[k]
    ).length;
    if ($("#xs-filter-summary")) {
      $("#xs-filter-summary").textContent = advCount ? `Diğer filtreler (${advCount})` : "Diğer filtreler";
    }
    applyDark();
    updateLoadAllBtn();

    // Kısa durum notu (yalnızca gerektiğinde görünür)
    const n = Object.keys(state.products).length;
    const st = state.status || {};
    const note = $("#xs-note");
    if (note) {
      if (st.refreshing) {
        note.hidden = false;
        note.textContent = st.phase || "Yenileniyor…";
      } else if (!n) {
        note.hidden = false;
        note.textContent = "Katalog yüklenmedi. Yenile'ye bas.";
      } else if (state.layoutBroken) {
        note.hidden = false;
        note.textContent = "Xbox sayfa yapısı değişmiş olabilir: oyun listesi bulunamadı, kartlara rozet eklenemiyor.";
      } else if (st.lastWarning || (st.sources && Object.keys(st.sources).length)) {
        const src = Object.values(st.sources || {}).map((s) => `${s.name}: ${s.reason}`);
        note.hidden = false;
        note.textContent = [st.lastWarning, ...src].filter(Boolean).join(" • ");
      } else {
        note.hidden = true;
        note.textContent = "";
      }
    }
    updateCurrentProduct();
  }

  function toggleField(id) {
    const existing = state.sortKeys.find((k) => k.id === id);
    if (existing) {
      existing.dir = existing.dir === 1 ? -1 : 1;
    } else {
      const f = XS.FIELDS.find((x) => x.id === id);
      state.sortKeys.push({ id, dir: f ? f.dir : 1 });
    }
    saveSort();
    renderPanel();
    applyToPage();
  }

  // -------------------------------------------------------------------------
  // Sayfaya uygulama
  // -------------------------------------------------------------------------
  let applyTimer = null;
  function scheduleApply() {
    if (applyTimer) return;
    applyTimer = setTimeout(() => {
      applyTimer = null;
      applyToPage();
    }, 120);
  }

  function collectEntries(grid) {
    return [...grid.children]
      .filter((li) => li.tagName === "LI")
      .map((li) => {
        const a = li.querySelector('a[href*="/games/store/"]');
        let pid = null;
        if (a) {
          const dm = a.getAttribute("data-m");
          if (dm) {
            try {
              pid = JSON.parse(dm).pid || null;
            } catch (e) {}
          }
          if (!pid) pid = XS.productIdFromHref(a.getAttribute("href"));
        }
        const card = XS.parseCardText(a ? a.innerText : li.innerText);
        const upid = pid ? pid.toUpperCase() : null;
        const data = upid ? state.products[upid] : null;
        const title = (data && data.title) || card.title;
        const mnk = XS.hasMnk(upid, title, state.mnkIndex);
        const cardDisc = card.discount || 0;
        const dataDisc = data && data.discount != null ? data.discount : null;
        // Sayfadaki canlı kart indirim gösteriyorsa onu esas al (depo verisi eski olabilir).
        const disc = cardDisc > 0 ? cardDisc : dataDisc != null ? dataDisc : 0;
        const steamRec = steamRecFor(title, upid);
        const scores = reviewRecFor(title, upid);
        const playtime = playtimeRecFor(title, upid);
        const rating = data && data.rating != null ? Number(data.rating) : null;
        const ratingCount = data && data.ratingCount ? Number(data.ratingCount) : 0;
        const year = data && data.releaseDate ? String(data.releaseDate).slice(0, 4) : null;
        const release = data && data.releaseDate ? data.releaseDate : "";
        const gp = XS.gamePassShort(data, state.passes);
        const dealInfo = data && data.dealEnd ? XS.dealEndInfo(data.dealEnd) : null;
        const soon = !!(dealInfo && !dealInfo.expired && dealInfo.left <= 24 * 3600 * 1000 && disc > 0);
        let estimate = null;
        if (state.config.showEstimates !== false && disc <= 0 && upid) {
          estimate = XS.estimateDiscount({ discount: disc }, state.history[upid], state.salesCalendar);
        }
        return {
          li, a, pid: upid, card, data, mnk, title, disc, steamRec, scores, playtime, rating, ratingCount, year, release,
          estimate, gp, dealInfo, soon, candidate: !!(data && data.xboxTr === false),
        };
      });
  }

  function matches(entry) {
    const f = state.filters;
    if (entry.pid && state.hidden[entry.pid]) return false;
    if (f.onlyWatch && !(entry.pid && state.watchlist[entry.pid])) return false;
    if (f.onlyMnk && !entry.mnk) return false;
    if (f.onlySteamTr && !(entry.candidate && entry.steamRec && entry.steamRec.turkish)) return false;
    if (f.onlyGamePass && !entry.gp) return false;
    if (f.onlyDealSoon && !entry.soon) return false;
    const disc = entry.disc != null ? entry.disc : entry.data && entry.data.discount != null ? entry.data.discount : entry.card.discount || 0;
    if (f.onlyDeals && !(disc > 0)) return false;
    if (f.onlyEstimates) {
      if (!entry.estimate || !entry.estimate.date) return false;
      const days = Math.ceil((entry.estimate.date.getTime() - Date.now()) / 86400000);
      if (days < 0 || days > 120) return false;
    }
    if (disc < (f.minDisc || 0)) return false;
    const price = entry.data && entry.data.listPrice != null ? entry.data.listPrice : entry.card.price;
    if (f.maxPrice != null && price != null && price > f.maxPrice) return false;
    if (f.q) {
      const hay = (entry.title + " " + ((entry.data && entry.data.publisher) || "") + " " + ((entry.data && entry.data.categories) || []).join(" ")).toLowerCase();
      if (!hay.includes(f.q)) return false;
    }
    return true;
  }

  function applyToPage() {
    if (!state.ready) return;
    applyFilterRail();
    const grid = findGrid();
    if (!grid) return;
    const entries = collectEntries(grid);

    let visible = 0;
    for (const e of entries) {
      const pass = matches(e);
      e.li.style.display = pass ? "" : "none";
      if (pass) visible++;
      decorateCard(e);
    }

    const vis = entries.filter((e) => e.li.style.display !== "none");
    vis.sort((a, b) => XS.compareItems(a, b, state.sortKeys));
    vis.forEach((e, i) => {
      e.li.style.order = String(i);
    });

    const count = $("#xs-count");
    if (count) count.textContent = `${visible} / ${entries.length} oyun`;
    const fabCount = $("#xs-fab-count");
    if (fabCount) fabCount.textContent = state.sortKeys.length > 1 ? String(state.sortKeys.length) : "";
    requestSteamChecks(entries);
    requestReviewChecks(entries);
    requestPlaytimeChecks(entries);
  }

  // Görünen kartlar için Steam kontrolünü (en fazla 8, 60 sn'de bir) iste.
  function requestSteamChecks(entries) {
    if (state.config.steamCheckEnabled === false) return;
    if (state.steamTimer) return;
    const now = Date.now();
    if (now - (state.steamLastBatch || 0) < 15000) return;
    const need = [];
    for (const e of entries) {
      if (e.li.style.display === "none" || !e.pid || !e.title) continue;
      // Steam kontrolü yalnızca "gizli Türkçe" adayları için anlamlı:
      // Xbox listesinde TR olan oyunlarda Steam zaten TR oluyor.
      if (!e.candidate) continue;
      const rec = e.steamRec;
      if (rec && now - (rec.checkedAt || 0) < 6 * 3600 * 1000) continue;
      if (state.steamReq[e.pid] && now - state.steamReq[e.pid] < 60000) continue;
      need.push({ title: e.title, pid: e.pid });
      if (need.length >= 8) break;
    }
    if (!need.length) return;
    state.steamTimer = setTimeout(() => {
      state.steamTimer = null;
      state.steamLastBatch = Date.now();
      for (const it of need) state.steamReq[it.pid] = Date.now();
      try {
        const p = chrome.runtime.sendMessage({ type: "steamCheck", items: need });
        if (p && p.catch) p.catch(() => {});
      } catch (e) {}
    }, 500);
  }

  // Görünen kartlar için inceleme puanlarını (en fazla 6, 15 sn'de bir) iste.
  function requestReviewChecks(entries) {
    if (state.config.showScores === false) return;
    if (state.reviewTimer) return;
    const now = Date.now();
    if (now - (state.reviewLastBatch || 0) < 15000) return;
    const need = [];
    for (const e of entries) {
      if (e.li.style.display === "none" || !e.title) continue;
      const key = XS.reviewKey(e.title);
      if (!key) continue;
      const rec = e.scores;
      const ttl = rec && rec.found ? 30 * 24 * 3600 * 1000 : 7 * 24 * 3600 * 1000;
      if (rec && rec.schema === XS.REVIEW_SCHEMA && now - (rec.checkedAt || 0) < ttl) continue;
      if (state.reviewReq[key] && now - state.reviewReq[key] < 10 * 60000) continue;
      need.push({ title: e.title, pid: e.pid });
      if (need.length >= 6) break;
    }
    if (!need.length) return;
    state.reviewTimer = setTimeout(() => {
      state.reviewTimer = null;
      state.reviewLastBatch = Date.now();
      for (const it of need) state.reviewReq[XS.reviewKey(it.title)] = Date.now();
      try {
        const p = chrome.runtime.sendMessage({ type: "reviewCheck", items: need });
        if (p && p.catch) p.catch(() => {});
      } catch (e) {}
    }, 600);
  }

  // Görünen kartlar için oynanış sürelerini (en fazla 6, 15 sn'de bir) iste.
  function requestPlaytimeChecks(entries) {
    if (state.config.showPlaytime === false) return;
    if (state.ptTimer) return;
    const now = Date.now();
    if (now - (state.ptLastBatch || 0) < 10000) return;
    const need = [];
    for (const e of entries) {
      if (e.li.style.display === "none" || !e.title) continue;
      const key = XS.reviewKey(e.title);
      if (!key) continue;
      const rec = e.playtime;
      const ttl = rec && rec.found ? 90 * 24 * 3600 * 1000 : 14 * 24 * 3600 * 1000;
      if (rec && now - (rec.checkedAt || 0) < ttl) continue;
      if (state.ptReq[key] && now - state.ptReq[key] < 10 * 60000) continue;
      need.push({ title: e.title, pid: e.pid, year: e.year || null });
      if (need.length >= 10) break;
    }
    if (!need.length) return;
    state.ptTimer = setTimeout(() => {
      state.ptTimer = null;
      state.ptLastBatch = Date.now();
      for (const it of need) state.ptReq[XS.reviewKey(it.title)] = Date.now();
      try {
        const p = chrome.runtime.sendMessage({ type: "playtimeCheck", items: need });
        if (p && p.catch) p.catch(() => {});
      } catch (e) {}
    }, 600);
  }

  function decorateCard(e) {
    if (!e.pid) return;
    const wrapper = e.li.querySelector('[class*="ProductCard-module__cardWrapper"]') || e.li;
    // Takip yıldızı
    let star = wrapper.querySelector(":scope > .xs-star");
    if (!star) {
      star = document.createElement("button");
      star.type = "button";
      star.className = "xs-star";
      star.addEventListener("click", onStarClick);
      wrapper.appendChild(star);
    }
    const watched = !!state.watchlist[e.pid];
    star.dataset.pid = e.pid;
    star.textContent = watched ? "★" : "☆";
    star.classList.toggle("on", watched);
    star.title = watched ? "Takipten çıkar" : "Takip et (indirim bildirimi al)";
    // Klavye/fare rozeti
    const boxArt = e.li.querySelector('[class*="ProductCard-module__boxArtContainer"]');
    if (boxArt) {
      // İnceleme puanı rozetleri (seçili kaynaklar; kartta en fazla 6)
      let scoreBox = boxArt.querySelector(":scope > .xs-scores");
      let badges = state.config.showScores === false ? [] : XS.scoreBadges(e.scores, state.config.reviewSources || {});
      if (badges.length > 6) {
        const rest = badges.slice(5);
        badges = badges.slice(0, 5);
        badges.push({
          id: "more",
          label: "+",
          value: String(rest.length),
          title: "Diğer puanlar: " + rest.map((b) => `${b.label} ${b.value}`).join(" • "),
          url: "",
        });
      }
      let scoreH = 0;
      if (badges.length) {
        if (!scoreBox) {
          scoreBox = document.createElement("div");
          scoreBox.className = "xs-scores";
          boxArt.appendChild(scoreBox);
        }
        const sig = badges.map((b) => b.id + ":" + b.value).join("|");
        if (scoreBox.dataset.sig !== sig) {
          scoreBox.dataset.sig = sig;
          scoreBox.innerHTML = badges
            .map((b) => `<span class="xs-score ${b.id}" title="${escAttr(b.title)}"><i>${escAttr(b.label)}</i>${escAttr(b.value)}</span>`)
            .join("");
        }
        boxArt.classList.add("xs-scores-on");
        scoreH = scoreBox.offsetHeight;
      } else {
        if (scoreBox) scoreBox.remove();
        boxArt.classList.remove("xs-scores-on");
      }

      let badge = boxArt.querySelector(":scope > .xs-mnk");
      if (e.mnk) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "xs-mnk";
          badge.textContent = "⌨ 🖱";
          boxArt.appendChild(badge);
        }
        badge.title = "Klavye ve fare desteği var (PureXbox listesi)";
      } else if (badge) {
        badge.remove();
      }

      // Steam Türkçe rozeti
      // "Gizli Türkçe": Xbox detayında Türkçe yazmıyor ama Steam'de Türkçe var.
      let steam = boxArt.querySelector(":scope > .xs-steam");
      const srec = e.steamRec;
      if (e.candidate && srec && srec.found && srec.turkish) {
        if (!steam) {
          steam = document.createElement("span");
          steam.className = "xs-steam";
          boxArt.appendChild(steam);
        }
        steam.textContent = "TR? Steam";
        steam.classList.add("on");
        steam.title =
          "Xbox detaylarında Türkçe yazmıyor; Steam sürümünde Türkçe var" +
          (srec.languages ? " (" + srec.languages + ")" : "") +
          " — muhtemelen Türkçe, denemeye değer.";
      } else if (steam) {
        steam.remove();
      }

      // Tahmini indirim rozeti (yalnızca indirimsiz oyunlarda)
      let est = boxArt.querySelector(":scope > .xs-est");
      if (e.estimate) {
        const fe = XS.fmtEstimate(e.estimate);
        if (!est) {
          est = document.createElement("span");
          est.className = "xs-est";
          boxArt.appendChild(est);
        }
        est.textContent = "⏳ " + fe.badge + (fe.exp ? ` · %${fe.exp}` : "");
        est.title = fe.title;
        est.className = "xs-est xs-conf-" + (fe.confidence || "dusuk");
        // stil sayfasindaki "top:6px !important" kuralini asmak icin onemli (important) olarak ver
        if (scoreH) est.style.setProperty("top", 6 + scoreH + 4 + "px", "important");
        else est.style.removeProperty("top");
      } else if (est) {
        est.remove();
      }

      // En düşük fiyat rozeti (yalnızca indirimli oyunlarda; tahmini indirim rozetiyle aynı yeri paylaşır)
      let lowEl = boxArt.querySelector(":scope > .xs-low");
      const lb = e.data && (e.data.discount || 0) > 0 ? XS.lowBadge(XS.priceStats(e.data, state.history[e.pid])) : null;
      if (lb) {
        if (!lowEl) {
          lowEl = document.createElement("span");
          boxArt.appendChild(lowEl);
        }
        lowEl.className = "xs-low xs-low-" + lb.kind;
        lowEl.textContent = lb.label;
        lowEl.title = lb.title;
        if (scoreH) lowEl.style.setProperty("top", 6 + scoreH + 4 + "px", "important");
        else lowEl.style.removeProperty("top");
      } else if (lowEl) {
        lowEl.remove();
      }

      // Abonelik (Game Pass vb.) rozeti
      let gp = boxArt.querySelector(":scope > .xs-gp");
      if (e.gp) {
        if (!gp) {
          gp = document.createElement("span");
          gp.className = "xs-gp";
          boxArt.appendChild(gp);
        }
        gp.textContent = e.gp;
        gp.title = "Abonelikte var: " + XS.gamePassLabels(e.data, state.passes).join(", ");
      } else if (gp) {
        gp.remove();
      }

      // İndirim bitiş sayacı (son 24 saat)
      let soon = boxArt.querySelector(":scope > .xs-soon");
      if (e.soon && e.dealInfo) {
        if (!soon) {
          soon = document.createElement("span");
          soon.className = "xs-soon";
          boxArt.appendChild(soon);
        }
        soon.textContent = "⏳ " + e.dealInfo.text;
        soon.title = "İndirim bitişi: " + new Date(e.dealInfo.ms).toLocaleString("tr-TR") + " (" + e.dealInfo.text + " kaldı)";
      } else if (soon) {
        soon.remove();
      }
    }
    decorateCardMeta(e);
  }

  // Oyun adı ile fiyat arasındaki boşluğa Xbox yıldızları + oynanış süresi.
  function decorateCardMeta(e) {
    const infoBox = e.li.querySelector('[class*="ProductCard-module__infoBox"]');
    if (!infoBox) return;
    const titleEl = infoBox.querySelector('[class*="ProductCard-module__title"]');
    const priceEl = infoBox.querySelector('[class*="ProductCard-module__priceGroup"]');
    if (!titleEl || !priceEl) return;

    const stars = XS.xboxStars(e.rating);
    const pt = state.config.showPlaytime === false ? null : XS.playtimeBadge(e.playtime);
    const rel = XS.fmtReleaseDate(e.release);
    let meta = infoBox.querySelector(":scope > .xs-cardmeta");
    if (!stars && !pt && !rel) {
      if (meta) meta.remove();
      return;
    }
    if (!meta) {
      const gap = priceEl.getBoundingClientRect().top - titleEl.getBoundingClientRect().bottom;
      if (gap < 20) return; // başlık 3+ satırsa boşluk kalmıyor
      meta = document.createElement("div");
      meta.className = "xs-cardmeta";
      infoBox.insertBefore(meta, priceEl);
    }
    const sig = [stars ? stars.value : "", stars ? stars.pct : "", pt ? pt.value : "", rel || ""].join("|");
    if (meta.dataset.sig === sig) return;
    meta.dataset.sig = sig;

    const starHtml = stars
      ? `<span class="xs-stars" title="Xbox puanı: ${stars.value.toLocaleString("tr-TR")} / 5${e.ratingCount ? " (" + e.ratingCount.toLocaleString("tr-TR") + " oy)" : ""}"><span class="xs-stars-fill" style="width:${stars.pct}%">★★★★★</span><span class="xs-stars-base">★★★★★</span></span><span class="xs-rating">${stars.value.toLocaleString("tr-TR")}</span>`
      : "";
    const ptHtml = pt ? `<span class="xs-pt" title="${escAttr(pt.title)}">⏱ ${escAttr(pt.value)}</span>` : "";
    const relHtml = rel ? `<span class="xs-release" title="Çıkış tarihi: ${escAttr(rel)}">${escAttr(rel)}</span>` : "";
    const right = ptHtml || relHtml ? `<span class="xs-meta-right">${ptHtml}${relHtml}</span>` : "";
    meta.innerHTML = `<span class="xs-meta-left">${starHtml}</span>${right}`;
  }

  async function onStarClick(ev) {
    ev.preventDefault();
    ev.stopPropagation();
    const pid = ev.currentTarget.dataset.pid;
    if (!pid) return;
    const { watchlist } = await chrome.storage.local.get("watchlist");
    const w = watchlist || {};
    if (w[pid]) delete w[pid];
    else w[pid] = true;
    await chrome.storage.local.set({ watchlist: w });
    state.watchlist = w;
    applyToPage();
    updateCurrentProduct();
  }

  // -------------------------------------------------------------------------
  // Ürün sayfası takip düğmesi
  // -------------------------------------------------------------------------
  function currentProductId() {
    const m = location.pathname.match(/\/games\/store\/(?:[^/]+\/)?([a-z0-9]{12})(?:\/|$)/i);
    return m ? m[1].toUpperCase() : null;
  }

  function updateCurrentProduct() {
    const box = $("#xs-current");
    if (!box) return;
    const pid = currentProductId();
    if (!pid) {
      box.style.display = "none";
      state.lastPid = null;
      return;
    }
    {
      const data = state.products[pid];
      const watched = !!state.watchlist[pid];
      const title = data ? data.title : "Bu oyun";
      const rec = steamRecFor(title, pid);
      const disc = data ? data.discount || 0 : 0;
      const est = data && disc <= 0 ? XS.estimateDiscount(data, state.history[pid], state.salesCalendar) : null;
      const fe = est ? XS.fmtEstimate(est) : null;
      const srec = reviewRecFor(title, pid);
      const badges = state.config.showScores === false ? [] : XS.scoreBadges(srec, state.config.reviewSources || {});
      const ptRec = state.config.showPlaytime === false ? null : playtimeRecFor(title, pid);
      const ptBadge = XS.playtimeBadge(ptRec);
      const ps = data ? XS.priceStats(data, state.history[pid]) : null;
      const lowB = disc > 0 ? XS.lowBadge(ps) : null;
      const sig = [pid, watched, rec && rec.checkedAt, fe && fe.long, disc, badges.map((b) => b.id + b.value).join(""), ptBadge ? ptBadge.value : "", ps ? ps.min + ":" + ps.pts.length : "", lowB ? lowB.kind : ""].join("|");
      if (state.lastPid === sig) return;
      state.lastPid = sig;

      const candidate = !!(data && data.xboxTr === false);
      const steamHtml = !candidate
        ? ""
        : rec && rec.found
          ? `<div class="xs-cur-line"><a class="xs-cur-steam ${rec.turkish ? "on" : ""}" href="https://store.steampowered.com/app/${encodeURIComponent(String(rec.appId))}/" target="_blank" rel="noopener">Steam: ${rec.turkish ? "Türkçe ✓ — Xbox'da yazmıyor" : "Türkçe yok ✗"}</a></div>`
          : `<div class="xs-cur-line"><span class="xs-cur-muted">Steam: kontrol ediliyor...</span></div>`;
      const estHtml = est
        ? `<div class="xs-cur-line xs-cur-est" title="${escAttr(fe.title)}">⏳ Tahmini indirim: ${fe.long}${est.sale ? " (" + est.sale + ")" : ""}${fe.exp ? ` · ~%${fe.exp}` : ""}</div>`
        : "";
      const scoresHtml = badges.length
        ? `<div class="xs-cur-line xs-cur-scores">${badges
            .map((b) =>
              b.url
                ? `<a class="xs-cur-score ${b.id}" href="${escAttr(b.url)}" target="_blank" rel="noopener" title="${escAttr(b.title)}"><i>${escAttr(b.label)}</i>${escAttr(b.value)}</a>`
                : `<span class="xs-cur-score ${b.id}" title="${escAttr(b.title)}"><i>${escAttr(b.label)}</i>${escAttr(b.value)}</span>`
            )
            .join("")}</div>`
        : "";
      const ptHtml = ptBadge
        ? `<div class="xs-cur-line xs-cur-pt" title="${escAttr(ptBadge.title)}">⏱ Oynanış: ${escAttr(ptBadge.value)} <span class="xs-cur-muted">(ana hikâye)${ptRec && ptRec.url ? ' — <a class="xs-cur-steam" href="' + escAttr(ptRec.url) + '" target="_blank" rel="noopener">HowLongToBeat</a>' : ""}</span></div>`
        : "";

      // Fiyat geçmişi özeti: yalnızca birden fazla kayıt varsa (tek kayıtta "en düşük" anlamsız)
      const lowHtml = ps && ps.pts.length >= 2
        ? `<div class="xs-cur-line xs-cur-low" title="${escAttr(lowB ? lowB.title : "Yalnızca eklentinin kaydettiği dönem (" + new Date(ps.since).toLocaleDateString("tr-TR") + "'den beri).")}">📉 Kayıtlı en düşük: ${escAttr(XS.fmtMoney(ps.min, ps.currency))} <span class="xs-cur-muted">(${escAttr(new Date(ps.minT).toLocaleDateString("tr-TR"))})</span>${lowB ? ` <b class="xs-low-inline xs-low-${lowB.kind}">${escAttr(lowB.label)}</b>` : ""}</div>`
        : "";

      box.style.display = "block";
      box.innerHTML = `<div class="xs-cur-title">${escAttr(title)}</div>
        <button type="button" id="xs-cur-watch" class="xs-cur-btn ${watched ? "on" : ""}">${watched ? "★ Takipte" : "☆ Takip et"}</button>
        ${scoresHtml}${ptHtml}${lowHtml}${steamHtml}${estHtml}`;
      $("#xs-cur-watch").addEventListener("click", async () => {
        const { watchlist } = await chrome.storage.local.get("watchlist");
        const w = watchlist || {};
        if (w[pid]) delete w[pid];
        else w[pid] = true;
        await chrome.storage.local.set({ watchlist: w });
        state.watchlist = w;
        state.lastPid = null;
        updateCurrentProduct();
        applyToPage();
      });
    }
  }

  // -------------------------------------------------------------------------
  // Gözlemciler
  // -------------------------------------------------------------------------
  let observedGrid = null;
  const mo = new MutationObserver(() => scheduleApply());

  // Eklenti güncellenince/yeniden yüklenince eski sekmede kalan betik "yetim" olur:
  // chrome.* çağrıları hata verir. Bunu fark edince tüm zamanlayıcı ve dinleyicileri durdur.
  const alive = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  const timers = [];
  let tornDown = false;
  function teardown() {
    if (tornDown) return;
    tornDown = true;
    timers.forEach((t) => clearInterval(t));
    try { mo.disconnect(); } catch (e) {}
    window.removeEventListener("scroll", scheduleApply);
    window.removeEventListener("resize", scheduleApply);
    const note = $("#xs-note");
    if (note) { note.hidden = false; note.textContent = "Eklenti güncellendi: sayfayı yenile."; }
  }

  // Oyun listesi sayfasında liste 20 sn içinde bulunamazsa Xbox sayfa yapısı değişmiş olabilir.
  const pageStart = { url: location.href, t: Date.now() };
  const isListPage = () => /\/games\/(all-games|browse)/i.test(location.pathname);

  function hookGrid() {
    if (!alive()) { teardown(); return; }
    if (pageStart.url !== location.href) { pageStart.url = location.href; pageStart.t = Date.now(); }
    const grid = findGrid();
    const broken = !grid && isListPage() && Date.now() - pageStart.t > 20000;
    if (broken !== !!state.layoutBroken) { state.layoutBroken = broken; renderPanel(); }
    if (!grid) return;
    if (grid !== observedGrid) {
      mo.disconnect();
      mo.observe(grid, { childList: true, subtree: false });
      observedGrid = grid;
    }
    scheduleApply();
  }

  // -------------------------------------------------------------------------
  // Başlat
  // -------------------------------------------------------------------------
  async function init() {
    buildPanel();
    try {
      const v = $("#xs-ver");
      const mf = chrome.runtime.getManifest ? chrome.runtime.getManifest() : null;
      if (v && mf && mf.version) v.textContent = "v" + mf.version;
    } catch (e) {}
    await loadStorage();
    hookGrid();
    timers.push(setInterval(hookGrid, 2000));
    window.addEventListener("scroll", scheduleApply, { passive: true });
    window.addEventListener("resize", scheduleApply, { passive: true });

    // Ayarlarda açıksa tüm sonuçları kendiliğinden yükle.
    if (state.config.autoLoadAll) {
      setTimeout(() => {
        if (findGrid() && findLoadMore()) loadAllResults();
      }, 1500);
    }

    // Arka plan "tümünü yükle" ilerlemesini panele yansıt.
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || msg.type !== "loadAllProgress") return;
      state.loadAllRunning = !!msg.running;
      state.loadAllCount = msg.count || 0;
      updateLoadAllBtn();
      if (!msg.running) {
        state.loadAllStop = false;
        scheduleApply();
      }
    });

    // Depo değişiklikleri kısa bir süre toplanıp tek seferde işlenir: arka plan Steam/puan/süre
    // verisini yazarken tüm kartların her yazımda yeniden işlenmesi sayfayı takıyordu.
    let pendingChanges = {};
    let changeT = null;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || tornDown) return;
      Object.assign(pendingChanges, changes);
      // arayüz tercihleri (koyu mod, filtre rayı) bekletilmeden uygulanır
      const urgent = changes.uiDark || changes.uiHideFilters || changes.watchlist;
      clearTimeout(changeT);
      changeT = setTimeout(() => {
        const ch = pendingChanges;
        pendingChanges = {};
        if (alive()) handleChanges(ch);
        else teardown();
      }, urgent ? 0 : 400);
    });
    function handleChanges(changes) {
      if (changes.products) state.products = changes.products.newValue || {};
      if (changes.watchlist) state.watchlist = changes.watchlist.newValue || {};
      if (changes.hidden) state.hidden = changes.hidden.newValue || {};
      if (changes.history) state.history = changes.history.newValue || {};
      if (changes.mnk) {
        state.mnk = changes.mnk.newValue || null;
        state.mnkIndex = XS.buildMnkIndex(state.mnk);
      }
      if (changes.steam) {
        state.steam = changes.steam.newValue || {};
        buildSteamIndex();
      }
      if (changes.reviews) {
        state.reviews = changes.reviews.newValue || {};
        buildReviewIndex();
      }
      if (changes.playtime) {
        state.playtime = changes.playtime.newValue || {};
        buildPlaytimeIndex();
      }
      if (changes.config) state.config = changes.config.newValue || {};
      if (changes.salesCalendar) state.salesCalendar = changes.salesCalendar.newValue || null;
      if (changes.passes) state.passes = (changes.passes.newValue && changes.passes.newValue.passes) || null;
      if (changes.uiDark) {
        state.dark = !!changes.uiDark.newValue;
        applyDark();
      }
      if (changes.uiHideFilters) {
        state.hideFilters = !!changes.uiHideFilters.newValue;
        applyFilterRail();
      }
      if (changes.status) state.status = changes.status.newValue || {};
      if (changes.products || changes.watchlist || changes.hidden || changes.mnk || changes.history || changes.steam || changes.reviews || changes.playtime || changes.config || changes.salesCalendar || changes.passes) {
        renderPanel();
        applyToPage();
      }
      if (changes.status) renderPanel();
    }

    // URL değişimlerini izle (SPA)
    let lastUrl = location.href;
    timers.push(setInterval(() => {
      if (!alive()) { teardown(); return; }
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        state.lastPid = null;
        if (state.loadAllRunning) {
          state.loadAllRunning = false;
          try {
            chrome.runtime.sendMessage({ type: "loadAllStop" });
          } catch (e) {}
          updateLoadAllBtn();
        }
        state.loadAllStop = true;
        updateCurrentProduct();
        hookGrid();
        if (state.config.autoLoadAll) {
          setTimeout(() => {
            if (findGrid() && findLoadMore()) loadAllResults();
          }, 1500);
        }
      }
    }, 1000));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
