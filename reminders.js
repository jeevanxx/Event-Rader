// Shared by the app (app.js) and the service worker (sw.js): works out reminders for the events
// you marked, and keeps a copy of your marks in IndexedDB so the service worker can read them.
(function (root) {
  "use strict";
  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const parse = (s) => { if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null; const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const fmt = (s) => { const d = parse(s); return d ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : s; };
  const inDays = (n, what) => n === 0 ? `${what} today` : n === 1 ? `${what} tomorrow` : `${what} in ${n} days`;

  // Registered: starts within a week, or is on right now. Interested: registration closes within 3 days.
  function compute(events, statuses, now) {
    const t = startOfDay(now || new Date());
    const diff = (s) => { const d = parse(s); return d ? Math.round((d - t) / 86400000) : null; };
    const out = [];
    for (const e of events || []) {
      const st = statuses && statuses[e.id];
      if (st === "registered") {
        const s = diff(e.start), en = diff(e.end || e.start);
        if (s !== null && s >= 0 && s <= 7) out.push({ e, type: "start", n: s, text: inDays(s, "Starts") });
        else if (s !== null && s < 0 && en !== null && en >= 0) out.push({ e, type: "on", n: 0, text: `On now, until ${fmt(e.end)}` });
      } else if (st === "interested") {
        const dl = diff(e.deadline);
        if (dl !== null && dl >= 0 && dl <= 3) out.push({ e, type: "deadline", n: dl, text: inDays(dl, "Registration closes") });
      }
    }
    return out.sort((a, b) => a.n - b.n || String(a.e.title).localeCompare(String(b.e.title)));
  }

  // Short text for one notification; only things due today or tomorrow.
  function notification(list) {
    const urgent = list.filter((r) => r.n <= 1);
    if (!urgent.length) return null;
    const lines = urgent.slice(0, 4).map((r) => `${r.e.title}: ${r.text.toLowerCase()}`);
    if (urgent.length > 4) lines.push(`+${urgent.length - 4} more`);
    return { title: urgent.length === 1 ? "Event Radar reminder" : `Event Radar: ${urgent.length} reminders`, body: lines.join("\n") };
  }

  // Tiny IndexedDB key/value store.
  function db() {
    return new Promise((res, rej) => {
      const r = indexedDB.open("radar", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function idbGet(key) {
    const d = await db();
    return new Promise((res, rej) => { const q = d.transaction("kv").objectStore("kv").get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  }
  async function idbSet(key, val) {
    const d = await db();
    return new Promise((res, rej) => { const tx = d.transaction("kv", "readwrite"); tx.objectStore("kv").put(val, key); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  }

  root.RadarReminders = { compute, notification, idbGet, idbSet, iso };
})(typeof self !== "undefined" ? self : this);
