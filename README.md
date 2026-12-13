# ทริปแท็บ · Trip Tab

> Split trip expenses with friends without the spreadsheet. Snap the bill, let AI split it, and see who still owes you, all next to your day-by-day travel plan.

<!-- Add the live demo link here once a demo account is ready: **🔗 Live demo:** https://… -->

Built end to end by a product manager with [Claude](https://claude.ai) as coding partner

<!-- Add 3–4 screenshots or a GIF: balance ledger · scan-a-bill flow · itinerary map · card payouts -->

---

## 📌 The problem

On group trips, one person usually pays for everything (hotel, tours, dinners on their credit card) and chases friends for the money afterwards. In practice, that means:

- A messy chat thread of photos, totals and "did you pay me yet?"
- Splitting a long bill item by item, sometimes in a foreign currency
- Losing track of partial transfers, bank slips and which card to pay off
- The trip plan living in a different app from the money

## 👥 Who it's for

- **The organizer** who fronts the money and needs to know who owes what
- **Friends** who just want to see their share, pay it, and tick it off

## 💡 What it does

| Feature | How it works |
| --- | --- |
| 🧾 **Scan a bill with AI** | Snap a receipt. Claude reads the shop, line items and total, converts the currency, and lets you assign each item (or part of one) to friends, with discounts spread fairly |
| 📒 **Balance ledger** | One row per friend: what they owe, what's paid, and the items behind the number |
| 💸 **Partial payments & slips** | Friends can pay in instalments and attach bank-slip images |
| 💳 **Card payouts** | See which credit card to pay, how much, and how much to keep as cash |
| 🗺 **Itinerary map** | Plan each day on Google Maps, attach tickets and PDFs to places, mark stops that belong to a tour |
| 🔗 **Invite link** | Friends join with one link and sign in with Google or an email magic link |

## 🧭 Key product decisions

- **Trust is enforced by the database, not the UI.** Only the owner edits a trip, and only a friend (or the owner) can mark that friend's share as paid. Postgres row-level security enforces this.
- **Bill scanning is its own journey** (shoot → who had what → confirm amounts → expense), not a field on a form, because that's how people actually split a dinner bill.
- **A ledger, not a dashboard of cards.** The question users ask is "who still owes me?", so the main screen answers that.
- **Friends exist before they sign up.** The organizer can add friends as placeholders and link them to real accounts later, so the trip can start before everyone joins.

## 📈 Outcome

<!-- Replace with your real numbers -->
- Used on **[X] real trips** with **[Y] friends**, tracking **[Z] THB** in shared expenses
- Shipped **65 iterations** in about 3 months (Sep–Dec 2026)

## 🛠 Built with

React (Vite) · Supabase (Postgres, row-level security, realtime, storage, auth) · Claude API (bill scanning) · Google Maps JavaScript & Places API · Vercel

Built with AI-assisted development: every commit was pair-programmed with Claude. I set the product direction, UX and acceptance criteria, and Claude helped write and review the code.

---

## 🚀 Run it yourself

The full setup guide (Supabase, sign-in, Google Maps, Claude API key, local dev, Vercel deploy) is in [**SETUP.md**](SETUP.md).
