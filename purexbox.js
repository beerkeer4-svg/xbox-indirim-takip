// purexbox.js - PureXbox klavye/fare listesi sayfasından oyunları çıkarır
// ve arka plana gönderir. Cloudflare kontrolünü gerçek tarayıcı geçtiği için
// bu betik yalnızca sayfa tamamen açıldığında çalışır.

(function () {
  const MIN_ITEMS = 50;
  let sent = false;

  function extract() {
    const uls = [...document.querySelectorAll("ul")];
    let best = null;
    let bestN = 0;
    for (const u of uls) {
      const n = u.querySelectorAll(":scope > li").length;
      if (n > bestN) {
        bestN = n;
        best = u;
      }
    }
    if (!best || bestN < MIN_ITEMS) return null;

    const ids = {};
    const titles = [];
    best.querySelectorAll(":scope > li").forEach((li) => {
      let title = String(li.innerText || "")
        .replace(/\s+/g, " ")
        .replace(/\((?:Limited|Windows|PC)\)/gi, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!title) return;
      let pid = null;
      for (const a of li.querySelectorAll("a")) {
        let url = a.getAttribute("href") || "";
        const um = url.match(/[?&]u=([^&]+)/);
        if (um) {
          try {
            url = decodeURIComponent(um[1]);
          } catch (e) {}
        }
        if (!/xbox\.com|microsoft\.com/i.test(url)) continue;
        const segs = url.split(/[\/?#]/).filter(Boolean);
        for (const s of segs) {
          if (/^[a-z0-9]{12}$/i.test(s) && /\d/.test(s)) {
            pid = s.toUpperCase();
            break;
          }
        }
        if (pid) break;
      }
      if (pid) ids[pid] = title;
      else titles.push(title);
    });

    return {
      updated: new Date().toISOString().slice(0, 10),
      source: location.href.split("?")[0],
      ids,
      titles,
    };
  }

  function toast(msg) {
    const el = document.createElement("div");
    el.textContent = msg;
    el.style.cssText =
      "position:fixed;right:18px;bottom:18px;z-index:2147483000;background:#0d140e;color:#c8ff7a;" +
      "border:1px solid #2a5a12;border-radius:10px;padding:10px 14px;font:13px Segoe UI,system-ui,sans-serif;" +
      "box-shadow:0 10px 40px #000b;";
    document.documentElement.appendChild(el);
    setTimeout(() => el.remove(), 6000);
  }

  async function trySend() {
    if (sent) return;
    const data = extract();
    if (!data) return;
    sent = true;
    const count = Object.keys(data.ids).length + data.titles.length;
    try {
      const res = await chrome.runtime.sendMessage({ type: "mnk", data });
      if (res && res.ok) toast(`Klavye/fare listesi güncellendi: ${count} oyun`);
    } catch (e) {
      sent = false;
    }
  }

  // Cloudflare ve geç yüklenen liste için birkaç kez dene.
  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    trySend();
    if (sent || tries > 30) clearInterval(timer);
  }, 2000);

  if (document.readyState === "complete") trySend();
})();
