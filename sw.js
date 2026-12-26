// Event Radar service worker: offline shell, fresh event data, push notifications.
const VERSION = "v17";
importScripts("reminders.js");
const SHELL = `radar-shell-${VERSION}`;
const DATA = "radar-data";
const SHELL_FILES = [
  "./",
  "index.html",
  "app.js",
  "reminders.js",
  "config.js",
  "styles.css",
  "manifest.webmanifest",
  "icons/icon-192-v2.png",
  "icons/icon-512-v2.png",
  "icons/badge-96.png",
  "icons/favicon-64-v2.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("radar-shell-") && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;

  // Event data: always try the network first so the list is fresh; fall back to the last copy offline.
  if (url.pathname.endsWith("/data/events.json")) {
    e.respondWith(
      fetch(e.request, { cache: "no-store" })
        .then((res) => {
          const copy = res.clone();
          caches.open(DATA).then((c) => c.put("data/events.json", copy));
          return res;
        })
        .catch(() => caches.open(DATA).then((c) => c.match("data/events.json")))
    );
    return;
  }

  // App shell: cache first, refresh in the background.
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      const net = fetch(e.request)
        .then((res) => {
          if (res.ok) caches.open(SHELL).then((c) => c.put(e.request, res.clone()));
          return res;
        })
        .catch(() => hit);
      return hit || net;
    })
  );
});

self.addEventListener("push", (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch (_) { data = { body: e.data ? e.data.text() : "" }; }
  const title = data.title || "Event Radar";
  // A good-fit new event gets Register / Skip buttons. Register only opens the app to ask first.
  const reg = data.register && data.register.id ? data.register : null;
  e.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "Your events were updated.",
      icon: "icons/icon-192-v2.png",
      badge: "icons/badge-96.png",
      tag: data.tag || "radar-update",
      renotify: true,
      actions: reg ? [{ action: "register", title: "Register…" }, { action: "skip", title: "Skip" }] : [],
      data: { url: data.url || "./", registerId: reg ? reg.id : null }
    })
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const d = e.notification.data || {};
  let url = d.url || "./";
  if (d.registerId && (e.action === "register" || e.action === "skip")) url = `./#${e.action === "register" ? "ask" : "skip"}-${encodeURIComponent(d.registerId)}`;
  const target = new URL(url, self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && "focus" in c) { c.navigate(target); return c.focus(); }
      }
      return self.clients.openWindow(target);
    })
  );
});

// Background reminders for events you marked (Chrome on Android, installed app, roughly once a day).
async function remind() {
  const R = self.RadarReminders;
  const statuses = (await R.idbGet("statuses").catch(() => null)) || {};
  if (!Object.keys(statuses).length) return;
  const today = R.iso(new Date());
  if ((await R.idbGet("remindedOn").catch(() => null)) === today) return;
  let data = null;
  try { data = await (await fetch("data/events.json?t=" + Date.now(), { cache: "no-store" })).json(); }
  catch (_) { const hit = await caches.open(DATA).then((c) => c.match("data/events.json")); if (hit) data = await hit.json().catch(() => null); }
  if (!data || !Array.isArray(data.events)) return;
  const note = R.notification(R.compute(data.events, statuses, new Date()));
  if (!note) return;
  await self.registration.showNotification(note.title, { body: note.body, icon: "icons/icon-192-v2.png", badge: "icons/badge-96.png", tag: "radar-reminder", data: { url: "./#coming" } });
  await R.idbSet("remindedOn", today);
}
self.addEventListener("periodicsync", (e) => { if (e.tag === "radar-reminders") e.waitUntil(remind()); });
