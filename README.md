# Event Radar

An installable web app (PWA) that lists hackathons, workshops, meetups and challenges a student in Kanyakumari can actually join: Tamil Nadu, Kerala and Bengaluru in depth, the rest of India, and online. It has a list view and a month calendar (event days plus registration deadlines), and every event can be added to Google Calendar.

**Live app:** https://jeevanxx.github.io/Event-Rader/

## How it works

- **Daily check.** Every morning Claude works through `SCOUT_CHECKLIST.md` (all of Tamil Nadu and Kerala, Bengaluru, online), verifies each event on its source pages, re-checks existing events, updates `data/events.json` and logs what was covered in `data/coverage.json`.
- **Automatic check (free, no AI).** Every day from about 3:47 AM IST (GitHub may start it a few hours late) the `Daily automatic event check` workflow runs `scripts/auto-scout.mjs` on GitHub Actions. It reads structured listings from Unstop, Devfolio, Hack2Skill, Luma, Knowafest, Eventopia and India Hackathons, keeps hackathons, workshops, meetups and tech competitions across India and online (plus anything at Joy University; far-away events are capped and ranked lower), and refreshes `data/joy.json` from Joy University's events page. These cards are tagged *Auto-found*. It keeps working even without Claude.
- **App.** A static PWA on GitHub Pages reads `data/events.json`. It works offline with the last saved list. Interested / Registered / Skipped marks are saved on each device.
- **Notifications.** When `data/events.json` changes, the `Send event alerts` workflow works out what's new, changed or closing soon and sends one Web Push alert to every registered device.
- **Search.** The search bar above the filters narrows the list and the calendar as you type. It looks at the title, type, topic, city, venue, organizer, summary, cost, eligibility, prizes and perks. Every word you type has to match (for example `ai chennai free`), and it works together with the place and tab filters. Press Esc to clear it, or open the app with `?q=hackathon` to start with a search.
- **Ask before registering.** The app shows a *Register for these?* box with up to 5 open events whose fit score is 60 or more (you can change this in **My details**). Nothing happens until you answer. **Yes** opens the event's registration page, copies your saved details (name, email, phone, college, course, city; kept only on your device) so you can paste them into the form, and moves the event to Registered. **No** skips it. **Not now** hides it from the box. Push alerts with a good new event get **Register…** and **Skip** buttons; **Register…** opens the app and asks again before anything happens. The app can't fill in or submit forms on other sites for you.
- **Registering a device.** Tapping **Turn on alerts** creates a push subscription, encrypts it with the repo's public key, and opens a prefilled `push-subscribe` issue. The `Register device for alerts` workflow decrypts it, sends a test alert and labels the issue. Closing the issue turns alerts off for that device.

## Event fields

`id, title, kind, start, end, deadline, city, region (kanyakumari | tamilnadu | kerala | bangalore | india | online), mode, venue, address, organizer, cost, team, eligibility, prizes, theme, perks, bring, summary, warning, url, sources[], verifiedAt, fit, fitReason, isNew, added`

## Secrets

`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `SUB_PRIVATE_KEY` (RSA private key that decrypts device codes).
