/**
 * Barcode and QR code support for physical book copies.
 *
 *  - QR codes      : generated with the `qrcode` library (vendored, MIT).
 *  - Barcode labels: generated with JsBarcode (CODE128, vendored, MIT).
 *  - Scanning      : camera via BarcodeDetector where the browser supports it,
 *                    with jsQR (QR only) as the cross-browser fallback, plus
 *                    manual barcode entry everywhere.
 *
 * Payload convention:  TSSLIB:COPY:<barcode>
 * A scanner may also hand back the bare barcode, so parsing accepts both.
 */
import { escapeHtml as esc } from './util.js';

export const COPY_QR_PREFIX = 'TSSLIB:COPY:';

function qrLib() {
  const lib = globalThis.QRCode;
  if (!lib) throw new Error('QR library not loaded');
  return lib;
}

function barcodeLib() {
  const lib = globalThis.JsBarcode;
  if (!lib) throw new Error('Barcode library not loaded');
  return lib;
}

export function copyPayload(barcode) {
  return `${COPY_QR_PREFIX}${String(barcode || '').trim()}`;
}

/**
 * Normalise whatever a scanner produced.
 * @param {string} raw
 * @returns {{barcode: string, type: 'copy'|'unknown', raw: string}}
 */
export function parseScanValue(raw) {
  const text = String(raw || '').trim();
  if (!text) return { barcode: '', type: 'unknown', raw: text };
  if (text.startsWith(COPY_QR_PREFIX)) {
    return { barcode: text.slice(COPY_QR_PREFIX.length).trim().toUpperCase(), type: 'copy', raw: text };
  }
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      const fromQuery = url.searchParams.get('copy') || url.searchParams.get('barcode');
      if (fromQuery) return { barcode: fromQuery.trim().toUpperCase(), type: 'copy', raw: text };
      const last = url.pathname.split('/').filter(Boolean).pop();
      if (last && /^tss-/i.test(last)) return { barcode: last.toUpperCase(), type: 'copy', raw: text };
    } catch {
      /* fall through */
    }
  }
  if (/^TSS-[A-Z0-9]+-[A-Z0-9]+-\d+$/i.test(text)) {
    return { barcode: text.toUpperCase(), type: 'copy', raw: text };
  }
  return { barcode: text.toUpperCase(), type: 'unknown', raw: text };
}

/** QR code as an SVG string. */
export function qrSvg(text, { size = 160, margin = 1 } = {}) {
  // The vendored library is synchronous when given no callback only for SVG in
  // some versions, so we build it through a small synchronous shim when possible.
  const lib = qrLib();
  let result = '';
  lib.toString(String(text), { type: 'svg', margin, width: size, errorCorrectionLevel: 'M' }, (err, svg) => {
    if (!err) result = svg;
  });
  if (!result) {
    // Fallback: try the promise API.
    try {
      const maybe = lib.toString(String(text), { type: 'svg', margin, width: size });
      if (typeof maybe === 'string') result = maybe;
    } catch {
      result = '';
    }
  }
  return result;
}

/** QR code as a PNG data URL (used for printing/downloading labels). */
export function qrDataUrl(text, { size = 256 } = {}) {
  return new Promise((resolve, reject) => {
    qrLib().toDataURL(String(text), { margin: 1, width: size, errorCorrectionLevel: 'M' }, (err, url) => {
      if (err) reject(err);
      else resolve(url);
    });
  });
}

/** Render a CODE128 barcode into an existing <svg> element. */
export function drawBarcode(svgElement, value, options = {}) {
  if (!svgElement) return;
  barcodeLib()(svgElement, String(value), {
    format: 'CODE128',
    width: options.width || 1.7,
    height: options.height || 46,
    displayValue: options.displayValue !== false,
    font: 'DM Sans, Arial, sans-serif',
    fontSize: options.fontSize || 13,
    textMargin: 2,
    margin: options.margin ?? 6,
    lineColor: options.lineColor || '#101828',
    background: '#ffffff',
    valid: () => {}
  });
}

/** Barcode as an inline SVG markup string. */
export function barcodeSvg(value, options = {}) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  try {
    drawBarcode(svg, value, options);
    return svg.outerHTML;
  } catch {
    return `<div class="small muted">Barcode unavailable for “${esc(value)}”</div>`;
  }
}

export function isCameraSupported() {
  return Boolean(
    typeof navigator !== 'undefined'
    && navigator.mediaDevices
    && typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

/**
 * Start a camera scanning session.
 * @param {HTMLVideoElement} video
 * @param {{onResult: (result: {barcode: string, raw: string, type: string}) => void, onError?: (message: string) => void, onStatus?: (message: string) => void}} handlers
 * @returns {Promise<{stop: Function}>}
 */
export async function startScanner(video, handlers) {
  const { onResult, onError, onStatus } = handlers;
  if (!isCameraSupported()) {
    const message = 'This browser cannot access a camera. Type the barcode in the field instead.';
    if (onError) onError(message);
    throw new Error(message);
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
      audio: false
    });
  } catch (err) {
    const message = err && err.name === 'NotAllowedError'
      ? 'Camera permission was blocked. Allow camera access in the browser settings, or type the barcode manually.'
      : err && err.name === 'NotFoundError'
        ? 'No camera was found on this device. Type the barcode manually.'
        : `Camera could not start (${err && err.name ? err.name : 'unknown error'}). Type the barcode manually.`;
    if (onError) onError(message);
    throw new Error(message);
  }

  video.srcObject = stream;
  video.setAttribute('playsinline', 'true');
  video.muted = true;
  try { await video.play(); } catch { /* iOS may require a user gesture; already in one */ }

  let stopped = false;
  let frameHandle = null;
  let detector = null;

  if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      const formats = ['qr_code', 'code_128', 'code_39'].filter((f) => supported.includes(f));
      if (formats.length) detector = new window.BarcodeDetector({ formats });
      if (onStatus) onStatus(`Scanning for ${formats.map((f) => (f === 'qr_code' ? 'QR codes' : 'barcodes')).join(' and ')}…`);
    } catch {
      detector = null;
    }
  }
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  let jsqr = null;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (frameHandle) cancelAnimationFrame(frameHandle);
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
  };

  const finish = (raw) => {
    const parsed = parseScanValue(raw);
    stop();
    onResult(parsed);
  };

  const tick = async () => {
    if (stopped) return;
    try {
      if (video.readyState >= 2 && video.videoWidth) {
        if (detector) {
          const found = await detector.detect(video);
          if (found && found.length) {
            finish(found[0].rawValue);
            return;
          }
        } else {
          if (!jsqr) {
            const mod = await import('../vendor/jsqr-loader.js');
            jsqr = await mod.loadJsQR();
          }
          const w = Math.min(video.videoWidth, 720);
          const h = Math.round((video.videoHeight / video.videoWidth) * w);
          canvas.width = w;
          canvas.height = h;
          context.drawImage(video, 0, 0, w, h);
          const image = context.getImageData(0, 0, w, h);
          const code = jsqr(image.data, w, h, { inversionAttempts: 'dontInvert' });
          if (code && code.data) {
            finish(code.data);
            return;
          }
        }
      }
    } catch (err) {
      console.warn('[tss] scan frame failed', err);
    }
    frameHandle = requestAnimationFrame(tick);
  };

  if (!detector && onStatus) onStatus('Scanning for QR codes. For printed barcodes use manual entry or a device with the BarcodeDetector API.');
  frameHandle = requestAnimationFrame(tick);
  return { stop };
}

/** Build printable label markup for a copy. */
export function labelMarkup(copy, book, qrSvgMarkup, barcodeSvgMarkup) {
  return `
    <div class="label-card">
      <div style="flex:none;width:72px" class="qr-slot">${qrSvgMarkup || ''}</div>
      <div style="flex:1;min-width:0">
        <div style="font-size:.68rem;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-500)">TSS Library · Tema Secondary School</div>
        <div style="font-weight:700;font-size:.86rem;line-height:1.25;margin:.15rem 0 .1rem">${esc(book ? book.title : 'Unknown title')}</div>
        <div style="font-size:.72rem;color:var(--ink-600)">${esc(book ? book.bookCode : '')}${book && book.shelfLocation ? ` · ${esc(book.shelfLocation)}` : ''}</div>
        <div class="barcode-slot" style="margin-top:.35rem">${barcodeSvgMarkup || ''}</div>
      </div>
    </div>`;
}
