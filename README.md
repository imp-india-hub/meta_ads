# Ad Bench — self-serve Meta campaign launcher

A small local web app for your own ad account. Fill in a form (or pick a saved
template), hit **Assemble & create**, and it builds a full Campaign → Ad Set →
Creative → Ad on Meta (Facebook/Instagram) via the Marketing API — no clicking
through Ads Manager by hand.

**Safety rail:** everything is created in `PAUSED` status. Nothing ever goes
live on its own — you review it in Ads Manager (or the Campaigns tab here) and
flip it to Active yourself.

Built against **Marketing API v26.0** (current as of August 2026).

---

## 1. Get Meta API access (one-time setup, ~15–20 min)

1. **Create a Meta developer app**
   Go to [developers.facebook.com/apps](https://developers.facebook.com/apps) →
   *Create App* → choose type **Business**. Add the **Marketing API** product to it.

2. **Get a System User access token** (do this, not a personal user token —
   it doesn't expire every 60 days)
   - In [Meta Business Settings](https://business.facebook.com/settings) → *Users → System Users* → *Add* → create one with **Admin** access.
   - Assign it your ad account and your Facebook Page (Business Settings → Ad Accounts / Pages → Assign Users → your system user).
   - Back on the system user, click **Generate New Token**, pick your app, and grant these scopes: `ads_management`, `ads_read`, `business_management`, `pages_read_engagement`, `pages_manage_ads`, `pages_show_list`.
   - Copy the token — this is your `META_ACCESS_TOKEN`. System user tokens don't auto-expire the way user tokens do, but treat it like a password.

3. **Find your Ad Account ID**
   Ads Manager → Account overview, or Business Settings → Ad Accounts. It looks like `123456789012345` (this app adds the `act_` prefix for you).

4. **Find your Page ID**
   Your Facebook Page → About, or Business Settings → Pages. Ads are published as this Page.

5. *(Optional)* **Instagram actor ID** if you want the same ads to run on
   Instagram as a specific IG account: Business Settings → Instagram Accounts.

6. **App Review** — while your app is in Development Mode, tokens from admins/
   system users on the app work fine for your own ad account. You only need
   Meta's App Review if you'll run this against ad accounts you don't own.

---

## 2. Install & configure

```bash
cd meta-ads-automator
npm install
cp .env.example .env
```

Open `.env` and fill in `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID`, `META_PAGE_ID`
(and `META_INSTAGRAM_ACTOR_ID` if using one).

## 3. Run it

```bash
npm start
```

Open **http://localhost:3000**.

---

## Using it

- **Launch tab** — fill in campaign name/objective/budget, audience (countries,
  age, gender, interests), and creative (image, headline, primary text,
  destination URL, CTA). Click **Assemble & create** — the launch-sequence
  panel lights up each step as the API calls complete. Check "Save as
  template" to reuse the same setup later.
- **Templates tab** — reuse or delete saved setups. Templates are stored in
  `templates/templates.json` (local file, not synced to Meta).
- **Campaigns tab** — lists what's actually in your ad account right now, with
  a one-click Pause/Activate toggle per campaign.

## What it doesn't do

- It doesn't pick winning creative, write ad copy, or optimize spend for you —
  it automates the *setup* step, not judgment calls. You still decide what to
  test and when to scale a campaign.
- It creates one ad per ad set (the common "one template → one campaign" case).
  Multiple ads per ad set (for A/B creative testing) would need a small
  extension to `/api/launch` in `server.js`.
- Budgets are set at the ad-set level (`daily_budget`). Campaign Budget
  Optimization (budget at the campaign level) isn't wired up, but the API call
  in `lib/metaApi.js` → `createCampaign` is where you'd add it.

## Files

```
server.js              Express routes (templates, image upload, launch, campaign status)
lib/metaApi.js          All Marketing API calls live here
lib/templateStore.js    Simple JSON-file template storage
public/                 Dashboard UI (no build step — plain HTML/CSS/JS)
templates/templates.json  Where saved templates persist
.env.example            Credentials template — copy to .env
```

## Troubleshooting

- **"Invalid parameter — You must specify ... field ... " errors** — Meta
  periodically adds new required fields to campaign/ad set creation (recent
  examples: `is_adset_budget_sharing_enabled` on the campaign,
  `targeting_automation.advantage_audience` on the ad set — both already
  handled in `lib/metaApi.js`). If you hit a new one, the error message
  usually tells you the exact field name and expected value — add it to the
  relevant function in `lib/metaApi.js` the same way.
- **"Missing required environment variables"** — you haven't filled in `.env`,
  or the server wasn't restarted after editing it.
- **Graph API error about permissions** — your system user token is probably
  missing a scope, or isn't assigned to that ad account/Page in Business Settings.
- **"Ad account is unable to make this API call" / spending limit errors** —
  new ad accounts sometimes need a verified payment method and a small manual
  campaign in Ads Manager first before the API will accept campaigns.
- Meta deprecates API versions on a rolling schedule — if calls start failing
  with a version error, bump `META_API_VERSION` in `.env` to the current
  version listed at [developers.facebook.com/docs/graph-api/changelog](https://developers.facebook.com/docs/graph-api/changelog).


## Deploying on Vercel

1. Push the folder to a Git repo and import it in Vercel (no build settings needed; Vercel detects `server.js`).
2. In **Project Settings → Environment Variables** add: `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID`, optionally `META_PAGE_ID`, `META_API_VERSION`, and **`APP_PASSWORD`** (required on Vercel — the app refuses to serve API calls without it, because anyone with your URL could otherwise launch ads on your account).
3. **Redeploy after any environment variable change** — Vercel only applies new values to new deployments.
4. Open the site; the browser asks for a password (username can be anything).

Limits on Vercel:
- Saved templates live in `/tmp` and disappear on redeploy or cold start.
- Image uploads are capped at about 4 MB (Vercel's request size limit).
- A Graph Explorer token lasts only 1–2 hours; the Access Token Debugger's "Extend Access Token" button gives about 60 days.
