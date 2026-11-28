const state = { imageHash: null, templates: [] };

// ---- Pages: fetch and populate picker (requires pages_show_list permission) ----
async function loadPages() {
  const picker = document.getElementById("pagePicker");
  try {
    const res = await fetch("/api/pages");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    if (!data.length) {
      picker.innerHTML = '<option value="">No Pages found on this token</option>';
      return;
    }
    picker.innerHTML = "";
    data.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.instagram_business_account
        ? `${p.name} (Instagram linked)`
        : p.name;
      picker.appendChild(opt);
    });
  } catch (err) {
    const msg = String(err.message || "unknown error").slice(0, 220);
    picker.innerHTML = "";
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = `Couldn't load Pages: ${msg}`;
    picker.appendChild(opt);
  }
}
loadPages();

// ---- View switching ----
document.querySelectorAll(".railbtn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".railbtn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".view").forEach((v) => (v.hidden = true));
    document.getElementById(`view-${btn.dataset.view}`).hidden = false;
    if (btn.dataset.view === "templates") renderTemplates();
    if (btn.dataset.view === "campaigns") loadCampaigns();
  });
});

// ---- Connection check ----
async function checkConnection() {
  const dot = document.getElementById("conn-dot");
  const text = document.getElementById("conn-text");
  try {
    const res = await fetch("/api/campaigns");
    if (res.ok) {
      dot.classList.add("ok");
      text.textContent = "account connected";
    } else {
      const body = await res.json();
      dot.classList.add("bad");
      text.textContent = body.error ? body.error.slice(0, 40) : "connection error";
    }
  } catch {
    dot.classList.add("bad");
    text.textContent = "server unreachable";
  }
}
checkConnection();

// ---- Image upload ----
document.getElementById("imageFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  const hint = document.getElementById("image-hint");
  if (!file) return;
  hint.textContent = "Uploading…";
  const form = new FormData();
  form.append("image", file);
  try {
    const res = await fetch("/api/upload-image", { method: "POST", body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    state.imageHash = data.imageHash;
    hint.textContent = `Uploaded — image_hash ${data.imageHash.slice(0, 12)}…`;
  } catch (err) {
    hint.textContent = `Upload failed: ${err.message}`;
  }
});

// ---- Build a template object from the form ----
function readForm() {
  const countries = document.getElementById("countries").value
    .split(",").map((s) => s.trim()).filter(Boolean);
  const interests = document.getElementById("interests").value
    .split(",").map((s) => s.trim()).filter(Boolean);

  const targeting = {
    geo_locations: { countries: countries.length ? countries : ["US"] },
    age_min: Number(document.getElementById("ageMin").value) || 18,
    age_max: Number(document.getElementById("ageMax").value) || 65,
  };
  const gender = document.getElementById("genders").value;
  if (gender !== "all") targeting.genders = [Number(gender)];
  if (interests.length) {
    targeting.flexible_spec = [{ interests: interests.map((name) => ({ name })) }];
  }
  if (document.getElementById("placements").value === "facebook_only") {
    targeting.publisher_platforms = ["facebook"];
    // Threads placement independently requires an Instagram-linked Page even
    // when Instagram itself is excluded — must be dropped from platforms too.
  }

  return {
    campaignName: document.getElementById("campaignName").value,
    pageId: document.getElementById("pagePicker").value,
    objective: document.getElementById("objective").value,
    dailyBudget: document.getElementById("dailyBudget").value,
    optimizationGoal: "LINK_CLICKS",
    billingEvent: "IMPRESSIONS",
    startTime: document.getElementById("startTime").value
      ? new Date(document.getElementById("startTime").value).toISOString() : undefined,
    endTime: document.getElementById("endTime").value
      ? new Date(document.getElementById("endTime").value).toISOString() : undefined,
    targeting,
    linkUrl: document.getElementById("linkUrl").value,
    headline: document.getElementById("headline").value,
    primaryText: document.getElementById("primaryText").value,
    description: document.getElementById("description").value,
    callToAction: document.getElementById("callToAction").value,
    imageHash: state.imageHash,
  };
}

function fillForm(t) {
  document.getElementById("campaignName").value = t.campaignName || "";
  document.getElementById("objective").value = t.objective || "OUTCOME_TRAFFIC";
  document.getElementById("dailyBudget").value = t.dailyBudget || "";
  document.getElementById("linkUrl").value = t.linkUrl || "";
  document.getElementById("headline").value = t.headline || "";
  document.getElementById("primaryText").value = t.primaryText || "";
  document.getElementById("description").value = t.description || "";
  document.getElementById("callToAction").value = t.callToAction || "LEARN_MORE";
  if (t.targeting) {
    document.getElementById("countries").value = (t.targeting.geo_locations?.countries || []).join(", ");
    document.getElementById("ageMin").value = t.targeting.age_min || 18;
    document.getElementById("ageMax").value = t.targeting.age_max || 55;
    const interests = (t.targeting.flexible_spec?.[0]?.interests || []).map((i) => i.name);
    document.getElementById("interests").value = interests.join(", ");
    document.getElementById("genders").value = t.targeting.genders ? String(t.targeting.genders[0]) : "all";
    document.getElementById("placements").value =
      t.targeting.publisher_platforms?.[0] === "facebook" ? "facebook_only" : "automatic";
  }
  state.imageHash = t.imageHash || null;
  document.getElementById("image-hint").textContent = state.imageHash
    ? `Using saved image_hash ${state.imageHash.slice(0, 12)}…`
    : "No image uploaded yet.";
}

// ---- Templates: load into picker + templates view ----
async function loadTemplates() {
  const res = await fetch("/api/templates");
  state.templates = await res.json();
  const picker = document.getElementById("template-picker");
  picker.innerHTML = '<option value="">Start from a saved template…</option>';
  state.templates.forEach((t) => {
    const opt = document.createElement("option");
    opt.value = t.id;
    opt.textContent = t.campaignName || t.id;
    picker.appendChild(opt);
  });
}
loadTemplates();

document.getElementById("template-picker").addEventListener("change", (e) => {
  const t = state.templates.find((x) => x.id === e.target.value);
  if (t) fillForm(t);
});

function renderTemplates() {
  const list = document.getElementById("tpl-list");
  if (!state.templates.length) {
    list.innerHTML = '<p class="empty">No templates saved yet. Build a campaign on the Launch tab and check "Save as template".</p>';
    return;
  }
  list.innerHTML = "";
  state.templates.forEach((t) => {
    const card = document.createElement("div");
    card.className = "tpl-card";
    card.innerHTML = `
      <h3>${escapeHtml(t.campaignName || "Untitled")}</h3>
      <p>${escapeHtml(t.objective)} · $${escapeHtml(String(t.dailyBudget))}/day</p>
      <div class="tpl-actions">
        <button data-action="use">Use</button>
        <button data-action="delete" class="danger">Delete</button>
      </div>`;
    card.querySelector('[data-action="use"]').addEventListener("click", () => {
      fillForm(t);
      document.querySelector('.railbtn[data-view="launch"]').click();
      document.getElementById("template-picker").value = t.id;
    });
    card.querySelector('[data-action="delete"]').addEventListener("click", async () => {
      await fetch(`/api/templates/${t.id}`, { method: "DELETE" });
      await loadTemplates();
      renderTemplates();
    });
    list.appendChild(card);
  });
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

// ---- Launch sequence ----
function setStep(step, state_) {
  const li = document.querySelector(`#seqlist li[data-step="${step}"]`);
  li.classList.remove("active", "done", "fail");
  if (state_) li.classList.add(state_);
}

document.getElementById("launch-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = readForm();

  if (!payload.imageHash) {
    alert("Please upload an image in the Creative section before launching \u2014 Meta requires an image for this ad type.");
    return;
  }

  const btn = document.getElementById("launch-btn");
  const seq = document.getElementById("sequence");
  const result = document.getElementById("seq-result");

  btn.disabled = true;
  seq.hidden = false;
  result.textContent = "";
  ["campaign", "adset", "creative", "ad"].forEach((s) => setStep(s, ""));
  setStep("campaign", "active");

  try {
    const res = await fetch("/api/launch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    // Walk the returned log to progressively mark steps done, matching what the
    // server actually completed even on partial failure.
    const stepOrder = ["campaign", "adset", "creative", "ad"];
    const completed = stepOrder.filter((s, i) => data[`${s}Id`] || (data.log && data.log.length > i * 2 + 1));
    stepOrder.forEach((s, i) => {
      if (data[`${s}Id`]) setStep(s, "done");
      else if (i === completed.length) setStep(s, data.ok ? "done" : "fail");
      else if (i < completed.length) setStep(s, "done");
      else setStep(s, "");
    });

    if (data.ok) {
      stepOrder.forEach((s) => setStep(s, "done"));
      result.innerHTML = `All set. Campaign <b>${data.campaignId}</b>, ad set <b>${data.adsetId}</b>, ad <b>${data.adId}</b> were created in PAUSED status.<br><a href="${data.manageUrl}" target="_blank" rel="noopener">Open in Ads Manager →</a> to review and activate.`;

      if (document.getElementById("saveAsTemplate").checked) {
        await fetch("/api/templates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        await loadTemplates();
      }
    } else {
      result.innerHTML = `<span style="color:var(--danger)">Failed: ${escapeHtml(data.error)}</span>`;
    }
  } catch (err) {
    result.innerHTML = `<span style="color:var(--danger)">Failed: ${escapeHtml(err.message)}</span>`;
  } finally {
    btn.disabled = false;
  }
});

// ---- Campaigns view ----
async function loadCampaigns() {
  const tbody = document.getElementById("camp-tbody");
  tbody.innerHTML = '<tr><td colspan="5" class="empty">Loading…</td></tr>';
  try {
    const res = await fetch("/api/campaigns");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    if (!data.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty">No campaigns yet.</td></tr>';
      return;
    }
    tbody.innerHTML = "";
    data.forEach((c) => {
      const tr = document.createElement("tr");
      const isActive = c.effective_status === "ACTIVE";
      const budget = c.daily_budget ? `$${(c.daily_budget / 100).toFixed(2)}` : "—";
      tr.innerHTML = `
        <td>${escapeHtml(c.name)}</td>
        <td>${escapeHtml(c.objective || "")}</td>
        <td><span class="status-pill ${isActive ? "active" : "paused"}">${escapeHtml(c.effective_status)}</span></td>
        <td>${budget}</td>
        <td></td>`;
      const toggleBtn = document.createElement("button");
      toggleBtn.className = "btn-ghost";
      toggleBtn.textContent = isActive ? "Pause" : "Activate";
      toggleBtn.addEventListener("click", async () => {
        toggleBtn.disabled = true;
        await fetch(`/api/campaigns/${c.id}/status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: isActive ? "PAUSED" : "ACTIVE" }),
        });
        loadCampaigns();
      });
      tr.lastElementChild.appendChild(toggleBtn);
      tbody.appendChild(tr);
    });
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty">Error: ${escapeHtml(err.message)}</td></tr>`;
  }
}


// ---- Review QR generator ----
function fbReviewUrl(raw) {
  const input = raw.trim();
  if (!input) return null;
  // A full link copied from the Page's Reviews tab is the most reliable: use it as-is.
  if (/^https?:\/\//i.test(input)) return input.replace(/^http:/i, "https:");
  const v = input
    .replace(/^(www\.)?facebook\.com\//i, "")
    .replace(/^@/, "")
    .replace(/\/+$/, "")
    .replace(/\/reviews$/i, "");
  return v ? `https://www.facebook.com/${encodeURIComponent(v)}/reviews` : null;
}
function igProfileUrl(raw) {
  const v = raw.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/\/+$/, "");
  return v ? `https://www.instagram.com/${encodeURIComponent(v)}/` : null;
}

document.querySelector('.railbtn[data-view="qr"]').addEventListener("click", () => {
  const fb = document.getElementById("qrFb");
  const picker = document.getElementById("pagePicker");
  if (!fb.value && picker && picker.value) fb.value = picker.value;
});

async function makeQrCard(title, sub, url, business, filename) {
  const res = await fetch(`/api/qr?url=${encodeURIComponent(url)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  const card = document.createElement("div");
  card.className = "qr-card";
  card.innerHTML = `
    <h3>${escapeHtml(business ? business : title)}</h3>
    <p class="qr-sub">${escapeHtml(sub)}</p>
    <img alt="${escapeHtml(title)} QR code" src="${data.dataUrl}" />
    <div class="qr-url">${escapeHtml(url)}</div>
    <a class="btn-ghost" href="${escapeHtml(url)}" target="_blank" rel="noopener" style="display:inline-block;text-decoration:none">Test link</a>
    <a class="btn-ghost" download="${filename}" href="${data.dataUrl}" style="display:inline-block;text-decoration:none">Download PNG</a>`;
  return card;
}

document.getElementById("qr-generate").addEventListener("click", async () => {
  const grid = document.getElementById("qr-grid");
  const business = document.getElementById("qrBusiness").value.trim();
  const fbUrl = fbReviewUrl(document.getElementById("qrFb").value);
  const igUrl = igProfileUrl(document.getElementById("qrIg").value);
  grid.innerHTML = "";
  if (!fbUrl && !igUrl) {
    grid.innerHTML = '<p class="empty">Enter a Facebook Page and/or Instagram handle first.</p>';
    return;
  }
  try {
    if (fbUrl) grid.appendChild(await makeQrCard("Facebook", "Scan to leave us a Facebook review", fbUrl, business, "facebook-review-qr.png"));
    if (igUrl) grid.appendChild(await makeQrCard("Instagram", "Scan to follow us on Instagram", igUrl, business, "instagram-qr.png"));
    document.getElementById("qr-actions").hidden = false;
  } catch (err) {
    grid.innerHTML = `<p class="empty">Error: ${escapeHtml(err.message)}</p>`;
  }
});

document.getElementById("qr-print").addEventListener("click", () => window.print());
