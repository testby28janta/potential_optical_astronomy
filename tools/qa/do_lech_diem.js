// Đo độ lệch (px) giữa tọa độ thật và tâm ký hiệu của các điểm trên bản đồ ở nhiều mức zoom.
const { chromium } = require('playwright');
// Cần thư viện MapLibre, SunCalc, proj4 tải sẵn trong thư mục VENDOR (mặc định ./vendor).
const V = process.env.VENDOR || 'vendor';
const PAGE = process.argv[2] || 'http://localhost:8812/index.html';
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  await p.route('**/*', r => {
    const u = r.request().url();
    if (u.includes('maplibre-gl@4.7.1')) return r.fulfill({ path: V + '/maplibre-gl-4.7.1/package/dist/maplibre-gl.js', contentType: 'application/javascript' });
    if (u.includes('suncalc@1.9.0')) return r.fulfill({ path: V + '/suncalc-1.9.0/package/suncalc.js', contentType: 'application/javascript' });
    if (u.includes('proj4@2.11.0')) return r.fulfill({ path: V + '/proj4-2.11.0/package/dist/proj4.js', contentType: 'application/javascript' });
    if (u.includes('fonts.g') || u.includes('open-meteo')) return r.abort();
    return r.continue();
  });
  await p.addInitScript(() => { let v; window.__mk = []; Object.defineProperty(window, 'maplibregl', { configurable: true, get: () => v, set: x => { v = x; const a = x.Marker.prototype.addTo; x.Marker.prototype.addTo = function (m) { window.__mk.push(this); return a.call(this, m); }; } }); });
  await p.goto(PAGE + '#ban-do'); await p.waitForTimeout(4000);
  for (const z of [4.2, 5.5, 7, 9]) {
    const res = await p.evaluate(async z => {
      S.map.jumpTo({ center: [106, 16], zoom: z }); await new Promise(r => setTimeout(r, 600));
      const box = S.map.getContainer().getBoundingClientRect(), out = [];
      const sym = el => el.querySelector('svg, i:not(.pulse)') || el;
      for (const m of window.__mk) {
        const el = m.getElement(); if (getComputedStyle(el).display === 'none') continue;
        const s = sym(el); if (getComputedStyle(s).display === 'none') continue;
        const r = s.getBoundingClientRect(); if (!r.width) continue;
        const pt = S.map.project(m.getLngLat());
        const kind = el.classList[0];
        if (kind === 'lbl') continue;
        out.push([kind, (el.textContent || '').trim().slice(0, 14), +(r.x + r.width / 2 - box.x - pt.x).toFixed(1), +(r.y + r.height / 2 - box.y - pt.y).toFixed(1)]);
      }
      return out;
    }, z);
    const worst = res.reduce((a, r) => Math.max(a, Math.hypot(r[2], r[3])), 0);
    console.log(`zoom ${z}: ${res.length} điểm, lệch lớn nhất ${worst.toFixed(1)} px`);
    res.filter(r => Math.hypot(r[2], r[3]) > 1.5).slice(0, 8).forEach(r => console.log('   ', r.join(' | ')));
  }
  await b.close();
})();
