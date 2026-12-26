/**
 * Generates the standalone browser embed script served at /ayurveez-pay.js.
 * Any merchant storefront (such as ayurveez.com) can embed this script and call
 * AyurveezPay.open({ orderId }) or tag buttons with data-ayurveez-link.
 */
export function buildEmbedSdkScript(): string {
  return `(function (win, doc) {
  'use strict';
  if (win.AyurveezPay) return;

  var scriptEl = doc.currentScript;
  var baseUrl = (function () {
    try {
      if (scriptEl && scriptEl.src) {
        return new URL(scriptEl.src, win.location.href).origin;
      }
    } catch (e) {}
    return win.location.origin;
  })();

  var activeOverlay = null;

  function closeModal() {
    if (activeOverlay && activeOverlay.parentNode) {
      activeOverlay.parentNode.removeChild(activeOverlay);
    }
    activeOverlay = null;
  }

  function openCheckout(opts) {
    opts = opts || {};
    var orderId = String(opts.orderId || '').trim();
    if (!orderId) {
      console.error('[AyurveezPay] Pass an orderId created on your server.');
      return;
    }

    closeModal();

    var overlay = doc.createElement('div');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:999999;background:rgba(15,23,42,0.62);display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(4px);';

    var frameWrap = doc.createElement('div');
    frameWrap.style.cssText = 'position:relative;width:100%;max-width:800px;height:min(620px,94vh);background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 24px 60px rgba(15,23,42,0.35);';

    var closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'Close';
    closeBtn.style.cssText = 'position:absolute;top:12px;right:12px;z-index:2;border:1px solid #e2e8f0;background:#ffffff;color:#0f172a;border-radius:8px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer;';
    closeBtn.onclick = function () {
      closeModal();
      if (typeof opts.onClose === 'function') opts.onClose();
    };

    var iframe = doc.createElement('iframe');
    var orderToken = String(opts.orderToken || opts.token || '').trim();
    iframe.src = baseUrl + '/pay/' + encodeURIComponent(orderId) + '?embed=1' + (orderToken ? '&t=' + encodeURIComponent(orderToken) : '');
    iframe.style.cssText = 'width:100%;height:100%;border:0;display:block;';
    iframe.setAttribute('allow', 'clipboard-write');

    function handleMessage(ev) {
      if (ev.origin !== baseUrl) return;
      var msg = ev.data || {};
      if (msg.type === 'ayurveez:payment:result') {
        win.dispatchEvent(new CustomEvent('ayurveez:payment:result', { detail: msg.payload }));
        if (typeof opts.onResult === 'function') opts.onResult(msg.payload);
        if (msg.payload && (msg.payload.status === 'paid' || msg.payload.status === 'cod')) {
          if (typeof opts.onSuccess === 'function') opts.onSuccess(msg.payload);
        }
      } else if (msg.type === 'ayurveez:checkout:close') {
        win.removeEventListener('message', handleMessage);
        closeModal();
        if (typeof opts.onClose === 'function') opts.onClose();
      }
    }

    win.addEventListener('message', handleMessage);
    overlay.onclick = function (e) {
      if (e.target === overlay) {
        win.removeEventListener('message', handleMessage);
        closeModal();
        if (typeof opts.onClose === 'function') opts.onClose();
      }
    };

    frameWrap.appendChild(closeBtn);
    frameWrap.appendChild(iframe);
    overlay.appendChild(frameWrap);
    doc.body.appendChild(overlay);
    activeOverlay = overlay;
  }

  win.AyurveezPay = {
    open: openCheckout,
    close: closeModal,
    baseUrl: baseUrl
  };
})(window, document);
`;
}
