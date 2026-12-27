/**
 * Shared UI utilities, escaping, hardware badges, and lightweight SVG chart renderer.
 */

export function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtTimeUtc(iso) {
  if (!iso) return '—';
  return iso.length >= 19 ? `${iso.slice(11, 19)} UTC` : iso;
}

export function fmtDuration(seconds) {
  const s = Math.max(0, Number(seconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function statusPill(label, variant = 'neutral') {
  const cls =
    variant === 'success'
      ? 'pill-success'
      : variant === 'warning'
      ? 'pill-warning'
      : variant === 'error'
      ? 'pill-error'
      : 'pill-neutral';
  return `<span class="pill ${cls}">${esc(label)}</span>`;
}

export function pageHeader(title, subtitle, rightHtml = '') {
  return `
    <div class="page-header">
      <div>
        <h1 class="t-headline-lg">${esc(title)}</h1>
        <p class="t-body-md c-muted" style="margin:4px 0 0;">${esc(subtitle)}</p>
      </div>
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">${rightHtml}</div>
    </div>
  `;
}

export function renderLineChartSvg(points, { min = 10.5, max = 12.6, stroke = '#FFFFFF', unit = 'V', label = 'Trend' } = {}) {
  const width = 600;
  const height = 120;
  const vals = points.length ? points : [11.8, 11.8];
  const span = Math.max(0.1, max - min);
  const coords = vals
    .map((v, i) => {
      const x = vals.length === 1 ? 300 : Math.round((i / (vals.length - 1)) * 580 + 10);
      const norm = Math.max(0, Math.min(1, (v - min) / span));
      const y = Math.round(104 - norm * 88);
      return `${x},${y}`;
    })
    .join(' ');
  const latest = vals[vals.length - 1];
  return `
    <svg viewBox="0 0 ${width} ${height}" style="width:100%;height:112px;display:block;" fill="none" aria-label="${esc(label)}">
      <line x1="0" y1="30" x2="600" y2="30" stroke="#232329" stroke-dasharray="4 4"></line>
      <line x1="0" y1="60" x2="600" y2="60" stroke="#232329" stroke-dasharray="4 4"></line>
      <line x1="0" y1="90" x2="600" y2="90" stroke="#232329" stroke-dasharray="4 4"></line>
      <polyline points="${coords}" stroke="${stroke}" stroke-width="2" fill="none"></polyline>
      <text x="8" y="22" fill="#9CA3AF" font-family="Spline Sans Mono, monospace" font-size="10">${esc(max)}${esc(unit)}</text>
      <text x="8" y="108" fill="#9CA3AF" font-family="Spline Sans Mono, monospace" font-size="10">${esc(min)}${esc(unit)}</text>
      <text x="530" y="22" fill="${stroke}" font-family="Spline Sans Mono, monospace" font-size="11">${esc(latest)}${esc(unit)}</text>
    </svg>
  `;
}

export function canControl(store) {
  return Boolean(store.user && (store.user.role === 'Admin' || store.user.role === 'Operator'));
}
