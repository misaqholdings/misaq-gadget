/* MISAQ Gadget centralized Meta Pixel & retargeting tracking.
 * 100% Product-Agnostic: Automatically detects any product from form attributes,
 * meta tags, or URL slug without needing manual code edits per product.
 * Website-only browsing signals; Lead/Purchase remain staff-verified server events.
 * Include once on every HTML page: <script src="/js/meta-tracking.js" defer></script>
 */
(function () {
  'use strict';
  if (window.__misaqMetaTrackingInitialized) return;
  window.__misaqMetaTrackingInitialized = true;

  const PIXEL_ID = '2296738321065012';

  function detectProductMeta() {
    const form = document.getElementById('orderForm');
    const metaCode = document.querySelector('meta[name="product-code"]')?.content;
    const metaName = document.querySelector('meta[name="product-name"]')?.content;
    const metaPrice = document.querySelector('meta[name="product-price"]')?.content;

    // Derive product code automatically from URL slug if data-product-code is omitted
    // e.g., "/k06-helmet-earphone/" -> "K06", "/q86-earbuds/" -> "Q86", "/silver-crest-airfryer/" -> "SILVER_CREST_AIRFRYER"
    const segment = (location.pathname.split('/').filter(Boolean)[0] || '').toLowerCase();
    let slugCode = '';
    if (segment && segment !== 'index.html' && segment !== 'thank-you.html' && segment !== 'contact.html' && segment !== 'returns-refunds.html' && segment !== 'terms-conditions.html') {
      const firstToken = segment.split('-')[0];
      if (/^[a-z]{1,4}\d{1,5}$/i.test(firstToken)) {
        slugCode = firstToken.toUpperCase();
      } else {
        slugCode = segment.toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
      }
    }

    const rawCode = (form && form.dataset.productCode) || metaCode || slugCode || '';
    const productCode = String(rawCode).trim().toUpperCase();

    const rawName = (form && form.dataset.product) || metaName || document.title.split('|')[0].trim() || productCode;
    const productName = String(rawName).trim();

    const priceElText = document.querySelector('.price-new')?.textContent || '';
    const parsedDomPrice = Number(priceElText.replace(/[^0-9.]/g, ''));
    const rawPrice = (form && form.dataset.price) !== undefined
      ? Number(form.dataset.price)
      : (metaPrice !== undefined ? Number(metaPrice) : parsedDomPrice);
    const price = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : null;

    return { form, productCode, productName, price };
  }

  if (!window.fbq) {
    !function(f,b,e,v,n,t,s) {
      if (f.fbq) return;
      n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};
      if (!f._fbq) f._fbq=n;
      n.push=n;n.loaded=true;n.version='2.0';n.queue=[];
      t=b.createElement(e);t.async=true;t.src=v;
      s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s);
    }(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
  }

  window.fbq('init', PIXEL_ID);
  window.fbq('track', 'PageView');

  const { form, productCode, productName, price } = detectProductMeta();
  if (!productCode) return;

  const details = {
    content_ids: [productCode],
    content_type: 'product',
    content_name: productName,
    currency: 'BDT'
  };
  if (price !== null) details.value = price;
  window.fbq('track', 'ViewContent', details);

  if (!form) return;

  let checkoutStarted = false;
  function onFormActivity(e) {
    if (checkoutStarted || !(e.target instanceof Element)) return;
    if (!e.target.closest('input, select, textarea, .color-option, .qty-control')) return;
    checkoutStarted = true;
    const quantity = Math.max(1, Number(form.querySelector('[name="quantity"]')?.value) || 1);
    const checkout = {
      content_ids: [productCode],
      content_type: 'product',
      content_name: productName,
      num_items: quantity,
      currency: 'BDT'
    };
    if (price !== null) checkout.value = price * quantity;
    window.fbq('track', 'InitiateCheckout', checkout);
  }

  form.addEventListener('focusin', onFormActivity);
  form.addEventListener('click', onFormActivity);
})();
