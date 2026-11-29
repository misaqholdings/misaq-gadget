// ============================================================
// MISAQ GADGET — Order Form Logic
// Shared across all products (100% Product-Agnostic)
// ============================================================
//
// PRODUCT-AGNOSTIC:
// Product code, name, and price come automatically from
// data-product-code / data-product / data-price attributes
// on the <form id="orderForm"> element (with URL slug fallback).
//
// ATTRIBUTION:
// Tracks where the website order came from:
// - paid_meta
// - organic_meta
// - organic_search
// - direct
// - unknown
//
// For Meta Ads, Campaign ID / Ad Set ID / Ad ID are captured
// from URL parameters (supports campaign_id, adset_id, ad_id
// as well as utm_campaign / utm_term / utm_content aliases)
// and persisted across the session & storage so attribution
// is never lost before order submission.
//
// IMPORTANT:
// Order submission itself does NOT represent a verified Lead.
// Staff Verification = Confirm is the verified Lead stage.
//
// ============================================================


// ============================================================
// CONFIGURATION
// ============================================================

const ORDER_ENDPOINT = "https://misaq-sales-bot.misaqholdings.workers.dev/api/v1/public/orders";
const TURNSTILE_SITE_KEY = "0x4AAAAAAFXe1GGiKhYIy63x";
let turnstileWidget = null;

async function getTurnstileToken() {
  if (!TURNSTILE_SITE_KEY) throw Error("Turnstile configuration pending");
  if (!window.turnstile) {
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.onload = () => window.turnstile ? resolve() : reject(new Error("turnstile_api_unavailable"));
      script.onerror = () => reject(new Error("turnstile_script_blocked"));
      document.head.append(script);
    });
  }
  if (!turnstileWidget) {
    const div = document.createElement("div");
    div.id = "misaq-turnstile";
    form.appendChild(div);
    turnstileWidget = window.turnstile.render(div, { sitekey: TURNSTILE_SITE_KEY });
  }
  const token = window.turnstile.getResponse(turnstileWidget);
  if (!token) throw Error("অনুগ্রহ করে নিরাপত্তা যাচাই সম্পন্ন করুন।");
  return token;
}


// ============================================================
// PRODUCT / FORM SETUP (AUTO-DETECTED)
// ============================================================

const form = document.getElementById("orderForm");

function deriveProductCodeFromUrl() {
  const seg = (window.location.pathname.split("/").filter(Boolean)[0] || "").toLowerCase();
  if (!seg || seg === "index.html") return "";
  const prefix = seg.split("-")[0];
  if (/^[a-z]{1,4}\d{1,5}$/i.test(prefix)) return prefix.toUpperCase();
  return seg.toUpperCase().replace(/[^A-Z0-9_-]/g, "_");
}

const PRODUCT_NAME =
  (form && form.dataset.product ? form.dataset.product.trim() : "") ||
  "Unknown Product";

const PRODUCT_CODE = (
  (form && form.dataset.productCode ? form.dataset.productCode.trim() : "") ||
  deriveProductCodeFromUrl()
).toUpperCase();

const PRODUCT_PRICE =
  parseInt(form ? form.dataset.price : "0", 10) || 0;

// Render the Turnstile widget before checkout so the customer can complete verification.
{
  const initializeTurnstile = () => {
    getTurnstileToken().catch(err => {
      const msg = String(err?.message || err);
      if (msg !== "অনুগ্রহ করে নিরাপত্তা যাচাই সম্পন্ন করুন।") {
        console.warn("Checkout verification cannot load:", msg);
        const status = document.getElementById("formStatus");
        if (status) {
          status.dataset.state = "error";
          status.textContent = "নিরাপত্তা যাচাই লোড হয়নি। VPN/Ad Blocker বন্ধ করে Refresh করুন; যাচাই ছাড়া অর্ডার পাঠানো হবে না।";
        }
      }
    });
  };
  if (document.readyState === "complete") initializeTurnstile();
  else window.addEventListener("load", initializeTurnstile, { once: true });
}

const qtyInput = document.getElementById("quantity");
const deliveryZoneInput = document.getElementById("deliveryZone");
const colorInput = document.getElementById("color");
const sumProduct = document.getElementById("sumProduct");
const sumDelivery = document.getElementById("sumDelivery");
const sumTotal = document.getElementById("sumTotal");
const stickyPrice = document.getElementById("stickyPrice");
const formStatus = document.getElementById("formStatus");

const HAS_COLOR = colorInput !== null;


// ============================================================
// FORM VALIDATION HELPERS
// ============================================================

const phoneInput = document.getElementById("phone");
const nameInput = document.getElementById("name");
const addressInput = document.getElementById("address");

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

function normalizePhone(value) {
  return String(value || "")
    .replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
    .replace(/[\s\-().]/g, "");
}

function isValidBDMobile(value) {
  return /^01[3-9]\d{8}$/.test(value);
}

const PHONE_ERROR =
  "মোবাইল নম্বরটি সঠিক নয়। ০ দিয়ে শুরু হওয়া ১১ ডিজিটের নম্বর দিন (যেমন 01XXXXXXXXX)।";


// ============================================================
// POP-UP MESSAGE
// ============================================================

let misaqPopup = null;

function ensurePopupStyles() {
  if (document.getElementById("misaq-popup-style")) return;

  const style = document.createElement("style");
  style.id = "misaq-popup-style";
  style.textContent = `
    .misaq-popup-overlay{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(15,18,24,.55);}
    .misaq-popup{width:100%;max-width:380px;background:#fff;border-radius:16px;padding:24px 20px 20px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.3);}
    .misaq-popup-icon{width:48px;height:48px;border-radius:50%;background:#fdecec;color:var(--red,#c8102e);display:flex;align-items:center;justify-content:center;margin:0 auto 12px;font-size:26px;font-weight:700;line-height:1;}
    .misaq-popup .misaq-popup-msg{margin:0 0 18px;font-size:16px;line-height:1.6;color:var(--ink,#1c1f26);text-align:center;}
    .misaq-popup-btn{width:100%;border:0;border-radius:12px;padding:13px;font:inherit;font-weight:700;font-size:16px;color:#fff;background:var(--red,#c8102e);cursor:pointer;}
    .misaq-field-error{margin:6px 0 0;font-size:13.5px;line-height:1.5;color:var(--red,#c8102e);text-align:left;}
  `;
  document.head.appendChild(style);
}

function showPopup(message, onClose) {
  ensurePopupStyles();

  if (misaqPopup) {
    misaqPopup.remove();
    misaqPopup = null;
  }

  const overlay = document.createElement("div");
  overlay.className = "misaq-popup-overlay";
  overlay.setAttribute("role", "alertdialog");
  overlay.setAttribute("aria-modal", "true");

  overlay.innerHTML =
    '<div class="misaq-popup">' +
    '<div class="misaq-popup-icon">!</div>' +
    '<p class="misaq-popup-msg"></p>' +
    '<button type="button" class="misaq-popup-btn">ঠিক আছে</button>' +
    '</div>';

  overlay.querySelector(".misaq-popup-msg").textContent = message;

  const closeBtn = overlay.querySelector(".misaq-popup-btn");
  const onKey = (ev) => {
    if (ev.key === "Escape") close();
  };

  function close() {
    overlay.remove();
    misaqPopup = null;
    document.removeEventListener("keydown", onKey);
    if (typeof onClose === "function") onClose();
  }

  closeBtn.addEventListener("click", close);
  overlay.addEventListener("click", (ev) => {
    if (ev.target === overlay) close();
  });
  document.addEventListener("keydown", onKey);
  document.body.appendChild(overlay);
  misaqPopup = overlay;
  closeBtn.focus();
}

function showFormError(message, target) {
  formStatus.dataset.state = "error";
  formStatus.textContent = message;

  showPopup(message, () => {
    if (!target) return;
    if (target.scrollIntoView) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    if (target.matches && target.matches("input, textarea, select")) {
      target.focus({ preventScroll: true });
    }
  });
}

function clearFormError() {
  formStatus.dataset.state = "";
  formStatus.textContent = "";
}


// ============================================================
// EVENT ID
// ============================================================

function generateEventId() {
  if (window.crypto && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return "evt_" + Date.now() + "_" + Math.random().toString(36).slice(2);
}


// ============================================================
// ATTRIBUTION TRACKING (ENHANCED META ID CAPTURE)
// ============================================================

function getCurrentUrlParams() {
  return new URLSearchParams(window.location.search);
}

function getUrlParam(params, name) {
  return String(params.get(name) || "").trim();
}

function firstNumericId(...values) {
  for (const val of values) {
    const clean = String(val || "").trim();
    if (/^[0-9]{8,30}$/.test(clean)) return clean;
  }
  return "";
}

function firstNonEmpty(...values) {
  for (const val of values) {
    const clean = String(val || "").trim();
    if (clean && !clean.startsWith("{{")) return clean;
  }
  return "";
}

function isMetaReferrer(hostname) {
  hostname = String(hostname || "").toLowerCase();
  return (
    hostname === "facebook.com" ||
    hostname.endsWith(".facebook.com") ||
    hostname === "instagram.com" ||
    hostname.endsWith(".instagram.com") ||
    hostname === "l.facebook.com" ||
    hostname === "lm.facebook.com"
  );
}

function isSearchReferrer(hostname) {
  hostname = String(hostname || "").toLowerCase();
  return (
    hostname.includes("google.") ||
    hostname.includes("bing.") ||
    hostname.includes("yahoo.") ||
    hostname.includes("duckduckgo.")
  );
}


// ============================================================
// META BROWSER / CLICK IDENTIFIERS
// ============================================================

function getCookieValue(name) {
  const cookies = document.cookie.split(";");
  for (const cookie of cookies) {
    const parts = cookie.trim().split("=");
    const key = parts.shift();
    const value = parts.join("=");
    if (key === name) {
      return decodeURIComponent(value || "");
    }
  }
  return "";
}

function getMetaFbp() {
  return getCookieValue("_fbp");
}

function getMetaFbc(fbclid) {
  const existingFbc = getCookieValue("_fbc");
  if (existingFbc) return existingFbc;

  fbclid = String(fbclid || "").trim();
  if (!fbclid) return "";

  return "fb.1." + Date.now() + "." + fbclid;
}

function readStoredAttribution() {
  for (const store of [sessionStorage, localStorage]) {
    try {
      const raw = store.getItem("misaq_attribution");
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        // Expire localStorage fallback after 7 days
        if (parsed.savedAt && Date.now() - Number(parsed.savedAt) > 7 * 24 * 60 * 60 * 1000) {
          continue;
        }
        return parsed;
      }
    } catch (_) {}
  }
  return null;
}

function saveStoredAttribution(attribution) {
  const withTime = Object.assign({}, attribution, { savedAt: Date.now() });
  const serialized = JSON.stringify(withTime);
  try { sessionStorage.setItem("misaq_attribution", serialized); } catch (_) {}
  try { localStorage.setItem("misaq_attribution", serialized); } catch (_) {}
}

// ------------------------------------------------------------
// Capture attribution from current landing URL (merged with stored)
// ------------------------------------------------------------

function captureAttribution() {
  const params = getCurrentUrlParams();
  const prev = readStoredAttribution() || {};

  const utmSource = firstNonEmpty(
    getUrlParam(params, "utm_source").toLowerCase(),
    prev.utmSource
  );

  const utmMedium = firstNonEmpty(
    getUrlParam(params, "utm_medium").toLowerCase(),
    prev.utmMedium
  );

  // Support both direct Meta parameters (campaign_id, adset_id, ad_id)
  // and UTM numeric IDs (utm_campaign, utm_term, utm_content)
  const campaignId = firstNumericId(
    getUrlParam(params, "campaign_id"),
    getUrlParam(params, "utm_campaign"),
    prev.campaignId
  );

  const adSetId = firstNumericId(
    getUrlParam(params, "adset_id"),
    getUrlParam(params, "utm_term"),
    prev.adSetId
  );

  const adId = firstNumericId(
    getUrlParam(params, "ad_id"),
    getUrlParam(params, "utm_content"),
    prev.adId
  );

  const fbclid = firstNonEmpty(
    getUrlParam(params, "fbclid"),
    prev.fbclid
  );

  const fbp = firstNonEmpty(getMetaFbp(), prev.fbp);
  const fbc = firstNonEmpty(getMetaFbc(fbclid), prev.fbc);

  let acquisition = "unknown";

  const hasMetaAdIds =
    campaignId !== "" ||
    adSetId !== "" ||
    adId !== "";

  const isMetaSource =
    utmSource === "facebook" ||
    utmSource === "instagram" ||
    utmSource === "meta" ||
    utmSource === "fb" ||
    utmSource === "ig";

  const isPaidMedium =
    utmMedium === "paid" ||
    utmMedium === "paid_social" ||
    utmMedium === "cpc" ||
    utmMedium === "ppc";

  if (hasMetaAdIds || (isMetaSource && isPaidMedium) || fbclid !== "") {
    acquisition = "paid_meta";
  } else if (prev.acquisition === "paid_meta") {
    acquisition = "paid_meta";
  } else if (isMetaSource) {
    acquisition = "organic_meta";
  } else if (utmMedium === "organic") {
    acquisition = "organic_search";
  } else if (document.referrer) {
    try {
      const referrerUrl = new URL(document.referrer);
      const referrerHost = referrerUrl.hostname.toLowerCase();
      const currentHost = window.location.hostname.toLowerCase();

      if (referrerHost === currentHost) {
        acquisition = prev.acquisition || "direct";
      } else if (isMetaReferrer(referrerHost)) {
        acquisition = "organic_meta";
      } else if (isSearchReferrer(referrerHost)) {
        acquisition = "organic_search";
      } else {
        acquisition = "unknown";
      }
    } catch (_) {
      acquisition = "unknown";
    }
  } else {
    acquisition = prev.acquisition || "direct";
  }

  const attribution = {
    acquisition,
    campaignId,
    adSetId,
    adId,
    fbclid,
    fbp,
    fbc,
    utmSource,
    utmMedium
  };

  saveStoredAttribution(attribution);
  return attribution;
}

function getAttribution() {
  const fresh = captureAttribution();
  // Refresh _fbp / _fbc in case Meta Pixel script set cookies asynchronously after load
  fresh.fbp = firstNonEmpty(getMetaFbp(), fresh.fbp);
  fresh.fbc = firstNonEmpty(getMetaFbc(fresh.fbclid), fresh.fbc);
  return fresh;
}

// Capture immediately on script load
const ORDER_ATTRIBUTION = getAttribution();


// ============================================================
// DELIVERY CHARGE & SUMMARY
// ============================================================

function currentDeliveryCharge() {
  return deliveryZoneInput.value === ""
    ? null
    : parseInt(deliveryZoneInput.value, 10);
}

function updateSummary() {
  const qty = parseInt(qtyInput.value, 10) || 1;
  const delivery = currentDeliveryCharge();
  const productTotal = PRODUCT_PRICE * qty;

  sumProduct.textContent = `৳${PRODUCT_PRICE} x ${qty} = ৳${productTotal}`;

  if (delivery === null) {
    sumDelivery.textContent = "বেছে নিন";
    sumTotal.textContent = `৳${productTotal} + ডেলিভারি`;
    stickyPrice.textContent = `৳${productTotal}+`;
  } else {
    const grandTotal = productTotal + delivery;
    sumDelivery.textContent = `৳${delivery}`;
    sumTotal.textContent = `৳${grandTotal}`;
    stickyPrice.textContent = `৳${grandTotal}`;
  }
}


// ============================================================
// QUANTITY CONTROLS
// ============================================================

document.getElementById("qtyPlus").addEventListener("click", () => {
  qtyInput.value = Math.min(10, (parseInt(qtyInput.value, 10) || 1) + 1);
  updateSummary();
});

document.getElementById("qtyMinus").addEventListener("click", () => {
  qtyInput.value = Math.max(1, (parseInt(qtyInput.value, 10) || 1) - 1);
  updateSummary();
});


// ============================================================
// DELIVERY ZONE SELECTOR
// ============================================================

document.querySelectorAll(".field .color-select .color-option[data-charge]").forEach((opt) => {
  opt.addEventListener("click", () => {
    document.querySelectorAll(".field .color-select .color-option[data-charge]").forEach((o) =>
      o.classList.remove("is-selected")
    );
    opt.classList.add("is-selected");
    deliveryZoneInput.value = opt.dataset.charge;
    updateSummary();
  });
});


// ============================================================
// COLOR / SIZE SELECTOR
// ============================================================

if (HAS_COLOR) {
  document.querySelectorAll(".field .color-select .color-option[data-color]").forEach((opt) => {
    opt.addEventListener("click", () => {
      document.querySelectorAll(".field .color-select .color-option[data-color]").forEach((o) =>
        o.classList.remove("is-selected")
      );
      opt.classList.add("is-selected");
      colorInput.value = opt.dataset.color;
    });
  });
}

function syncSelections() {
  const zone = document.querySelector(".field .color-select .color-option[data-charge].is-selected");
  deliveryZoneInput.value = zone ? zone.dataset.charge : "";

  if (HAS_COLOR) {
    const chosen = document.querySelector(".field .color-select .color-option[data-color].is-selected");
    colorInput.value = chosen ? chosen.dataset.color : "";
  }

  updateSummary();
}

syncSelections();
window.addEventListener("pageshow", syncSelections);


// ============================================================
// PHONE HINT & LIVE ERROR CLEAR
// ============================================================

function setPhoneHint(message) {
  ensurePopupStyles();

  let hint = document.getElementById("misaq-phone-hint");
  if (!hint) {
    hint = document.createElement("p");
    hint.id = "misaq-phone-hint";
    hint.className = "misaq-field-error";
    hint.setAttribute("role", "alert");
    phoneInput.insertAdjacentElement("afterend", hint);
  }

  hint.textContent = message || "";
  hint.style.display = message ? "block" : "none";
}

phoneInput.addEventListener("blur", () => {
  if (phoneInput.value.trim() === "") {
    setPhoneHint("");
    return;
  }
  setPhoneHint(isValidBDMobile(normalizePhone(phoneInput.value)) ? "" : PHONE_ERROR);
});

phoneInput.addEventListener("input", () => {
  if (isValidBDMobile(normalizePhone(phoneInput.value))) {
    setPhoneHint("");
  }
});

form.addEventListener("input", () => {
  if (formStatus.dataset.state === "error") {
    clearFormError();
  }
});

form.addEventListener("click", (ev) => {
  if (
    formStatus.dataset.state === "error" &&
    ev.target.closest &&
    ev.target.closest(".color-option, .qty-control")
  ) {
    clearFormError();
  }
});


// ============================================================
// ORDER SUBMISSION
// ============================================================

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  syncSelections();

  const cleanPhone = normalizePhone(phoneInput.value);
  if (!isValidBDMobile(cleanPhone)) {
    setPhoneHint(PHONE_ERROR);
    showFormError(PHONE_ERROR, phoneInput);
    return;
  }

  if (!nameInput.value.trim() || !addressInput.value.trim()) {
    showFormError(
      "অনুগ্রহ করে নাম ও ঠিকানা লিখুন।",
      !nameInput.value.trim() ? nameInput : addressInput
    );
    return;
  }

  const deliveryMissing = deliveryZoneInput.value === "";
  const colorMissing = HAS_COLOR && colorInput.value === "";

  if (deliveryMissing || colorMissing) {
    const deliveryField = document.querySelector(".color-option[data-charge]")?.closest(".field");
    const colorField = HAS_COLOR ? colorInput.closest(".field") : null;

    showFormError(
      deliveryMissing && colorMissing
        ? "অনুগ্রহ করে ডেলিভারি ফি এবং কালার বেছে নিন।"
        : deliveryMissing
          ? "অনুগ্রহ করে ডেলিভারি ফি বেছে নিন।"
          : "অনুগ্রহ করে কালার বেছে নিন।",
      deliveryMissing ? deliveryField : colorField
    );
    return;
  }

  if (!ORDER_ENDPOINT) {
    formStatus.dataset.state = "error";
    formStatus.textContent = "অর্ডার সিস্টেম এখনো সংযুক্ত হয়নি। অনুগ্রহ করে সরাসরি কল করুন।";
    return;
  }

  const qty = parseInt(qtyInput.value, 10) || 1;
  const delivery = currentDeliveryCharge();
  const productTotal = PRODUCT_PRICE * qty;
  const grandTotal = productTotal + delivery;

  const pendingKey = "misaq_pending_order_id_" + PRODUCT_CODE;
  const eventId = sessionStorage.getItem(pendingKey) || generateEventId();
  sessionStorage.setItem(pendingKey, eventId);

  // Re-read attribution at submit time to capture latest _fbp/_fbc cookies
  const latestAttribution = getAttribution();

  const payload = {
    product: PRODUCT_NAME,
    productCode: PRODUCT_CODE,
    name: nameInput.value.trim(),
    phone: cleanPhone,
    address: addressInput.value.trim(),
    deliveryZone: delivery === 70 ? "ঢাকার ভিতরে" : "ঢাকার বাইরে",
    color: HAS_COLOR ? colorInput.value : "N/A",
    quantity: qty,
    unitPrice: PRODUCT_PRICE,
    deliveryCharge: delivery,
    total: grandTotal,
    eventId: eventId,
    source: "website",
    acquisition: latestAttribution.acquisition,
    campaignId: latestAttribution.campaignId,
    adSetId: latestAttribution.adSetId,
    adId: latestAttribution.adId,
    fbp: latestAttribution.fbp || "",
    fbc: latestAttribution.fbc || "",
    submittedAt: new Date().toISOString()
  };

  formStatus.dataset.state = "";
  formStatus.textContent = "পাঠানো হচ্ছে...";

  try {
    if (PRODUCT_CODE) {
      payload.turnstileToken = await getTurnstileToken();
      const response = await fetch(ORDER_ENDPOINT, {
        method: "POST",
        mode: "cors",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok || result.ok !== true || result.order_id !== eventId) {
        throw Error(result.error || "Order not accepted by D1");
      }
      window.turnstile.reset(turnstileWidget);
      sessionStorage.removeItem(pendingKey);
    } else {
      throw Error("product_code_missing");
    }

    try {
      sessionStorage.setItem(
        "misaq_order",
        JSON.stringify({
          product: PRODUCT_NAME,
          productCode: PRODUCT_CODE,
          total: grandTotal,
          quantity: qty,
          eventId: eventId,
          source: "website",
          acquisition: latestAttribution.acquisition,
          campaignId: latestAttribution.campaignId,
          adSetId: latestAttribution.adSetId,
          adId: latestAttribution.adId
        })
      );
    } catch (_) {}

    window.location.href = "../thank-you.html";
  } catch (err) {
    formStatus.dataset.state = "error";
    const reason = String(err?.message || "network_error");

    if (reason === "অনুগ্রহ করে নিরাপত্তা যাচাই সম্পন্ন করুন।") {
      showFormError(
        "অনুগ্রহ করে নিরাপত্তা যাচাই (Verify) সম্পন্ন করুন, তারপর আবার অর্ডার কনফার্ম করুন।",
        document.getElementById("misaq-turnstile")
      );
      return;
    }

    const known = [
      "turnstile_script_blocked",
      "turnstile_api_unavailable",
      "incomplete_prior_order_contact_support",
      "bot_verification_failed",
      "intake_disabled",
      "rate_limited",
      "invalid_details",
      "order_lookup_failed",
      "conflicting_order_state",
      "Failed to fetch",
      "Load failed"
    ];
    const diagnostic = known.find(code => reason.includes(code)) || "network_or_server_error";
    console.error("MISAQ Catalog D1 Checkout:", diagnostic);

    if (diagnostic === "invalid_details") {
      try { sessionStorage.removeItem(pendingKey); } catch (_) {}
    }
    if (PRODUCT_CODE && window.turnstile && turnstileWidget !== null) {
      try { window.turnstile.reset(turnstileWidget); } catch (_) {}
    }

    if (diagnostic === "invalid_details") {
      formStatus.textContent =
        "দেওয়া তথ্যে সমস্যা আছে। নাম, মোবাইল নম্বর (০ দিয়ে শুরু ১১ ডিজিট) ও ঠিকানা সঠিকভাবে লিখে আবার চেষ্টা করুন।";
    } else {
      formStatus.textContent = PRODUCT_CODE
        ? "অর্ডার যাচাই করা যায়নি। Error: " + diagnostic + "। নতুন করে চেষ্টা করার আগে সাপোর্টে যোগাযোগ করুন।"
        : "দুঃখিত, অর্ডার পাঠাতে সমস্যা হয়েছে। অনুগ্রহ করে সরাসরি কল করুন।";
    }

    showPopup(formStatus.textContent);
  }
});
