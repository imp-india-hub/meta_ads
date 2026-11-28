require("dotenv").config();
const express = require("express");
const multer = require("multer");
const QRCode = require("qrcode");
const path = require("path");
const crypto = require("crypto");
const meta = require("./lib/metaApi");
const templateStore = require("./lib/templateStore");

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024 } });

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// ---- Password protection ----
// This app holds your Meta access token and can launch campaigns, so a public
// URL (e.g. on Vercel) must be protected. Set APP_PASSWORD; username can be anything.
app.use("/api", (req, res, next) => {
  const pw = process.env.APP_PASSWORD;
  if (!pw) {
    if (process.env.VERCEL) {
      return res.status(503).json({
        error: "APP_PASSWORD is not set. Add it in Vercel > Project Settings > Environment Variables, then redeploy.",
      });
    }
    return next(); // local use without a password is fine
  }
  const [scheme, encoded] = (req.headers.authorization || "").split(" ");
  if (scheme === "Basic" && encoded) {
    const decoded = Buffer.from(encoded, "base64").toString();
    const supplied = Buffer.from(decoded.slice(decoded.indexOf(":") + 1));
    const expected = Buffer.from(pw);
    if (supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected)) {
      return next();
    }
  }
  res.set("WWW-Authenticate", 'Basic realm="Ad Bench"');
  res.status(401).json({ error: "Authentication required." });
});

// ---- Templates ----

app.get("/api/templates", (req, res) => {
  res.json(templateStore.all());
});

app.post("/api/templates", (req, res) => {
  const saved = templateStore.save(req.body);
  res.json(saved);
});

app.delete("/api/templates/:id", (req, res) => {
  templateStore.remove(req.params.id);
  res.json({ ok: true });
});

// ---- Image upload (returns an image_hash to attach to a template) ----

app.post("/api/upload-image", upload.single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No image file provided." });
    const hash = await meta.uploadImage({ buffer: req.file.buffer, filename: req.file.originalname });
    res.json({ imageHash: hash });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---- QR code generator (Facebook review link / Instagram profile link) ----

app.get("/api/qr", async (req, res) => {
  try {
    const url = String(req.query.url || "");
    if (!/^https:\/\/(www\.)?(facebook|instagram)\.com\//i.test(url)) {
      return res.status(400).json({ error: "Only facebook.com or instagram.com links are allowed." });
    }
    const dataUrl = await QRCode.toDataURL(url, { width: 700, margin: 2, errorCorrectionLevel: "H" });
    res.json({ dataUrl, url });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---- Pages (requires pages_show_list permission on the token) ----

app.get("/api/pages", async (req, res) => {
  try {
    res.json(await meta.listPages());
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---- Launch a campaign from a template ----
// Creates Campaign -> Ad Set -> Ad Creative -> Ad, all in PAUSED status.
// You review and activate manually in Ads Manager or via /api/campaigns/:id/status.

app.post("/api/launch", async (req, res) => {
  const t = req.body;
  const log = [];

  // Validate everything up front — fail fast with one clear message instead
  // of creating a half-finished campaign and dying on step 2 or 3.
  const problems = [];
  if (!t.campaignName || !t.campaignName.trim()) problems.push("Campaign name is required.");
  if (!t.objective) problems.push("Objective is required.");
  const budget = Number(t.dailyBudget);
  if (!t.dailyBudget || Number.isNaN(budget) || budget <= 0) {
    problems.push("Daily budget must be a positive number.");
  }
  if (!t.linkUrl || !/^https?:\/\//i.test(t.linkUrl)) {
    problems.push("Destination URL must be a valid http(s) link.");
  }
  if (!t.headline || !t.headline.trim()) problems.push("Headline is required.");
  if (!t.primaryText || !t.primaryText.trim()) problems.push("Primary text is required.");
  if (!t.imageHash) problems.push("An image must be uploaded before launching.");
  if (!t.targeting || !t.targeting.geo_locations || !t.targeting.geo_locations.countries?.length) {
    problems.push("At least one target country is required.");
  }
  if (!t.pageId && !process.env.META_PAGE_ID) {
    problems.push("Select a Page (or set META_PAGE_ID in .env).");
  }
  if (problems.length) {
    return res.status(400).json({ ok: false, log, error: problems.join(" ") });
  }

  try {
    log.push("Creating campaign...");
    const campaign = await meta.createCampaign({
      name: t.campaignName.trim(),
      objective: t.objective,
      specialAdCategories: t.specialAdCategories || [],
    });
    log.push(`Campaign created: ${campaign.id}`);

    log.push("Creating ad set...");
    const adset = await meta.createAdSet({
      campaignId: campaign.id,
      name: `${t.campaignName.trim()} - Ad Set`,
      dailyBudgetCents: Math.round(budget * 100),
      optimizationGoal: t.optimizationGoal,
      billingEvent: t.billingEvent,
      startTime: t.startTime,
      endTime: t.endTime,
      targeting: t.targeting,
    });
    log.push(`Ad set created: ${adset.id}`);

    log.push("Creating ad creative...");
    const creative = await meta.createAdCreative({
      name: `${t.campaignName} - Creative`,
      primaryText: t.primaryText,
      headline: t.headline,
      description: t.description,
      imageHash: t.imageHash,
      linkUrl: t.linkUrl,
      callToAction: t.callToAction,
      pageId: t.pageId,
    });
    log.push(`Creative created: ${creative.id}`);

    log.push("Creating ad...");
    const ad = await meta.createAd({
      name: `${t.campaignName} - Ad`,
      adsetId: adset.id,
      creativeId: creative.id,
    });
    log.push(`Ad created: ${ad.id}`);

    res.json({
      ok: true,
      log,
      campaignId: campaign.id,
      adsetId: adset.id,
      creativeId: creative.id,
      adId: ad.id,
      manageUrl: `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${meta.actId().replace("act_", "")}`,
    });
  } catch (err) {
    res.status(400).json({ ok: false, log, error: err.message });
  }
});

// ---- Campaign listing / status control ----

app.get("/api/campaigns", async (req, res) => {
  try {
    res.json(await meta.listCampaigns());
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/campaigns/:id/status", async (req, res) => {
  try {
    const data = await meta.setCampaignStatus(req.params.id, req.body.status);
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Meta Ads Automator running at http://localhost:${PORT}`);
  });
}

module.exports = app; // Vercel runs the exported Express app
