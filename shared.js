// shared.js - içerik betiği (izole dünya) ve eklenti sayfaları arasında ortak yardımcılar
(function () {
  const FIELDS = [
    { id: "discount", label: "İndirim", dir: -1, kind: "num" },
    { id: "price", label: "Fiyat", dir: 1, kind: "num" },
    { id: "rating", label: "Xbox puanı", dir: -1, kind: "num" },
    { id: "score", label: "İnceleme puanı", dir: -1, kind: "num" },
    { id: "playtime", label: "Oynanış süresi", dir: 1, kind: "num" },
    { id: "release", label: "Çıkış", dir: -1, kind: "date" },
    { id: "title", label: "İsim", dir: 1, kind: "text" },
    { id: "publisher", label: "Yayıncı", dir: 1, kind: "text" },
    { id: "mnk", label: "Klavye/Fare", dir: -1, kind: "bool" },
    { id: "estimate", label: "Tahmini indirim", dir: 1, kind: "date" },
    { id: "dealEnd", label: "Bitişe kalan", dir: 1, kind: "num" },
  ];

  function productIdFromHref(href) {
    if (!href) return null;
    const m = String(href).match(/\/games\/store\/(?:[^/?#]+\/)?([a-z0-9]{12})(?:[/?#]|$)/i);
    return m ? m[1].toUpperCase() : null;
  }

  function numFromTr(s) {
    if (s == null) return null;
    let x = String(s).replace(/[^\d.,]/g, "");
    if (!x) return null;
    if (x.includes(",")) x = x.replace(/\./g, "").replace(",", ".");
    else x = x.replace(/,/g, "");
    const n = parseFloat(x);
    return isNaN(n) ? null : n;
  }

  function parseCardText(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    const discM = t.match(/-%(\d+)/);
    const discount = discM ? Number(discM[1]) : 0;
    const prices = [...t.matchAll(/(\d[\d.,]*)\s*[₺$€]/g)].map((m) => numFromTr(m[1])).filter((n) => n != null);
    let price = null;
    let msrp = null;
    if (prices.length === 1) price = prices[0];
    else if (prices.length >= 2) {
      msrp = prices[0];
      price = prices[prices.length - 1];
    }
    let title = t;
    const cut = t.search(/\d[\d.,]*\s*[₺$€]/);
    if (cut > 0) title = t.slice(0, cut).trim();
    return { title, discount, price, msrp };
  }

  // --- Klavye/fare eşleştirme ---
  function normalizeTitle(s) {
    let t = String(s || "").toLowerCase();
    t = t.replace(/[\u2122\u00ae\u00a9]/g, "");
    t = t.replace(/&/g, " and ");
    t = t.replace(/\b(xbox|series|windows|pc|edition|definitive|remastered|remake|complete|deluxe|ultimate|standard|goty|game of the year)\b/g, " ");
    t = t.replace(/[^a-z0-9]+/g, " ");
    t = t.replace(/\s+/g, " ").trim();
    return t;
  }

  function buildMnkIndex(mnk) {
    const ids = new Set(Object.keys((mnk && mnk.ids) || {}).map((x) => x.toUpperCase()));
    const titles = new Set(((mnk && mnk.titles) || []).map(normalizeTitle).filter(Boolean));
    return { ids, titles, count: ids.size + titles.size, updated: (mnk && mnk.updated) || "" };
  }

  function hasMnk(pid, title, index) {
    if (!index) return false;
    if (pid && index.ids.has(String(pid).toUpperCase())) return true;
    const nt = normalizeTitle(title);
    if (!nt) return false;
    if (index.titles.has(nt)) return true;
    if (nt.length >= 5) {
      for (const t of index.titles) {
        if (t.length >= 5 && (nt.includes(t) || t.includes(nt))) return true;
      }
    }
    return false;
  }

  // --- Steam eşleştirme ---
  // Steam'de arama/dil kontrolü için sade anahtar (Türkçe karakterler sadeleşir).
  function steamKey(title) {
    let t = String(title || "");
    t = t.replace(/İ/g, "I").replace(/I/g, "i").replace(/ı/g, "i");
    t = t.toLowerCase();
    t = t.replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g")
         .replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c");
    t = t.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    t = t.replace(/[™®©]/g, "");
    t = t.replace(/&/g, " and ");
    t = t.replace(/[^a-z0-9]+/g, " ");
    return t.replace(/\s+/g, " ").trim();
  }

  // Sürüm/edition eklerini atarak temel oyun adına indirger.
  function steamMatchKey(title) {
    let t = steamKey(title);
    t = t.replace(/\bgame of the year\b/g, " ");
    t = t.replace(/\b(ultimate|deluxe|definitive|standard|complete|premium|gold|enhanced|remastered|remake|goty|legendary|collectors|digital|bundle|edition|xbox|series|windows|pc)\b/g, " ");
    return t.replace(/\s+/g, " ").trim();
  }

  // --- Tahmini indirim ---
  // Büyük Xbox indirim takvimi + oyunun kendi indirim geçmişinden tahmin üretir.
  function parseDay(s) {
    const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function nextSale(cal, now) {
    const t = (now instanceof Date ? now : new Date(now || Date.now())).getTime();
    let best = null;
    for (const s of (cal && cal.sales) || []) {
      const start = parseDay(s.start);
      if (!start) continue;
      const st = start.getTime();
      if (st <= t) continue; // devam eden/geçmiş indirimi atla
      if (!best || st < best.start) best = { name: s.name, id: s.id, start: st, startDate: start, end: s.end };
    }
    return best;
  }

  // Büyük indirim dönemleri: geçmiş yıllarda indirimlerin yoğunlaştığı tarih aralıkları.
  // Oyunun geçmiş indirimleri bu pencerelere denk geliyorsa takvim tahmini güvenilir sayılır.
  const BIG_WINDOWS = [
    { name: "Yılbaşı", m1: 12, d1: 12, m2: 1, d2: 10 },
    { name: "Ay Yeni Yılı", m1: 1, d1: 15, m2: 2, d2: 20 },
    { name: "Bahar", m1: 3, d1: 10, m2: 4, d2: 20 },
    { name: "Yaz", m1: 6, d1: 12, m2: 7, d2: 31 },
    { name: "Cadılar Bayramı", m1: 10, d1: 12, m2: 11, d2: 6 },
    { name: "Black Friday", m1: 11, d1: 14, m2: 12, d2: 3 },
  ];

  function bigSaleWindow(date) {
    if (!(date instanceof Date) || isNaN(date.getTime())) return null;
    const md = (date.getMonth() + 1) * 100 + date.getDate();
    for (const w of BIG_WINDOWS) {
      const a = w.m1 * 100 + w.d1;
      const b = w.m2 * 100 + w.d2;
      // Yıl sınırını aşan pencereler (Ara → Oca) ters aralık olur.
      const hit = a <= b ? md >= a && md <= b : md >= a || md <= b;
      if (hit) return w.name;
    }
    return null;
  }

  function median(arr) {
    const a = (arr || []).filter((x) => typeof x === "number" && isFinite(x)).sort((x, y) => x - y);
    if (!a.length) return null;
    const mid = Math.floor(a.length / 2);
    return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
  }

  // Fiyat geçmişinden indirim DÖNEMİ BAŞLANGIÇLARINI çıkarır.
  // Aynı indirim dönemindeki fiyat/puan değişimleri ayrı bir başlangıç sayılmaz.
  function saleStarts(hist) {
    const evs = (hist || [])
      .filter((h) => h && h.t && (Number(h.discount) || 0) >= 5)
      .map((h) => ({
        t: new Date(h.t).getTime(),
        d: Number(h.discount) || 0,
        price: h.price,
        msrp: h.msrp,
        start: !!h.start,
      }))
      .filter((x) => !isNaN(x.t))
      .sort((a, b) => a.t - b.t);

    const starts = [];
    let prev = null;
    for (const e of evs) {
      const gap = prev ? (e.t - prev.t) / 86400000 : Infinity;
      const isNew = !prev || gap > 21 || e.start;
      if (isNew) {
        const last = starts[starts.length - 1];
        // 10 gün içindeki ikinci "başlangıç" kaydı aynı dönemin tekrarıdır.
        if (!last || (e.t - last.t) / 86400000 >= 10) starts.push(e);
      }
      prev = e;
    }
    return starts;
  }

  function salePeriodStats(starts) {
    const intervals = [];
    for (let i = 1; i < (starts || []).length; i++) {
      const days = (starts[i].t - starts[i - 1].t) / 86400000;
      if (days >= 21 && days <= 420) intervals.push(days);
    }
    if (!intervals.length) return null;
    const period = median(intervals);
    const mad = median(intervals.map((x) => Math.abs(x - period)));
    return { period, mad, n: intervals.length };
  }

  function estimateDiscount(p, hist, cal, now) {
    if (!p || (p.discount || 0) > 0) return null;
    const t = (now instanceof Date ? now : new Date(now || Date.now())).getTime();
    const starts = saleStarts(hist);
    const stats = starts.length >= 2 ? salePeriodStats(starts) : null;
    const sale = nextSale(cal, new Date(t));

    // Geçmiş indirim aralığına göre bir sonraki tarih.
    let histEst = null;
    if (stats) {
      let next = starts[starts.length - 1].t + stats.period * 86400000;
      let guard = 0;
      while (next <= t + 86400000 && guard++ < 24) next += stats.period * 86400000;
      histEst = { ms: next };
    }

    // Oyun geçmişte büyük indirim dönemlerine katılmış mı?
    const bigStarts = starts.filter((s) => bigSaleWindow(new Date(s.t)));
    const bigShare = starts.length ? bigStarts.length / starts.length : 0;

    let chosen = null;
    if (histEst) {
      if (bigShare >= 0.5 && sale && sale.start <= histEst.ms + 45 * 86400000) {
        // Düzenli olarak büyük indirimlere giren oyun: takvime oturt.
        chosen = { ms: sale.start, basis: "karma", sale: sale.name };
      } else if (sale && Math.abs(sale.start - histEst.ms) <= 21 * 86400000) {
        // Tahmin ile takvim çakışıyor: takvim tarihini kullan (daha kesin gün).
        chosen = { ms: sale.start, basis: "karma", sale: sale.name };
      } else {
        chosen = { ms: histEst.ms, basis: "gecmis" };
      }
    } else if (sale) {
      chosen = { ms: sale.start, basis: "takvim", sale: sale.name };
    }
    if (!chosen) return null;

    const days = Math.ceil((chosen.ms - t) / 86400000);
    if (days < 0 || days > 400) return null;
    // Hiç geçmiş yokken çok uzak bir takvim tarihini "tahmin" diye gösterme.
    if (chosen.basis === "takvim" && days > 150) return null;

    // Güven: gözlem sayısı + aralıkların tutarlılığı (MAD).
    let confidence = "dusuk";
    if (stats) {
      if (starts.length >= 4 && stats.mad <= 12) confidence = "yuksek";
      else if (starts.length >= 3 && stats.mad <= 24) confidence = "orta";
      else if (starts.length >= 2 && stats.mad <= 35) confidence = "orta";
    }
    if (chosen.basis === "karma") confidence = confidence === "dusuk" ? "orta" : "yuksek";
    if (histEst && sale && bigShare < 0.5 && Math.abs(sale.start - histEst.ms) > 60 * 86400000) {
      confidence = "dusuk";
    }

    // Beklenen indirim oranı: gözlenen indirimlerin medyanı.
    const pool = chosen.basis === "karma" && bigStarts.length ? bigStarts : starts;
    const expected = pool.length ? Math.round(median(pool.map((s) => s.d))) : null;

    return {
      date: new Date(chosen.ms),
      basis: chosen.basis,
      sale: chosen.sale || null,
      avgDays: stats ? Math.round(stats.period) : null,
      last: starts.length ? new Date(starts[starts.length - 1].t) : null,
      count: starts.length,
      confidence,
      expected: expected && expected > 0 ? expected : null,
    };
  }

  function fmtEstimate(est, now) {
    if (!est || !est.date) return null;
    const t = (now instanceof Date ? now : new Date(now || Date.now())).getTime();
    const d = est.date instanceof Date ? est.date : new Date(est.date);
    const days = Math.ceil((d.getTime() - t) / 86400000);
    const long = d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
    const short = d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
    const rel = days <= 0 ? "şimdi" : days <= 45 ? `~${days} gün` : "";
    const basisText =
      est.basis === "karma"
        ? "geçmiş indirim aralığı ve büyük indirim takvimi"
        : est.basis === "gecmis"
          ? "geçmiş indirim aralığı"
          : "büyük indirim takvimi";
    const confText = est.confidence === "yuksek" ? "yüksek" : est.confidence === "orta" ? "orta" : "düşük";
    const parts = [`Tahmini indirim: ${long}${est.sale ? " (" + est.sale + ")" : ""}`, `${basisText}ne göre`];
    if (est.expected) parts.push(`beklenen indirim ~%${est.expected}`);
    if (est.count) parts.push(`${est.count} indirim gözlendi${est.avgDays ? ", ortalama " + est.avgDays + " günde bir" : ""}`);
    parts.push(`güven: ${confText} — garanti değil`);
    return {
      date: d,
      days,
      long,
      short,
      rel,
      badge: rel || short,
      exp: est.expected || null,
      confidence: est.confidence || "dusuk",
      title: parts.join(" • "),
    };
  }

  // --- İnceleme puanları (Metacritic / OpenCritic / IGN / Eurogamer) ---
  // Puan kaydı başlığa göre anahtarlanır; sürüm ekleri (Deluxe, GOTY...) atılır.
  const REVIEW_SCHEMA = 2; // kayıt biçimi değişince eski önbellek yenilenir
  const CRITIC_SOURCES = [
    { id: "mc", label: "MC", name: "Metacritic", extra: false },
    { id: "oc", label: "OC", name: "OpenCritic", extra: false },
    { id: "ign", label: "IGN", name: "IGN", extra: false },
    { id: "eg", label: "EG", name: "Eurogamer", extra: false },
    { id: "gs", label: "GS", name: "GameSpot", extra: true },
    { id: "pcg", label: "PCG", name: "PC Gamer", extra: true },
    { id: "gi", label: "GI", name: "Game Informer", extra: true },
    { id: "poly", label: "POLY", name: "Polygon", extra: true },
    { id: "dest", label: "DEST", name: "Destructoid", extra: true },
    { id: "gr", label: "GR", name: "GamesRadar+", extra: true },
    { id: "vg247", label: "VG", name: "VG247", extra: true },
    { id: "guard", label: "GUARD", name: "Guardian", extra: true },
    { id: "rps", label: "RPS", name: "Rock, Paper, Shotgun", extra: true },
    { id: "gb", label: "GB", name: "Giant Bomb", extra: true },
  ];

  function reviewKey(title) {
    return steamMatchKey(title);
  }

  function sourceEnabled(id, sources) {
    return !sources || sources[id] !== false;
  }

  // İki oyun adı arasındaki benzerlik (0..1). Kısa adların uzun adlar içinde
  // geçmesi (ör. "Prey" ⊂ "Prey: Mooncrash") düşük ama kabul edilebilir puan alır.
  function titleSim(a, b) {
    const ka = reviewKey(a);
    const kb = reviewKey(b);
    if (!ka || !kb) return 0;
    if (ka === kb) return 1;
    const A = new Set(ka.split(" ").filter(Boolean));
    const B = new Set(kb.split(" ").filter(Boolean));
    if (!A.size || !B.size) return 0;
    let inter = 0;
    for (const x of A) if (B.has(x)) inter++;
    const union = new Set([...A, ...B]).size;
    const jac = union ? inter / union : 0;
    const contain = ka.includes(kb) || kb.includes(ka);
    return contain ? Math.max(0.7, jac) : jac;
  }

  function scoreNum(n) {
    if (n == null || !isFinite(n)) return "";
    const r = Math.round(n * 10) / 10;
    return String(r);
  }

  // OpenCritic'in tek bir inceleme kaydını okunabilir puana çevirir.
  // Sayısal formatlar 0-100'e normalize edilmiş "score" alanından geri hesaplanır;
  // seçmeli formatlar (Eurogamer Essential/Recommended) etiket olarak döner.
  function outletScore(rev) {
    if (!rev) return null;
    const f = rev.ScoreFormat || {};
    const raw = Number(rev.score);
    const url = rev.externalUrl || "";
    const date = rev.publishedDate || "";
    if (!isFinite(raw)) return null;

    if (f.isSelect && Array.isArray(f.options) && f.options.length) {
      let opt = f.options.find((o) => Number(o.val) === raw) || null;
      if (!opt) {
        let diff = Infinity;
        for (const o of f.options) {
          const d = Math.abs(Number(o.val) - raw);
          if (d < diff) {
            diff = d;
            opt = o;
          }
        }
      }
      if (!opt) return null;
      const label = String(opt.label || "").trim();
      const low = label.toLowerCase();
      const short = low.startsWith("essential")
        ? "Ess"
        : low.startsWith("recommended")
          ? "Rec"
          : low.startsWith("avoid")
            ? "X"
            : low.startsWith("no rec")
              ? "No"
              : label.slice(0, 4);
      return { kind: "label", label, text: short, score: raw, url, date };
    }

    if (f.isNumeric !== false) {
      const disp = String(f.scoreDisplay || "");
      const m = disp.match(/\/\s*(\d+(?:[.,]\d+)?)/);
      let base = m ? Number(m[1].replace(",", ".")) : 0;
      if (!base) base = f.isStars ? 5 : f.base && f.base <= 10 ? f.base : 10;
      if (base === 100) base = 10;
      const value = (raw / 100) * base;
      const dec = Number.isFinite(Number(f.numDecimals)) ? Number(f.numDecimals) : 1;
      const pow = Math.pow(10, Math.max(0, Math.min(2, dec)));
      const rounded = Math.round(value * pow) / pow;
      return {
        kind: "num",
        value: rounded,
        base,
        text: scoreNum(rounded) + "/" + scoreNum(base),
        score: raw,
        url,
        date,
      };
    }
    return null;
  }

  // Sıralama için tek sayı: OpenCritic varsa o, yoksa Metacritic (0-100).
  function reviewSortScore(rec) {
    if (!rec) return null;
    if (rec.opencritic && rec.opencritic.score != null) return Number(rec.opencritic.score);
    if (rec.metacritic && rec.metacritic.score != null) return Number(rec.metacritic.score);
    if (rec.ign && rec.ign.kind === "num" && rec.ign.base) return (rec.ign.value / rec.ign.base) * 100;
    return null;
  }

  // Kart üstünde gösterilecek kısa puan rozetleri.
  function scoreBadges(rec, sources) {
    if (!rec) return [];
    const out = [];
    const mc = rec.metacritic;
    if (sourceEnabled("mc", sources) && mc && mc.score != null) {
      const v = Math.round(mc.score);
      out.push({
        id: "mc",
        label: "MC",
        value: String(v),
        title: `Metacritic: ${v}/100${mc.name && mc.name !== rec.title ? " (" + mc.name + ")" : ""}`,
        url: mc.url || "",
      });
    }
    const oc = rec.opencritic;
    if (sourceEnabled("oc", sources) && oc && oc.score != null) {
      const v = Math.round(oc.score);
      out.push({
        id: "oc",
        label: "OC",
        value: String(v),
        title: `OpenCritic: ${v}/100${oc.numReviews ? " • " + oc.numReviews + " inceleme" : ""}${oc.tier ? " • " + oc.tier : ""}`,
        url: oc.url || "",
      });
    }
    const ign = rec.ign;
    if (sourceEnabled("ign", sources) && ign && ign.text) {
      out.push({
        id: "ign",
        label: "IGN",
        value: ign.text.replace(/\s+/g, ""),
        title: `IGN: ${ign.text}${ign.name ? " (" + ign.name + ")" : ""}`,
        url: ign.url || "",
      });
    }
    const eg = rec.eurogamer;
    if (sourceEnabled("eg", sources) && eg && eg.text) {
      out.push({
        id: "eg",
        label: "EG",
        value: eg.text,
        title: `Eurogamer: ${eg.label || eg.text}`,
        url: eg.url || "",
      });
    }
    for (const src of CRITIC_SOURCES) {
      if (!src.extra || !sourceEnabled(src.id, sources)) continue;
      const r = rec.critics && rec.critics[src.id];
      if (!r || !r.text) continue;
      out.push({
        id: src.id,
        label: src.label,
        value: String(r.text).replace(/\s+/g, ""),
        title: `${src.name}: ${r.text}`,
        url: r.url || "",
      });
    }
    return out;
  }

  // --- Çoklu sıralama ---
  // --- İndirim bitişi ---
  // dealEnd alanı UTC ve "10/20/2026 09:59:59" biçiminde gelir.
  function dealEndMs(s) {
    if (!s) return null;
    const m = String(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}):(\d{2}))?/);
    if (m) return Date.UTC(+m[3], +m[1] - 1, +m[2], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    const t = Date.parse(s);
    return isNaN(t) ? null : t;
  }

  function parseDealEnd(s) {
    const ms = dealEndMs(s);
    return ms == null ? null : new Date(ms);
  }

  // Kalan süreyi kısa yazıya çevirir: "3g 4s", "5s 12dk", "42dk", "bitti".
  function fmtCountdown(ms) {
    if (ms == null) return "";
    if (ms <= 0) return "bitti";
    const mins = Math.floor(ms / 60000);
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    const mi = mins % 60;
    if (d > 0) return `${d}g ${h}s`;
    if (h > 0) return `${h}s ${mi}dk`;
    return `${mi}dk`;
  }

  // { ms, left, expired, text } veya null
  function dealEndInfo(s, now) {
    const ms = dealEndMs(s);
    if (ms == null) return null;
    const t = (now instanceof Date ? now : new Date(now || Date.now())).getTime();
    const left = ms - t;
    return { ms, left, expired: left <= 0, text: fmtCountdown(left) };
  }

  // --- Oynanış süresi (HowLongToBeat) ---
  function fmtDuration(sec) {
    if (sec == null || !isFinite(sec) || sec <= 0) return null;
    const totalMin = Math.round(sec / 60);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (!h) return m + "dk";
    if (!m) return h + "s";
    return h + "s " + m + "dk";
  }

  // Kart üstünde kısa süre: "45dk", "8,5s", "26s"
  function playtimeShort(rec) {
    if (!rec) return null;
    const sec = rec.main || rec.mainExtra || rec.allStyles || rec.completionist;
    if (!sec) return null;
    const h = sec / 3600;
    if (h < 1) return Math.max(1, Math.round(sec / 60)) + "dk";
    if (h < 10) return String(Math.round(h * 10) / 10).replace(".", ",") + "s";
    return Math.round(h) + "s";
  }

  function playtimeBadge(rec) {
    if (!rec) return null;
    const short = playtimeShort(rec);
    if (!short) return null;
    const parts = [];
    if (rec.main) parts.push("Ana hikâye " + fmtDuration(rec.main));
    if (rec.mainExtra) parts.push("Ana+yan " + fmtDuration(rec.mainExtra));
    if (rec.completionist) parts.push("%100 " + fmtDuration(rec.completionist));
    if (!parts.length && rec.allStyles) parts.push("Ortalama " + fmtDuration(rec.allStyles));
    const c = rec.counts && rec.counts.main ? ` (${rec.counts.main} oy)` : "";
    return {
      id: "hltb",
      label: "⏱",
      value: short,
      title: `HowLongToBeat: ${parts.join(" • ")}${c}`,
      url: rec.url || "",
    };
  }

  function playtimeSort(rec) {
    if (!rec) return null;
    return rec.main || rec.mainExtra || rec.allStyles || rec.completionist || null;
  }

  // Xbox releaseDate: "2022-10-14T00:00:00.0000000Z" → "14 Eki 2022"
  function fmtReleaseDate(s) {
    const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const y = Number(m[1]);
    if (y < 1950 || y > 2100) return null;
    const d = new Date(y, Number(m[2]) - 1, Number(m[3]));
    if (isNaN(d.getTime())) return null;
    return d.toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" });
  }

  // Xbox mağaza puanı (0-5) → yıldız doluluk yüzdesi.
  function xboxStars(rating) {
    const r = Number(rating);
    if (!isFinite(r) || r <= 0) return null;
    const value = Math.max(0, Math.min(5, r));
    return { value: Math.round(value * 10) / 10, pct: Math.round((value / 5) * 100) };
  }

  // --- Abonelik (Game Pass vb.) ---
  function gamePassLabels(p, passMap) {
    const ids = (p && p.gamePass) || [];
    return ids.map((id) => (passMap && passMap[id]) || "").filter(Boolean);
  }

  function gamePassShort(p, passMap) {
    const labels = gamePassLabels(p, passMap);
    if (!labels.length) return "";
    const low = labels.map((l) => l.toLowerCase());
    const has = (kw) => low.some((l) => l.includes(kw));
    if (has("ubisoft")) return "Ubisoft+";
    if (has("ea play")) return "EA Play";
    if (has("ultimate")) return "GP Ultimate";
    if (has("essential")) return "GP Essential";
    if (has("premium")) return "GP Premium";
    if (has("pc game pass")) return "PC GP";
    if (has("konsol")) return "Konsol GP";
    if (has("game pass")) return "GP";
    return labels[0];
  }

  function fieldValue(item, id) {
    const d = item.data || {};
    const c = item.card || {};
    switch (id) {
      case "discount": return d.discount != null ? d.discount : c.discount || 0;
      case "price": return d.listPrice != null ? d.listPrice : c.price != null ? c.price : null;
      case "rating": return d.rating != null ? d.rating : null;
      case "score": return reviewSortScore(item.scores || item.reviews || null);
      case "playtime": return playtimeSort(item.playtime || null);
      case "release": return d.releaseDate || "";
      case "title": return d.title || c.title || "";
      case "publisher": return d.publisher || "";
      case "mnk": return item.mnk ? 1 : 0;
      case "estimate": return item.estimate && item.estimate.date ? new Date(item.estimate.date).toISOString() : null;
      case "dealEnd": return d.dealEnd ? dealEndMs(d.dealEnd) : null;
      default: return null;
    }
  }

  function compareValues(a, b, kind) {
    if (kind === "bool") return (Number(a) || 0) - (Number(b) || 0);
    if (kind === "text") return String(a || "").localeCompare(String(b || ""), "tr");
    const an = a == null || a === "";
    const bn = b == null || b === "";
    if (an && bn) return 0;
    if (an) return 1;
    if (bn) return -1;
    if (kind === "date") return String(a).localeCompare(String(b));
    return Number(a) - Number(b);
  }

  function compareItems(a, b, keys) {
    const list = keys && keys.length ? keys : [{ id: "discount", dir: -1 }];
    for (const k of list) {
      const field = FIELDS.find((f) => f.id === k.id) || FIELDS[0];
      const c = compareValues(fieldValue(a, k.id), fieldValue(b, k.id), field.kind);
      if (c !== 0) return c * (k.dir || 1);
    }
    return 0;
  }

  // ---------------------------------------------------------------------------
  // Fiyat geçmişi özeti ve "en düşük fiyat" rozeti
  // ---------------------------------------------------------------------------
  // Yalnızca eklentinin kaydettiği dönem kapsanır (kayıt fiyat DEĞİŞTİĞİNDE tutulur, en fazla 40).
  // low: "rekor" = şimdiki indirim, önceki kayıtlı indirimlerin hepsinden ucuz;
  //      "esit"  = önceki kayıtlı en düşük fiyata eşit.
  // Önceki kayıtlı bir indirim yoksa rozet verilmez (ilk görülen her indirim "rekor" görünmesin).
  function priceStats(p, hist, now) {
    const t0 = typeof now === "number" ? now : Date.now();
    const pts = (hist || [])
      .filter((h) => h && h.t && typeof h.price === "number" && isFinite(h.price))
      .map((h) => ({ t: new Date(h.t).getTime(), price: h.price, discount: Number(h.discount) || 0 }))
      .filter((x) => !isNaN(x.t) && x.t <= t0)
      .sort((a, b) => a.t - b.t);
    const cur = p && typeof p.listPrice === "number" && isFinite(p.listPrice) ? p.listPrice : null;
    const curDisc = p ? Number(p.discount) || 0 : 0;
    if (cur != null) pts.push({ t: t0, price: cur, discount: curDisc, now: true });
    if (!pts.length) return null;
    let minPt = pts[0];
    for (const x of pts) if (x.price < minPt.price - 0.005) minPt = x;
    // şimdiki indirim döneminin başladığı kayıt (geriye doğru kesintisiz indirimli kayıtlar)
    let saleStartT = t0;
    if (curDisc > 0) {
      for (let i = pts.length - 2; i >= 0; i--) {
        if (pts[i].discount > 0) saleStartT = pts[i].t;
        else break;
      }
    }
    const prevSales = pts.filter((x) => !x.now && x.t < saleStartT && x.discount > 0);
    const prevMin = prevSales.length ? Math.min(...prevSales.map((x) => x.price)) : null;
    let prevMinT = null;
    if (prevMin != null) prevMinT = prevSales.find((x) => Math.abs(x.price - prevMin) < 0.005).t;
    let low = null;
    if (cur != null && curDisc > 0 && prevMin != null) {
      if (cur < prevMin - 0.01) low = "rekor";
      else if (cur <= prevMin + 0.01) low = "esit";
    }
    return {
      pts, cur, curDisc, low, prevMin, prevMinT,
      min: minPt.price, minT: minPt.t,
      since: pts[0].t,
      msrp: p && typeof p.msrp === "number" && isFinite(p.msrp) ? p.msrp : null,
      currency: (p && p.currency) || "TRY",
    };
  }

  const fmtMoney = (n, cur) =>
    n == null ? "-" : new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + (cur === "" ? "" : " " + (cur || "TRY"));
  const fmtDay = (t) => new Date(t).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" });

  // Rozet metni + açıklama (kartlar ve ürün kutusu için)
  function lowBadge(stats) {
    if (!stats || !stats.low) return null;
    const label = stats.low === "rekor" ? "📉 Rekor düşük" : "📉 En düşük";
    const title =
      (stats.low === "rekor" ? "Şimdiki fiyat, kayıtlı önceki indirimlerin hepsinden ucuz." : "Şimdiki fiyat, kayıtlı önceki en düşük fiyata eşit.") +
      " Önceki en düşük: " + fmtMoney(stats.prevMin, stats.currency) + " (" + fmtDay(stats.prevMinT) + ")." +
      " Kayıt başlangıcı: " + fmtDay(stats.since) + " — yalnızca eklentinin gördüğü dönem.";
    return { label, title, kind: stats.low };
  }

  // Basamaklı fiyat grafiği (SVG metni). Fiyat yalnızca değiştiğinde kaydedildiği için iki kayıt
  // arasında fiyat sabit kabul edilir. Kesik çizgi: normal (indirimsiz) fiyat.
  function priceChartSvg(stats) {
    if (!stats || stats.pts.length < 2) return "";
    const W = 600, H = 170, L = 64, R = 12, T = 12, B = 24;
    const pts = stats.pts;
    const t1 = pts[0].t, t2 = Math.max(pts[pts.length - 1].t, t1 + 86400000);
    const vals = pts.map((x) => x.price).concat(stats.msrp != null ? [stats.msrp] : []);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi - lo < 0.01) { hi += 1; lo = Math.max(0, lo - 1); }
    const pad = (hi - lo) * 0.1;
    lo = Math.max(0, lo - pad); hi += pad;
    const X = (t) => L + ((t - t1) / (t2 - t1)) * (W - L - R);
    const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    let d = "M" + X(pts[0].t).toFixed(1) + " " + Y(pts[0].price).toFixed(1);
    for (let i = 1; i < pts.length; i++) {
      d += " H" + X(pts[i].t).toFixed(1) + " V" + Y(pts[i].price).toFixed(1);
    }
    const area = d + " V" + (H - B) + " H" + X(pts[0].t).toFixed(1) + " Z";
    const dots = pts.map((x) => {
      const isMin = Math.abs(x.price - stats.min) < 0.005;
      const cls = x.now ? "pc-now" : isMin ? "pc-min" : "pc-dot";
      const tip = (x.now ? "Şimdi" : fmtDay(x.t)) + ": " + fmtMoney(x.price, stats.currency) + (x.discount > 0 ? " (-%" + Math.round(x.discount) + ")" : " (indirimsiz)");
      return `<circle class="${cls}" cx="${X(x.t).toFixed(1)}" cy="${Y(x.price).toFixed(1)}" r="${x.now ? 4.5 : 3.5}"><title>${esc(tip)}</title></circle>`;
    }).join("");
    const msrpLine = stats.msrp != null
      ? `<line class="pc-msrp" x1="${L}" x2="${W - R}" y1="${Y(stats.msrp).toFixed(1)}" y2="${Y(stats.msrp).toFixed(1)}"/><text class="pc-lbl" x="${W - R}" y="${(Y(stats.msrp) - 4).toFixed(1)}" text-anchor="end">normal ${esc(fmtMoney(stats.msrp, stats.currency))}</text>`
      : "";
    return `<svg class="pchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Fiyat geçmişi grafiği">
      <line class="pc-axis" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>
      <text class="pc-lbl" x="${L - 6}" y="${(Y(hi - pad) + 4).toFixed(1)}" text-anchor="end">${esc(fmtMoney(hi - pad, ""))}</text>
      <text class="pc-lbl" x="${L - 6}" y="${(Y(lo + pad) + 4).toFixed(1)}" text-anchor="end">${esc(fmtMoney(lo + pad, ""))}</text>
      <text class="pc-lbl" x="${L}" y="${H - 6}">${esc(fmtDay(t1))}</text>
      <text class="pc-lbl" x="${W - R}" y="${H - 6}" text-anchor="end">bugün</text>
      ${msrpLine}
      <path class="pc-area" d="${area}"/>
      <path class="pc-line" d="${d}"/>
      ${dots}
    </svg>`;
  }

  const root = typeof window !== "undefined" ? window : self;
  root.XS = {
    priceStats,
    lowBadge,
    priceChartSvg,
    fmtMoney,
    FIELDS,
    productIdFromHref,
    parseCardText,
    numFromTr,
    normalizeTitle,
    buildMnkIndex,
    hasMnk,
    steamKey,
    steamMatchKey,
    parseDay,
    nextSale,
    bigSaleWindow,
    median,
    saleStarts,
    salePeriodStats,
    estimateDiscount,
    fmtEstimate,
    reviewKey,
    REVIEW_SCHEMA,
    CRITIC_SOURCES,
    sourceEnabled,
    titleSim,
    outletScore,
    reviewSortScore,
    scoreBadges,
    fmtDuration,
    playtimeShort,
    playtimeBadge,
    playtimeSort,
    fmtReleaseDate,
    xboxStars,
    dealEndMs,
    parseDealEnd,
    fmtCountdown,
    dealEndInfo,
    gamePassLabels,
    gamePassShort,
    fieldValue,
    compareItems,
  };
})();
