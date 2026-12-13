// Xbox İndirim Takip - arka plan servis çalışanı
// xbox.com'un kendi API'sini kullanır:
//   POST https://emerald.xboxservices.com/xboxcomfd/browse?locale=tr-TR
//   POST https://emerald.xboxservices.com/xboxcomfd/products?locale=tr-TR
//
// Ortak yardımcılar (XS) servis çalışanında da kullanılır.
importScripts("shared.js");
// Üçüncü taraf okuma anahtarları (Metacritic / OpenCritic) depoya girmez.
// keys.example.js dosyasını keys.js olarak kopyalayıp kendi anahtarlarını koy.
importScripts("keys.js");

const BROWSE_URL = "https://emerald.xboxservices.com/xboxcomfd/browse?locale=tr-TR";
const PRODUCTS_URL = "https://emerald.xboxservices.com/xboxcomfd/products?locale=tr-TR";
const CHUNK = 25; // API en fazla 25 ürün kabul ediyor
const CONCURRENCY = 5;
const PAGE_SLEEP_MS = 30; // katalog sayfaları arası kısa bekleme
const HISTORY_LIMIT = 40;
const ICON = "icons/icon128.png";
const MNK_URL = "mnk.json";
const MNK_GUIDE_URL = "https://www.purexbox.com/guides/all-xbox-games-with-mouse-and-keyboard-support";
const SALES_URL = "sales-calendar.json";
const PASSES_URL = "passes.json";
const STEAM_SEARCH_URL = "https://store.steampowered.com/api/storesearch/";
const STEAM_DETAILS_URL = "https://store.steampowered.com/api/appdetails";
const STEAM_TTL = 14 * 24 * 60 * 60 * 1000; // 14 gün önbellek
const STEAM_INTERVAL = 2000; // Steam istekleri arası en az süre (ms) — appdetails sınırı için güvenli

// İnceleme puanları: Metacritic + OpenCritic (IGN ve Eurogamer puanları
// OpenCritic'in inceleme listesinden okunur, ayrı sayfa kazımaya gerek yok).
const MC_SEARCH_URL = "https://backend.metacritic.com/finder/metacritic/search/";
const MC_API_KEY = (self.XS_KEYS && self.XS_KEYS.metacritic) || "";
const OC_API_URL = "https://api.opencritic.com";
// OpenCritic web uygulamasının kullandığı genel okuma anahtarı (base64).
const OC_TOKEN = (self.XS_KEYS && self.XS_KEYS.opencritic) || "";
const REVIEW_TTL = 30 * 24 * 60 * 60 * 1000; // 30 gün
const REVIEW_NEG_TTL = 7 * 24 * 60 * 60 * 1000; // puan bulunamadıysa 7 gün
const REVIEW_GAP = { mc: 450, oc: 300 };

// OpenCritic inceleme listesindeki outlet adları → kısa kaynak kimlikleri.
const OUTLET_MAP = {
  "GameSpot": "gs",
  "PC Gamer": "pcg",
  "Game Informer": "gi",
  "Polygon": "poly",
  "Destructoid": "dest",
  "GamesRadar+": "gr",
  "VG247": "vg247",
  "Guardian": "guard",
  "Rock, Paper, Shotgun": "rps",
  "Giant Bomb": "gb",
};

// Oynanış süreleri: HowLongToBeat'in kendi arama uç noktası; sekme açılmadan arka
// plandan çağrılır (bkz. ensureHltbHeaders).
const PLAYTIME_TTL = 90 * 24 * 60 * 60 * 1000; // 90 gün
const PLAYTIME_NEG_TTL = 14 * 24 * 60 * 60 * 1000;

const DEFAULT_CONFIG = {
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
  showScores: true, // Metacritic/OpenCritic/IGN/Eurogamer puan rozetleri
  showPlaytime: true, // HowLongToBeat oynanış süreleri
  reviewSources: {}, // boş = tüm puan kaynakları açık
  dailyUpdateEnabled: true, // her gün katalog + klavye/fare listesi
  dailyUpdateHour: 6, // yerel saat
  showEstimates: true,
  fastRefresh: true, // kademeli tarama: sık sık hızlı, seyrek tam
  fullRefreshHours: 3, // tam tarama aralığı (saat)
  notifyDealSoon: true, // indirim bitmek üzere bildirimi
  notifyDealSoonHours: 24, // kaç saat kala bildirilsin
  steamCandidates: true, // Xbox'da TR yazmayan indirimli oyunları Steam'den kontrol et
  candidatePages: 8, // aday taramasında bakılacak sayfa (25 oyun/sayfa)
  autoLoadAll: true, // sayfa açılınca tüm sonuçları otomatik yükle
  autoLoadCap: 0, // otomatik yükleme sınırı (0 = sınırsız / tüm oyunlar)
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Sağlamlık altyapısı
// ---------------------------------------------------------------------------
// Bu servis çalışanı örneğinin kimliği: önceki örnek tarama ortasında kapandıysa
// depoda "yenileniyor" olarak kalan durum bu kimlikle ayırt edilip temizlenir.
const SW_ID = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// Kaynak başına devre kesici: 429 (hız sınırı) / 5xx gelince artan bekleme,
// 401/403 (anahtar/erişim değişmiş) gelince 6 saat bekleme; durum ayarlarda görünür.
const SOURCE_NAMES = { steam: "Steam", mc: "Metacritic", oc: "OpenCritic", hltb: "HowLongToBeat", purexbox: "PureXbox" };
const breaker = {};
function srcBlocked(src) {
  const b = breaker[src];
  return !!(b && Date.now() < b.until);
}
function srcFail(src, httpStatus) {
  const s = Number(httpStatus) || 0;
  if (!(s === 401 || s === 403 || s === 429 || s >= 500)) return; // 404 vb. normal "bulunamadı"
  const b = breaker[src] || (breaker[src] = { fails: 0 });
  b.fails++;
  const auth = s === 401 || s === 403;
  const ms = auth ? 6 * 3600 * 1000 : Math.min(30 * 60 * 1000, 30000 * Math.pow(2, b.fails - 1));
  b.until = Date.now() + ms;
  b.reason = auth ? "erişim reddedildi (anahtar değişmiş olabilir)" : s === 429 ? "hız sınırı" : "sunucu hatası " + s;
  b.at = new Date().toISOString();
  publishSources();
}
function srcOk(src) {
  if (breaker[src]) {
    delete breaker[src];
    publishSources();
  }
}
let publishT = null;
function publishSources() {
  clearTimeout(publishT);
  publishT = setTimeout(() => {
    const sources = {};
    for (const [k, b] of Object.entries(breaker)) {
      if (Date.now() < b.until) sources[k] = { name: SOURCE_NAMES[k] || k, reason: b.reason, until: new Date(b.until).toISOString(), at: b.at };
    }
    setStatus({ sources }).catch(() => {});
  }, 300);
}
function httpStatusOf(err) {
  const m = /HTTP (\d{3})/.exec(String((err && err.message) || err || ""));
  return m ? Number(m[1]) : 0;
}

// Önbellek yazma tamponu: Steam / puan / oynanış veritabanı her oyunda baştan
// yazılınca açık xbox.com sekmeleri binlerce kartı tekrar tekrar işliyordu.
// Değişiklikler bellekte toplanır, en geç 3 sn'de (ve iş bitince) tek seferde yazılır.
const dbBuf = {};
async function dbGet(name) {
  if (dbBuf[name]) return dbBuf[name].data;
  const o = await chrome.storage.local.get(name);
  return o[name] || {};
}
function dbPut(name, data) {
  const b = dbBuf[name] || (dbBuf[name] = { data, timer: null });
  b.data = data;
  if (!b.timer) b.timer = setTimeout(() => dbFlush(name).catch(() => {}), 3000);
}
async function dbFlush(name) {
  const b = dbBuf[name];
  if (!b) return;
  clearTimeout(b.timer);
  delete dbBuf[name];
  await chrome.storage.local.set({ [name]: b.data });
}
function dbDrop(name) {
  const b = dbBuf[name];
  if (b) { clearTimeout(b.timer); delete dbBuf[name]; }
}

// Önceki servis çalışanı tarama ortasında kapandıysa "yenileniyor" durumunu temizle
// ve kısa süre sonra yeniden dene.
chrome.storage.local.get("status").then(({ status }) => {
  if (status && status.refreshing && status.swId !== SW_ID && !refreshing) {
    setStatus({ refreshing: false, phase: "Yarıda kaldı — yeniden deneniyor", lastError: null }).catch(() => {});
    chrome.alarms.create("refresh-now", { when: Date.now() + 60000 });
  }
}).catch(() => {});

// ---------------------------------------------------------------------------
// Kurulum
// ---------------------------------------------------------------------------
chrome.runtime.onInstalled.addListener(async () => {
  const { config } = await chrome.storage.local.get("config");
  if (!config) await chrome.storage.local.set({ config: DEFAULT_CONFIG });
  await ensureMnk();
  await ensureCalendar();
  await ensurePasses();
  await setupAlarm();
  cleanupHltbTabs();
  scheduleImmediateRefresh();
});

chrome.runtime.onStartup.addListener(() => {
  setupAlarm();
  ensureMnk();
  ensureCalendar();
  ensurePasses();
  cleanupHltbTabs();
});

// Paketli klavye/fare listesini (mnk.json) depoya yükler; daha yeniyse günceller.
async function ensureMnk() {
  try {
    const { mnk } = await chrome.storage.local.get("mnk");
    const res = await fetch(chrome.runtime.getURL(MNK_URL));
    const bundled = await res.json();
    if (!mnk || (bundled.updated || "") > (mnk.updated || "")) {
      await chrome.storage.local.set({ mnk: bundled });
    }
  } catch (e) {
    // Paketli liste yoksa sorun değil.
  }
}

// Paketli büyük indirim takvimini (sales-calendar.json) depoya yükler.
async function ensureCalendar() {
  try {
    const { salesCalendar } = await chrome.storage.local.get("salesCalendar");
    const res = await fetch(chrome.runtime.getURL(SALES_URL));
    const bundled = await res.json();
    if (!salesCalendar || (bundled.updated || "") > (salesCalendar.updated || "")) {
      await chrome.storage.local.set({ salesCalendar: bundled });
    }
  } catch (e) {
    // Paketli takvim yoksa sorun değil.
  }
}

// Abonelik (Game Pass vb.) kimlik → ad eşlemesini depoya yükler.
async function ensurePasses() {
  try {
    const { passes } = await chrome.storage.local.get("passes");
    const res = await fetch(chrome.runtime.getURL(PASSES_URL));
    const bundled = await res.json();
    if (!passes || (bundled.updated || "") > (passes.updated || "")) {
      await chrome.storage.local.set({ passes: bundled });
    }
  } catch (e) {
    // Paketli liste yoksa sorun değil.
  }
}

// Günlük otomatik klavye/fare listesi güncellemesi: SEKME AÇMADAN PureXbox sayfası
// arka planda indirilip liste HTML'den çıkarılır. Cloudflare koruması isteği geri çevirirse
// sekme açılmaz; kullanıcı PureXbox sayfasını bir kez açtığında purexbox.js listeyi zaten günceller.
let mnkAutoRunning = false;

function parseMnkHtml(html, source) {
  const decode = (s) =>
    String(s || "")
      .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
      .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16)))
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const text = (s) => decode(String(s || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  // en çok maddeli liste = oyun listesi (purexbox.js ile aynı mantık)
  let best = null;
  let bestN = 0;
  for (const m of String(html || "").matchAll(/<ul\b[^>]*>([\s\S]*?)<\/ul>/gi)) {
    const n = (m[1].match(/<li\b/gi) || []).length;
    if (n > bestN) { bestN = n; best = m[1]; }
  }
  if (!best || bestN < 50) return null;
  const ids = {};
  const titles = [];
  for (const li of best.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const title = text(li[1]).replace(/\((?:Limited|Windows|PC)\)/gi, "").replace(/\s+/g, " ").trim();
    if (!title) continue;
    let pid = null;
    for (const a of li[1].matchAll(/<a\b[^>]*\bhref="([^"]*)"/gi)) {
      let url = decode(a[1]);
      const um = url.match(/[?&]u=([^&]+)/);
      if (um) { try { url = decodeURIComponent(um[1]); } catch (e) {} }
      if (!/xbox\.com|microsoft\.com/i.test(url)) continue;
      for (const seg of url.split(/[\/?#]/).filter(Boolean)) {
        if (/^[a-z0-9]{12}$/i.test(seg) && /\d/.test(seg)) { pid = seg.toUpperCase(); break; }
      }
      if (pid) break;
    }
    if (pid) ids[pid] = title;
    else titles.push(title);
  }
  return { updated: new Date().toISOString().slice(0, 10), source, ids, titles };
}

async function refreshMnkAuto() {
  if (mnkAutoRunning) return { ok: false, busy: true };
  mnkAutoRunning = true;
  try {
    const res = await fetch(MNK_GUIDE_URL, { credentials: "include", cache: "no-store" });
    const html = await res.text();
    const blocked = !res.ok || /Just a moment|challenge-platform|cf-chl|cf_chl/i.test(html);
    const data = blocked ? null : parseMnkHtml(html, MNK_GUIDE_URL);
    if (!data) {
      // sekme açma yok: kullanıcıya not düş, PureXbox sayfası elle açılınca güncellenir
      breaker.purexbox = {
        fails: 1,
        until: Date.now() + 20 * 3600 * 1000,
        reason: blocked ? "otomatik güncellenemedi (site koruması); PureXbox sayfasını bir kez açınca güncellenir" : "liste sayfada bulunamadı",
        at: new Date().toISOString(),
      };
      publishSources();
      return { ok: false, blocked, status: res.status };
    }
    await chrome.storage.local.set({ mnk: data });
    srcOk("purexbox");
    return { ok: true, count: Object.keys(data.ids).length + data.titles.length };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  } finally {
    mnkAutoRunning = false;
  }
}

// ---------------------------------------------------------------------------
// Steam Türkçe dil kontrolü (önbellekli ve hız sınırlı)
// ---------------------------------------------------------------------------
let steamLastCall = 0;
let steamChain = Promise.resolve();
const steamQueue = new Map();
let steamWorkerActive = false;

const steamDelay = (ms) => new Promise((r) => setTimeout(r, ms));

function steamFetch(url, params) {
  steamChain = steamChain.catch(() => {}).then(async () => {
    if (srcBlocked("steam")) throw new Error("Steam beklemede");
    const wait = Math.max(0, steamLastCall + STEAM_INTERVAL - Date.now());
    if (wait) await steamDelay(wait);
    steamLastCall = Date.now();
    const u = new URL(url);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    const res = await fetch(u.toString(), {
      headers: { Accept: "application/json", "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8" },
      credentials: "omit",
      cache: "no-store",
    });
    if (!res.ok) {
      srcFail("steam", res.status);
      throw new Error("Steam HTTP " + res.status);
    }
    srcOk("steam");
    return res.json();
  });
  return steamChain;
}

function stripHtml(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pickSteamCandidate(title, items) {
  const qk = XS.steamMatchKey(title);
  if (!qk) return null;
  const bad = /(soundtrack|artbook|bonus content|redmod|demo\b|beta\b|season pass|expansion pass|upgrade|mod kit|wallpaper|theme\b|editor)/i;
  const badQuery = bad.test(title);
  let best = null;
  let bestScore = 0;
  for (const it of items || []) {
    if (!it || it.type !== "app" || !it.name || !it.id) continue;
    const nk = XS.steamMatchKey(it.name);
    if (!nk) continue;
    let score = 0;
    if (nk === qk) score = 100;
    else if (nk.includes(qk) || qk.includes(nk)) score = 84;
    else {
      const a = new Set(qk.split(" ").filter(Boolean));
      const b = new Set(nk.split(" ").filter(Boolean));
      const inter = [...a].filter((x) => b.has(x)).length;
      const union = new Set([...a, ...b]).size;
      score = union ? Math.round((inter / union) * 78) : 0;
    }
    if (!badQuery && bad.test(it.name)) score -= 50;
    if (score > bestScore) {
      bestScore = score;
      best = it;
    }
  }
  return bestScore >= 60 ? best : null;
}

async function checkSteamTitle(title, pid) {
  const key = XS.steamKey(title);
  if (!key) return null;
  const db = await dbGet("steam");
  const cached = db[key];
  if (cached && Date.now() - (cached.checkedAt || 0) < STEAM_TTL) {
    if (pid && !cached.pid) {
      db[key] = { ...cached, pid };
      dbPut("steam", db);
    }
    return db[key];
  }

  let items = [];
  try {
    const j = await steamFetch(STEAM_SEARCH_URL, { term: title, l: "turkish", cc: "TR" });
    items = j.items || [];
  } catch (e) {
    return { key, title, pid: pid || null, found: false, turkish: false, error: String((e && e.message) || e), checkedAt: Date.now() };
  }

  const best = pickSteamCandidate(title, items);
  if (!best) {
    const rec = { key, title, pid: pid || null, found: false, turkish: false, checkedAt: Date.now() };
    db[key] = rec;
    dbPut("steam", db);
    return rec;
  }

  let data = {};
  let error = null;
  try {
    const j = await steamFetch(STEAM_DETAILS_URL, { appids: String(best.id), l: "turkish", filters: "basic" });
    const entry = j && j[String(best.id)];
    if (entry && entry.success) data = entry.data || {};
  } catch (e) {
    error = String((e && e.message) || e);
  }
  // Ayrıntı alınamadıysa (hız sınırı vb.) "Türkçe yok" diye 14 gün önbelleğe yazma.
  if (error && !data.supported_languages) {
    return { key, title, pid: pid || null, found: true, appId: best.id, turkish: false, error, checkedAt: Date.now() };
  }

  const langs = stripHtml(data.supported_languages || "");
  const lower = langs.toLocaleLowerCase("tr");
  const turkish = lower.includes("türkçe") || lower.includes("turkce") || /\bturkish\b/.test(lower);
  const prev = db[key] || {};
  const rec = {
    key,
    title,
    pid: pid || prev.pid || null,
    found: true,
    appId: best.id,
    name: data.name || best.name || title,
    turkish,
    languages: langs.slice(0, 400),
    checkedAt: Date.now(),
  };
  if (error) rec.error = error;
  db[key] = rec;
  dbPut("steam", db);
  return rec;
}

function enqueueSteam(items) {
  for (const it of items || []) {
    if (!it || !it.title) continue;
    const key = XS.steamKey(it.title);
    if (!key) continue;
    steamQueue.set(key, { title: it.title, pid: it.pid || null });
  }
  steamWorker();
}

// Adaylar (Xbox'da TR yazmayan indirimli oyunlar) için Steam kontrolü kuyruğu.
// Her turda en fazla 60 yeni oyun; kalanı sonraki turlarda.
async function enqueueCandidateChecks(candidates) {
  try {
    const db = await dbGet("steam");
    const need = [];
    for (const p of candidates || []) {
      const key = XS.steamKey(p.title);
      if (!key) continue;
      const rec = db[key];
      if (rec && Date.now() - (rec.checkedAt || 0) < STEAM_TTL) continue;
      need.push({ title: p.title, pid: p.productId });
      if (need.length >= 60) break;
    }
    if (need.length) enqueueSteam(need);
  } catch (e) {
    // Steam kuyruğu kurulamazsa tarama yine de tamamlanmış sayılır.
  }
}

async function steamWorker() {
  if (steamWorkerActive) return;
  steamWorkerActive = true;
  try {
    while (steamQueue.size) {
      if (srcBlocked("steam")) break;   // hız sınırı / erişim sorunu: kuyruk korunur, sonra devam
      const first = steamQueue.entries().next().value;
      if (!first) break;
      const [key, it] = first;
      steamQueue.delete(key);
      try {
        await checkSteamTitle(it.title, it.pid);
      } catch (e) {
        // sıradaki oyuna geç
      }
      await steamDelay(150);
    }
  } finally {
    steamWorkerActive = false;
    dbFlush("steam").catch(() => {});
    if (steamQueue.size && breaker.steam) setTimeout(steamWorker, Math.max(1000, breaker.steam.until - Date.now() + 500));
  }
}

// ---------------------------------------------------------------------------
// İnceleme puanları (Metacritic, OpenCritic, IGN, Eurogamer)
// ---------------------------------------------------------------------------
const reviewQueue = new Map();
let reviewWorkerActive = false;
let reviewChain = Promise.resolve();
const reviewLastCall = {};

// Tüm puan istekleri tek bir zincirden geçer; kaynak başına en az bekleme süresi uygulanır.
function reviewFetch(source, url, headers) {
  reviewChain = reviewChain.catch(() => {}).then(async () => {
    if (srcBlocked(source)) throw new Error(source + " beklemede");
    const gap = REVIEW_GAP[source] || 400;
    const wait = Math.max(0, (reviewLastCall[source] || 0) + gap - Date.now());
    if (wait) await steamDelay(wait);
    reviewLastCall[source] = Date.now();
    const res = await fetch(url, {
      headers: { Accept: "application/json", ...(headers || {}) },
      credentials: "omit",
      cache: "no-store",
    });
    if (!res.ok) {
      srcFail(source, res.status);
      throw new Error(source + " HTTP " + res.status);
    }
    srcOk(source);
    return res;
  });
  return reviewChain;
}

async function fetchMetacriticScore(title) {
  if (!MC_API_KEY) return null;
  const url = MC_SEARCH_URL + encodeURIComponent(title) + "/web?mcoTypeId=13&apiKey=" + MC_API_KEY;
  const res = await reviewFetch("mc", url);
  const j = await res.json();
  const items = (j && j.data && j.data.items) || [];
  let best = null;
  let bestSim = 0;
  for (const it of items) {
    if (!it || it.typeId !== 13 || !it.title) continue;
    const score = it.criticScoreSummary && it.criticScoreSummary.score;
    if (typeof score !== "number" || !isFinite(score)) continue;
    const sim = XS.titleSim(title, it.title);
    if (sim >= 0.55 && sim > bestSim) {
      best = it;
      bestSim = sim;
    }
  }
  if (!best) return null;
  return {
    score: best.criticScoreSummary.score,
    name: best.title,
    slug: best.slug || "",
    url: best.slug ? "https://www.metacritic.com/game/" + best.slug + "/" : "",
    releaseDate: best.releaseDate || "",
  };
}

function newerScore(cur, cand) {
  if (!cand) return cur;
  if (!cur) return cand;
  const a = Date.parse(cur.date || "") || 0;
  const b = Date.parse(cand.date || "") || 0;
  return b > a ? cand : cur;
}

async function fetchOpenCriticData(title) {
  if (!OC_TOKEN) return null;
  const searchRes = await reviewFetch(
    "oc",
    OC_API_URL + "/api/game/search?criteria=" + encodeURIComponent(title),
    { Authorization: "Bearer " + OC_TOKEN }
  );
  const list = await searchRes.json();
  let pick = null;
  let bestSim = 0;
  let bestDist = Infinity;
  for (const g of Array.isArray(list) ? list : []) {
    if (!g || g.id == null || !g.name) continue;
    const sim = XS.titleSim(title, g.name);
    if (sim < 0.55) continue;
    const dist = Number(g.dist) || 0;
    if (sim > bestSim + 0.001 || (Math.abs(sim - bestSim) < 0.001 && dist < bestDist)) {
      pick = g;
      bestSim = sim;
      bestDist = dist;
    }
  }
  if (!pick) return null;

  const auth = { Authorization: "Bearer " + OC_TOKEN };
  const gRes = await reviewFetch("oc", OC_API_URL + "/api/game/" + pick.id, auth);
  const g = await gRes.json();
  const score = g && g.topCriticScore != null ? Number(g.topCriticScore) : null;
  const out = {
    opencritic: {
      id: pick.id,
      name: g.name || pick.name,
      score: score != null && isFinite(score) && score > 0 ? score : null,
      numReviews: g.numReviews || 0,
      tier: g.tier || "",
      url: "https://opencritic.com/game/" + pick.id + "/",
    },
    ign: null,
    eurogamer: null,
    critics: {},
  };

  const wantedIds = Object.values(OUTLET_MAP);
  // IGN, Eurogamer ve 10 ek eleştirmen puanı OpenCritic'in inceleme listesinde.
  // Liste 20'lik sayfalar hâlinde gelir; hepsi bulununca veya 100 incelemede durur.
  let skip = 0;
  while (skip < 100) {
    let arr;
    try {
      const r = await reviewFetch("oc", OC_API_URL + "/api/review/game/" + pick.id + "?limit=20&skip=" + skip, auth);
      arr = await r.json();
    } catch (e) {
      break;
    }
    if (!Array.isArray(arr) || !arr.length) break;
    for (const rev of arr) {
      const outlet = String((rev && rev.Outlet && rev.Outlet.name) || "").trim();
      if (/^ign$/i.test(outlet)) out.ign = newerScore(out.ign, XS.outletScore(rev));
      else if (/^eurogamer(\.net)?$/i.test(outlet)) out.eurogamer = newerScore(out.eurogamer, XS.outletScore(rev));
      else {
        const id = OUTLET_MAP[outlet];
        const sc = id ? XS.outletScore(rev) : null;
        if (id && sc) out.critics[id] = newerScore(out.critics[id], sc);
      }
    }
    if (out.ign && out.eurogamer && wantedIds.every((id) => out.critics[id])) break;
    if (arr.length < 20) break;
    skip += 20;
  }
  return out;
}

async function fetchReviewRecord(title, pid) {
  const key = XS.reviewKey(title);
  if (!key) return null;
  const rec = { key, title, pid: pid || null, checkedAt: Date.now() };
  const [mc, oc] = await Promise.allSettled([fetchMetacriticScore(title), fetchOpenCriticData(title)]);
  let errors = 0;
  if (mc.status === "fulfilled" && mc.value) rec.metacritic = mc.value;
  else if (mc.status === "rejected") errors++;
  if (oc.status === "fulfilled" && oc.value) {
    if (oc.value.opencritic && oc.value.opencritic.score != null) rec.opencritic = oc.value.opencritic;
    if (oc.value.ign) rec.ign = oc.value.ign;
    if (oc.value.eurogamer) rec.eurogamer = oc.value.eurogamer;
    if (oc.value.critics && Object.keys(oc.value.critics).length) rec.critics = oc.value.critics;
  } else if (oc.status === "rejected") errors++;

  // İki kaynak da hata verdiyse (ağ/HTTP) sonucu önbelleğe yazma; sonra tekrar denenir.
  if (errors >= 2) rec.checkedAt = 0;
  // Bir kaynak hata verdi, diğeri "bulunamadı" dediyse de olumsuz sonucu 7 gün önbelleğe yazma.
  if (errors === 1 && !(rec.metacritic || rec.opencritic)) rec.checkedAt = 0;

  rec.score = XS.reviewSortScore(rec);
  rec.schema = XS.REVIEW_SCHEMA;
  rec.found = !!(
    rec.metacritic ||
    rec.opencritic ||
    rec.ign ||
    rec.eurogamer ||
    (rec.critics && Object.keys(rec.critics).length)
  );
  if (!rec.found && !rec.checkedAt) rec.error = "fetch";
  return rec;
}

async function checkReviewTitle(title, pid) {
  const key = XS.reviewKey(title);
  if (!key) return null;
  const db = await dbGet("reviews");
  const cached = db[key];
  const ttl = cached && cached.found ? REVIEW_TTL : REVIEW_NEG_TTL;
  if (cached && cached.schema === XS.REVIEW_SCHEMA && Date.now() - (cached.checkedAt || 0) < ttl) {
    if (pid && !cached.pid) {
      db[key] = { ...cached, pid };
      dbPut("reviews", db);
    }
    return db[key];
  }

  let rec = null;
  try {
    rec = await fetchReviewRecord(title, pid);
  } catch (e) {
    return cached || null;
  }
  if (!rec) return cached || null;
  // Tüm kaynaklar hata verdiyse eski (varsa) kaydı koru, yenisini yazma.
  if (!rec.checkedAt) return cached || null;
  db[key] = rec;
  dbPut("reviews", db);
  return rec;
}

function enqueueReviews(items) {
  for (const it of items || []) {
    if (!it || !it.title) continue;
    const key = XS.reviewKey(it.title);
    if (!key) continue;
    if (reviewQueue.has(key)) continue;
    reviewQueue.set(key, { title: it.title, pid: it.pid || null });
  }
  reviewWorker();
}

async function reviewWorker() {
  if (reviewWorkerActive) return;
  reviewWorkerActive = true;
  try {
    while (reviewQueue.size) {
      if (srcBlocked("mc") && srcBlocked("oc")) break;   // iki kaynak da beklemede: kuyruk korunur
      const first = reviewQueue.entries().next().value;
      if (!first) break;
      const [key, it] = first;
      reviewQueue.delete(key);
      try {
        await checkReviewTitle(it.title, it.pid);
      } catch (e) {
        // sıradaki oyuna geç
      }
      await steamDelay(200);
    }
  } finally {
    reviewWorkerActive = false;
    dbFlush("reviews").catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Oynanış süreleri (HowLongToBeat)
// ---------------------------------------------------------------------------
const playtimeQueue = new Map();
let playtimeWorkerActive = false;
let hltbTabId = null; // eski sürümlerden kalan "xs=playtime" sekmelerini temizlemek için
let hltbIdleTimer = null;
let keepAliveTimer = null;

// MV3 servis çalışanı ~30 sn boşta kalınca kapanır. Uzun aramalar sürerken
// periyodik bir API çağrısıyla canlı tutulur.
function setKeepAlive(on) {
  if (on) {
    if (!keepAliveTimer) {
      keepAliveTimer = setInterval(() => {
        try {
          chrome.runtime.getPlatformInfo(() => {});
        } catch (e) {}
      }, 20000);
    }
  } else if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
}

// HowLongToBeat aramaları SEKME AÇMADAN doğrudan arka plandan yapılır.
// HLTB /api isteklerini yalnızca kendi sitesinden geliyormuş gibi (Referer/Origin) kabul ediyor;
// bu başlıklar bir oturum ağ kuralıyla YALNIZCA eklentinin kendi isteklerine (sekmesi olmayan
// istekler) eklenir. Kullanıcının HLTB'de kendi gezintisi etkilenmez.
const HLTB_ORIGIN = "https://howlongtobeat.com";
const HLTB_RULE_ID = 7101;
async function ensureHltbHeaders() {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [HLTB_RULE_ID],
    addRules: [
      {
        id: HLTB_RULE_ID,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "referer", operation: "set", value: HLTB_ORIGIN + "/" },
            { header: "origin", operation: "set", value: HLTB_ORIGIN },
          ],
        },
        condition: {
          urlFilter: "||howlongtobeat.com/api/",
          tabIds: [chrome.tabs.TAB_ID_NONE],
          resourceTypes: ["xmlhttprequest", "other"],
        },
      },
    ],
  });
}

let hltbToken = null;
let hltbTokenAt = 0;
async function hltbGetToken(force) {
  if (!force && hltbToken && Date.now() - hltbTokenAt < 10 * 60 * 1000) return hltbToken;
  const res = await fetch(HLTB_ORIGIN + "/api/search/site/init?t=" + Date.now(), { cache: "no-store", credentials: "omit" });
  if (!res.ok) {
    const e = new Error("HLTB init HTTP " + res.status);
    e.status = res.status;
    throw e;
  }
  const j = await res.json();
  hltbToken = j && j.token ? String(j.token) : null;
  hltbTokenAt = Date.now();
  if (!hltbToken) throw new Error("HLTB token yok");
  return hltbToken;
}
async function hltbSearch(body, force) {
  return fetch(HLTB_ORIGIN + "/api/search/site", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-auth-token": await hltbGetToken(force) },
    body: JSON.stringify(body),
    cache: "no-store",
    credentials: "omit",
  });
}

async function runHltbSearches(requests) {
  await ensureHltbHeaders();
  const out = [];
  for (const req of requests || []) {
    try {
      let res = await hltbSearch(req.body, false);
      if (res.status === 401 || res.status === 403) res = await hltbSearch(req.body, true);
      if (!res.ok) {
        out.push({ key: req.key, error: res.status });
        if (res.status === 429 || res.status >= 500) break; // kalanlar sonra denenir
        continue;
      }
      const j = await res.json();
      out.push({ key: req.key, items: j && Array.isArray(j.data) ? j.data : [] });
    } catch (e) {
      out.push({ key: req.key, error: e && e.status ? e.status : String(e) });
      if (e && e.status) break; // anahtar alınamadı: bu tur biter
    }
    await sleep(1200);
  }
  return out;
}

function scheduleHltbTabClose() {
  // Artık sekme yok: iş bitince yalnızca canlı tutmayı bırak.
  if (hltbIdleTimer) clearTimeout(hltbIdleTimer);
  hltbIdleTimer = setTimeout(() => {
    hltbIdleTimer = null;
    if (!playtimeWorkerActive && !playtimeQueue.size) setKeepAlive(false);
  }, 5000);
}

// Eski sürümlerden (sekmeli yöntem) kalmış "xs=playtime" sekmelerini kapat.
async function cleanupHltbTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: "https://howlongtobeat.com/*" });
    for (const t of tabs) {
      if (t.id == null || t.id === hltbTabId) continue;
      if (String(t.url || "").includes("xs=playtime")) {
        try {
          await chrome.tabs.remove(t.id);
        } catch (e) {
          // yoksay
        }
      }
    }
  } catch (e) {
    // tabs API hatası iş akışını durdurmasın
  }
}
function hltbSearchBody(title) {
  const terms = String(title || "")
    .replace(/[®™©]/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean)
    .slice(0, 10);
  return {
    searchType: "games",
    searchTerms: terms,
    searchPage: 1,
    size: 10,
    searchOptions: {
      games: {
        userId: 0,
        platform: "",
        sortCategory: "",
        rangeCategory: "",
        rangeTime: { min: 0, max: 0 },
        gameplay: { perspective: "", flow: "", genre: "" },
        year: 0,
        modifier: "",
      },
      users: { sortCategory: "" },
      lists: { sortCategory: "" },
      filter: "",
      sort: 0,
      randomizer: 0,
    },
    useCache: true,
  };
}

function pickHltb(title, items, year) {
  let best = null;
  let bestScore = 0;
  for (const g of items || []) {
    if (!g || !g.game_name) continue;
    const sim = XS.titleSim(title, g.game_name);
    if (sim < 0.6) continue;
    let score = sim * 100;
    if (year && g.release_world) {
      const diff = Math.abs(Number(g.release_world) - Number(year));
      if (diff <= 1) score += 8;
      else if (diff > 4) score -= 12;
    }
    if (g.game_type === "game") score += 3;
    if (g.comp_main > 0 || g.comp_all > 0) score += 2;
    if (score > bestScore) {
      best = g;
      bestScore = score;
    }
  }
  return best;
}

function hltbRecord(title, pid, g, year) {
  const sec = (x) => (Number(x) > 0 ? Number(x) : null);
  return {
    key: XS.reviewKey(title),
    title,
    pid: pid || null,
    found: true,
    id: g.game_id,
    name: g.game_name || title,
    main: sec(g.comp_main),
    mainExtra: sec(g.comp_plus),
    completionist: sec(g.comp_100),
    allStyles: sec(g.comp_all),
    counts: {
      main: Number(g.comp_main_count) || 0,
      mainExtra: Number(g.comp_plus_count) || 0,
      completionist: Number(g.comp_100_count) || 0,
    },
    platform: g.profile_platform || "",
    year: Number(g.release_world) || Number(year) || null,
    url: g.game_id ? "https://howlongtobeat.com/game/" + g.game_id : "",
    checkedAt: Date.now(),
  };
}

async function checkPlaytimeBatch(items) {
  if (srcBlocked("hltb")) return;
  const db = await dbGet("playtime");
  const meta = {};
  const reqs = [];
  const now = Date.now();

  for (const it of items || []) {
    const key = XS.reviewKey(it.title);
    if (!key) continue;
    const cached = db[key];
    const ttl = cached && cached.found ? PLAYTIME_TTL : PLAYTIME_NEG_TTL;
    if (cached && now - (cached.checkedAt || 0) < ttl) {
      if (it.pid && !cached.pid) db[key] = { ...cached, pid: it.pid };
      continue;
    }
    const body = hltbSearchBody(it.title);
    if (!body.searchTerms.length) continue;
    meta[key] = it;
    reqs.push({ key, body });
  }
  if (!reqs.length) return;

  let results = [];
  try {
    results = await runHltbSearches(reqs);
  } catch (e) {
    // Sekme/API hatası: önbelleğe yazma, sonra tekrar denenir.
    return;
  }

  let okCount = 0;
  for (const r of results) {
    const it = meta[r.key];
    if (r && typeof r.error === "number") srcFail("hltb", r.error);
    if (!it || r.error || !Array.isArray(r.items)) continue;
    okCount++;
    const g = pickHltb(it.title, r.items, it.year);
    db[r.key] = g
      ? hltbRecord(it.title, it.pid, g, it.year)
      : { key: r.key, title: it.title, pid: it.pid || null, found: false, checkedAt: Date.now() };
  }
  if (okCount) srcOk("hltb");
  dbPut("playtime", db);
}

function enqueuePlaytime(items) {
  for (const it of items || []) {
    if (!it || !it.title) continue;
    const key = XS.reviewKey(it.title);
    if (!key || playtimeQueue.has(key)) continue;
    playtimeQueue.set(key, { title: it.title, pid: it.pid || null, year: it.year || null });
  }
  playtimeWorker();
}

async function playtimeWorker() {
  if (playtimeWorkerActive) return;
  playtimeWorkerActive = true;
  setKeepAlive(true);
  cleanupHltbTabs();
  if (hltbIdleTimer) {
    clearTimeout(hltbIdleTimer);
    hltbIdleTimer = null;
  }
  try {
    while (playtimeQueue.size) {
      if (srcBlocked("hltb")) break;   // kuyruk korunur
      const batch = [];
      for (const [key, it] of playtimeQueue) {
        playtimeQueue.delete(key);
        batch.push(it);
        if (batch.length >= 10) break;
      }
      try {
        await checkPlaytimeBatch(batch);
      } catch (e) {
        // sıradaki gruba geç
      }
      await steamDelay(300);
    }
  } finally {
    playtimeWorkerActive = false;
    dbFlush("playtime").catch(() => {});
    scheduleHltbTabClose();
  }
}



// ---------------------------------------------------------------------------
// "Tüm sonuçları yükle" — sekme arka planda olsa da devam eden orkestrasyon
// ---------------------------------------------------------------------------
let loadAllJob = null;
let loadAllKeepAliveTimer = null;
let loadAllKeepAliveCount = 0;

function loadAllKeepAlive(on) {
  if (on) {
    loadAllKeepAliveCount++;
    if (!loadAllKeepAliveTimer) {
      loadAllKeepAliveTimer = setInterval(() => {
        try {
          chrome.runtime.getPlatformInfo(() => {});
        } catch (e) {}
      }, 20000);
    }
  } else {
    loadAllKeepAliveCount = Math.max(0, loadAllKeepAliveCount - 1);
    if (!loadAllKeepAliveCount && loadAllKeepAliveTimer) {
      clearInterval(loadAllKeepAliveTimer);
      loadAllKeepAliveTimer = null;
    }
  }
}

async function loadAllProbe(tabId, click) {
  const res = await chrome.scripting.executeScript({
    target: { tabId },
    func: (doClick) => {
      const grid = document.querySelector('ol[class*="SearchProductGrid-module__container"]');
      if (!grid) return { done: true, count: 0 };
      const buttons = [...document.querySelectorAll("button")];
      const btn =
        buttons.find((x) => /daha fazla/i.test(x.getAttribute("aria-label") || "")) ||
        buttons.find((x) => /daha fazla/i.test((x.textContent || "").trim())) ||
        buttons.find((x) => /load.?more|daha.?fazla/i.test((x.className || "") + " " + (x.getAttribute("data-m") || "")));
      if (!btn) return { done: true, count: grid.children.length };
      const disabled = !!(btn.disabled || btn.getAttribute("aria-disabled") === "true");
      if (doClick && !disabled) {
        try {
          btn.click();
        } catch (e) {}
      }
      return { done: false, count: grid.children.length, disabled, clicked: doClick && !disabled };
    },
    args: [!!click],
  });
  return res && res[0] && res[0].result ? res[0].result : null;
}

async function startLoadAll(tabId, cap) {
  if (loadAllJob) loadAllJob.stop = true;
  const job = { tabId, stop: false, count: 0 };
  loadAllJob = job;
  loadAllKeepAlive(true);
  let stale = 0;
  let disabledStreak = 0;
  try {
    while (!job.stop) {
      const before = await loadAllProbe(tabId, false);
      if (!before) break;
      if (before.done) break;
      job.count = before.count;
      if (cap && job.count >= cap) break;
      if (before.disabled) {
        disabledStreak++;
        if (disabledStreak > 30) break; // ~30 sn boyunca pasifse dur
        await sleep(1000);
        continue;
      }
      disabledStreak = 0;

      await loadAllProbe(tabId, true);
      let grew = false;
      for (let k = 0; k < 15; k++) {
        await sleep(1000);
        if (job.stop) break;
        const now = await loadAllProbe(tabId, false);
        if (!now) break;
        if (now.done) {
          grew = now.count > before.count;
          job.count = Math.max(job.count, now.count);
          break;
        }
        if (now.count > before.count) {
          grew = true;
          job.count = now.count;
          break;
        }
      }
      if (job.stop) break;
      if (!grew) {
        stale++;
        if (stale >= 8) break;
      } else {
        stale = 0;
      }
      chrome.tabs
        .sendMessage(tabId, { type: "loadAllProgress", running: true, count: job.count })
        .catch(() => {});
    }
  } catch (e) {
    // sekme kapandı veya yön değiştirdi
  } finally {
    if (loadAllJob === job) loadAllJob = null;
    loadAllKeepAlive(false);
    chrome.tabs.sendMessage(tabId, { type: "loadAllProgress", running: false, count: job.count }).catch(() => {});
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (loadAllJob && loadAllJob.tabId === tabId) loadAllJob.stop = true;
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === "loading" && loadAllJob && loadAllJob.tabId === tabId) loadAllJob.stop = true;
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg && msg.type === "loadAllStart") {
        const tabId = _sender.tab && _sender.tab.id;
        if (tabId != null) {
          const cfg = await getConfig();
          const cap = Math.max(0, Number(cfg.autoLoadCap) || 0);
          startLoadAll(tabId, cap).catch(() => {});
        }
        sendResponse({ ok: true });
      } else if (msg && msg.type === "loadAllStop") {
        if (loadAllJob) loadAllJob.stop = true;
        sendResponse({ ok: true });
      } else if (msg && msg.type === "refresh") {
        scheduleImmediateRefresh(!!msg.full);
        sendResponse({ ok: true });
      } else if (msg && msg.type === "setupAlarm") {
        await setupAlarm();
        sendResponse({ ok: true });
      } else if (msg && msg.type === "clearData") {
        await chrome.storage.local.remove(["products", "history", "status", "meta", "soonNotified"]);
        sendResponse({ ok: true });
      } else if (msg && msg.type === "mnk" && msg.data) {
        // Kullanıcı PureXbox sayfasını açtı: purexbox.js listeyi gönderdi.
        await chrome.storage.local.set({ mnk: msg.data });
        srcOk("purexbox");
        sendResponse({ ok: true, updated: msg.data.updated });
      } else if (msg && msg.type === "mnkRefresh") {
        sendResponse(await refreshMnkAuto());
      } else if (msg && msg.type === "steamCheck" && Array.isArray(msg.items)) {
        const cfg = await getConfig();
        if (cfg.steamCheckEnabled === false) {
          sendResponse({ ok: true, disabled: true });
        } else {
          const items = msg.items
            .filter((x) => x && x.title)
            .slice(0, 12)
            .map((x) => ({ title: String(x.title), pid: x.pid || null }));
          const db = await dbGet("steam");
          const fresh = [];
          const queue = [];
          for (const it of items) {
            const key = XS.steamKey(it.title);
            const rec = db[key];
            if (rec && Date.now() - (rec.checkedAt || 0) < STEAM_TTL) {
              fresh.push({ ...rec, pid: it.pid || rec.pid || null });
            } else {
              queue.push(it);
            }
          }
          if (queue.length) enqueueSteam(queue);
          sendResponse({ ok: true, results: fresh, queued: queue.length });
        }
      } else if (msg && msg.type === "reviewCheck" && Array.isArray(msg.items)) {
        const cfg = await getConfig();
        if (cfg.showScores === false) {
          sendResponse({ ok: true, disabled: true });
        } else {
          const items = msg.items
            .filter((x) => x && x.title)
            .slice(0, 12)
            .map((x) => ({ title: String(x.title), pid: x.pid || null }));
          const db = await dbGet("reviews");
          const fresh = [];
          const queue = [];
          for (const it of items) {
            const key = XS.reviewKey(it.title);
            const rec = db[key];
            const ttl = rec && rec.found ? REVIEW_TTL : REVIEW_NEG_TTL;
            if (rec && rec.schema === XS.REVIEW_SCHEMA && Date.now() - (rec.checkedAt || 0) < ttl) {
              fresh.push({ ...rec, pid: it.pid || rec.pid || null });
            } else {
              queue.push(it);
            }
          }
          if (queue.length) enqueueReviews(queue);
          sendResponse({ ok: true, results: fresh, queued: queue.length });
        }
      } else if (msg && msg.type === "playtimeCheck" && Array.isArray(msg.items)) {
        const cfg = await getConfig();
        if (cfg.showPlaytime === false) {
          sendResponse({ ok: true, disabled: true });
        } else {
          const items = msg.items
            .filter((x) => x && x.title)
            .slice(0, 12)
            .map((x) => ({ title: String(x.title), pid: x.pid || null, year: x.year || null }));
          const db = await dbGet("playtime");
          const fresh = [];
          const queue = [];
          for (const it of items) {
            const key = XS.reviewKey(it.title);
            const rec = db[key];
            const ttl = rec && rec.found ? PLAYTIME_TTL : PLAYTIME_NEG_TTL;
            if (rec && Date.now() - (rec.checkedAt || 0) < ttl) {
              fresh.push({ ...rec, pid: it.pid || rec.pid || null });
            } else {
              queue.push(it);
            }
          }
          if (queue.length) enqueuePlaytime(queue);
          sendResponse({ ok: true, results: fresh, queued: queue.length });
        }
      } else if (msg && msg.type === "clearPlaytime") {
        playtimeQueue.clear();
        dbDrop("playtime");
        await chrome.storage.local.remove("playtime");
        sendResponse({ ok: true });
      } else if (msg && msg.type === "clearReviews") {
        reviewQueue.clear();
        dbDrop("reviews");
        await chrome.storage.local.remove("reviews");
        sendResponse({ ok: true });
      } else if (msg && msg.type === "testNotify") {
        const { products, steam } = await chrome.storage.local.get(["products", "steam"]);
        const all = Object.values(products || {});
        const pick = msg.pid && products && products[msg.pid]
          ? products[msg.pid]
          : all.filter((p) => (p.discount || 0) > 0).sort((a, b) => (b.discount || 0) - (a.discount || 0))[0] || all[0];
        let title;
        let message;
        if (pick) {
          const rec = steam && steam[XS.steamKey(pick.title)];
          const suffix = rec && rec.turkish ? " • Steam: Türkçe" : "";
          title = pick.title + " - %" + Math.round(pick.discount || 0) + " indirim";
          message =
            fmtPrice(pick.listPrice, pick.currency) +
            (pick.msrp && pick.msrp !== pick.listPrice ? " (eski: " + fmtPrice(pick.msrp) + ")" : "") +
            suffix;
        } else {
          title = "Xbox İndirim Takip - test";
          message = "Henüz oyun verisi yok. İlk yenilemeden sonra örnek oyunla deneyebilirsin.";
        }
        chrome.notifications.create("xs-test-" + Date.now(), {
          type: "basic",
          iconUrl: ICON,
          title,
          message,
          priority: 2,
        });
        sendResponse({ ok: true, title, message });
      } else if (msg && msg.type === "openDeals") {
        chrome.tabs.create({ url: chrome.runtime.getURL("deals.html") });
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
    }
  })();
  return true;
});

async function getConfig() {
  const { config } = await chrome.storage.local.get("config");
  return { ...DEFAULT_CONFIG, ...(config || {}) };
}

async function setupAlarm() {
  const cfg = await getConfig();
  const mins = Math.max(5, Number(cfg.refreshMinutes) || 30);
  await chrome.alarms.clear("periodic");
  chrome.alarms.create("periodic", { periodInMinutes: mins });

  await chrome.alarms.clear("daily");
  if (cfg.dailyUpdateEnabled !== false) {
    const hour = Math.min(23, Math.max(0, Number(cfg.dailyUpdateHour == null ? 6 : cfg.dailyUpdateHour)));
    chrome.alarms.create("daily", { when: nextDailyTime(hour), periodInMinutes: 1440 });
  }
}

function nextDailyTime(hour) {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  if (d.getTime() <= Date.now() + 60000) d.setDate(d.getDate() + 1);
  return d.getTime();
}

function scheduleImmediateRefresh(full = false) {
  chrome.alarms.create(full ? "refresh-full" : "refresh-now", { when: Date.now() + 500 });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "daily") {
    refresh({ notify: true, full: true }).catch(() => {});
    refreshMnkAuto().catch(() => {});
    return;
  }
  if (alarm.name === "periodic" || alarm.name === "refresh-now" || alarm.name === "refresh-full") {
    refresh({ notify: true, full: alarm.name === "refresh-full" }).catch(() => {});
  }
});

chrome.notifications.onClicked.addListener((id) => {
  chrome.tabs.create({ url: chrome.runtime.getURL("deals.html") });
  chrome.notifications.clear(id);
});

// ---------------------------------------------------------------------------
// Durum
// ---------------------------------------------------------------------------
async function setStatus(patch) {
  const { status } = await chrome.storage.local.get("status");
  await chrome.storage.local.set({ status: { ...(status || {}), ...patch } });
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
function buildFilters(cfg, { withLanguages = true } = {}) {
  const selected = {
    orderby: { id: "orderby", choices: [{ id: cfg.orderBy }] },
    PlayWith: { id: "PlayWith", choices: (cfg.playWith || []).map((id) => ({ id })) },
  };
  if (withLanguages) {
    selected.SupportedLanguages = {
      id: "SupportedLanguages",
      choices: (cfg.supportedLanguages || []).map((id) => ({ id })),
    };
  }
  const filters = btoa(JSON.stringify(selected));
  const parts = Object.values(selected)
    .map((v) => {
      const choices = v.choices
        .map((c) => c.id.toUpperCase())
        .sort()
        .join(",");
      return `${v.id.toUpperCase()}=${choices}`;
    })
    .sort();
  const channelKey = "BROWSE_CHANNELID=_FILTERS=" + parts.join("&");
  return { filters, channelKey };
}

async function apiPost(url, body, version) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-MS-API-Version": version,
      "MS-CV": "1.0",
      "X-XBL-Contract-Version": "1.0",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

// Bir ürün özetinden indirim yüzdesini okur (sıralama doğrulaması için).
function discountOf(ps) {
  const purs = (ps && ps.specificPrices && ps.specificPrices.purchaseable) || [];
  if (!purs.length) return 0;
  const opt = ps.optimalSkuId || ps.preferredSkuId;
  const chosen = purs.find((p) => p.skuId === opt) || purs[0];
  return chosen.discountPercentage || 0;
}

// Tek bir katalog sayfası çeker. Ürün özetleri (productSummaries) aynı yanıtta
// geldiği için ayrıca detay isteği gerekmez.
async function fetchBrowsePage(filters, channelKey, encodedCT, first) {
  const data = await apiPost(
    BROWSE_URL,
    {
      Filters: filters,
      ReturnFilters: first,
      ChannelKeyToBeUsedInResponse: channelKey,
      EncodedCT: encodedCT,
      ChannelId: "",
    },
    "1.1"
  );
  const ch = Object.values(data.channels || {})[0];
  if (!ch) return { summaries: [], pageIds: [], encodedCT: null, total: 0, empty: true };
  const page = ch.products || [];
  return {
    summaries: Array.isArray(data.productSummaries) ? data.productSummaries : [],
    pageIds: page.map((p) => p.productId).filter(Boolean),
    encodedCT: ch.encodedCT,
    total: ch.totalItems || 0,
    empty: page.length === 0,
  };
}

// Kataloğu tarar.
//   fast=false → tüm sayfalar (tam tarama).
//   fast=true  → yalnızca indirimli sayfalar: indirimsiz bir sayfaya gelince durur
//                (liste "indirim: yüksekten düşüğe" sıralı olduğundan ilk 2-3 sayfa
//                tüm indirimli oyunları içerir).
// Sayfalar sunucunun verdiği imleçle SIRALI çekilir; paralel çekim veri kaybettirir.
async function crawlCatalog(filters, channelKey, { fast = false, onProgress = null } = {}) {
  const summaries = [];
  let encodedCT = null;
  let first = true;
  let guard = 0;
  let complete = false;
  let total = 0;
  while (guard++ < 300) {
    const r = await fetchBrowsePage(filters, channelKey, encodedCT, first);
    total = r.total || total;
    let pageSummaries = r.summaries;
    if (!pageSummaries.length && r.pageIds.length) {
      // Beklenmedik durum: özet gelmediyse detay uç noktasından tamamla.
      pageSummaries = await fetchProductsByIds(r.pageIds);
    }
    summaries.push(...pageSummaries);
    if (onProgress) await onProgress(summaries.length, total || summaries.length);
    encodedCT = r.encodedCT;
    first = false;
    if (r.empty || !encodedCT) {
      complete = true;
      break;
    }
    // Hızlı tarama: bu sayfada hiç indirim yoksa, sonraki sayfalar da indirimsizdir.
    if (fast && pageSummaries.length && !pageSummaries.some((s) => discountOf(s) > 0)) {
      complete = true;
      break;
    }
    await sleep(PAGE_SLEEP_MS);
  }
  return { summaries, complete, total };
}

// TR listesinde görünmeyen indirimli oyunları arar.
// Dil filtresi olmadan, indirim sıralı ilk N sayfayı tarar; böylece Xbox
// detaylarında "Türkçe" yazmayan ama indirimde olan oyunlar bulunur.
// Sayfa sınırı bilinçli: filtresiz katalog ~16.000 oyun, tamamı taranmaz.
async function crawlCandidateDeals(cfg) {
  const { filters, channelKey } = buildFilters(cfg, { withLanguages: false });
  const maxPages = Math.max(1, Math.min(40, Number(cfg.candidatePages) || 8));
  const out = [];
  let encodedCT = null;
  let first = true;
  for (let i = 0; i < maxPages; i++) {
    const r = await fetchBrowsePage(filters, channelKey, encodedCT, first);
    let pageSummaries = r.summaries;
    if (!pageSummaries.length && r.pageIds.length) {
      pageSummaries = await fetchProductsByIds(r.pageIds);
    }
    const discounted = pageSummaries.filter((s) => discountOf(s) > 0);
    out.push(...discounted);
    first = false;
    encodedCT = r.encodedCT;
    if (r.empty || !encodedCT || !discounted.length) break;
    await sleep(PAGE_SLEEP_MS);
  }
  return out;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  const workers = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}

// Verilen kimliklerin tam özetlerini detay uç noktasından çeker (en fazla 25'lik gruplar).
async function fetchProductsByIds(ids) {
  const chunks = [];
  for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
  const results = await mapLimit(chunks, CONCURRENCY, async (chunk) => {
    const data = await apiPost(PRODUCTS_URL, { productIds: chunk }, "1.0");
    return data.productSummaries || [];
  });
  return results.flat();
}

function parseProduct(ps) {
  const pid = ps.productId;
  if (!pid) return null;
  const purs = (ps.specificPrices && ps.specificPrices.purchaseable) || [];
  let price = {};
  if (purs.length) {
    const opt = ps.optimalSkuId || ps.preferredSkuId;
    const chosen = purs.find((p) => p.skuId === opt) || purs[0];
    price = {
      listPrice: chosen.listPrice != null ? chosen.listPrice : null,
      msrp: chosen.msrp != null ? chosen.msrp : null,
      discount: chosen.discountPercentage || 0,
      currency: chosen.currency || "TRY",
      dealEnd: chosen.endDateUtc || "",
    };
  }
  const img = ps.images || {};
  const cr = ps.contentRating || {};
  return {
    productId: pid,
    title: ps.title || "",
    publisher: ps.publisherName || "",
    developer: ps.developerName || "",
    categories: ps.categories || [],
    releaseDate: ps.releaseDate || "",
    availableOn: ps.availableOn || [],
    rating: ps.averageRating != null ? ps.averageRating : null,
    ratingCount: ps.ratingCount || 0,
    pegi: cr.rating || "",
    pegiAge: cr.ratingAge != null ? cr.ratingAge : null,
    boxArt: (img.boxArt && img.boxArt.url) || "",
    poster: (img.poster && img.poster.url) || "",
    hero: (img.superHeroArt && img.superHeroArt.url) || "",
    shortDesc: ps.shortDescription || "",
    gamePass: ps.includedWithPassesProductIds || [],
    ...price,
    storeUrl: `https://www.xbox.com/tr-TR/games/store/-/${pid}`,
    updatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Yenileme
// ---------------------------------------------------------------------------
let refreshing = false;

async function refresh({ notify = true, full = false } = {}) {
  if (refreshing) return;
  refreshing = true;
  const started = Date.now();
  try {
    // onInstalled kacirilmissa bile paketli listeleri garanti altina al.
    ensureMnk().catch(() => {});
    ensureCalendar().catch(() => {});
    ensurePasses().catch(() => {});
    await setStatus({
      refreshing: true,
      swId: SW_ID,
      phase: "Başlatılıyor...",
      fetched: 0,
      total: 0,
      lastError: null,
      lastWarning: null,
    });
    const cfg = await getConfig();
    const { filters, channelKey } = buildFilters(cfg);

    // Kademeli tarama: tam tarama yalnizca belirli araliklarla (varsayilan 3 saat),
    // digerlerinde yalnizca indirimli sayfalar cekilir.
    const { meta } = await chrome.storage.local.get("meta");
    const lastFullAt = meta && meta.lastFullAt ? Date.parse(meta.lastFullAt) : 0;
    const hours = Math.max(0.25, Number(cfg.fullRefreshHours) || 3);
    const fullDue = !lastFullAt || Date.now() - lastFullAt >= hours * 3600 * 1000;
    const useFast = cfg.fastRefresh !== false && !full && !fullDue;

    const crawl = await crawlCatalog(filters, channelKey, {
      fast: useFast,
      onProgress: (n, t) =>
        setStatus({
          refreshing: true,
          phase: useFast ? `Hızlı tarama (${n} oyun)` : `Tam tarama (${n}/${t})`,
          fetched: n,
          total: t,
        }),
    });

    let list = crawl.summaries.map(parseProduct).filter(Boolean);
    for (const p of list) p.xboxTr = true;

    // Xbox detaylarinda "Türkçe" yazmayan ama indirimde olan oyunlar (adaylar).
    // Dil filtresi olmadan taranir; Steam'de Türkçe varsa "gizli Türkçe" sayilir.
    let candidates = [];
    if (cfg.steamCandidates !== false) {
      try {
        const trIds = new Set(list.map((p) => p.productId));
        const sums = await crawlCandidateDeals(cfg);
        candidates = sums
          .filter((s) => !trIds.has(s.productId))
          .map(parseProduct)
          .filter(Boolean);
        for (const p of candidates) {
          p.xboxTr = false;
          p.candidate = true;
        }
      } catch (e) {
        // Aday taramasi basarisiz olsa da ana tarama devam eder.
      }
    }
    const allSeen = new Set(list.map((p) => p.productId));
    for (const p of candidates) allSeen.add(p.productId);
    list = list.concat(candidates);

    // Hizli taramada: eskiden indirimli olup listede gorunmeyen oyunlarin indirimi
    // bitmis olabilir (siralama indirime gore). Bunlarin guncel verisini dogrulayip ekle.
    if (useFast && crawl.complete) {
      const { products } = await chrome.storage.local.get("products");
      const endedIds = Object.values(products || {})
        .filter((p) => (p.discount || 0) > 0 && !allSeen.has(p.productId))
        .map((p) => p.productId);
      if (endedIds.length) {
        const extra = await fetchProductsByIds(endedIds);
        for (const s of extra) {
          const p = parseProduct(s);
          if (!p) continue;
          const old = (products || {})[s.productId];
          p.xboxTr = old && old.xboxTr === false ? false : true;
          if (p.xboxTr === false) p.candidate = true;
          list.push(p);
        }
      }
    }

    const saved = await saveAll(list, cfg, notify, { fast: useFast, complete: crawl.complete });

    // Yeni adaylar icin Steam kontrolu (sinirli sayida, arka planda).
    if (candidates.length && cfg.steamCheckEnabled !== false) {
      enqueueCandidateChecks(candidates).catch(() => {});
    }
    // Takip listesindeki oyunlarin inceleme puanlarini tazele (en fazla 25).
    if (cfg.showScores !== false) {
      try {
        const { watchlist } = await chrome.storage.local.get("watchlist");
        const ids = new Set(Object.keys(watchlist || {}));
        if (ids.size) {
          const picks = list.filter((p) => ids.has(p.productId)).slice(0, 25);
          if (picks.length) enqueueReviews(picks.map((p) => ({ title: p.title, pid: p.productId })));
        }
      } catch (e) {
        // puan kuyrugu kurulamazsa tarama etkilenmez
      }
    }
    // Takip listesindeki oyunlarin oynanis surelerini tazele (en fazla 15).
    if (cfg.showPlaytime !== false) {
      try {
        const { watchlist } = await chrome.storage.local.get("watchlist");
        const ids = new Set(Object.keys(watchlist || {}));
        if (ids.size) {
          const picks = list.filter((p) => ids.has(p.productId)).slice(0, 15);
          if (picks.length) {
            enqueuePlaytime(
              picks.map((p) => ({ title: p.title, pid: p.productId, year: (p.releaseDate || "").slice(0, 4) }))
            );
          }
        }
      } catch (e) {
        // oynanis kuyrugu kurulamazsa tarama etkilenmez
      }
    }
    // Eksik gelen tam tarama "tam" sayılmaz: bir sonraki turda yeniden tam tarama yapılır.
    if (!useFast && !(saved && saved.partial)) {
      const m = (await chrome.storage.local.get("meta")).meta || {};
      await chrome.storage.local.set({
        meta: { ...m, baselineDone: true, lastFullAt: new Date().toISOString() },
      });
    }
    await setStatus({
      refreshing: false,
      phase: "Hazır",
      lastUpdate: new Date().toISOString(),
      lastError: null,
      lastWarning: saved && saved.partial ? saved.partial : null,
      fetched: list.length,
      total: list.length,
      lastMode: useFast ? "fast" : "full",
      lastDurationMs: Date.now() - started,
    });
  } catch (e) {
    await setStatus({ refreshing: false, phase: "Hata", lastError: String(e && e.message ? e.message : e) });
  } finally {
    refreshing = false;
  }
}

async function saveAll(list, cfg, notify, { fast = false, complete = true } = {}) {
  const store = await chrome.storage.local.get(["products", "history", "watchlist", "meta", "soonNotified"]);
  const old = store.products || {};
  const history = store.history || {};
  const watchlist = store.watchlist || {};
  const baselineDone = !!(store.meta && store.meta.baselineDone);
  const soon = { ...(store.soonNotified || {}) };

  // Tam tarama eksik geldiyse (Xbox API sayfa kesti, sayfa sınırı aşıldı ya da katalog
  // birden %40'tan fazla küçüldü) eski katalog silinmez; yeni veriler üstüne yazılır.
  let partial = null;
  if (!fast) {
    const oldTr = Object.values(old).filter((p) => p && p.xboxTr !== false).length;
    const newTr = list.filter((p) => p && p.xboxTr !== false).length;
    if (!complete) partial = "Tam tarama yarıda kesildi; eski kayıtlar korundu.";
    else if (oldTr > 200 && newTr < oldTr * 0.6) partial = `Tam tarama beklenenden az oyun döndürdü (${newTr} / önceki ${oldTr}); eski kayıtlar korundu.`;
  }

  // Hizli taramada yalnizca indirimli oyunlar gelir; katalogun geri kalani korunur.
  const products = fast || partial ? { ...old } : {};
  const alerts = [];
  const now = new Date().toISOString();
  const soonHours = Math.max(1, Number(cfg.notifyDealSoonHours) || 24);

  for (const p of list) {
    const prev = old[p.productId];
    // "Yeni eklenenler": ilk kez görülen oyun şimdi, mevcut oyun çıkış tarihiyle sıralanır.
    if (prev && prev.firstSeen) p.firstSeen = prev.firstSeen;
    else if (prev) p.firstSeen = prev.releaseDate || now;
    else p.firstSeen = now;
    products[p.productId] = p;

    const newPrice = p.listPrice;
    const newDisc = p.discount || 0;
    const oldDisc = prev ? prev.discount || 0 : 0;
    const oldPrice = prev ? prev.listPrice : null;

    // Fiyat geçmişi: yalnızca değişimler değil, indirim DÖNEMİ BAŞLANGIÇLARI da
    // kaydedilir. İlk taramada (prev yok) indirimde olan oyunlar da tohumlanır;
    // böylece tahmin motoru ilk günden gözlem toplar.
    const h = history[p.productId] || [];
    const lastRec = h.length ? h[h.length - 1] : null;
    const lastT = lastRec ? new Date(lastRec.t).getTime() : 0;
    const gapDays = lastT ? (Date.now() - lastT) / 86400000 : Infinity;
    const onSale = newDisc >= 5;
    const wasOnSale = prev ? oldDisc >= 5 : false;
    let entry = null;
    if (onSale && (!wasOnSale || gapDays > 21)) {
      entry = { t: now, price: newPrice, discount: newDisc, msrp: p.msrp, start: true };
    } else if (prev && oldDisc > 0 && newDisc === 0) {
      entry = { t: now, price: newPrice, discount: 0 };
    } else if (onSale && prev && (oldDisc !== newDisc || (oldPrice != null && newPrice != null && newPrice < oldPrice - 0.01))) {
      entry = { t: now, price: newPrice, discount: newDisc };
    }
    if (entry) {
      h.push(entry);
      history[p.productId] = h.slice(-HISTORY_LIMIT);
    }

    if (!prev) continue;

    const priceDrop = oldPrice != null && newPrice != null && newPrice < oldPrice - 0.01;
    const discUp = newDisc > oldDisc + 0.5;
    const dealEnded = oldDisc > 0 && newDisc === 0;

    if (!baselineDone || !notify || !cfg.notifyEnabled) continue;
    const watched = !!watchlist[p.productId];
    if (cfg.notifyWatchlistOnly && !watched) continue;
    // Xbox'da TR yazmayan adaylar dogrulanmadigi icin bildirimlere girmez.
    if (p.xboxTr === false) continue;

    if (dealEnded) {
      if (cfg.notifyDealEnded && watched) {
        alerts.push({ kind: "end", p, oldDisc });
      }
    } else if (discUp || (priceDrop && cfg.notifyPriceDrops)) {
      if (newDisc >= (cfg.notifyMinDiscount || 0)) {
        alerts.push({ kind: discUp ? "up" : "down", p, oldPrice, oldDisc });
      }
    } else if (cfg.notifyDealSoon !== false && watched && newDisc > 0) {
      // Indirim bitmek uzere: ayni bitis zamani icin yalnizca bir kez bildir.
      const info = XS.dealEndInfo(p.dealEnd);
      if (info && !info.expired && info.left <= soonHours * 3600 * 1000 && soon[p.productId] !== p.dealEnd) {
        alerts.push({ kind: "soon", p, left: info.left });
        soon[p.productId] = p.dealEnd;
      }
    }
  }

  // Suresi gecmis/kaldirilmis isaretleri temizle (yeni indirim tekrar bildirilebilsin).
  for (const pid of Object.keys(soon)) {
    const np = products[pid];
    if (!np || !np.dealEnd || np.dealEnd !== soon[pid]) delete soon[pid];
  }

  await chrome.storage.local.set({
    products,
    history,
    soonNotified: soon,
    meta: { ...(store.meta || {}), baselineDone: true },
  });

  if (alerts.length) await notifyAlerts(alerts);
  return { partial };
}

function fmtPrice(n, cur) {
  if (n == null) return "-";
  return n.toFixed(2) + " " + (cur || "TRY");
}

async function notifyAlerts(alerts) {
  const { steam } = await chrome.storage.local.get("steam");
  const steamSuffix = (p) => {
    const rec = steam && steam[XS.steamKey(p.title)];
    return rec && rec.turkish ? " • Steam: Türkçe" : "";
  };

  if (alerts.length === 1) {
    const a = alerts[0];
    const p = a.p;
    let title;
    let message;
    if (a.kind === "end") {
      title = p.title + " - indirim bitti";
      message = "Fiyat normale döndü: " + fmtPrice(p.listPrice, p.currency);
    } else if (a.kind === "soon") {
      title = p.title + " - indirim bitmek üzere";
      message =
        "%" + Math.round(p.discount || 0) + " indirim • " + XS.fmtCountdown(a.left) + " kaldı • " +
        fmtPrice(p.listPrice, p.currency) + steamSuffix(p);
    } else {
      title = p.title + " - %" + Math.round(p.discount || 0) + " indirim";
      message = fmtPrice(p.listPrice, p.currency) + (p.msrp ? " (eski: " + fmtPrice(p.msrp) + ")" : "") + steamSuffix(p);
    }
    chrome.notifications.create("deal-" + p.productId, {
      type: "basic",
      iconUrl: ICON,
      title,
      message,
      priority: 2,
    });
    return;
  }

  const top = alerts.slice(0, 5);
  chrome.notifications.create("deals-summary-" + Date.now(), {
    type: "basic",
    iconUrl: ICON,
    title: alerts.length + " oyunda yeni indirim!",
    message: top.map((a) => `${a.p.title} %${Math.round(a.p.discount || 0)}`).join(" • "),
    priority: 2,
  });
}
