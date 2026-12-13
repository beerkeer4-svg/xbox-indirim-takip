// options.js
const DEFAULTS = {
  playWith: ["XboxSeriesX|S"],
  supportedLanguages: ["tr-TR"],
  orderBy: "DiscountPercentage desc",
  refreshMinutes: 30,
  notifyEnabled: true,
  notifyMinDiscount: 40,
  notifyWatchlistOnly: false,
  notifyPriceDrops: true,
  notifyDealEnded: true,
  steamCheckEnabled: true,
  steamCandidates: true,
  candidatePages: 8,
  autoLoadAll: true,
  autoLoadCap: 0,
  showEstimates: true,
  showScores: true,
  showPlaytime: true,
  reviewSources: {},
  dailyUpdateEnabled: true,
  dailyUpdateHour: 6,
  notifyDealSoon: true,
  notifyDealSoonHours: 24,
  fastRefresh: true,
  fullRefreshHours: 3,
};

const el = (id) => document.getElementById(id);
let dirty = false;

document.addEventListener("input", () => {
  dirty = true;
});
document.addEventListener("change", () => {
  dirty = true;
});

function toast(msg) {
  const t = el("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2600);
}

function checkboxValues(containerId) {
  return [...document.querySelectorAll(`#${containerId} input[type="checkbox"]:checked`)].map((i) => i.value);
}

function setCheckboxes(containerId, values) {
  const set = new Set(values || []);
  document.querySelectorAll(`#${containerId} input[type="checkbox"]`).forEach((i) => {
    i.checked = set.has(i.value);
  });
}

function updateSrcCount() {
  const boxes = [...document.querySelectorAll("#reviewSources input[type=\"checkbox\"]")];
  const n = boxes.filter((i) => i.checked).length;
  const t = el("srcCount");
  if (t) t.textContent = `(${n}/${boxes.length})`;
}

async function load() {
  const d = await chrome.storage.local.get(["config", "mnk", "status", "watchlist", "products", "steam", "reviews", "playtime", "salesCalendar", "uiDark", "passes"]);
  const cfg = { ...DEFAULTS, ...(d.config || {}) };

  setCheckboxes("playWith", cfg.playWith);
  setCheckboxes("languages", cfg.supportedLanguages);
  el("notifyEnabled").checked = !!cfg.notifyEnabled;
  el("notifyMinDiscount").value = String(cfg.notifyMinDiscount || 40);
  el("notifyWatchlistOnly").checked = !!cfg.notifyWatchlistOnly;
  el("notifyPriceDrops").checked = !!cfg.notifyPriceDrops;
  el("notifyDealEnded").checked = !!cfg.notifyDealEnded;
  el("notifyDealSoon").checked = cfg.notifyDealSoon !== false;
  el("notifyDealSoonHours").value = String(cfg.notifyDealSoonHours || 24);
  el("refreshMinutes").value = cfg.refreshMinutes || 30;
  el("fastRefresh").checked = cfg.fastRefresh !== false;
  el("fullRefreshHours").value = cfg.fullRefreshHours || 3;
  el("steamCheckEnabled").checked = cfg.steamCheckEnabled !== false;
  el("steamCandidates").checked = cfg.steamCandidates !== false;
  el("candidatePages").value = String(cfg.candidatePages || 8);
  el("autoLoadAll").checked = !!cfg.autoLoadAll;
  el("autoLoadCap").value = String(cfg.autoLoadCap == null ? 0 : cfg.autoLoadCap);
  el("showEstimates").checked = cfg.showEstimates !== false;
  el("showScores").checked = cfg.showScores !== false;
  el("showPlaytime").checked = cfg.showPlaytime !== false;
  el("dailyUpdateEnabled").checked = cfg.dailyUpdateEnabled !== false;
  el("dailyUpdateHour").value = String(cfg.dailyUpdateHour == null ? 6 : cfg.dailyUpdateHour);
  const rs = cfg.reviewSources || {};
  document.querySelectorAll('#reviewSources input[type="checkbox"]').forEach((i) => {
    i.checked = rs[i.value] !== false;
  });
  updateSrcCount();
  el("uiDark").checked = !!d.uiDark;

  const mnk = d.mnk || {};
  const ids = Object.keys(mnk.ids || {}).length;
  const titles = (mnk.titles || []).length;
  el("mnkInfo").innerHTML = `Liste: <b>${ids + titles} oyun</b> (${ids} ürün kimliği + ${titles} başlık) • Güncelleme: <b>${mnk.updated || "-"}</b>`;

  const steam = d.steam || {};
  const recs = Object.values(steam);
  const tr = recs.filter((r) => r && r.turkish).length;
  const found = recs.filter((r) => r && r.found).length;
  el("steamInfo").innerHTML = `Steam önbelleği: <b>${recs.length}</b> oyun • Türkçe: <b>${tr}</b> • Eşleşen: <b>${found}</b>`;
  const reviews = d.reviews || {};
  const revRecs = Object.values(reviews);
  const revFound = revRecs.filter((r) => r && r.found).length;
  const revMc = revRecs.filter((r) => r && r.metacritic).length;
  const revOc = revRecs.filter((r) => r && r.opencritic).length;
  const revIgn = revRecs.filter((r) => r && r.ign).length;
  const revEg = revRecs.filter((r) => r && r.eurogamer).length;
  el("reviewInfo").innerHTML = `Puan önbelleği: <b>${revFound}</b> oyun • Metacritic: <b>${revMc}</b> • OpenCritic: <b>${revOc}</b> • IGN: <b>${revIgn}</b> • Eurogamer: <b>${revEg}</b>`;
  const playtime = d.playtime || {};
  const ptRecs = Object.values(playtime);
  const ptFound = ptRecs.filter((r) => r && r.found).length;
  el("playtimeInfo").innerHTML = `Oynanış süresi önbelleği: <b>${ptFound}</b> oyun`;
  const cal = d.salesCalendar || {};
  const next = XS.nextSale(cal, new Date());
  el("calendarInfo").innerHTML = `İndirim takvimi: <b>${cal.updated || "-"}</b> • Sıradaki büyük indirim: <b>${next ? new Date(next.start).toLocaleDateString("tr-TR") + " (" + next.name + ")" : "-"}</b>`;

  const pass = d.passes || {};
  el("passesInfo").innerHTML = `Abonelik listesi: <b>${Object.keys(pass.passes || {}).length}</b> tanımlı • Güncelleme: <b>${pass.updated || "-"}</b>`;

  const st = d.status || {};
  const count = Object.keys(d.products || {}).length;
  const watch = Object.keys(d.watchlist || {}).length;
  const modeTxt = st.lastMode === "fast" ? "hızlı tarama" : st.lastMode === "full" ? "tam tarama" : "";
  const durTxt = st.lastDurationMs
    ? ` (${Math.round(st.lastDurationMs / 1000)} sn${modeTxt ? ", " + modeTxt : ""})`
    : modeTxt ? ` (${modeTxt})` : "";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Kaynak durumu: hız sınırı ya da erişim reddi (anahtar değişmiş olabilir) varsa göster
  const srcTxt = Object.values(st.sources || {})
    .map((s) => `${esc(s.name)}: ${esc(s.reason)} (yeniden deneme ${new Date(s.until).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })})`)
    .join(" • ");
  el("statusInfo").innerHTML = `Kayıtlı oyun: <b>${count}</b> • Takip listesi: <b>${watch}</b> • Son güncelleme: <b>${st.lastUpdate ? new Date(st.lastUpdate).toLocaleString("tr-TR") : "-"}</b>${durTxt}` +
    (st.lastError ? ` • Hata: <b style="color:#ff9b9b">${esc(st.lastError)}</b>` : "") +
    (st.lastWarning ? ` • Uyarı: <b style="color:#ffd27a">${esc(st.lastWarning)}</b>` : "") +
    (srcTxt ? `<br>Kaynak durumu: <span style="color:#ffd27a">${srcTxt}</span>` : "");
}

el("save").addEventListener("click", async () => {
  const playWith = checkboxValues("playWith");
  const languages = checkboxValues("languages");
  if (!playWith.length) return toast("En az bir platform seç.");
  if (!languages.length) return toast("En az bir dil seç.");
  const minutes = Math.max(5, Number(el("refreshMinutes").value) || 30);
  const fullHours = Math.min(72, Math.max(1, Number(el("fullRefreshHours").value) || 3));

  const { config } = await chrome.storage.local.get("config");
  const cfg = {
    ...DEFAULTS,
    ...(config || {}),
    playWith,
    supportedLanguages: languages,
    refreshMinutes: minutes,
    fastRefresh: el("fastRefresh").checked,
    fullRefreshHours: fullHours,
    notifyEnabled: el("notifyEnabled").checked,
    notifyMinDiscount: Number(el("notifyMinDiscount").value) || 40,
    notifyWatchlistOnly: el("notifyWatchlistOnly").checked,
    notifyPriceDrops: el("notifyPriceDrops").checked,
    notifyDealEnded: el("notifyDealEnded").checked,
    notifyDealSoon: el("notifyDealSoon").checked,
    notifyDealSoonHours: Math.min(168, Math.max(1, Number(el("notifyDealSoonHours").value) || 24)),
    steamCheckEnabled: el("steamCheckEnabled").checked,
    steamCandidates: el("steamCandidates").checked,
    candidatePages: Math.min(40, Math.max(1, Number(el("candidatePages").value) || 8)),
    autoLoadAll: el("autoLoadAll").checked,
    autoLoadCap: Math.max(0, Math.min(20000, Number(el("autoLoadCap").value) || 0)),
    showEstimates: el("showEstimates").checked,
    showScores: el("showScores").checked,
    showPlaytime: el("showPlaytime").checked,
    reviewSources: Object.fromEntries(
      [...document.querySelectorAll('#reviewSources input[type="checkbox"]')].map((i) => [i.value, i.checked])
    ),
    dailyUpdateEnabled: el("dailyUpdateEnabled").checked,
    dailyUpdateHour: Math.min(23, Math.max(0, Number(el("dailyUpdateHour").value) || 0)),
  };
  await chrome.storage.local.set({ config: cfg, uiDark: el("uiDark").checked });
  dirty = false;
  await chrome.runtime.sendMessage({ type: "setupAlarm" });
  toast("Ayarlar kaydedildi.");
  load();
});

el("refreshNow").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "refresh" });
  toast("Yenileme başlatıldı. Arka planda devam ediyor.");
  setTimeout(load, 1500);
});

el("refreshFull").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "refresh", full: true });
  toast("Tam tarama başlatıldı (~1-2 dakika).");
  setTimeout(load, 1500);
});

el("updateMnk").addEventListener("click", async () => {
  // Önce sekme açmadan dene; site koruması engellerse sayfayı aç (liste orada otomatik alınır).
  toast("Klavye/fare listesi güncelleniyor…");
  let r = null;
  try { r = await chrome.runtime.sendMessage({ type: "mnkRefresh" }); } catch (e) {}
  if (r && r.ok) {
    toast(`Klavye/fare listesi güncellendi: ${r.count} oyun.`);
    setTimeout(load, 500);
    return;
  }
  await chrome.tabs.create({ url: "https://www.purexbox.com/guides/all-xbox-games-with-mouse-and-keyboard-support" });
  toast("Arka planda alınamadı (site koruması). PureXbox sayfası açıldı; liste orada otomatik alınacak, birkaç saniye sonra bu sayfayı yenile.");
});

el("clearData").addEventListener("click", async () => {
  if (!confirm("Tüm oyun, fiyat geçmişi ve durum verileri silinsin mi? Takip listen korunur.")) return;
  await chrome.runtime.sendMessage({ type: "clearData" });
  toast("Veriler temizlendi.");
  load();
});

el("uiDark").addEventListener("change", () => {
  chrome.storage.local.set({ uiDark: el("uiDark").checked });
});

el("clearSteam").addEventListener("click", async () => {
  if (!confirm("Steam önbelleği silinsin mi? Sonraki kontrolde yeniden doldurulur.")) return;
  await chrome.storage.local.remove("steam");
  toast("Steam önbelleği temizlendi.");
  load();
});

el("clearReviews").addEventListener("click", async () => {
  if (!confirm("İnceleme puanı önbelleği silinsin mi? Kartlar açıldıkça yeniden doldurulur.")) return;
  await chrome.runtime.sendMessage({ type: "clearReviews" });
  toast("Puan önbelleği temizlendi.");
  load();
});

el("clearPlaytime").addEventListener("click", async () => {
  if (!confirm("Oynanış süresi önbelleği silinsin mi? Kartlar açıldıkça yeniden doldurulur.")) return;
  await chrome.runtime.sendMessage({ type: "clearPlaytime" });
  toast("Süre önbelleği temizlendi.");
  load();
});

el("testNotify").addEventListener("click", async () => {
  const r = await chrome.runtime.sendMessage({ type: "testNotify" });
  if (r && r.title) toast("Gönderildi: " + r.title);
  else toast("Test bildirimi gönderildi.");
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || dirty) return;
  load();
});

document.querySelector("#reviewSources").addEventListener("change", updateSrcCount);

load();
