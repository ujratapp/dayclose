# DayClose — Setup guide (Phase 1)

DayClose is a single app that runs on Android phones **and** on the desktop.
The phone app opens the latest version from your website every time, so **updates never need a reinstall**.

```
dayclose-app/
├── app/                 ← the app (upload this folder's contents to the website)
│   ├── config.js        ← Supabase URL + publishable key (already filled in)
│   ├── index.html, app.js, styles.css, sw.js, manifest.webmanifest, icons/
└── supabase/
    ├── 01_schema.sql    ← tables, rules, matching logic
    └── 02_seed.sql      ← outlets, categories, buttons (from your test entry)
```

---

## Step 1 — Database (Supabase, 5 minutes)

1. Open your **DayClose** project in Supabase (yrqvvtnrxecrogtadbqw).
2. Left menu → **SQL Editor** → **New query**.
3. Open `supabase/01_schema.sql`, copy everything, paste, press **Run**. It should say *Success*.
4. New query again → paste `supabase/02_seed.sql` → **Run**.
5. Left menu → **Authentication** → **Sign In / Providers** (on some screens just **Providers**) → **Email**:
   turn **OFF "Confirm email"** → Save. (Staff log in with an ID + PIN, not a real email.)

## Step 2 — Put the app online (GitHub Pages, free)

1. On GitHub (account **ujratapp**) → **New repository** → name it `dayclose` → **Public** → Create.
2. Click **uploading an existing file** → drag in **everything inside the `app` folder**
   (index.html, app.js, styles.css, config.js, sw.js, manifest.webmanifest and the 3 icon-*.png files) → **Commit changes**.
3. Repository → **Settings** → **Pages** → Source: *Deploy from a branch* → Branch: `main` / `(root)` → Save.
4. After 1–2 minutes the app is live at: **https://ujratapp.github.io/dayclose/**

## Step 3 — First login (you become Owner)

1. Open https://ujratapp.github.io/dayclose/ on your phone or computer.
2. Tap **First time? Create account** → your name, a Login ID (e.g. `owner`) and a 6-digit PIN.
   The **first account ever created becomes the Owner** automatically.
3. Go to **Settings → People → + Add staff login**: create one for each Camp and Kondhwa cashier
   (e.g. `camp1`, `kondhwa1`), choose their outlet. Give them the ID + PIN.
   Add your partner/accountant the same way with role *Central manager* or *Owner*.
4. **Wallet** tab → tap Camp / Kondhwa → enter the money you have issued to their wallets.
5. On the first day, open each outlet's **Match** screen and tap **Opening cash ✎** to set today's cash in the drawer.
   After that it carries forward by itself.

## Step 4 — Android app (APK) for staff phones

1. Go to **https://www.pwabuilder.com** → paste `https://ujratapp.github.io/dayclose/` → **Start**.
2. **Package for stores** → **Android** → **Generate package** → Download the ZIP.
3. Inside the ZIP:
   - the `.apk` file → send it on WhatsApp to staff; they install once (allow "Install unknown apps").
   - the **signing key** + `signing-key-info.txt` → **keep these safe** (Google Drive). You only need them if you ever rebuild the APK.
4. Optional, for a cleaner look without the browser bar: PWABuilder's download includes an `assetlinks.json`.
   Create a folder `.well-known` in the GitHub repo and upload that file into it.

**Updates:** when I change the app, you only replace the files in the GitHub repo. Every phone gets the new version
the next time the app is opened. No reinstall.

**Desktop:** open the same link in Chrome or Edge → click the **Install** icon in the address bar → DayClose opens like a normal program.

---

## How staff use it (Camp, Kondhwa)

1. Open DayClose → today's chat opens.
2. Tap a button (Staff Milk, Shop Veg, Bun…) → type the amount → **Cash** or **Wallet** → **Add**.
3. Sales: **Cash** (cash in hand after paying expenses), **Online / PP**, **Ownly**, **Cancel bill**, **Staff food (comp)**.
4. Something new? Tap **+** (or type "100 marker", or tap the mic and speak) → the app suggests the category → **Add**.
   It becomes a button for next time.
5. Wrong entry? Tap it → change or delete.
6. End of day: **Close Day** → check totals → **Send to manager**.
7. If the manager's match finds a difference, a message appears: *"₹300 Short"*. Add the missing entry → **Resend**.

## How the manager uses it

- **Today**: one tile per outlet. For an outlet that has closed its day, open its tile → type the **Petpooja total** → **Match**.
  - The result is sent to the outlet's chat automatically (and you can share it on WhatsApp).
  - Fix categories of new items from the list (the dropdown on each expense).
  - **Lock day** when it is final (a difference you accept stays in the reports).
- **Wrapstick / QSR**: open the tile → you enter the entries yourself in the same chat screen → **Match**.
- **Reports**: any date range, any outlet → expenses by category, Short/Excess, every day's match →
  **Excel (CSV)** downloads of days and of every entry.
- **Settings**: buttons, categories, parties/suppliers, staff logins, and the option
  "Petpooja total includes complimentary bills" (leave OFF if Petpooja's sales total doesn't count them).

## The matching rule used

```
Petpooja should show = Cash in hand (after expenses) + Cash expenses + Online + Ownly + Cancelled bills
Difference           = Petpooja − that total      →  + Short,  − Excess
Closing cash         = Opening cash + Cash in hand (after expenses)   → becomes tomorrow's opening
Wallet balance       = money issued − wallet payments
```

## Good to know

- **No internet?** Entries are kept on the phone (⏳) and sent automatically when the internet returns.
- **Alerts**: each phone taps *Turn on alerts* once (staff: ⚙ menu; manager: Settings → Options).
  Alerts pop up while the app is open (with a sound/vibration). Alerts when the app is closed need push notifications,
  which come in a later phase — until then, keep using WhatsApp share from the Match screen for urgent ones.
- **Voice**: works in the installed app and in Chrome; on other browsers, use the keyboard's 🎤.
- **Forgotten PIN**: Supabase → Authentication → Users → delete that user → create the login again in Settings → People.
- **Security**: only the *publishable* key is in the app. Never put the *secret / service_role* key anywhere in these files.

## Coming next
- **Phase 2**: Store as its own unit, Restokk/Tally invoices posted to each outlet automatically, month-end stock count.
- **Phase 3**: UJRAT salaries, full outlet P&L with PDF, combined owner P&L.
- **Phase 4**: Petpooja API (automatic sales), if Petpooja gives access.

---

## Bill photo scanning (v1.2)

Staff can attach a bill photo to any expense (📷 button in the entry window). The app sends it to Google Gemini,
which reads the party, items, quantities, rates and total. If the photo is blurry, dark or cut off, the app asks for a retake.
Items and prices are saved in the database (tables `bills`, `bill_items`) and the photo in private storage (`bills` bucket).
Reports → "Bill items & prices → Excel" downloads every item line with its rate.

One-time setup:
1. Supabase → SQL Editor → run `supabase/03_bills.sql`.
2. Get a free Gemini key: https://aistudio.google.com/apikey → Create API key → copy it.
3. Supabase → Edge Functions → Deploy a new function → Via Editor → name it `read-bill` →
   replace the sample code with `supabase/functions/read-bill/index.ts` → Deploy.
4. Supabase → Edge Functions → Secrets → add `GEMINI_API_KEY` = your key → Save.
   (Optional: `GEMINI_MODEL` to choose another model; default is `gemini-flash-latest`.)
5. Upload the new `app.js`, `styles.css`, `sw.js` to GitHub.

Note: on Gemini's free tier, Google may use the photos to improve its products. Turning on billing in Google AI Studio
stops that and costs only a few paise per bill.

---

## Stock count + price list (v1.3)

- **Staff**: ⋮ menu → **Stock count** (also a banner on the last/first day of the month). Type quantities only, then **Submit**.
  Staff never see prices or values.
- **Manager**: **Stock** tab → tap an outlet → see value per line and total; tap a line's amount to fix a rate;
  **Lock** when final; Excel (CSV).
- **Prices** (per price group; Camp + Kondhwa share **PUNE**):
  1. **Store** — Restokk/Tally bills to that outlet's party, latest rate in the last 120 days (button "Update Store prices from Restokk").
  2. **Invoice** — local supplier bill photos (Stock → Scan supplier invoices), read by Gemini.
  3. **Manual** — Stock → price group → edit.
  The newest price wins.

Setup:
1. DayClose Supabase → SQL Editor → run `supabase/03_bills.sql`, then `supabase/04_stock.sql`.
2. **Restokk** Supabase → SQL Editor → run `restokk/25_update_dayclose_prices.sql` → copy the key it shows.
3. Upload the new app files to GitHub.
4. DayClose → Stock → **Restokk link setup** → paste key → choose the Tally party for each outlet (Camp and Kondhwa: the Pune party).
5. For invoice photos: Gemini key + `read-bill` function (see "Bill photo scanning" above).
