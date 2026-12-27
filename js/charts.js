// Zero-dependency crisp SVG Charts: Technical Radar, BPM Line Chart & 12-Key Heatmap

export function renderRadarChart(container, pillars, scores) {
  const size = 280;
  const cx = size / 2;
  const cy = size / 2;
  const rMax = 92;
  const n = pillars.length;

  const point = (idx, valPct) => {
    const angle = (Math.PI * 2 * idx) / n - Math.PI / 2;
    const r = (Math.max(5, Math.min(100, valPct)) / 100) * rMax;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  let rings = '';
  [25, 50, 75, 100].forEach((lvl) => {
    const pts = pillars.map((_, i) => point(i, lvl).join(',')).join(' ');
    rings += `<polygon points="${pts}" fill="none" stroke="#2c3645" stroke-width="1"/>`;
  });

  let axes = '';
  let labels = '';
  pillars.forEach((p, i) => {
    const [x, y] = point(i, 100);
    axes += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#2c3645" stroke-width="1"/>`;
    const [lx, ly] = point(i, 124);
    const sc = scores[p.id] || 0;
    labels += `<text x="${lx}" y="${ly}" fill="#e6edf3" font-size="11" font-weight="600" text-anchor="middle" dominant-baseline="middle">${p.short} (${sc})</text>`;
  });

  const dataPts = pillars.map((p, i) => point(i, scores[p.id] || 0).join(',')).join(' ');
  const dots = pillars.map((p, i) => {
    const [x, y] = point(i, scores[p.id] || 0);
    return `<circle cx="${x}" cy="${y}" r="4.5" fill="#f0b429" stroke="#0d1117" stroke-width="1.5"/>`;
  }).join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${size} ${size}" width="290" height="290">
      ${rings}
      ${axes}
      <polygon points="${dataPts}" fill="rgba(240, 180, 41, 0.25)" stroke="#f0b429" stroke-width="2.2"/>
      ${dots}
      ${labels}
    </svg>
  `;
}

export function renderBpmChart(container, history) {
  if (!history || history.length < 1) {
    container.innerHTML = `<p class="muted-sm">Encara no hi ha registres per a aquest exercici. Registra una sessió al Faristol per veure la corba de BPM!</p>`;
    return;
  }

  const w = 440, h = 220;
  const pad = { top: 20, right: 20, bottom: 32, left: 42 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const bpms = history.map((d) => d.bpm);
  const minB = Math.max(30, Math.min(...bpms) - 8);
  const maxB = Math.max(minB + 16, Math.max(...bpms) + 8);

  const xOf = (i) => history.length === 1
    ? pad.left + plotW / 2
    : pad.left + (i / (history.length - 1)) * plotW;
  const yOf = (v) => pad.top + plotH - ((v - minB) / (maxB - minB)) * plotH;

  let grid = '';
  for (let i = 0; i <= 4; i++) {
    const val = Math.round(minB + ((maxB - minB) * i) / 4);
    const y = yOf(val);
    grid += `<line x1="${pad.left}" y1="${y}" x2="${w - pad.right}" y2="${y}" stroke="#2c3645" stroke-dasharray="3,3"/>`;
    grid += `<text x="${pad.left - 8}" y="${y + 4}" fill="#8b949e" font-size="10" text-anchor="end">${val}</text>`;
  }

  const linePts = history.map((d, i) => `${xOf(i)},${yOf(d.bpm)}`).join(' ');
  const colorMap = { green: '#22c55e', yellow: '#f59e0b', red: '#ef4444' };
  const dots = history.map((d, i) => {
    const x = xOf(i), y = yOf(d.bpm);
    const col = colorMap[d.rating] || '#f0b429';
    return `<circle cx="${x}" cy="${y}" r="4.5" fill="${col}" stroke="#0d1117" stroke-width="1.5"><title>${d.date.slice(0,10)}: ${d.bpm} BPM</title></circle>`;
  }).join('');

  const firstLbl = history[0].date.slice(5, 10);
  const lastLbl = history[history.length - 1].date.slice(5, 10);

  container.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="220">
      ${grid}
      ${history.length > 1 ? `<polyline points="${linePts}" fill="none" stroke="#f0b429" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
      ${dots}
      <text x="${pad.left}" y="${h - 8}" fill="#8b949e" font-size="10">${firstLbl}</text>
      <text x="${w - pad.right}" y="${h - 8}" fill="#8b949e" font-size="10" text-anchor="end">${lastLbl}</text>
    </svg>
  `;
}

export function renderKeysHeatmap(container, keys, keyStats) {
  const maxVal = Math.max(1, ...keys.map((k) => keyStats[k] || 0));
  container.innerHTML = keys.map((k) => {
    const count = keyStats[k] || 0;
    const ratio = count / maxVal;
    const bg = count === 0
      ? 'rgba(239, 68, 68, 0.08)'
      : `rgba(240, 180, 41, ${0.14 + ratio * 0.52})`;
    const border = count === 0 ? 'rgba(239, 68, 68, 0.28)' : 'rgba(240, 180, 41, 0.55)';
    return `
      <div class="key-cell" style="background:${bg}; border-color:${border}">
        <div class="key-cell-name">${k}</div>
        <div class="key-cell-count">${count} ${count === 1 ? 'vegada' : 'vegades'}</div>
      </div>
    `;
  }).join('');
}
