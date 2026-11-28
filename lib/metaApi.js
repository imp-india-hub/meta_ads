const axios = require("axios");

const API_VERSION = process.env.META_API_VERSION || "v26.0";
const BASE_URL = `https://graph.facebook.com/${API_VERSION}`;

function requireEnv() {
  const missing = ["META_ACCESS_TOKEN", "META_AD_ACCOUNT_ID"].filter(
    (key) => !process.env[key]
  );
  if (missing.length) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}. Copy .env.example to .env and fill them in.`
    );
  }
}

function actId() {
  const raw = process.env.META_AD_ACCOUNT_ID;
  return raw.startsWith("act_") ? raw : `act_${raw}`;
}

function client() {
  requireEnv();
  return axios.create({
    baseURL: BASE_URL,
    params: { access_token: process.env.META_ACCESS_TOKEN },
  });
}

// Wraps a Graph API error into a readable message instead of a raw axios blob.
function unwrap(err) {
  const fbError = err.response && err.response.data && err.response.data.error;
  if (fbError) {
    const parts = [fbError.message];
    if (fbError.error_user_msg) parts.push(fbError.error_user_msg);
    if (fbError.error_subcode) parts.push(`(subcode ${fbError.error_subcode})`);
    const e = new Error(parts.join(" — "));
    e.fbError = fbError;
    e.status = err.response.status;
    return e;
  }
  return err;
}

/**
 * Creates a campaign in PAUSED status. Ads are never auto-activated by this
 * tool — you flip them to ACTIVE yourself once you've checked them in Ads Manager.
 */
async function createCampaign({ name, objective, specialAdCategories = [] }) {
  const http = client();
  try {
    const { data } = await http.post(`/${actId()}/campaigns`, null, {
      params: {
        name,
        objective, // e.g. OUTCOME_TRAFFIC, OUTCOME_LEADS, OUTCOME_SALES, OUTCOME_ENGAGEMENT, OUTCOME_AWARENESS
        status: "PAUSED",
        special_ad_categories: JSON.stringify(specialAdCategories),
        // This app uses ad-set-level budgets (not Campaign Budget
        // Optimization), so Meta requires this flag on the campaign.
        // false = don't let ad sets in this campaign share budget.
        is_adset_budget_sharing_enabled: "false",
      },
    });
    return data; // { id: 'campaign_id' }
  } catch (err) {
    throw unwrap(err);
  }
}

// Meta's targeting API needs real interest IDs, not free-text names.
// Resolves each name via the ad-interest search endpoint and keeps only matches.
// Unmatched interests are silently dropped rather than failing the whole launch,
// since an unresolvable interest is usually just a typo, not a fatal error.
async function resolveInterests(names, http) {
  const resolved = [];
  for (const rawName of names) {
    try {
      const { data } = await http.get("/search", {
        params: { type: "adinterest", q: rawName, limit: 1 },
      });
      if (data.data && data.data[0]) {
        resolved.push({ id: data.data[0].id, name: data.data[0].name });
      }
    } catch {
      // Skip silently — caller surfaces which ones were dropped.
    }
  }
  return resolved;
}

async function createAdSet({
  campaignId,
  name,
  dailyBudgetCents,
  billingEvent = "IMPRESSIONS",
  optimizationGoal = "LINK_CLICKS",
  bidStrategy = "LOWEST_COST_WITHOUT_CAP",
  startTime,
  endTime,
  targeting,
}) {
  const http = client();
  try {
    // Meta now requires an explicit choice on Advantage+ audience expansion.
    // 0 = use only the targeting spec as given (no auto-expansion beyond it).
    const fullTargeting = {
      ...targeting,
      targeting_automation: { advantage_audience: 0 },
    };

    // If interests came in as raw names (flexible_spec[0].interests[].name with
    // no id), resolve them to real IDs. Drop the key entirely if nothing resolves,
    // rather than sending an interest spec Meta will reject.
    const rawInterests = fullTargeting.flexible_spec?.[0]?.interests;
    if (rawInterests && rawInterests.length && !rawInterests[0].id) {
      const names = rawInterests.map((i) => i.name).filter(Boolean);
      const resolved = await resolveInterests(names, http);
      if (resolved.length) {
        fullTargeting.flexible_spec = [{ interests: resolved }];
      } else {
        delete fullTargeting.flexible_spec;
      }
    }

    const params = {
      name,
      campaign_id: campaignId,
      daily_budget: dailyBudgetCents,
      billing_event: billingEvent,
      optimization_goal: optimizationGoal,
      bid_strategy: bidStrategy,
      targeting: JSON.stringify(fullTargeting),
      status: "PAUSED",
    };
    if (startTime) params.start_time = startTime;
    if (endTime) params.end_time = endTime;

    const { data } = await http.post(`/${actId()}/adsets`, null, { params });
    return data;
  } catch (err) {
    throw unwrap(err);
  }
}

async function createAdCreative({
  name,
  primaryText,
  headline,
  description,
  imageHash,
  linkUrl,
  callToAction = "LEARN_MORE",
  pageId, // optional per-launch override; falls back to META_PAGE_ID if not given
}) {
  const resolvedPageId = pageId || process.env.META_PAGE_ID;
  if (!resolvedPageId) {
    throw new Error("No Page selected and META_PAGE_ID is not set in .env.");
  }
  if (!imageHash) {
    throw new Error(
      "No image was uploaded for this ad. Upload an image on the Launch tab (Creative section) before creating the campaign — Meta requires an image for this ad type."
    );
  }
  const http = client();
  const link_data = {
    message: primaryText,
    link: linkUrl,
    name: headline,
    image_hash: imageHash,
    call_to_action: { type: callToAction, value: { link: linkUrl } },
  };
  if (description) link_data.description = description; // omit entirely if blank, never send null

  const object_story_spec = {
    page_id: resolvedPageId,
    link_data,
  };
  // Marketing API v22+ renamed instagram_actor_id -> instagram_user_id.
  // Only sent if you explicitly set it; never defaulted.
  const igUserId = process.env.META_INSTAGRAM_USER_ID || process.env.META_INSTAGRAM_ACTOR_ID;
  if (igUserId) {
    object_story_spec.instagram_user_id = igUserId;
  }
  try {
    const { data } = await http.post(`/${actId()}/adcreatives`, null, {
      params: {
        name,
        object_story_spec: JSON.stringify(object_story_spec),
      },
    });
    return data;
  } catch (err) {
    throw unwrap(err);
  }
}

async function createAd({ name, adsetId, creativeId }) {
  const http = client();
  try {
    const { data } = await http.post(`/${actId()}/ads`, null, {
      params: {
        name,
        adset_id: adsetId,
        creative: JSON.stringify({ creative_id: creativeId }),
        status: "PAUSED",
      },
    });
    return data;
  } catch (err) {
    throw unwrap(err);
  }
}

// Uploads an image (local file buffer) to the ad account's image library, returns its hash.
async function uploadImage({ buffer, filename }) {
  requireEnv();
  const FormData = require("form-data");
  const form = new FormData();
  form.append("access_token", process.env.META_ACCESS_TOKEN);
  form.append(filename, buffer, filename);
  try {
    const { data } = await axios.post(`${BASE_URL}/${actId()}/adimages`, form, {
      headers: form.getHeaders(),
    });
    const first = Object.values(data.images)[0];
    return first.hash;
  } catch (err) {
    throw unwrap(err);
  }
}

// Requires the pages_show_list permission on the token. Lists Pages the
// current user manages, so the app doesn't need META_PAGE_ID hardcoded.
async function listPages() {
  const http = client();
  let pages;
  try {
    // Ask for the bare minimum first so a problem with an optional field
    // can never stop the Page list from loading.
    const { data } = await http.get("/me/accounts", {
      params: { fields: "id,name", limit: 50 },
    });
    pages = data.data;
  } catch (err) {
    throw unwrap(err);
  }
  // Optional extra: flag Pages that have an Instagram account linked.
  // Needs extra permissions on some tokens, so failure here is ignored.
  try {
    const { data } = await http.get("/me/accounts", {
      params: { fields: "id,instagram_business_account", limit: 50 },
    });
    const ig = new Map(data.data.map((p) => [p.id, p.instagram_business_account]));
    pages.forEach((p) => {
      if (ig.get(p.id)) p.instagram_business_account = ig.get(p.id);
    });
  } catch {
    // ignore
  }
  return pages;
}

async function listCampaigns() {
  const http = client();
  try {
    const { data } = await http.get(`/${actId()}/campaigns`, {
      params: {
        fields: "id,name,objective,status,effective_status,created_time,daily_budget",
        limit: 50,
      },
    });
    return data.data;
  } catch (err) {
    throw unwrap(err);
  }
}

async function setCampaignStatus(campaignId, status) {
  const http = client();
  try {
    const { data } = await http.post(`/${campaignId}`, null, { params: { status } });
    return data;
  } catch (err) {
    throw unwrap(err);
  }
}

module.exports = {
  createCampaign,
  createAdSet,
  createAdCreative,
  createAd,
  uploadImage,
  listCampaigns,
  listPages,
  setCampaignStatus,
  actId,
};
