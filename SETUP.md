# Trip Tab · Setup & deployment guide

How to run Trip Tab yourself: Supabase, sign-in, Google Maps, local dev and Vercel deploy. For what the app is and why it exists, see the [README](README.md).

## How access works

| Action | Who can do it |
| --- | --- |
| Create / rename / delete a trip, add / remove friends, add / edit / delete items | The **trip owner** (whoever created that trip) |
| Mark a payment line paid / unpaid | The **owner**, or the **friend that line belongs to** — nobody else |

Everyone signs in (Google or an emailed magic link). A friend joins a trip by
opening an **invite link** the owner copies for them. These rules are enforced by
the database (Postgres row-level security + a couple of `security definer`
functions in `supabase/schema.sql`), not just the UI.

---

## 1. Prerequisites

- **Node.js 18+** — check with `node -v`. If you don't have it: `brew install node`
  (macOS) or grab it from <https://nodejs.org>.
- A free **Supabase** account — <https://supabase.com>.

## 2. Create the Supabase project

1. In the Supabase dashboard, **New project**. Pick a name, a strong database
   password, and a region near you. Wait ~2 minutes for it to provision.
2. Go to **SQL Editor** → **New query**, paste the entire contents of
   [`supabase/schema.sql`](supabase/schema.sql), and click **Run**. You should see
   "Success. No rows returned". (It's safe to re-run later if you change it.)
3. Click the **Connect** button (top of the dashboard) → **App Frameworks** tab →
   framework **React**, variant **Vite**. It shows a `.env` snippet — copy it with
   the copy icon. You get:
   - `VITE_SUPABASE_URL` → `https://<project-ref>.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` → starts `sb_publishable_...`
     (older projects call this `VITE_SUPABASE_ANON_KEY`, starting `eyJ...` — this
     app accepts either variable name).

## 3. Turn on sign-in methods

In the Supabase dashboard → **Authentication → Sign In / Providers**:

- **Email** — enable it. (Magic links work out of the box on the free tier, with a
  low daily email cap. For real use, add an SMTP provider under
  *Authentication → Emails*.)
- **Google** — toggle on, then follow Supabase's prompt to create OAuth
  credentials in the [Google Cloud console](https://console.cloud.google.com/apis/credentials):
  - Authorized redirect URI: `https://<your-project-ref>.supabase.co/auth/v1/callback`
  - Paste the Client ID + Client secret back into Supabase.

In **Authentication → URL Configuration**, set:

- **Site URL**: `http://localhost:5173` for now (change to your real domain after
  deploying).
- **Redirect URLs**: add both `http://localhost:5173/**` and, later,
  `https://your-domain.com/**`.

## 4. Turn on the itinerary map (Google Maps)

The **แผนเที่ยว** (itinerary) tab pins places per day on a Google Map. It needs
its own API key:

1. In [Google Cloud Console](https://console.cloud.google.com), create/select a
   project, then **Billing** → link a payment method (required to use the API at
   all, but everyday personal use stays well within the **$200/month free
   credit** — practically $0).
2. **APIs & Services → Library** → enable **Maps JavaScript API** and
   **Places API (New)** (not the older "Places API" — the itinerary tab's
   search box uses the new `PlaceAutocompleteElement`, which specifically
   needs the "(New)" one; enabling can take a couple of minutes to propagate).
3. **APIs & Services → Credentials → Create credentials → API key.** Restrict it:
   - **Application restrictions → HTTP referrers**: `http://localhost:5173/*`,
     and your production domain once deployed.
   - **API restrictions**: limit to the two APIs above (Maps JavaScript API,
     Places API (New)).
4. Optional but recommended: **Billing → Budgets & alerts** → set a small budget
   alert as a tripwire.
5. Add the key to `.env.local` as `VITE_GOOGLE_MAPS_API_KEY`.

Without this key, the itinerary tab shows a setup notice instead of the map —
the rest of the app (expenses) works fine regardless.

## 4b. Turn on bill scanning (Claude API)

The **scan a bill** flow sends a receipt photo to Claude through the serverless
function `api/scan-receipt.js`. It needs a Claude API key from the
[Claude Console](https://console.anthropic.com):

- Add it as `ANTHROPIC_API_KEY` in the **Vercel project's environment variables**.
  It is server-only: never prefix it with `VITE_`, or it would ship to the browser.
- The function only answers signed-in users (it checks their Supabase token).
  Anyone can sign up, though, so set a spending limit in the Claude Console.

Without this key, everything else works; only bill scanning fails.

## 5. Run it locally

```bash
cd trip-tab-app
cp .env.example .env.local      # then edit .env.local with the values from steps 2 and 4
npm install                     # dependencies are already vendored, but this is safe to run
npm run dev
```

Open <http://localhost:5173>, sign in, and create your first trip.

> If `npm install` / `npm run dev` fails with an **esbuild** error ("you installed
> esbuild for another platform"), your npm blocked its install script. Fix it with
> `npm rebuild esbuild` (or `node node_modules/esbuild/install.js`), then retry.

## 6. Deploy (Vercel)

1. Push this folder to a GitHub repo.
2. In [Vercel](https://vercel.com): **New Project** → import the repo. Framework
   preset **Vite** is detected automatically (`vercel.json` handles SPA routing).
3. Add the environment variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`,
   `VITE_GOOGLE_MAPS_API_KEY`) in the Vercel project settings.
4. Deploy. Then go back to Supabase → **Authentication → URL Configuration** and
   set the **Site URL** / **Redirect URLs** to your new Vercel domain — and add
   the new domain to the Google Maps API key's HTTP referrer restrictions.

Netlify works the same way — `public/_redirects` is already included for it.

---

## Project layout

```
supabase/schema.sql      one-shot database setup: tables, RLS policies, RPCs
src/
  supabaseClient.js      reads the two env vars, creates the client
  auth.jsx               session provider + useAuth()
  App.jsx                routes: /login, /join/:token, /
  pages/
    Login.jsx            Google + email magic link
    JoinTrip.jsx         redeems an invite token, then redirects into the trip
    Home.jsx             data loading, realtime, and every mutation
  components/
    TripView.jsx         the trip screen (tiles, balances, item list)
    ExpenseForm.jsx      add / edit an item, equal or custom split
    Toasts.jsx           transient messages
  i18n.js                every Thai string in one place
  lib/                   money formatting, equal-split math
```

## Notes & limits

- **Payments identify the friend by their linked account.** A friend must open
  their invite link and sign in once; after that their chip is the only payment
  line they can tick. Before they link, the owner can still tick it for them.
- **Editing an item** keeps the "paid" state for friends who stay on it.
- **Realtime**: open tabs refresh automatically on changes (and on window focus).
- This app stores only names and amounts you enter — no card numbers, no real
  payments. Settling up happens however you already do it (cash, PromptPay, etc.).

## Partial payments & bank slips

Friends can pay a share back in instalments. Each transfer is stored in `share_payments`
(optionally with a slip image in the private `slips` Storage bucket); a share counts as
settled once its payments cover it. Re-run `supabase/schema.sql` after pulling this change:
it creates the table, the `record_payments` / `delete_payment` functions and the `slips`
bucket with trip-member-only read/insert policies. Shares that were already marked paid are
migrated to one full payment each.
