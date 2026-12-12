/**
 * Barcode and QR code support for physical book copies.
 *
 *  - QR codes      : generated with the `qrcode` library (vendored, MIT).
 *  - Barcode labels: generated with JsBarcode (CODE128, vendored, MIT).
 *
 * Payload convention:  TSSLIB:COPY:<barcode>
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
