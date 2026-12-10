/**
 * Dependency-free SVG charts tuned for the TSS Library palette.
 * Each chart renders accessible markup: a <title> per data point, plus a
 * visually hidden table alternative for screen readers.
 */
import { escapeHtml as esc, formatNumber, num } from './util.js';

const PALETTE = ['#0e8a96', '#0b2545', '#f79009', '#7a5af8', '#12b76a', '#175cd3', '#f04438', '#667085'];

function ticks(max, count = 4) {
  if (max <= 0) return [0, 1];
  const rawStep = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  const out = [];
  for (let v = 0; v <= Math.ceil(max / step) * step + 0.0001; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

function legend(series) {
  if (!series || series.length <= 1) return '';
  return `<div class="legend">${series.map((s, i) => `<span class="key"><span class="swatch" style="background:${s.color || PALETTE[i % PALETTE.length]}"></span>${esc(s.name)}</span>`).join('')}</div>`;
}

function tableAlt(headers, rows) {
  return `<table class="visually-hidden"><caption>Chart data</caption><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

/**
 * Grouped vertical bar chart.
 * @param {{labels: string[], series: {name: string, values: number[], color?: string}[], height?: number, ariaLabel?: string}} config
 */
export function barChart({ labels = [], series = [], height = 240, ariaLabel = 'Bar chart' }) {
  if (!labels.length) return `<div class="empty-state small">No data to chart yet</div>`;
  const W = 640, H = height;
  const pad = { top: 14, right: 12, bottom: 30, left: 38 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;
  const allValues = series.flatMap((s) => s.values.map((v) => num(v)));
  const maxValue = Math.max(...allValues, 1);
  const tickValues = ticks(maxValue, 4);
  const scaleMax = tickValues[tickValues.length - 1] || 1;
  const groupW = innerW / labels.length;
  const barW = Math.min(26, (groupW - 14) / Math.max(series.length, 1));
  const y = (v) => pad.top + innerH - (num(v) / scaleMax) * innerH;

  const gridEls = tickValues.map((t) => `
    <line class="grid-line" x1="${pad.left}" x2="${W - pad.right}" y1="${y(t)}" y2="${y(t)}"/>
    <text class="axis-label" x="${pad.left - 6}" y="${y(t) + 3}" text-anchor="end">${t}</text>`).join('');

  const bars = labels.map((label, li) => {
    const groupX = pad.left + li * groupW;
    const totalBarsW = barW * series.length + 4 * (series.length - 1);
    const startX = groupX + (groupW - totalBarsW) / 2;
    const barEls = series.map((s, si) => {
      const value = num(s.values[li]);
      const bx = startX + si * (barW + 4);
      const by = y(value);
      const bh = Math.max(0, pad.top + innerH - by);
      return `<rect class="bar" x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}"
        rx="${Math.min(3, barW / 2)}" fill="${s.color || PALETTE[si % PALETTE.length]}">
        <title>${esc(s.name)} · ${esc(label)}: ${formatNumber(value)}</title></rect>`;
    }).join('');
    const showEvery = labels.length > 8 ? Math.ceil(labels.length / 8) : 1;
    const showLabel = li % showEvery === 0 || li === labels.length - 1;
    return `${barEls}${showLabel ? `<text class="axis-label" x="${(groupX + groupW / 2).toFixed(1)}" y="${H - 10}" text-anchor="middle">${esc(label)}</text>` : ''}`;
  }).join('');

  return `
    <div class="chart" role="img" aria-label="${esc(ariaLabel)}">
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
        ${gridEls}${bars}
      </svg>
      ${legend(series)}
      ${tableAlt(['Period', ...series.map((s) => s.name)], labels.map((l, i) => [l, ...series.map((s) => formatNumber(s.values[i]))]))}
    </div>`;
}

/** Smooth-ish line/area chart (single or multi series). */
export function lineChart({ labels = [], series = [], height = 240, ariaLabel = 'Line chart' }) {
  if (!labels.length) return `<div class="empty-state small">No data to chart yet</div>`;
  const W = 640, H = height;
  const pad = { top: 14, right: 12, bottom: 30, left: 38 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;
  const allValues = series.flatMap((s) => s.values.map((v) => num(v)));
  const tickValues = ticks(Math.max(...allValues, 1), 4);
  const scaleMax = tickValues[tickValues.length - 1] || 1;
  const x = (i) => pad.left + (labels.length === 1 ? innerW / 2 : (i / (labels.length - 1)) * innerW);
  const y = (v) => pad.top + innerH - (num(v) / scaleMax) * innerH;

  const gridEls = tickValues.map((t) => `
    <line class="grid-line" x1="${pad.left}" x2="${W - pad.right}" y1="${y(t)}" y2="${y(t)}"/>
    <text class="axis-label" x="${pad.left - 6}" y="${y(t) + 3}" text-anchor="end">${t}</text>`).join('');

  const seriesEls = series.map((s, si) => {
    const color = s.color || PALETTE[si % PALETTE.length];
    const points = s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const area = `M ${x(0).toFixed(1)} ${(pad.top + innerH).toFixed(1)} L ${s.values.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' L ')} L ${x(labels.length - 1).toFixed(1)} ${(pad.top + innerH).toFixed(1)} Z`;
    const dots = s.values.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="3" fill="#fff" stroke="${color}" stroke-width="2"><title>${esc(s.name)} · ${esc(labels[i])}: ${formatNumber(v)}</title></circle>`).join('');
    return `${si === 0 ? `<path d="${area}" fill="${color}" opacity="0.07"/>` : ''}
      <polyline points="${points}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>${dots}`;
  }).join('');

  const showEvery = labels.length > 8 ? Math.ceil(labels.length / 8) : 1;
  const labelEls = labels.map((l, i) => ((i % showEvery === 0 || i === labels.length - 1)
    ? `<text class="axis-label" x="${x(i).toFixed(1)}" y="${H - 10}" text-anchor="middle">${esc(l)}</text>` : '')).join('');

  return `
    <div class="chart" role="img" aria-label="${esc(ariaLabel)}">
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${gridEls}${seriesEls}${labelEls}</svg>
      ${legend(series)}
      ${tableAlt(['Period', ...series.map((s) => s.name)], labels.map((l, i) => [l, ...series.map((s) => formatNumber(s.values[i]))]))}
    </div>`;
}

/** Donut chart with centre label. */
export function donutChart({ segments = [], centerValue = '', centerLabel = '', size = 168, ariaLabel = 'Donut chart' }) {
  const total = segments.reduce((sum, s) => sum + num(s.value), 0);
  const r = 54;
  const c = 2 * Math.PI * r;
  if (!total) {
    return `<div class="empty-state small">No data yet</div>`;
  }
  let offset = 0;
  const rings = segments.map((s, i) => {
    const value = num(s.value);
    const len = (value / total) * c;
    const dash = `${len} ${c - len}`;
    const el = `<circle cx="84" cy="84" r="${r}" fill="none" stroke="${s.color || PALETTE[i % PALETTE.length]}"
      stroke-width="18" stroke-dasharray="${dash}" stroke-dashoffset="${-offset}"
      transform="rotate(-90 84 84)"><title>${esc(s.label)}: ${formatNumber(value)}</title></circle>`;
    offset += len;
    return el;
  }).join('');
  return `
    <div class="donut-wrap">
      <div class="chart" role="img" aria-label="${esc(ariaLabel)}" style="width:${size}px;flex:none">
        <svg viewBox="0 0 168 168">
          <circle cx="84" cy="84" r="${r}" fill="none" stroke="#eef1f5" stroke-width="18"/>
          ${rings}
          <text class="donut-center" x="84" y="82" text-anchor="middle">${esc(centerValue)}</text>
          <text class="donut-center-sm" x="84" y="100" text-anchor="middle">${esc(centerLabel)}</text>
        </svg>
      </div>
      <div class="legend" style="flex-direction:column;gap:.4rem;margin:0">
        ${segments.map((s, i) => `<span class="key"><span class="swatch" style="background:${s.color || PALETTE[i % PALETTE.length]}"></span>${esc(s.label)} <strong style="margin-left:.25rem;color:var(--ink-900)">${formatNumber(s.value)}</strong></span>`).join('')}
      </div>
    </div>`;
}

/** Horizontal bars for ranked lists (most borrowed, active readers…). */
export function hbarChart({ rows = [], color = '#0e8a96', ariaLabel = 'Ranked bar chart' }) {
  if (!rows.length) return `<div class="empty-state small">No data yet</div>`;
  const max = Math.max(...rows.map((r) => num(r.value)), 1);
  return `
    <div class="chart" role="img" aria-label="${esc(ariaLabel)}">
      <div class="stack" style="gap:.65rem">
        ${rows.map((row) => `
          <div>
            <div class="row-between" style="gap:.75rem;margin-bottom:.25rem">
              <span class="small truncate" style="color:var(--ink-700);max-width:75%">${esc(row.label)}</span>
              <span class="small strong" style="color:var(--ink-900)">${formatNumber(row.value)}</span>
            </div>
            <div class="progress"><span style="width:${Math.max(3, (num(row.value) / max) * 100)}%;background:${color}"></span></div>
          </div>`).join('')}
      </div>
    </div>`;
}

export { PALETTE };
