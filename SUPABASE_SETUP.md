# Turning on accounts (Supabase)

Event Radar works without this. Setting it up adds:

- **Sign-in** with Google or an emailed link.
- **Sync:** your marks, notes and details follow you to every device.
- **Personal reminders:** every morning (about 7:47 AM IST) a phone notification for events you marked *Registered* that start today or tomorrow, and *Interested* events whose registration closes today or tomorrow. Works on any phone or computer that turned on alerts, not just Android.
- **Alerts without GitHub:** when you're signed in, *Turn on alerts* saves the device to your account instead of opening a GitHub issue.

Until `config.js` has your project's URL and key, none of this shows up and the app works exactly as before.

Supabase's dashboard changes now and then, so a menu below may have a slightly different name.

## 1. Create the project (about 3 minutes)

1. Sign in at [supabase.com](https://supabase.com) and create a **New project**.
2. Name it `event-radar`, set a database password (save it somewhere; the app doesn't need it), and pick the region closest to you (Mumbai is closest to Kanyakumari).
3. Wait until the project says it's ready.

## 2. Create the tables

1. Open **SQL Editor** and start a new query.
2. Paste everything from [`supabase/schema.sql`](supabase/schema.sql) and press **Run**.
3. It should finish without errors. It's safe to run again later.

This makes two tables, `user_state` (marks, notes, details) and `push_subscriptions` (devices for alerts). Row level security is on, so each person can only read and change their own rows.

## 3. Tell Supabase where the app lives

**Authentication → URL Configuration**

- **Site URL:** `https://jeevanxx.github.io/Event-Rader/`
- **Redirect URLs:** add `https://jeevanxx.github.io/Event-Rader/`

Without this, sign-in links send people to the wrong place.

## 4. Email link sign-in

Email sign-in is on by default (**Authentication → Sign In / Providers → Email**). Supabase's built-in email service only sends a few emails per hour. That's fine for you and some friends. If more people use the app, set up your own email sender (custom SMTP) in the same area.

## 5. Google sign-in (about 15 minutes)

1. In Supabase, open **Authentication → Sign In / Providers → Google** and copy the **Callback URL** it shows. It looks like `https://<your-project>.supabase.co/auth/v1/callback`.
2. In the [Google Cloud Console](https://console.cloud.google.com/):
   1. Create a project (or pick one).
   2. Go to **APIs & Services → OAuth consent screen**, choose **External**, and fill in the app name (Event Radar) and your email.
   3. Go to **APIs & Services → Credentials → Create credentials → OAuth client ID**, and choose **Web application**.
   4. Under **Authorized redirect URIs**, paste the Callback URL from Supabase.
   5. Create it, then copy the **Client ID** and **Client secret**.
3. Back in Supabase on the Google provider page, turn it on, paste the Client ID and Client secret, and save.

While the Google consent screen is in *Testing* mode, only the Google accounts you add as test users can sign in. Publish it when you want anyone to be able to sign in.

## 6. Connect the app

In Supabase, open **Project Settings → API Keys** (the Project URL is under **Data API** or on the project's home page). Copy:

- the **Project URL** (`https://xxxx.supabase.co`)
- the **publishable key** (starts with `sb_publishable_`; older projects call it the `anon` public key, which starts with `eyJ`)

Put them in [`config.js`](config.js), or send them to Claude to do it. Both are meant to be public.

**Never** put the **secret** key (`sb_secret_…`) or the `service_role` key in `config.js` or in chat. It can read everyone's data.

## 7. Let the daily jobs reach Supabase

In GitHub, open the repo's **Settings → Secrets and variables → Actions → New repository secret** and add:

| Name | Value |
|---|---|
| `SUPABASE_URL` | your Project URL |
| `SUPABASE_SECRET_KEY` | the **secret** key (`sb_secret_…`, or the older `service_role` key) |

These let *Send personal reminders* (daily) and *Send event alerts* (when events change) reach devices saved to accounts. To try reminders right away, open **Actions → Send personal reminders → Run workflow**.

## Notes

- **Free plan:** Supabase may pause free projects that aren't used for a while. Check its current terms. If the project pauses, sign-in and sync stop until you resume it in the dashboard; the app itself keeps working on each device.
- **Privacy:** synced details (name, phone, email, college) are stored in your Supabase project. Anyone can remove theirs with **My details → Delete my synced data**.
- **Devices registered through GitHub** keep working. If you sign in on the same device, it isn't sent the same alert twice.
