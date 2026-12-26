(() => {
  "use strict";

  // ---- Config -------------------------------------------------------------
  const REPO = "jeevanxx/Event-Rader";
  const VAPID_PUBLIC_KEY = "BOVqmwOmYWGHcrA42Y3-Bww5A1QiQzLji_gXJ3dIgZK-2iBRCxJU9eoHb200QO-QDHo5E_KMsv-SnqxqKaP9-yc";
  // Public half of the key that encrypts this device's push address before it goes into a GitHub issue.
  const SUB_PUBLIC_SPKI = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAlov9fRBCD2BZVZxHcxoumwia0ubxjAk0hg3m/ovIZ/A7ZnrhrCmVQgZHNr5cMoEIaaNcg9HFD58LedfArRP8ce5/7t2z0lAOt8QydgRC6azfcphy2HnBXvf5R6tRPaUZjLYs/9gkm/P6uBLu7IEdE4POSwNTCCKCG9p2co9Kud9F81OxVzJ3v9vbAnScULVZl5Jz4r1MeTCjr0teAQ9AC3ZHMmjaT+i8qAkATi4MzJRmqWj4UNsNP/EdoN4C4XhlVDwTmjYK6sbL5xKfNWdgzk1jkEUs+luqsvTLSQEaAWaxWQPT9lie2ivYK6pEfR0TLFSwe+CMu/mImYQISKs/YwIDAQAB";

  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const KIND = { hackathon:"Hackathon", workshop:"Workshop", conference:"Conference", meetup:"Meetup", competition:"Challenge", challenge:"Challenge", program:"Programme", fest:"Tech fest" };
  const KIND_GROUP = { hackathon: ["hackathon"], workshop: ["workshop"], meetup: ["meetup", "conference", "fest"], challenge: ["competition", "challenge", "program"] };
  const REGION = { kanyakumari:"Kanyakumari", tamilnadu:"Tamil Nadu", kerala:"Kerala", bangalore:"Bengaluru", india:"Rest of India", online:"Online" };
  const WEEKDAYS = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
  const MONTHS_LONG = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const $ = (id) => document.getElementById(id);

  // ---- Local state (per device) ------------------------------------------
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} if (SYNCED.has(k) && store.onChange) store.onChange(k); }
  };
  const SYNCED = new Set(["radar-status", "radar-notes", "radar-profile", "radar-ask-cfg", "radar-asked"]); // these follow your account
  let statuses = store.get("radar-status", {});
  let { view = "upcoming", region = "all", layout = "list", kind = "all", openOnly = false, freeOnly = false, bigOnly = false, sort = "date" } = store.get("radar-filters", {});
  if (!KIND_GROUP[kind]) kind = "all";
  if (!["date", "deadline", "fit"].includes(sort)) sort = "date";
  const saveFilters = () => store.set("radar-filters", { view, region, layout, kind, openOnly, freeOnly, bigOnly, sort });
  let filterOpen = store.get("radar-fpanel", false);
  let notes = store.get("radar-notes", {}); // id -> your own note
  // Keep a copy of the marks where the service worker can read them for background reminders.
  const syncMarks = () => { try { if (self.RadarReminders && "indexedDB" in self) RadarReminders.idbSet("statuses", statuses).catch(() => {}); } catch (_) {} };
  const saveStatuses = () => { store.set("radar-status", statuses); syncMarks(); };
  // Registration helper: details to paste into forms, and which good-fit events to ask about.
  let profile = store.get("radar-profile", {});
  let askCfg = { minFit: 60, askOn: true, ...store.get("radar-ask-cfg", {}) };
  let asked = store.get("radar-asked", {}); // id -> date the user said "Not now"
  let pendingRegister = null; // event waiting for details to be filled in first
  let calMonth = null; // Date for the 1st of the shown month
  let calDay = null;   // "YYYY-MM-DD" selected in the calendar
  let events = [];

  // ---- Helpers -------------------------------------------------------------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  const safeUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch (_) { return ""; } };
  const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const parse = (s) => { if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null; const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const days = (s) => { const d = parse(s); return d ? Math.round((d - today()) / 86400000) : null; };
  const fmt = (s) => { const d = parse(s); return d ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : s; };
  const isPast = (e) => { const end = parse(e.end) || parse(e.start); return end ? end < today() : false; };
  const statusOf = (e) => statuses[e.id] || "new";

  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3200);
  }

  // ---- Rendering ----------------------------------------------------------
  function bucket(e) {
    if (isPast(e)) return "past";
    const st = statusOf(e);
    return st === "new" ? "upcoming" : st;
  }
  function inView(e) {
    const b = bucket(e);
    if (view === "upcoming") return b !== "past" && b !== "skipped";
    return b === view;
  }
  function deadlineChip(e) {
    if (!e.deadline) return "";
    const n = days(e.deadline);
    if (n === null) return `<span class="dl calm">Closes ${esc(e.deadline)}</span>`;
    if (n < 0) return `<span class="dl closed">Registration closed</span>`;
    const cls = n <= 3 ? "hot" : n <= 10 ? "warn" : "calm";
    const when = n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`;
    return `<span class="dl ${cls}">Closes ${fmt(e.deadline)} (${when})</span>`;
  }
  function stub(e) {
    const s = parse(e.start);
    if (!s) {
      const en0 = parse(e.end);
      if (en0) return `<div class="stub"><span class="mo">Ends ${MONTHS[en0.getMonth()]}</span><span class="d">${en0.getDate()}</span></div>`;
      return `<div class="stub tba"><span class="mo">Date</span><span class="d">TBA</span></div>`;
    }
    const en = parse(e.end);
    const range = en && en - s > 0 ? `<span class="to">to ${en.getDate()} ${MONTHS[en.getMonth()]}</span>` : "";
    return `<div class="stub"><span class="mo">${MONTHS[s.getMonth()]} ${s.getFullYear()}</span><span class="d">${s.getDate()}</span>${range}</div>`;
  }
  function facts(e) {
    const rows = [["Cost", e.cost], ["Team size", e.team], ["Who can join", e.eligibility], ["Prizes", e.prizes], ["Topic", e.theme], ["Perks", e.perks], ["Bring", e.bring]].filter((r) => r[1]);
    if (!rows.length) return "";
    return `<dl class="facts">${rows.map((r) => `<div><dt>${r[0]}</dt><dd>${esc(r[1])}</dd></div>`).join("")}</dl>`;
  }
  function sources(e) {
    const list = Array.isArray(e.sources) ? e.sources.map((s) => ({ u: safeUrl(s.url), t: s.title || "source" })).filter((s) => s.u) : [];
    if (!list.length && !e.verifiedAt) return "";
    return `<p class="src">${e.verifiedAt ? `Checked ${esc(e.verifiedAt)}` : ""}${list.length ? `, Sources: ${list.map((s) => `<a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a>`).join(", ")}` : ""}</p>`;
  }
  // Short card; everything else sits under "More details" (open state survives re-renders).
  const openMore = new Set();
  // Listing sites shout ("5 DAYS CUBESAT WORKSHOP") and decorate with emoji; show them calmly.
  const KEEP = new Set("AI ML IOT IIT NIT IIIT IEEE ACM GDG GDSC AWS GCP API UI UX AR VR XR NFT SIH TN KTU VIT SRM PSG KPR MIT IISC ISRO NASA DRDO CSE ECE EEE IT MBA BTECH CAD CTF DSA SQL LLM GENAI NLP CV 2D 3D PPT HR B2B SAAS".split(" "));
  const SMALL = new Set("a an and at by for in of on or the to with vs".split(" "));
  const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;
  function calmCase(t) {
    const letters = t.replace(/[^A-Za-z]/g, "");
    if (letters.length < 6 || (letters.replace(/[^A-Z]/g, "").length / letters.length) < 0.7)
      return t.replace(/\b[A-Z]{5,}\b/g, (w) => KEEP.has(w) ? w : w.charAt(0) + w.slice(1).toLowerCase());
    return t.toLowerCase().split(/(\s+|[-/(])/).map((w, i) => {
      const bare = w.replace(/[^a-z0-9]/g, "").toUpperCase();
      if (KEEP.has(bare) || /\d/.test(w) && /^[a-z]*\d+[a-z]*$/i.test(w) && w.length <= 4) return w.toUpperCase();
      if (i > 0 && SMALL.has(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join("");
  }
  function tidy(e) {
    const clean = (v) => typeof v === "string" ? v.replace(EMOJI, "").replace(/\s{2,}/g, " ").replace(/^[\s\-–—:|•·*]+/, "").trim() : v;
    let title = clean(e.title); const summary = clean(e.summary);
    if (title && title.includes(" | ")) {
      const segs = title.split(/\s+\|\s+/), keep = segs.filter((x, i) => i === 0 || !/₹|\$|prize|lakh|win\b|stipend|register|free|hurry|limited|seats/i.test(x));
      title = keep.join(": ");
    }
    return { ...e, title: title ? calmCase(title) : e.title, summary: summary ? summary.charAt(0).toUpperCase() + summary.slice(1) : summary };
  }
  let freshStamp = null; // the pass whose stamp should land with a thump on next render
  // Coming back from an event page: ask whether you registered, so the app stays in step with Unstop and the rest.
  function askIfRegistered() {
    const p = store.get("radar-pending", null);
    if (!p || document.visibilityState !== "visible") return;
    const age = Date.now() - p.t;
    if (age < 15000) return;
    store.set("radar-pending", null);
    const e = events.find((x) => x.id === p.id);
    if (!e || age > 6 * 3600e3 || statuses[e.id] === "registered" || statuses[e.id] === "skipped") return;
    $("backText").innerHTML = `You opened the page for <b>${esc(e.title)}</b>. If you signed up, mark it here so it shows in Registered and you get its reminders.`;
    const dlg = $("backDlg");
    dlg.onclose = () => { if (dlg.returnValue === "yes") { statuses[e.id] = "registered"; freshStamp = e.id; saveStatuses(); render(); toast("Marked Registered"); } };
    if (!dlg.open) dlg.showModal();
  }
  document.addEventListener("visibilitychange", () => { if (events.length) askIfRegistered(); });
  const MARK = { interested: "Interested", registered: "Registered", skipped: "Skipped" };

// Big names: events whose certificate or result carries weight on a CV.
  // Institutions and companies are matched on the organizer (so "listed under IIT Bombay" by someone else doesn't count);
  // national programmes and the big institute fests are matched on the title too.
  const BIG_PROGRAMMES = [
    [/smart india hackathon|\bsih ?20\d\d/i, "Smart India Hackathon"], [/summer of code|\bgsoc\b/i, "Google Summer of Code"],
    [/imagine cup/i, "Microsoft Imagine Cup"], [/solution challenge/i, "Google Solution Challenge"], [/codevita/i, "TCS CodeVita"],
    [/flipkart grid/i, "Flipkart GRiD"], [/space apps/i, "NASA Space Apps"], [/major league hacking|\bmlh\b/i, "Major League Hacking"],
    [/ethindia/i, "ETHIndia"], [/amazon ml (summer )?school/i, "Amazon ML School"], [/google cloud arcade|gen ?ai study jams?|cloud study jams?/i, "a Google programme"],
    [/\bshaastra\b/i, "IIT Madras's Shaastra"], [/\btechfest\b.*(iit|bombay)|(iit|bombay).*\btechfest\b/i, "IIT Bombay's Techfest"], [/\bkshitij\b/i, "IIT Kharagpur's Kshitij"],
    [/\btechkriti\b/i, "IIT Kanpur's Techkriti"], [/\bpragyan\b/i, "NIT Trichy's Pragyan"], [/\btathva\b/i, "NIT Calicut's Tathva"], [/\bcognizance\b/i, "IIT Roorkee's Cognizance"], [/\bapogee\b/i, "BITS Pilani's APOGEE"]
  ];
  const BIG_ORGS = [
    [/\biit\b|indian institute of technology/i, "an IIT"], [/\bnit\b|national institute of technology/i, "an NIT"], [/\biiit\b|indian institute of information technology/i, "an IIIT"],
    [/\biisc\b|indian institute of science/i, "IISc"], [/\bbits\b.*(pilani|goa|hyderabad)/i, "BITS"], [/\biim\b|indian institute of management/i, "an IIM"],
    [/\b(google|microsoft|amazon|aws|meta|nvidia|intel|ibm|qualcomm|samsung|adobe|flipkart|infosys|tcs|tata consultancy|wipro|zoho|github|openai)\b/i, "a big tech company"],
    [/\b(isro|drdo|meity|aicte|niti aayog|c-?dac|startup ?india|startup ?tn|kerala startup mission|ksum|ministry of|government of|govt\.? of|district administration|district collector|police)\b/i, "a government body"]
  ];
  function bigOf(e) {
    const t = `${e.title || ""} ${e.theme || ""}`;
    for (const [re, label] of BIG_PROGRAMMES) if (re.test(t) || re.test(e.organizer || "")) return label;
    if (/developer groups?|\bgdg\b|user group|listed (on|under)|sponsor|innovation council|\biic\b|communit|club\b|alumni/i.test(e.organizer || "")) return null; // a group linked to a big name, not the big name itself
    for (const [re, label] of BIG_ORGS) if (re.test(e.organizer || "")) return label;
    return null;
  }
  const isBig = (e) => e.big || bigOf(e);
  // Checked cards get a small lift for big names; automatic scores already include one.
  const bigLift = (e) => (!e.auto && isBig(e) ? 5 : 0);

  // Fit shown as a plain label; tap it to see what pushed it up and what pulled it down.
  const band = (n) => n >= 70 ? { k: "great", label: "Great fit" } : n >= 60 ? { k: "good", label: "Good fit" } : n >= 45 ? { k: "maybe", label: "Maybe" } : { k: "low", label: "Probably skip" };
  const DOWNWORDS = /needs|long trip|paid|fee|talk|webinar|closes|limited|another branch|tokens|quiz|course|travel|far|but|however|only|small|modest|isn't|not |no cash|unclear|selective/i;
  function whyParts(e) {
    const r = (e.fitReason || "").trim();
    let up = [], down = [], m;
    if ((m = r.match(/^Auto-scored\.\s*(?:Good: (.*?)\.)?\s*(?:Against: (.*?)\.)?\s*Details/))) {
      up = (m[1] || "").split(/,\s*/).filter(Boolean); down = (m[2] || "").split(/,\s*/).filter(Boolean);
    } else if ((m = r.match(/^Auto-scored:\s*(.*?)\.\s*Details/))) {
      for (const x of m[1].split(/,\s*/).filter(Boolean)) (DOWNWORDS.test(x) ? down : up).push(x);
    } else if (r) {
      // Hand-written reasons: sort each sentence into for or against.
      const AGAINST = /^(but|however|though|downside|still)\b|isn't|aren't|wasn't|not |no cash|no prize|\bneeds?\b|\bonly\b|small|modest|far|long trip|hours away|km away|selective|check |closed|paid|\bfee\b|unclear|unknown|tba|risk|lead-in|course|webinar|talk|quiz/i;
      for (const x of r.split(/(?<=[.!?])\s+/).map((t) => t.trim()).filter(Boolean)) {
        const t = x.replace(/^(But|However|Though|Still),?\s+/i, "");
        (AGAINST.test(x) && !/^(free|online|solo)|only (a |one |takes|need)|you only need|no (fee|travel|coding)/i.test(x) ? down : up).push(t.charAt(0).toUpperCase() + t.slice(1));
      }
    }
    const y = forYou(e);
    return { up, down, y };
  }
  function whyBox(e) {
    const { up, down, y } = whyParts(e);
    const li = (a) => a.map((x) => `<li>${esc(x.charAt(0).toUpperCase() + x.slice(1))}</li>`).join("");
    return `<div class="whybox" id="why-${esc(e.id)}" hidden>
      ${up.length ? `<p class="wh">For it</p><ul class="up">${li(up)}</ul>` : ""}
      ${down.length ? `<p class="wh">Against it</p><ul class="down">${li(down)}</ul>` : ""}
      ${y.adj ? `<p class="you">${y.adj > 0 ? "Moved up" : "Moved down"} ${Math.abs(y.adj)} for you: ${esc(y.why.join("; "))}.</p>` : ""}
      ${isBig(e) ? `<p class="big">Big name: ${esc(isBig(e))}. A result or certificate from it counts on your CV${bigLift(e) ? ", so it's moved up 5" : ""}.</p>` : ""}
      <p class="sc">Score ${pfit(e)} out of 100${e.auto ? ", worked out automatically from the listing, so treat it as a rough guess" : ", from checking the event page"}.</p>
    </div>`;
  }

  function card(e) {
    const st = statusOf(e);
    const url = safeUrl(e.url);
    const note = notes[e.id] || "";
    const cost = e.cost && e.cost.length <= 24 ? e.cost : (/^\s*free/i.test(String(e.cost || "")) ? "Free" : "");
    return `<article class="pass k-${kindClass(e)}" id="ev-${esc(e.id)}">${st === "registered" ? `<span class="stamp${freshStamp === e.id ? " fresh" : ""}">Registered</span>` : ""}
      ${stub(e)}
      <div class="body">
        <div class="top">
          <h2 class="title">${esc(e.title)}</h2>
          <span class="tag">${esc(KIND[e.kind] || e.kind || "Event")}</span>
          ${e.isNew && st === "new" ? '<span class="tag new">New</span>' : ""}
          ${e.joy ? '<span class="tag joy">Joy University</span>' : ""}
          ${isBig(e) ? `<span class="tag big" title="${esc(isBig(e))}: worth having on your CV">Big name</span>` : ""}
          ${e.auto ? '<span class="tag auto" title="Found automatically from a listing site; not reviewed by a person">Auto-found</span>' : '<span class="tag checked" title="Checked against the official page">Checked</span>'}
          ${e.warning ? '<span class="tag warn" title="Something on the listing needs checking: see More details">Check details</span>' : ""}
        </div>
        <div class="place"><span class="v">${esc(e.city || e.venue || REGION[e.region] || "Venue not announced")}${e.mode && e.mode !== e.city ? `, ${esc(e.mode)}` : ""}</span></div>
        <div class="chips">
          ${deadlineChip(e)}
          ${typeof e.fit === "number" && !(e.deadline && days(e.deadline) < 0) && !isPast(e) ? `<button class="pill fitpill b-${band(pfit(e)).k}" data-why="${esc(e.id)}" aria-expanded="false" aria-controls="why-${esc(e.id)}">${band(pfit(e)).label}</button>` : ""}
          ${cost ? `<span class="pill">${esc(cost)}</span>` : ""}
        </div>
        ${typeof e.fit === "number" ? whyBox(e) : ""}
        ${e.summary ? `<p class="summary clamp">${esc(e.summary)}</p>` : ""}
        ${note ? `<p class="notepv"><b>My note:</b> ${esc(note)}</p>` : ""}
        <div class="actions">
          <details class="markmenu">
            <summary class="act${MARK[st] ? " on" : ""}">${MARK[st] || "Mark as…"}</summary>
            <div class="menu" role="menu">
              ${["interested", "registered", "skipped"].map((v) => `<button role="menuitemcheckbox" aria-checked="${st === v}" data-id="${esc(e.id)}" data-set="${v}">${MARK[v]}</button>`).join("")}
            </div>
          </details>
          ${url ? `<a class="link" href="${esc(url)}" target="_blank" rel="noopener">Event page</a>` : ""}
        </div>
        <details class="cardmore" data-more="${esc(e.id)}"${openMore.has(e.id) ? " open" : ""}>
          <summary>More details</summary>
          <div class="moreb">
            ${e.warning ? `<p class="warnbox">${esc(e.warning)}</p>` : ""}
            ${e.venue || e.address || e.organizer ? `<div class="place">
              ${e.venue && e.venue !== e.city ? `<span class="v">${esc(e.venue)}</span>` : ""}
              ${e.address ? `<span class="o">${esc(e.address)}</span>` : ""}
              ${e.organizer ? `<span class="o">Run by ${esc(e.organizer)}</span>` : ""}
            </div>` : ""}
            ${facts(e)}
            ${typeof e.fit === "number" && e.fitReason ? (() => { const y = forYou(e); return `<div class="fit"><span class="score">${e.fit + y.adj}<small>/100</small></span><span>${esc(e.fitReason)}${y.adj ? `<br><b>${y.adj > 0 ? "+" : ""}${y.adj} for you</b>: ${esc(y.why.join("; "))}.` : ""}</span></div>`; })() : ""}
            ${sources(e)}
            <div class="actions">
              ${gcalUrl(e) ? `<a class="act" href="${esc(gcalUrl(e))}" target="_blank" rel="noopener">Add to calendar</a>` : ""}
              ${gcalDeadlineUrl(e) ? `<a class="act" href="${esc(gcalDeadlineUrl(e))}" target="_blank" rel="noopener">Add deadline</a>` : ""}
              <button class="act" data-share="${esc(e.id)}">Share</button>
            </div>
            <label class="note">My note
              <textarea data-note="${esc(e.id)}" rows="2" maxlength="2000" placeholder="Team, payment, idea, login used…">${esc(note)}</textarea>
            </label>
          </div>
        </details>
      </div>
    </article>`;
  }

  // ---- Calendar -------------------------------------------------------------
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const ymd = (s) => s.replace(/-/g, "");
  function gcalUrl(e) {
    const s = parse(e.start) || parse(e.end); if (!s) return "";
    const en = parse(e.end) && parse(e.end) >= s ? parse(e.end) : s;
    const after = new Date(en.getFullYear(), en.getMonth(), en.getDate() + 1); // all-day end is exclusive
    const details = [e.summary, e.deadline ? `Register by ${fmt(e.deadline)}` : "", safeUrl(e.url)].filter(Boolean).join("\n\n");
    const where = [e.venue, e.address || e.city].filter(Boolean).join(", ") || e.mode || "";
    return "https://calendar.google.com/calendar/render?action=TEMPLATE" +
      `&text=${encodeURIComponent(e.title)}&dates=${ymd(iso(s))}/${ymd(iso(after))}` +
      `&details=${encodeURIComponent(details)}&location=${encodeURIComponent(where)}`;
  }
  // A separate all-day reminder on the registration deadline (only while it's still open).
  function gcalDeadlineUrl(e) {
    const d = parse(e.deadline); if (!d || days(e.deadline) < 0) return "";
    const after = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    const details = [`Last day to register for ${e.title}.`, e.cost ? `Cost: ${e.cost}` : "", safeUrl(e.url)].filter(Boolean).join("\n\n");
    return "https://calendar.google.com/calendar/render?action=TEMPLATE" +
      `&text=${encodeURIComponent("Register: " + e.title)}&dates=${ymd(iso(d))}/${ymd(iso(after))}` +
      `&details=${encodeURIComponent(details)}`;
  }
  async function shareEvent(e) {
    const when = e.start ? (e.end && e.end !== e.start ? `${fmt(e.start)} – ${fmt(e.end)}` : fmt(e.start)) : e.end ? `ends ${fmt(e.end)}` : "date TBA";
    const where = e.city || REGION[e.region] || e.mode || "";
    const text = [`${e.title} (${KIND[e.kind] || "Event"})`, `${when}${where ? `, ${where}` : ""}${e.cost ? `, ${e.cost}` : ""}`, e.deadline && days(e.deadline) >= 0 ? `Register by ${fmt(e.deadline)}` : ""].filter(Boolean).join("\n");
    const url = safeUrl(e.url) || `${location.origin}${location.pathname}#ev-${e.id}`;
    if (navigator.share) {
      try { await navigator.share({ title: e.title, text, url }); } catch (err) { if (err && err.name !== "AbortError") toast("Couldn't open sharing."); }
      return;
    }
    try { await navigator.clipboard.writeText(`${text}\n${url}`); toast("Event details copied. Paste them into WhatsApp or anywhere."); }
    catch (_) { toast("Couldn't copy the details."); }
  }
  const kindClass = (e) => e.kind === "hackathon" ? "hackathon" : e.kind === "workshop" ? "workshop" : "other";
  // Days an event occupies: start..end (capped at 21 days so long online windows don't flood the month), or just its end date.
  function eventDays(e) {
    const s = parse(e.start), en = parse(e.end);
    const first = s || en; if (!first) return [];
    let last = en && en >= first ? en : first;
    const span = Math.round((last - first) / 86400000);
    if (span > 4) return [iso(first), iso(last)]; // long windows (month-long online events) would fill every day
    const out = []; for (let d = new Date(first); d <= last; d.setDate(d.getDate() + 1)) out.push(iso(d));
    return out;
  }
  function calEvents(scope) { return scope.filter((e) => statusOf(e) !== "skipped"); }
  function indexByDay(list) {
    const map = {};
    const add = (k, e, type) => { (map[k] = map[k] || []).push({ e, type }); };
    list.forEach((e) => {
      eventDays(e).forEach((k) => { if (k !== e.deadline) add(k, e, "on"); }); // on its deadline day, show it once, as the deadline
      if (e.deadline && parse(e.deadline)) add(e.deadline, e, "deadline");
    });
    return map;
  }
  function renderCal(scope) {
    const t = today();
    if (!calMonth) calMonth = new Date(t.getFullYear(), t.getMonth(), 1);
    if (!calDay) calDay = iso(t);
    const map = indexByDay(calEvents(scope));
    $("calTitle").textContent = `${MONTHS_LONG[calMonth.getMonth()]} ${calMonth.getFullYear()}`;
    const lead = (calMonth.getDay() + 6) % 7; // Monday first
    const start = new Date(calMonth.getFullYear(), calMonth.getMonth(), 1 - lead);
    let html = WEEKDAYS.map((w) => `<div class="wd" role="columnheader">${w}</div>`).join("");
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      if (i >= 35 && i % 7 === 0 && d.getMonth() !== calMonth.getMonth()) break; // only drop a whole empty last week
      const k = iso(d), items = map[k] || [];
      const on = items.filter((x) => x.type === "on").sort((p, q) => (q.e.fit || 0) - (p.e.fit || 0)), dl = items.filter((x) => x.type === "deadline");
      const dots = on.slice(0, 4).map((x) => `<i class="dot ${kindClass(x.e)}"></i>`).join("") + (on.length > 4 ? `<b class="more">+${on.length - 4}</b>` : "");
      const labels = on.slice(0, 2).map((x) => `<span class="lab ${kindClass(x.e)}">${esc(x.e.title)}</span>`).join("");
      const cls = ["day", d.getMonth() !== calMonth.getMonth() ? "out" : "", k === iso(t) ? "today" : "", k === calDay ? "sel" : "", items.length ? "has" : ""].filter(Boolean).join(" ");
      const label = `${d.getDate()} ${MONTHS_LONG[d.getMonth()]}: ${on.length} event${on.length === 1 ? "" : "s"}${dl.length ? `, ${dl.length} registration deadline${dl.length === 1 ? "" : "s"}` : ""}`;
      html += `<button class="${cls}" data-day="${k}" aria-label="${esc(label)}" aria-pressed="${k === calDay}"><span class="num">${d.getDate()}</span>${dl.length ? '<i class="dl-mark" aria-hidden="true"></i>' : ""}<span class="dots" aria-hidden="true">${dots}</span><span class="labs" aria-hidden="true">${labels}</span></button>`;
    }
    $("calGrid").innerHTML = html;
    renderAgenda(map);
  }
  function renderAgenda(map) {
    const items = map[calDay] || [];
    const d = parse(calDay);
    const head = `<h3>${d ? `${WEEKDAYS[(d.getDay() + 6) % 7]} ${d.getDate()} ${MONTHS_LONG[d.getMonth()]}` : ""}</h3>`;
    if (!items.length) { $("agenda").innerHTML = head + `<p class="none">Nothing on this day. Days with dots have events; a red corner means a registration deadline.</p>`; return; }
    const row = (x) => {
      const e = x.e;
      const when = x.type === "deadline" ? "Registration closes" : (e.start && e.end && e.start !== e.end ? `${fmt(e.start)} – ${fmt(e.end)}` : e.start ? fmt(e.start) : `Ends ${fmt(e.end)}`);
      return `<li class="${x.type}"><button class="agrow" data-jump="${esc(e.id)}"><i class="${x.type === "deadline" ? "dl-mark" : "dot " + kindClass(e)}"></i><span><b>${esc(e.title)}</b><small>${esc(when)}, ${esc(e.city || REGION[e.region] || "")}${typeof e.fit === "number" ? `, ${band(pfit(e)).label}` : ""}</small></span></button></li>`;
    };
    const ord = [...items.filter((x) => x.type === "deadline"), ...items.filter((x) => x.type === "on").sort((a, b) => (b.e.fit || 0) - (a.e.fit || 0))];
    $("agenda").innerHTML = head + `<ul>${ord.map(row).join("")}</ul>`;
  }

  // ---- Learns from your marks ----------------------------------------------
  // Events like the ones you mark Interested or Registered move up; ones like your Skipped move down.
  // Starts after 3 marks, never moves a score more than 12 points, and only reorders: nothing is hidden.
  const TOPICS = [["AI", /\bai\b|genai|generative|llm|agent|machine learning|\bml\b|gemini|gpt/i], ["web and apps", /\bweb\b|app\b|full.?stack|frontend|react/i],
    ["security", /cyber|security|\bctf\b|capture the flag/i], ["data", /\bdata\b|analytics/i], ["cloud", /cloud|devops|aws|gcp|azure/i],
    ["Web3", /web3|blockchain|crypto/i], ["hardware", /iot|hardware|embedded|robot|drone|satellite|cubesat/i], ["design", /design|ui\b|ux\b|figma|3d/i],
    ["startups", /startup|ideathon|entrepreneur|business|pitch/i], ["games", /game|gaming/i]];
  const KINDS = { hackathon: "hackathons", workshop: "workshops", meetup: "meetups", competition: "competitions" };
  function featuresOf(e) {
    const t = `${e.title} ${e.theme || ""} ${e.summary || ""}`;
    const f = [[`kind:${e.kind}`, KINDS[e.kind] || "this kind of event"], [`region:${e.region}`, (REGION[e.region] || e.region) === "Online" ? "online events" : `events in ${REGION[e.region] || e.region}`]];
    if (e.organizer) f.push([`org:${e.organizer.toLowerCase()}`, e.organizer]);
    for (const [name, re] of TOPICS) if (re.test(t)) f.push([`topic:${name}`, name]);
    return f;
  }
  let taste = null; // { weights: Map, marks: n }
  function learnTaste() {
    const w = new Map(); let marks = 0;
    for (const e of events) {
      const st = statuses[e.id]; const v = st === "registered" ? 1.5 : st === "interested" ? 1 : st === "skipped" ? -1 : 0;
      if (!v) continue; marks++;
      for (const [k] of featuresOf(e)) { const x = w.get(k) || { sum: 0, n: 0 }; x.sum += v; x.n++; w.set(k, x); }
    }
    taste = marks >= 3 ? { w, marks } : { w: new Map(), marks };
  }
  function forYou(e) {
    if (!taste || taste.marks < 3 || typeof e.fit !== "number") return { adj: 0, why: [] };
    let adj = 0; const ups = [], downs = [];
    for (const [k, label] of featuresOf(e)) {
      const x = taste.w.get(k); if (!x) continue;
      const pull = (x.sum / (x.n + 2)) * 5; // shrinks toward 0 when there are few marks
      adj += pull; if (pull >= 1.5) ups.push(label); else if (pull <= -1.5) downs.push(label);
    }
    adj = Math.max(-12, Math.min(12, Math.round(adj)));
    return { adj, why: adj ? [ups.length ? `you like ${ups.join(", ")}` : "", downs.length ? `you often skip ${downs.join(", ")}` : ""].filter(Boolean) : [] };
  }
  const pfit = (e) => typeof e.fit === "number" ? e.fit + bigLift(e) + forYou(e).adj : -1;

  function renderPicks() {
    const open = events.filter((e) => !isPast(e) && statusOf(e) !== "skipped" && typeof e.fit === "number" && !(e.deadline && days(e.deadline) < 0));
    open.sort((a, b) => pfit(b) - pfit(a));
    // Checked events first; auto-found ones only fill empty spots.
    const top = [...open.filter((e) => !e.auto), ...open.filter((e) => e.auto)].slice(0, 3);
    // One "something different" pick, so learning from your marks doesn't trap you in one kind of event.
    if (taste && taste.marks >= 3) {
      const seen = new Set(top.flatMap((e) => featuresOf(e).filter(([k]) => k.startsWith("kind:") || k.startsWith("topic:")).map(([k]) => k)));
      const odd = open.find((e) => !top.includes(e) && !e.auto && e.fit >= 55 && featuresOf(e).filter(([k]) => k.startsWith("kind:") || k.startsWith("topic:")).some(([k]) => !seen.has(k) && !((taste.w.get(k) || {}).sum < 0)));
      if (odd) { odd._wild = true; top.push(odd); }
    }
    $("picks").hidden = !top.length;
    $("pickList").innerHTML = top.map((e) => `<li${e._wild ? ' class="wild"' : ""}>${e._wild ? '<small class="wildtag">Something different</small>' : ""}<b>${esc(e.title)}</b>, ${e.start ? fmt(e.start) : e.end ? "Ends " + fmt(e.end) : "date TBA"}, ${esc(e.city || "")}<span class="why">${esc(e.fitReason || "")}</span></li>`).join("");
  }
  // ---- Ask before registering ----------------------------------------------
  const PROFILE_FIELDS = [["name", "Name"], ["email", "Email"], ["phone", "Phone"], ["college", "College"], ["course", "Course and year"], ["city", "City"]];
  const profileText = () => PROFILE_FIELDS.filter(([k]) => (profile[k] || "").trim()).map(([k, label]) => `${label}: ${profile[k].trim()}`).join("\n");
  const isOpen = (e) => !isPast(e) && !(e.deadline && days(e.deadline) < 0);
  function askCandidates() {
    if (!askCfg.askOn) return [];
    const dl = (e) => { const n = e.deadline ? days(e.deadline) : null; return n === null ? 1e6 : n; };
    return events
      .filter((e) => isOpen(e) && !e.auto && statusOf(e) === "new" && !asked[e.id] && typeof e.fit === "number" && pfit(e) >= askCfg.minFit && safeUrl(e.url)) // only events checked against their real page
      .sort((a, b) => dl(a) - dl(b) || pfit(b) - pfit(a))
      .slice(0, 6);
  }
  let askAll = false;
  function renderAsk() {
    const all = askCandidates();
    const list = askAll ? all : all.slice(0, 2);
    $("ask").hidden = !all.length;
    $("askMore").hidden = all.length <= 2;
    $("askMore").textContent = askAll ? "Show fewer" : `Show ${all.length - 2} more`;
    $("askList").innerHTML = list.map((e) => `<li>
      <button class="asktitle" data-jump="${esc(e.id)}"><b>${esc(e.title)}</b><small>${e.start ? fmt(e.start) : e.end ? "Ends " + fmt(e.end) : "date TBA"}, ${esc(e.city || REGION[e.region] || "")}${e.cost ? `, ${esc(e.cost)}` : ""}</small></button>
      ${deadlineChip(e)}
      <div class="row">
        <button class="btn" data-ask="yes" data-id="${esc(e.id)}">Yes, register</button>
        <button class="btn ghost" data-ask="later" data-id="${esc(e.id)}">Not now</button>
        <button class="btn ghost" data-ask="no" data-id="${esc(e.id)}">No, skip</button>
      </div>
    </li>`).join("");
  }
  function setStatus(id, st) { statuses[id] = st; saveStatuses(); render(); }
  // Only ever runs from a tap on "Yes": opens the event's own page and copies the saved details.
  function registerFor(e) {
    const url = safeUrl(e.url); if (!url) { toast("This event has no registration link yet."); return; }
    const text = profileText();
    if (!text) { pendingRegister = e.id; openProfile(); toast("Add your details once, then I'll open the registration page."); return; }
    const copied = navigator.clipboard ? navigator.clipboard.writeText(text).then(() => true, () => false) : Promise.resolve(false);
    window.open(url, "_blank", "noopener");
    setStatus(e.id, "registered");
    copied.then((ok) => toast(ok
      ? "Details copied. Paste them into the form to finish. Marked Registered; tap Registered on the card to undo."
      : "Opened the registration page. Marked Registered; tap Registered on the card to undo."));
  }
  function answer(e, choice) {
    if (choice === "yes") registerFor(e);
    else if (choice === "no") { setStatus(e.id, "skipped"); toast(`Skipped ${e.title}`); }
    else { asked[e.id] = iso(today()); store.set("radar-asked", asked); render(); }
  }
  let confirmId = null;
  function confirmRegister(e) {
    if (!isOpen(e)) { toast(`Registration for ${e.title} has closed.`); return; }
    confirmId = e.id;
    $("confirmText").innerHTML = `<b>${esc(e.title)}</b><br>${e.start ? fmt(e.start) : "Date TBA"}, ${esc(e.city || REGION[e.region] || "")}${e.cost ? `, ${esc(e.cost)}` : ""}${e.deadline ? `<br>Register by ${fmt(e.deadline)}` : ""}`;
    $("confirmDlg").showModal();
  }
  function openProfile() {
    const f = $("profileForm");
    PROFILE_FIELDS.forEach(([k]) => { f.elements[k].value = profile[k] || ""; });
    f.elements.minFit.value = askCfg.minFit;
    f.elements.askOn.checked = !!askCfg.askOn;
    $("profileDlg").showModal();
  }
  // Links from notification buttons: #ask-<id> asks first, #skip-<id> skips.
  function handleHash() {
    const m = location.hash.match(/^#(ask|skip)-(.+)$/); if (!m) return;
    history.replaceState(null, "", location.pathname + location.search);
    const e = events.find((x) => x.id === decodeURIComponent(m[2])); if (!e) return;
    if (m[1] === "skip") { setStatus(e.id, "skipped"); toast(`Skipped ${e.title}`); }
    else if (statusOf(e) === "registered") toast(`${e.title} is already in Registered.`);
    else confirmRegister(e);
  }

  // ---- Search ---------------------------------------------------------------
  let query = "";
  const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const haystack = (e) => e._hay || (e._hay = norm([e.title, KIND[e.kind], e.kind, e.theme, e.city, REGION[e.region], e.venue, e.address, e.mode,
    e.organizer, e.summary, e.cost, e.eligibility, e.prizes, e.perks, e.team, e.joy ? "joy university" : "", e.url].join(" ")));
  // Every word must start a word somewhere in the event (e.g. "ai chennai free"), so "ai" doesn't match "Chennai".
  let qWords = [], qKey = null;
  const matches = (e) => {
    if (qKey !== query) { qKey = query; qWords = norm(query).split(/\s+/).filter(Boolean).map((w) => new RegExp("(^|[^a-z0-9])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))); }
    if (!qWords.length) return true;
    const h = haystack(e) + (notes[e.id] ? " " + norm(notes[e.id]) : ""); return qWords.every((r) => r.test(h));
  };

  const sortKey = (e) => { const d = parse(e.start); return d ? d.getTime() : 8.64e15; };
  const isFree = (e) => /^\s*free/i.test(String(e.cost || ""));
  // "Can still register" hides upcoming events whose registration closed; past events stay in Past.
  const passesFilters = (e) => (kind === "all" || KIND_GROUP[kind].includes(e.kind)) && (!freeOnly || isFree(e)) && (!bigOnly || !!isBig(e)) && (!openOnly || isPast(e) || !(e.deadline && days(e.deadline) < 0));
  const filtersOn = () => kind !== "all" || openOnly || freeOnly || bigOnly || region !== "all" || !!query.trim();
  function sorter() {
    if (view === "past") return (a, b) => sortKey(b) - sortKey(a);
    if (sort === "fit") return (a, b) => pfit(b) - pfit(a) || sortKey(a) - sortKey(b);
    if (sort === "deadline") {
      const k = (e) => { const n = e.deadline ? days(e.deadline) : null; return n === null || n < 0 ? 1e9 + (n === null ? 0 : 1) : n; };
      return (a, b) => k(a) - k(b) || sortKey(a) - sortKey(b);
    }
    return (a, b) => sortKey(a) - sortKey(b);
  }

  // ---- Reminders ------------------------------------------------------------
  const bgReminders = { on: false };
  function renderComing() {
    const list = self.RadarReminders ? RadarReminders.compute(events, statuses, new Date()) : [];
    $("coming").hidden = !list.length;
    $("comingList").innerHTML = list.map((r) => `<li class="${r.type}${r.n <= 1 ? " soon" : ""}"><button class="agrow" data-jump="${esc(r.e.id)}"><span><b>${esc(r.e.title)}</b><small>${esc(r.text)}, ${esc(r.e.city || REGION[r.e.region] || "")}</small></span></button></li>`).join("");
    $("comingHint").textContent = bgReminders.on
      ? "You'll also get a phone reminder the day before, even with the app closed (Android, roughly once a day)."
      : "Events you mark Registered (starting within a week) and Interested (registration closing within 3 days) show up here.";
  }

  function render() {
    learnTaste();
    document.querySelectorAll("#views .chip").forEach((b) => b.setAttribute("aria-pressed", b.dataset.view === view));
    document.querySelectorAll("#regions .chip").forEach((b) => b.setAttribute("aria-pressed", b.dataset.region === region));
    document.querySelectorAll("#kinds .chip").forEach((b) => b.setAttribute("aria-pressed", b.dataset.kind === kind));
    $("openOnly").setAttribute("aria-pressed", openOnly); $("freeOnly").setAttribute("aria-pressed", freeOnly); $("bigOnly").setAttribute("aria-pressed", bigOnly);
    $("sort").value = sort; $("sortWrap").hidden = layout === "cal" || view === "past";
    $("clearFilters").hidden = !filtersOn();
    const nf = [kind !== "all", openOnly, freeOnly, bigOnly, region !== "all"].filter(Boolean).length;
    $("filterCount").textContent = nf ? String(nf) : "";
    $("filterBtn").classList.toggle("active", nf > 0);
    $("filterBtn").setAttribute("aria-expanded", filterOpen); $("filterPanel").hidden = !filterOpen;
    renderComing();
    document.body.classList.toggle("searching", !!query.trim());
    renderPicks();
    renderAsk();
    document.querySelectorAll("#layouts button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.layout === layout));
    const inRegion = events.filter((e) => (region === "all" || (region === "joy" ? e.joy : e.region === region)) && passesFilters(e) && matches(e));
    $("qCount").textContent = query.trim() ? `${inRegion.filter((e) => !isPast(e)).length} upcoming match${inRegion.filter((e) => !isPast(e)).length === 1 ? "" : "es"}` : "";
    $("cal").hidden = layout !== "cal"; $("list").hidden = layout === "cal"; $("views").hidden = layout === "cal";
    if (layout === "cal") renderCal(inRegion);
    const counts = { upcoming: 0, interested: 0, registered: 0, skipped: 0, past: 0 };
    inRegion.forEach((e) => { const b = bucket(e); counts[b]++; if (b === "interested" || b === "registered") counts.upcoming++; });
    Object.keys(counts).forEach((k) => { $("n-" + k).textContent = counts[k] || ""; });
    const list = inRegion.filter(inView).sort(sorter());
    if (!list.length) {
      const msg = query.trim()
        ? `<strong>No events match “${esc(query.trim())}” here.</strong>Try fewer words, or check All places and the other tabs (Past, Skipped).`
        : filtersOn() && events.length
        ? `<strong>Nothing matches these filters.</strong>Tap <b>Clear filters</b> above to see everything.`
        : region === "joy" && view === "upcoming"
        ? "<strong>No Joy University events open for registration right now.</strong>Campus updates are listed above; new Joy events appear here as soon as they're posted."
        : `<strong>${events.length ? "Nothing here for this filter yet." : "No events yet."}</strong>The daily check adds new hackathons, workshops and meetups as it finds them.`;
      $("list").innerHTML = `<div class="empty">${msg}</div>`;
      return;
    }
    $("list").innerHTML = list.map(card).join("");
    if (location.hash.startsWith("#ev-")) { const el = document.querySelector(location.hash); if (el) el.scrollIntoView({ block: "start" }); }
  }

  document.addEventListener("click", (ev) => {
    document.querySelectorAll("details.markmenu[open]").forEach((d) => { if (!d.contains(ev.target)) d.open = false; });
    const v = ev.target.closest("[data-view]"); if (v) { view = v.dataset.view; saveFilters(); render(); return; }
    const r = ev.target.closest("[data-region]"); if (r) { region = r.dataset.region; saveFilters(); render(); return; }
    const k = ev.target.closest("[data-kind]"); if (k) { kind = k.dataset.kind; saveFilters(); render(); return; }
    if (ev.target.closest("#filterBtn")) { filterOpen = !filterOpen; store.set("radar-fpanel", filterOpen); render(); return; }
    if (ev.target.closest("#askMore")) { askAll = !askAll; render(); return; }
    if (ev.target.closest("#openOnly")) { openOnly = !openOnly; saveFilters(); render(); return; }
    if (ev.target.closest("#freeOnly")) { freeOnly = !freeOnly; saveFilters(); render(); return; }
    if (ev.target.closest("#bigOnly")) { bigOnly = !bigOnly; saveFilters(); render(); return; }
    if (ev.target.closest("#clearFilters")) { kind = "all"; openOnly = false; freeOnly = false; bigOnly = false; region = "all"; query = ""; $("q").value = ""; saveFilters(); render(); return; }
    const sh = ev.target.closest("[data-share]"); if (sh) { const e = events.find((x) => x.id === sh.dataset.share); if (e) shareEvent(e); return; }
    if (ev.target.closest("#exportBtn")) { exportBackup(); return; }
    if (ev.target.closest("#importBtn")) { $("importFile").click(); return; }
    const l = ev.target.closest("[data-layout]"); if (l) { layout = l.dataset.layout; saveFilters(); render(); return; }
    const dd = ev.target.closest("[data-day]"); if (dd) { calDay = dd.dataset.day; const d = parse(calDay); if (d && d.getMonth() !== calMonth.getMonth()) calMonth = new Date(d.getFullYear(), d.getMonth(), 1); render(); return; }
    if (ev.target.closest("#calPrev, #calNext")) { const step = ev.target.closest("#calPrev") ? -1 : 1; calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + step, 1); render(); return; }
    if (ev.target.closest("#calToday")) { const t = today(); calMonth = new Date(t.getFullYear(), t.getMonth(), 1); calDay = iso(t); render(); return; }
    const j = ev.target.closest("[data-jump]");
    if (j) {
      const e = events.find((x) => x.id === j.dataset.jump); if (!e) return;
      layout = "list"; view = isPast(e) ? "past" : statusOf(e) === "new" ? "upcoming" : bucket(e); saveFilters(); render();
      const el = document.getElementById("ev-" + e.id); if (el) { el.scrollIntoView({ block: "start", behavior: "smooth" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600); }
      return;
    }
    const q = ev.target.closest("[data-ask]");
    if (q) { const e = events.find((x) => x.id === q.dataset.id); if (e) answer(e, q.dataset.ask); return; }
    const cb = ev.target.closest("#confirmDlg button");
    if (cb) {
      ev.preventDefault(); $("confirmDlg").close();
      const e = events.find((x) => x.id === confirmId); confirmId = null;
      if (e) answer(e, cb.value);
      return;
    }
    if (ev.target.closest("#profileBtn")) { openProfile(); return; }
    const w = ev.target.closest("[data-why]");
    if (w) { const box = document.getElementById("why-" + w.dataset.why); if (box) { box.hidden = !box.hidden; w.setAttribute("aria-expanded", String(!box.hidden)); } return; }
    const ext = ev.target.closest("a.link");
    if (ext) { const pass = ext.closest(".pass"); if (pass) store.set("radar-pending", { id: pass.id.slice(3), t: Date.now() }); }
    const a = ev.target.closest("[data-set]");
    if (a) {
      const id = a.dataset.id, next = statuses[id] === a.dataset.set ? "new" : a.dataset.set;
      if (next === "new") delete statuses[id]; else statuses[id] = next;
      if (next === "registered") freshStamp = id;
      saveStatuses(); render();
    }
  });

  async function loadJoy() {
    try {
      const j = await (await fetch("data/joy.json?t=" + Date.now(), { cache: "no-store" })).json();
      const items = (j.items || []).slice(0, 12);
      if (!items.length) return;
      $("joyFeed").hidden = false;
      $("joyFeed").open = store.get("radar-joy-open", false);
      $("joyCount").textContent = `${items.length} updates`;
      $("joyList").innerHTML = items.map((x) => {
        const u = safeUrl(x.url);
        return `<li><span class="jd">${x.date ? fmt(x.date) : ""}</span>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(x.title)}</a>` : esc(x.title)}</li>`;
      }).join("");
      $("joyNote").textContent = `From Joy University's events page, updated ${j.updated || ""}. Most of these are reports on events that already happened; anything you can register for appears in the list below.`;
    } catch (_) {}
  }

  async function load() {
    try {
      const res = await fetch("data/events.json?t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      events = (Array.isArray(data.events) ? data.events : []).map(tidy);
      if (location.search) { const q0 = new URLSearchParams(location.search).get("q"); if (q0 && !query) { query = q0; $("q").value = q0; } }
      const todayStr = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
      const when = data.lastRun === todayStr || data.lastAutoRun === todayStr ? "Updated this morning" : data.lastRun ? `Updated ${data.lastRun}` : "";
      let line = when && typeof data.added === "number" && data.added > 0 ? `${when}, ${data.added} new` : when;
      const detail = [];
      if (data.lastAutoRun) detail.push(`Automatic check ${data.lastAutoRun}`);
      try {
        const cov = await (await fetch("data/coverage.json?t=" + Date.now(), { cache: "no-store" })).json();
        const secs = Object.values(cov.sections || {});
        if (secs.length) detail.push(`${secs.filter((s) => s.checked).length} of ${secs.length} source groups checked`);
        if (cov.notes) detail.push(cov.notes);
      } catch (_) {}
      if (line) { $("scout").textContent = line; $("scout").title = detail.join("\n"); }
      $("status").textContent = navigator.onLine ? "" : "You're offline. Showing the last saved list.";
      render(); askIfRegistered();
      handleHash();
    } catch (err) {
      $("list").innerHTML = '<div class="empty"><strong>Couldn\'t load events.</strong>Check your connection and pull to refresh.</div>';
    }
  }

  // ---- Install ------------------------------------------------------------
  let installEvent = null;
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; $("installBtn").hidden = false; });
  window.addEventListener("appinstalled", () => { $("installBtn").hidden = true; toast("Event Radar installed"); });
  $("installBtn").addEventListener("click", async () => {
    if (!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice.catch(() => null);
    installEvent = null; $("installBtn").hidden = true;
  });
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (isIOS && !standalone) $("iosHint").hidden = false;

  // ---- Push notifications -------------------------------------------------
  const pushSupported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const b64uToBytes = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const b = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
  const bytesToB64 = (buf) => { const a = new Uint8Array(buf); let s = ""; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };

  async function encryptSubscription(sub) {
    const rsa = await crypto.subtle.importKey("spki", Uint8Array.from(atob(SUB_PUBLIC_SPKI), (ch) => ch.charCodeAt(0)), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
    const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify(sub));
    const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, plain);
    const k = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, rsa, await crypto.subtle.exportKey("raw", aes));
    return "ER1." + btoa(JSON.stringify({ k: bytesToB64(k), iv: bytesToB64(iv), c: bytesToB64(c) }));
  }

  function deviceName() {
    const ua = navigator.userAgent;
    if (/android/i.test(ua)) return "Android phone";
    if (/iphone|ipad/i.test(ua)) return "iPhone";
    if (/windows/i.test(ua)) return "Windows laptop";
    if (/mac os/i.test(ua)) return "Mac";
    if (/linux/i.test(ua)) return "Linux laptop";
    return "device";
  }

  function issueUrl(code, name) {
    const title = `push-subscribe: ${name}`;
    const body = `Turn on Event Radar notifications for this device. Just press **Submit new issue**.\n\n<!-- radar-subscription -->\n\`\`\`\n${code}\n\`\`\`\n`;
    return `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  }

  function showPushPanel(html, actionsHtml) {
    $("pushPanel").hidden = false;
    $("pushText").innerHTML = html;
    $("pushActions").innerHTML = actionsHtml || "";
  }

  async function refreshPushUi() {
    if (!pushSupported) {
      if (isIOS && !standalone) return; // iOS hint already explains.
      showPushPanel("This browser can't receive notifications. Use Chrome or Edge, or install the app first.");
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    const registered = store.get("radar-push-registered", null);
    if (Notification.permission === "denied") {
      $("notifyBtn").hidden = true;
      showPushPanel("<strong>Notifications are blocked.</strong> Allow them for this site in your browser's site settings, then reopen the app.");
      return;
    }
    if (sub && registered && registered.endpoint === sub.endpoint && registered.confirmed) {
      $("notifyBtn").hidden = true; $("pushPanel").hidden = true; return;
    }
    if (sub && registered && registered.endpoint === sub.endpoint) {
      $("notifyBtn").hidden = true;
      showPushPanel(
        "<strong>Almost done.</strong> Submit the GitHub issue that opened, then you'll get a test notification within a minute or two. Got it already?",
        `<button class="btn" id="pushConfirm">Yes, I got it</button><a class="btn ghost" href="${esc(registered.issueUrl)}" target="_blank" rel="noopener">Open GitHub step again</a><button class="btn ghost" id="pushCopy">Copy code</button>`
      );
      return;
    }
    $("notifyBtn").hidden = false;
    showPushPanel(`<strong>Get alerts on this device</strong> for new events, changed dates and registrations closing soon.${cloud.on && !cloud.user ? " Sign in under <b>My details</b> first to skip the GitHub step and get reminders for your events." : ""}`, '<button class="btn" id="pushStart">Turn on alerts</button>');
  }

  async function startPush() {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { toast("Notifications weren't allowed"); refreshPushUi(); return; }
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(VAPID_PUBLIC_KEY) });
      if (cloud.user) {
        // Signed in: save this device to your account instead of the GitHub step.
        if (!(await linkPush(true))) throw new Error("Couldn't save this device to your account. Check your connection and try again.");
        reg.showNotification("Event Radar", { body: "Alerts are on for this device.", icon: "icons/icon-192-v2.png", badge: "icons/badge-96.png", tag: "radar-local" }).catch(() => {});
        toast("Alerts are on for this device"); refreshPushUi(); setupBackgroundReminders();
        return;
      }
      const code = await encryptSubscription(sub.toJSON());
      const url = issueUrl(code, deviceName());
      store.set("radar-push-registered", { endpoint: sub.endpoint, issueUrl: url, code, confirmed: false });
      reg.showNotification("Event Radar", { body: "Notifications allowed. One last step on GitHub.", icon: "icons/icon-192-v2.png", badge: "icons/badge-96.png", tag: "radar-local" });
      window.open(url, "_blank", "noopener");
      refreshPushUi();
      setupBackgroundReminders();
    } catch (err) {
      showPushPanel(`<strong>Couldn't turn on alerts.</strong> ${esc(err && err.message ? err.message : "Try again in Chrome or Edge.")}`, '<button class="btn" id="pushStart">Try again</button>');
    }
  }

  document.addEventListener("click", async (ev) => {
    if (ev.target.closest("#pushStart, #notifyBtn")) { startPush(); return; }
    if (ev.target.closest("#pushConfirm")) {
      const r = store.get("radar-push-registered", null); if (r) { r.confirmed = true; store.set("radar-push-registered", r); }
      toast("Alerts are on for this device"); refreshPushUi(); return;
    }
    if (ev.target.closest("#pushCopy")) {
      const r = store.get("radar-push-registered", null); if (!r) return;
      try { await navigator.clipboard.writeText(r.code); toast("Code copied. Paste it into a new issue titled push-subscribe."); }
      catch (_) { toast("Couldn't copy. Use the GitHub step button instead."); }
    }
  });

  $("sort").addEventListener("change", (ev) => { sort = ev.target.value; saveFilters(); render(); });
  // Notes save as you type, without redrawing the list (so the keyboard stays open).
  let noteTimer = null;
  document.addEventListener("input", (ev) => {
    const t = ev.target.closest && ev.target.closest("[data-note]"); if (!t) return;
    const id = t.dataset.note, v = t.value;
    if (v.trim()) notes[id] = v; else delete notes[id];
    const body = t.closest(".body"); let pv = body && body.querySelector(".notepv");
    if (body && v.trim()) { if (!pv) { pv = document.createElement("p"); pv.className = "notepv"; body.querySelector(".actions").before(pv); } pv.innerHTML = `<b>My note:</b> ${esc(v)}`; }
    else if (pv) pv.remove();
    clearTimeout(noteTimer); noteTimer = setTimeout(() => store.set("radar-notes", notes), 300);
  });
  document.addEventListener("focusout", (ev) => { if (ev.target.closest && ev.target.closest("[data-note]")) { clearTimeout(noteTimer); store.set("radar-notes", notes); } });

  document.addEventListener("toggle", (ev) => {
    const d = ev.target; if (!d.matches) return;
    if (d.matches("details.cardmore")) { if (d.open) openMore.add(d.dataset.more); else openMore.delete(d.dataset.more); }
    if (d.id === "joyFeed") store.set("radar-joy-open", d.open);
  }, true);

  // ---- Backup -----------------------------------------------------------------
  function exportBackup() {
    store.set("radar-notes", notes);
    const data = { app: "event-radar", version: 1, exportedAt: new Date().toISOString(), statuses, notes, profile, askCfg, asked, filters: store.get("radar-filters", {}) };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `event-radar-backup-${iso(today())}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Backup file saved. Keep it private: it has your details.");
  }
  const plainObj = (o) => o && typeof o === "object" && !Array.isArray(o) ? o : {};
  // Checks marks, notes and details from a backup file or the server before they replace what's on this device.
  function cleanState(d) {
    const okStatus = (v) => ["interested", "registered", "skipped"].includes(v);
    const c = plainObj(d.askCfg || d.ask_cfg);
    return {
      statuses: Object.fromEntries(Object.entries(plainObj(d.statuses)).filter(([, v]) => okStatus(v))),
      notes: Object.fromEntries(Object.entries(plainObj(d.notes)).filter(([, v]) => typeof v === "string" && v.trim()).map(([k, v]) => [k, v.slice(0, 2000)])),
      profile: Object.fromEntries(Object.entries(plainObj(d.profile)).filter(([k, v]) => PROFILE_FIELDS.some(([f2]) => f2 === k) && typeof v === "string")),
      askCfg: { minFit: Number.isFinite(c.minFit) ? c.minFit : 60, askOn: c.askOn !== false },
      asked: Object.fromEntries(Object.entries(plainObj(d.asked)).filter(([, v]) => typeof v === "string"))
    };
  }
  function applyState(st) {
    statuses = st.statuses; notes = st.notes; profile = st.profile; askCfg = st.askCfg; asked = st.asked;
    saveStatuses(); store.set("radar-notes", notes); store.set("radar-profile", profile); store.set("radar-ask-cfg", askCfg); store.set("radar-asked", asked);
  }
  $("importFile").addEventListener("change", async (ev) => {
    const f = ev.target.files && ev.target.files[0]; ev.target.value = "";
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch (_) { toast("That file isn't an Event Radar backup."); return; }
    if (!data || data.app !== "event-radar") { toast("That file isn't an Event Radar backup."); return; }
    const when = data.exportedAt ? new Date(data.exportedAt).toLocaleDateString() : "an earlier date";
    if (!confirm(`Replace the marks, notes and details on this device with the backup from ${when}?`)) return;
    applyState(cleanState(data));
    $("profileDlg").close(); render();
    toast(`Restored ${Object.keys(statuses).length} marks and ${Object.keys(notes).length} notes.`);
  });

  $("q").addEventListener("input", (ev) => { query = ev.target.value; render(); });
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    const open = document.querySelector("details.markmenu[open]");
    if (open) { open.open = false; open.querySelector("summary").focus(); }
  });
  $("q").addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") { ev.target.value = ""; query = ""; render(); }
    if (ev.key === "Enter") { ev.preventDefault(); ev.target.blur(); const el = $(layout === "cal" ? "cal" : "list"); el.scrollIntoView({ block: "start", behavior: "smooth" }); }
  });
  $("profileDlg").addEventListener("cancel", () => { pendingRegister = null; });
  $("profileForm").addEventListener("submit", (ev) => {
    const save = ev.submitter && ev.submitter.value === "save";
    const id = pendingRegister; pendingRegister = null;
    if (!save) return;
    const f = ev.target;
    profile = {}; PROFILE_FIELDS.forEach(([k]) => { const v = f.elements[k].value.trim(); if (v) profile[k] = v; });
    const n = Number(f.elements.minFit.value);
    askCfg = { minFit: Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 60, askOn: f.elements.askOn.checked };
    store.set("radar-profile", profile); store.set("radar-ask-cfg", askCfg);
    render();
    const e = id && events.find((x) => x.id === id);
    if (e && profileText()) registerFor(e); else toast("Details saved on this device");
  });

  // Background reminders: Chrome on Android can wake the installed app about once a day.
  async function setupBackgroundReminders() {
    syncMarks();
    try {
      const reg = await navigator.serviceWorker.ready;
      if (!("periodicSync" in reg) || Notification.permission !== "granted") return;
      const perm = await navigator.permissions.query({ name: "periodic-background-sync" });
      if (perm.state !== "granted") return;
      await reg.periodicSync.register("radar-reminders", { minInterval: 12 * 60 * 60 * 1000 });
      bgReminders.on = true; renderComing();
    } catch (_) {}
  }

  // ---- Account and sync (Supabase) ------------------------------------------
  // Off unless config.js has a project URL and publishable key. Signed out, everything stays on this device.
  const CLOUD = self.RADAR_CLOUD || {};
  const cloud = { on: !!(CLOUD.url && CLOUD.publishableKey), sb: null, user: null, applying: false, timer: null, lastPull: 0, status: "" };
  const appUrl = () => location.origin + location.pathname;
  function setSync(text) { cloud.status = text; const el = $("syncStatus"); if (el) el.textContent = text; }
  function renderAccount() {
    $("account").hidden = !cloud.on;
    if (!cloud.on) return;
    $("acctOut").hidden = !!cloud.user; $("acctIn").hidden = !cloud.user;
    $("acctEmail").textContent = cloud.user ? (cloud.user.email || "your account") : "";
    $("detailsHint").textContent = cloud.user
      ? "Synced to your account. When you say yes to an event, these are copied so you can paste them into its form."
      : "Saved only on this device. When you say yes to an event, these are copied so you can paste them into its form.";
    $("profileBtn").classList.toggle("signedin", !!cloud.user);
    setSync(cloud.status);
  }
  const localState = () => ({ statuses, notes, profile, askCfg, asked });
  // Union of two states; "top" wins where both have a value.
  function merge(base, top) {
    return {
      statuses: { ...base.statuses, ...top.statuses }, notes: { ...base.notes, ...top.notes },
      profile: { ...base.profile, ...top.profile }, askCfg: { ...base.askCfg, ...top.askCfg }, asked: { ...base.asked, ...top.asked }
    };
  }
  async function pull() {
    if (!cloud.user) return;
    const uid = cloud.user.id;
    cloud.lastPull = Date.now();
    setSync("Syncing…");
    const { data, error } = await cloud.sb.from("user_state").select("statuses,notes,profile,ask_cfg,asked,updated_at").eq("user_id", uid).maybeSingle();
    if (error) { setSync(navigator.onLine ? "Couldn't sync just now. I'll try again." : "Offline. Changes will sync when you're back online."); return; }
    if (!cloud.user || cloud.user.id !== uid) return;
    const linked = store.get("radar-cloud-user", null) === uid;
    const dirty = store.get("radar-cloud-dirty", false);
    let next = null, needPush = false;
    if (!data) needPush = true;                                                      // new account: upload this device
    else if (!linked) { next = merge(localState(), cleanState(data)); needPush = true; } // first sign-in here: combine both
    else if (dirty) { next = merge(cleanState(data), localState()); needPush = true; }  // changes made offline: keep them
    else if (data.updated_at !== store.get("radar-cloud-sync", null)) next = cleanState(data);
    if (next) { cloud.applying = true; try { applyState(next); } finally { cloud.applying = false; } render(); }
    store.set("radar-cloud-user", uid);
    if (needPush) await push();
    else { store.set("radar-cloud-sync", data.updated_at); setSync(`Synced ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`); }
  }
  async function push() {
    if (!cloud.user) return;
    clearTimeout(cloud.timer);
    const st = localState();
    const row = { user_id: cloud.user.id, statuses: st.statuses, notes: st.notes, profile: st.profile, ask_cfg: st.askCfg, asked: st.asked, updated_at: new Date().toISOString() };
    const { data, error } = await cloud.sb.from("user_state").upsert(row, { onConflict: "user_id" }).select("updated_at").single();
    if (error) { store.set("radar-cloud-dirty", true); setSync(navigator.onLine ? "Couldn't save to your account just now. I'll try again." : "Offline. Changes will sync when you're back online."); return; }
    store.set("radar-cloud-dirty", false); store.set("radar-cloud-sync", data.updated_at);
    setSync(`Synced ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`);
  }
  store.onChange = () => {
    if (!cloud.user || cloud.applying) return;
    try { localStorage.setItem("radar-cloud-dirty", "true"); } catch (_) {}
    clearTimeout(cloud.timer); cloud.timer = setTimeout(push, 1200);
  };
  // Saves this device's push address to your account so personal reminders and alerts reach it.
  async function linkPush(force) {
    if (!cloud.user || !pushSupported || Notification.permission !== "granted") return false;
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription(); if (!sub) return false;
      const known = store.get("radar-push-registered", null);
      if (!force && known && known.cloud === cloud.user.id && known.endpoint === sub.endpoint) return true;
      const { error } = await cloud.sb.from("push_subscriptions").upsert({ user_id: cloud.user.id, endpoint: sub.endpoint, subscription: sub.toJSON(), device: deviceName() }, { onConflict: "user_id,endpoint" });
      if (error) return false;
      store.set("radar-push-registered", { ...(known && known.endpoint === sub.endpoint ? known : {}), endpoint: sub.endpoint, confirmed: true, cloud: cloud.user.id });
      return true;
    } catch (_) { return false; }
  }
  async function unlinkPush() {
    try {
      const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription();
      if (sub) await cloud.sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
      const known = store.get("radar-push-registered", null);
      if (known && known.cloud) store.set("radar-push-registered", known.issueUrl ? { ...known, cloud: null } : null);
    } catch (_) {}
  }
  function onAuth(session) {
    const u = session && session.user ? session.user : null;
    const changed = (u && u.id) !== (cloud.user && cloud.user.id);
    cloud.user = u;
    if (!u) setSync("");
    renderAccount();
    if (u && changed) setTimeout(async () => { await pull(); if (await linkPush(false)) refreshPushUi(); }, 0);
    if (changed) refreshPushUi();
  }
  // Only offer sign-in methods that are switched on in the Supabase project (Google needs extra setup there).
  async function showProviders() {
    try {
      const res = await fetch(`${CLOUD.url.replace(/\/+$/, "")}/auth/v1/settings`, { headers: { apikey: CLOUD.publishableKey } });
      if (!res.ok) return;
      const ext = (await res.json()).external || {};
      $("googleBtn").hidden = !ext.google;
      $("emailRow").hidden = ext.email === false;
    } catch (_) {}
  }
  async function initCloud() {
    if (!cloud.on) return;
    renderAccount();
    // A failed sign-in comes back as #error=…&error_description=… in the address.
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get("error_description")) { toast(`Sign-in didn't work: ${h.get("error_description").replace(/\+/g, " ")}`); history.replaceState(null, "", appUrl() + location.search); }
    if (!self.supabase) {
      await new Promise((res) => { const sc = document.createElement("script"); sc.src = "vendor/supabase-js-2.121.0.js"; sc.onload = res; sc.onerror = res; document.head.appendChild(sc); });
    }
    if (!self.supabase) { setSync("Couldn't load sign-in. Check your connection and reopen the app."); return; }
    // "implicit" so the emailed link works even when it opens in a different browser than the one you asked from.
    cloud.sb = self.supabase.createClient(CLOUD.url, CLOUD.publishableKey, { auth: { flowType: "implicit", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "radar-auth" } });
    showProviders();
    cloud.sb.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && !cloud.user) setTimeout(() => toast("Signed in. Your marks and notes now sync."), 300);
      onAuth(session);
    });
  }
  document.addEventListener("click", async (ev) => {
    if (!cloud.sb) { if (ev.target.closest("#googleBtn, #emailBtn")) toast("Sign-in is still loading. Try again in a moment."); return; }
    if (ev.target.closest("#googleBtn")) {
      const { error } = await cloud.sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: appUrl() } });
      if (error) toast(`Google sign-in isn't working: ${error.message}`);
      return;
    }
    if (ev.target.closest("#emailBtn")) {
      const email = $("signinEmail").value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast("Type your email address first."); $("signinEmail").focus(); return; }
      const b = $("emailBtn"); b.disabled = true;
      const { error } = await cloud.sb.auth.signInWithOtp({ email, options: { emailRedirectTo: appUrl() } });
      b.disabled = false;
      if (error) toast(/rate|limit|seconds/i.test(error.message) ? "Too many sign-in emails just now. Wait a minute and try again." : `Couldn't send the link: ${error.message}`);
      else { toast(`Sign-in link sent to ${email}. Open it on this device.`); setSync(""); }
      return;
    }
    if (ev.target.closest("#signOutBtn")) {
      await push(); await unlinkPush();
      await cloud.sb.auth.signOut();
      store.set("radar-cloud-user", null); store.set("radar-cloud-sync", null); store.set("radar-cloud-dirty", false);
      toast("Signed out. Your marks stay on this device."); refreshPushUi();
      return;
    }
    if (ev.target.closest("#deleteCloudBtn")) {
      if (!confirm("Delete the marks, notes and details saved in your account, and stop reminders on all your devices? What's on this device stays.")) return;
      const uid = cloud.user && cloud.user.id; if (!uid) return;
      clearTimeout(cloud.timer);
      const a = await cloud.sb.from("push_subscriptions").delete().eq("user_id", uid);
      const b = await cloud.sb.from("user_state").delete().eq("user_id", uid);
      if (a.error || b.error) { toast("Couldn't delete everything. Try again."); return; }
      await cloud.sb.auth.signOut();
      store.set("radar-cloud-user", null); store.set("radar-cloud-sync", null); store.set("radar-cloud-dirty", false);
      const known = store.get("radar-push-registered", null); if (known && known.cloud) store.set("radar-push-registered", null);
      toast("Deleted your synced data and signed out."); refreshPushUi();
    }
  });
  // Pick up changes made on your other devices when you come back to the app.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && cloud.user && Date.now() - cloud.lastPull > 60000) pull(); });
  window.addEventListener("online", () => { if (cloud.user && store.get("radar-cloud-dirty", false)) push(); });

  // ---- Boot ---------------------------------------------------------------
  render();
  load();
  loadJoy();
  initCloud();
  window.addEventListener("online", load);
  window.addEventListener("hashchange", () => {
    // A sign-in link opened in a tab that already had the app: reload so sign-in can finish.
    if (cloud.on && /(^|[#&])(access_token|error_description)=/.test(location.hash)) { location.reload(); return; }
    if (events.length) handleHash();
  });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") load(); });
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").then(refreshPushUi).catch(() => {});
    setupBackgroundReminders();
  } else {
    refreshPushUi();
  }
})();
