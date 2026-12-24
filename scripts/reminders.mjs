// Daily personal reminders for signed-in people: events they marked Registered that start today or tomorrow,
// and Interested events whose registration closes today or tomorrow. Uses the same rules as the app (reminders.js).
import fs from "node:fs";
import vm from "node:vm";
import { setupPush, cloudOn, supa, send, retireCloud, APP_URL } from "./push-lib.mjs";

if (!cloudOn()) {
  console.log("SUPABASE_URL / SUPABASE_SECRET_KEY aren't set, so there's nobody to remind. Nothing to do.");
  process.exit(0);
}

// Load the shared rules from reminders.js (written for the browser).
const sandbox = {};
vm.runInNewContext(fs.readFileSync(new URL("../reminders.js", import.meta.url), "utf8"), { self: sandbox });
const R = sandbox.RadarReminders;

// "Today" in India, as a local-midnight date (reminders.js counts days with local dates).
const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()).split("-").map(Number);
const todayIST = new Date(y, m - 1, d);

const events = (JSON.parse(fs.readFileSync("data/events.json", "utf8")).events) || [];
const states = await supa("user_state?select=user_id,statuses");
const devices = await supa("push_subscriptions?select=id,user_id,endpoint,subscription");
const byUser = new Map();
for (const row of devices) { if (!byUser.has(row.user_id)) byUser.set(row.user_id, []); byUser.get(row.user_id).push(row); }
console.log(`${states.length} account(s), ${devices.length} device(s), today ${R.iso(todayIST)} in India.`);

if (!process.env.DRY_RUN) setupPush();
let sent = 0;
for (const st of states) {
  const list = R.compute(events, st.statuses || {}, todayIST);
  const note = R.notification(list);
  const subs = byUser.get(st.user_id) || [];
  // Log counts only: no names, emails or event lists from people's accounts.
  console.log(`account …${String(st.user_id).slice(-4)}: ${list.length} upcoming, ${note ? "reminder due" : "nothing due today"}, ${subs.length} device(s)`);
  if (!note || !subs.length) continue;
  const payload = { title: note.title, body: note.body, url: `${APP_URL}#coming`, tag: "radar-reminder" };
  if (process.env.DRY_RUN) { console.log(JSON.stringify(payload)); continue; }
  for (const row of subs) {
    const r = await send(row.subscription, payload);
    if (r === "ok") sent++;
    if (r === "gone") await retireCloud(row);
  }
}
console.log(`Sent ${sent} reminder(s).`);
