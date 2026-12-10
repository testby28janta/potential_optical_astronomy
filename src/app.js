'use strict';
/* Atlas thiên văn Việt Nam: bản đồ khám phá, trọng số, điểm ứng viên và dự báo đêm nay. */
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const KEYS = ['May', 'DoCao', 'Seeing', 'PWV', 'AnhSang', 'AOD'];
const KNAME = { May: 'Mây', DoCao: 'Độ cao', Seeing: 'Seeing', PWV: 'PWV', AnhSang: 'Ánh sáng', AOD: 'AOD' };
const SLUG = { 'Fansipan': 'lao-cai', 'Phong Thổ': 'lai-chau', 'Lang Biang': 'lam-dong', 'Kon Ka Kinh': 'gia-lai', 'Chư Yang Sin': 'dak-lak', 'Ngọc Linh': 'da-nang' };
const VN2000 = '+proj=lcc +lat_0=4 +lon_0=108 +lat_1=11 +lat_2=21 +x_0=0 +y_0=0 +ellps=WGS84 +towgs84=-191.90441429,-39.30318279,-111.45032835,-0.00928836,0.01975479,-0.00427372,0.252906278 +units=m +no_defs';
const NO_DATA = [207, 207, 207];
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

/* ---------- định dạng số kiểu Việt Nam ---------- */
function fmt(v, d = 0) {
  if (v == null || !isFinite(v)) return '–';
  const neg = v < 0; let s = Math.abs(v).toFixed(d);
  let [i, f] = s.split('.');
  if (i.length > 4) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (neg ? '−' : '') + i + (f ? ',' + f : '');
}
function fmtVal(k, v) {
  if (v == null || !isFinite(v)) return '–';
  switch (k) {
    case 'May': return fmt(v * 100, 0) + ' %';
    case 'DoCao': return fmt(Math.round(v / 10) * 10, 0) + ' m';
    case 'Seeing': return fmt(v, 2) + '″';
    case 'PWV': return fmt(v, 1) + ' mm';
    case 'AnhSang': return v < 10 ? fmt(v, 2) : fmt(v, 0);
    case 'AOD': return fmt(v, 2);
  }
  return fmt(v, 2);
}
const lightUnit = 'nW·cm⁻²·sr⁻¹';
function hex2rgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

/* ---------- trạng thái ---------- */
const S = {
  grid: null, cfg: null, stats: null, base: {}, arrays: {}, lut: {}, layer: 'SI', opacity: 1,
  weights: null, custom: null, customOn: false, map: null, canvas: null, ctx: null, img: null,
  rowW: null, cand: null, sel: null, ready: false, loadingP: null,
};

async function getJSON(u) { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }
// tệp dùng ở nhiều chỗ (thống kê, bản chụp dự báo) chỉ tải một lần
const jsonP = {};
const getJSON1 = u => jsonP[u] || (jsonP[u] = getJSON(u).catch(e => { delete jsonP[u]; throw e; }));
// thư viện bản đồ: nạp khi mở bản đồ hoặc lúc trình duyệt rảnh, không chặn trang chủ
function loadScript(src) {
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.async = true; s.onload = ok; s.onerror = () => { s.remove(); no(new Error(src)); }; document.head.append(s); });
}
let libP = null;
function mapLibs() {
  if (libP) return libP;
  const L = typeof LIBS === 'undefined' ? {} : LIBS;
  const ml = window.maplibregl ? Promise.resolve() : loadScript(L.maplibre);
  if (!window.proj4 && L.proj4) loadScript(L.proj4).catch(() => {}); // chỉ để ghi tọa độ VN-2000 trong bảng giá trị, thiếu cũng không sao
  libP = ml; libP.catch(() => (libP = null));
  return libP;
}
async function loadBin(id) {
  // mỗi lớp là PNG RGB: R = byte cao, G = byte thấp của giá trị uint16 (0 = không có dữ liệu)
  const r = await fetch(`data/${id}.png`);
  if (!r.ok) throw new Error(id + ' ' + r.status);
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(bmp, 0, 0);
  const px = cx.getImageData(0, 0, bmp.width, bmp.height).data;
  const out = new Uint16Array(bmp.width * bmp.height);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (px[j] << 8) | px[j + 1];
  return out;
}
const layerCfg = id => S.cfg.layers.find(l => l.id === id);
function decode(id, q) { const c = layerCfg(id); return q ? (q - 1) * c.scale + c.off : NaN; }

/* ---------- thang màu từ .qml ---------- */
function rampColor(ramp, v) {
  const it = ramp.items;
  if (ramp.type === 'DISCRETE') {
    for (const x of it) if (v <= x.v) return hex2rgb(x.c);
    return hex2rgb(it[it.length - 1].c);
  }
  if (v <= it[0].v) return hex2rgb(it[0].c);
  for (let i = 1; i < it.length; i++) {
    if (v <= it[i].v) {
      const a = it[i - 1], b = it[i], t = (v - a.v) / (b.v - a.v), A = hex2rgb(a.c), B = hex2rgb(b.c);
      return [0, 1, 2].map(j => Math.round(A[j] + (B[j] - A[j]) * t));
    }
  }
  return hex2rgb(it[it.length - 1].c);
}
function buildLut(id) {
  if (S.lut[id]) return S.lut[id];
  const c = layerCfg(id), arr = S.arrays[id];
  let mx = 0; for (let i = 0; i < arr.length; i++) if (arr[i] > mx) mx = arr[i];
  const lut = new Uint8Array((mx + 1) * 3);
  for (let q = 1; q <= mx; q++) { const col = rampColor(c.ramp, (q - 1) * c.scale + c.off); lut[q * 3] = col[0]; lut[q * 3 + 1] = col[1]; lut[q * 3 + 2] = col[2]; }
  return (S.lut[id] = lut);
}
const SI_COLORS = () => S.cfg.colors.map(hex2rgb);
function siClass(v) { const b = S.cfg.breaks; let k = 0; while (k < 4 && v > b[k]) k++; return k; }

/* ---------- vẽ lưới lên canvas ---------- */
function paint() {
  if (!S.canvas) return;
  const custom = S.layer === 'SI' && S.customOn;
  if (!custom && !S.arrays[S.layer]) return; // lớp chưa tải xong: setLayer vẽ lại khi có
  const px = S.img.data;
  px.fill(0); // ô không có dữ liệu trong suốt; chỉ tô các ô có dữ liệu
  if (custom) {
    const si = S.custom, cols = SI_COLORS(), idx = scoreIdx();
    for (let j = 0; j < idx.length; j++) {
      const i = idx[j], v = si[i], o = i * 4;
      if (v < 0) continue;
      const c = cols[siClass(v)]; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255;
    }
  } else {
    const arr = S.arrays[S.layer], lut = buildLut(S.layer), idx = validIdx(S.layer);
    for (let j = 0; j < idx.length; j++) {
      const i = idx[j], q = arr[i] * 3, o = i * 4;
      px[o] = lut[q]; px[o + 1] = lut[q + 1]; px[o + 2] = lut[q + 2]; px[o + 3] = 255;
    }
  }
  S.ctx.putImageData(S.img, 0, 0);
  const src = S.map && S.map.getSource('grid');
  if (src) { src.play(); S.map.triggerRepaint(); requestAnimationFrame(() => requestAnimationFrame(() => src.pause())); }
}

/* ---------- tải dữ liệu ---------- */
// phần nhẹ (khung lưới, thang màu, thống kê ~20 KB) dựng được bảng điều khiển và bảng ngưỡng ở trang Phương pháp
let metaP = null;
function loadMeta() {
  return metaP || (metaP = Promise.all([getJSON('data/grid.json'), getJSON('data/layers.json'), getJSON1('data/stats.json')]).then(([grid, cfg, stats]) => {
    Object.assign(S, { grid, cfg, stats });
    S.weights = { ...cfg.weights_round };
    S.cand = stats.candidates;
    return S;
  }).catch(e => { metaP = null; throw e; }));
}
// phần nặng: bản đồ nền và lưới SI, chỉ cần khi mở bản đồ
async function loadAll() {
  if (S.loadingP) return S.loadingP;
  S.loadingP = (async () => {
    const { grid } = await loadMeta();
    const names = ['lang_gieng', 'lanh_tho', 'tinh', 'bien_gioi', 'bo_bien', 'song', 'ho', 'thanh_pho', 'dai_thien_van', 'nhan'];
    const geo = await Promise.all(names.map(n => getJSON(`data/base/${n}.json`)));
    names.forEach((n, i) => (S.base[n] = geo[i]));
    await loadLayer('SI');
    // trọng số diện tích theo hàng: ô Mercator 1 km có diện tích thật ∝ cos²(vĩ độ)
    S.rowW = new Float64Array(grid.h);
    for (let r = 0; r < grid.h; r++) {
      const y = grid.y1 - (r + 0.5) * grid.res; const lat = Math.atan(Math.sinh(y / 6378137));
      S.rowW[r] = Math.cos(lat) ** 2;
    }
    return S;
  })();
  S.loadingP.catch(() => (S.loadingP = null));
  return S.loadingP;
}
// mỗi lớp tải riêng khi cần: xem lớp Mây chỉ tải lớp Mây (~120 KB), không phải cả 14 lớp (~3,6 MB)
const binP = {};
function loadLayer(id) {
  return binP[id] || (binP[id] = loadBin(id).then(a => (S.arrays[id] = a)).catch(e => { delete binP[id]; throw e; }));
}
const loadLayers = ids => Promise.all(ids.map(loadLayer)).then(() => S);
const SCORE_IDS = KEYS.map(k => 'D' + k), POINT_IDS = [...KEYS, ...SCORE_IDS];
const loadScores = () => loadLayers(SCORE_IDS); // tự đặt trọng số: 6 lớp điểm
const loadPoint = () => loadLayers(POINT_IDS); // giá trị tại một ô: 6 giá trị gốc và 6 điểm
const loadRest = () => loadLayers([...POINT_IDS, 'OnDinh', 'PTB']); // bảng giá trị khi bấm bản đồ: thêm hai lớp độ bền
/* chỉ mục các ô có dữ liệu: chỉ khoảng 12 % trong 3 triệu ô của khung lưới là đất liền, nên tính và vẽ trên
   danh sách này nhanh hơn chừng 8 lần so với duyệt cả khung */
const idxCache = {};
function validIdx(id) {
  if (idxCache[id]) return idxCache[id];
  const a = S.arrays[id]; let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i]) n++;
  const out = new Uint32Array(n);
  for (let i = 0, j = 0; i < a.length; i++) if (a[i]) out[j++] = i;
  return (idxCache[id] = out);
}
function scoreIdx() { // ô có đủ cả 6 điểm thành phần: chỉ ở đó SI tự đặt mới tính được
  if (idxCache._scores) return idxCache._scores;
  const A = SCORE_IDS.map(id => S.arrays[id]), base = validIdx(SCORE_IDS[0]);
  return (idxCache._scores = base.filter(i => A.every(a => a[i])));
}

/* ---------- bản đồ ---------- */
const TK = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function initMap() {
  if (S.map) return;
  const g = S.grid;
  S.canvas = document.createElement('canvas'); S.canvas.width = g.w; S.canvas.height = g.h;
  S.ctx = S.canvas.getContext('2d'); S.img = S.ctx.createImageData(g.w, g.h);
  const map = new maplibregl.Map({
    container: 'map', attributionControl: false, maxZoom: 11, minZoom: 3.5, dragRotate: false, pitchWithRotate: false,
    bounds: [[101.6, 6.2], [117.6, 23.6]], fitBoundsOptions: { padding: 20 },
    style: {
      version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': TK('--map-sea') } }],
    },
  });
  S.map = map;
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-right');
  map.on('load', () => {
    const B = S.base;
    map.addSource('lg', { type: 'geojson', data: B.lang_gieng });
    map.addSource('vn', { type: 'geojson', data: B.lanh_tho });
    map.addSource('tinh', { type: 'geojson', data: B.tinh, promoteId: 'ten_tinh' });
    map.addSource('bg2', { type: 'geojson', data: B.bien_gioi });
    map.addSource('coast', { type: 'geojson', data: B.bo_bien });
    map.addSource('song', { type: 'geojson', data: B.song });
    map.addSource('ho', { type: 'geojson', data: B.ho });
    map.addSource('grid', { type: 'canvas', canvas: S.canvas, coordinates: g.corners, animate: false });
    map.addLayer({ id: 'lg', type: 'fill', source: 'lg', paint: { 'fill-color': TK('--map-land') } });
    map.addLayer({ id: 'lg-l', type: 'line', source: 'lg', paint: { 'line-color': TK('--map-land-line'), 'line-width': 1 } });
    map.addLayer({ id: 'vn', type: 'fill', source: 'vn', paint: { 'fill-color': TK('--map-nodata') } });
    map.addLayer({ id: 'grid', type: 'raster', source: 'grid', paint: { 'raster-resampling': 'nearest', 'raster-opacity': S.opacity, 'raster-fade-duration': 0 } });
    map.addLayer({ id: 'ho', type: 'fill', source: 'ho', paint: { 'fill-color': TK('--map-lake') } });
    map.addLayer({ id: 'song', type: 'line', source: 'song', paint: { 'line-color': TK('--map-river'), 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 8, 1.6] } });
    map.addLayer({ id: 'tinh-dim', type: 'fill', source: 'tinh', paint: { 'fill-color': TK('--map-dim'), 'fill-opacity': ['case', ['boolean', ['feature-state', 'dim'], false], 0.38, 0], 'fill-opacity-transition': { duration: REDUCED ? 0 : 700 } } });
    map.addLayer({ id: 'tinh-l', type: 'line', source: 'tinh', paint: { 'line-color': TK('--map-prov'), 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.35, 8, 0.9], 'line-opacity': 0.35 } });
    map.addLayer({ id: 'vn-l', type: 'line', source: 'vn', paint: { 'line-color': TK('--map-vn-line'), 'line-width': 0.6 } });
    // bờ biển và đảo: màu biển, tách khỏi màu ranh giới trên đất liền
    map.addLayer({ id: 'coast', type: 'line', source: 'coast', paint: { 'line-color': TK('--map-coast'), 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.9, 8, 1.6] } });
    map.addLayer({ id: 'bg2', type: 'line', source: 'bg2', paint: { 'line-color': TK('--map-border'), 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.3, 8, 2.4], 'line-dasharray': [3, 1.2] } });
    map.addLayer({ id: 'tinh-sel', type: 'line', source: 'tinh', filter: ['==', ['get', 'ten_tinh'], ''], paint: { 'line-color': TK('--map-sel'), 'line-width': 3 } });
    addLabels();
    paint();
    $('#loading').hidden = true;
    S.ready = true;
    document.dispatchEvent(new Event('mapready'));
  });
  map.on('click', onMapClick);
  const zc = () => { const z = map.getZoom(), m = $('#map'); m.classList.toggle('hide-low', z < 4.6); m.classList.toggle('hide-obs', z < 6.2); m.classList.toggle('hide-cand', z < 5.2); };
  map.on('zoom', zc); zc();
}
function addLabels() {
  const map = S.map, B = S.base;
  // Marker tự gắn aria-label "Map marker": nhãn chữ chỉ để nhìn thì bỏ đi, nút thì đặt lại nhãn riêng
  const mk = (el, ll, anchor = 'center') => { const m = new maplibregl.Marker({ element: el, anchor }).setLngLat(ll).addTo(map); if (el.tagName !== 'BUTTON') { el.removeAttribute('aria-label'); el.setAttribute('aria-hidden', 'true'); } return m; };
  for (const f of B.nhan.features) {
    if (f.properties.loai === 'dinh') continue; // đỉnh Fansipan trùng điểm ứng viên
    const el = document.createElement('div'); el.className = 'lbl ' + f.properties.loai;
    el.textContent = f.properties.nhan.replace(/\\n/g, '\n');
    mk(el, f.geometry.coordinates);
  }
  for (const f of B.thanh_pho.features) {
    const el = document.createElement('div');
    const cap = /Hà Nội/i.test(f.properties.ten);
    el.className = 'city' + (cap ? ' capital' : ''); el.innerHTML = `<i></i><span class="pt-lbl">${f.properties.ten}</span>`;
    mk(el, f.geometry.coordinates);
  }
  for (const f of B.dai_thien_van.features) {
    const el = document.createElement('div'); el.className = 'obs';
    el.innerHTML = `<svg width="12" height="9" viewBox="0 0 12 9" aria-hidden="true"><path d="M1 8.5 A5 5 0 0 1 11 8.5 Z"/></svg><span class="pt-lbl">${f.properties.ten}</span>`;
    mk(el, f.geometry.coordinates);
  }
  for (const c of S.cand) {
    const el = document.createElement('button'); el.type = 'button'; el.className = 'cand'; el.dataset.slug = SLUG[c.ten];
    el.setAttribute('aria-label', `Điểm ứng viên ${c.ten}, ${c.tinh}`);
    el.innerHTML = `<i class="pulse"></i><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 9.2l7.1-.6z" stroke-width="1.2"/></svg><span class="pt-lbl">${c.ten}</span>`;
    el.addEventListener('click', e => { e.stopPropagation(); pickCand(SLUG[c.ten]); });
    c.marker = mk(el, [c.lon, c.lat]); c.el = el;
    el.setAttribute('aria-label', `Điểm ứng viên ${c.ten}, ${c.tinh}`);
  }
}

/* ---------- hỏi giá trị tại điểm ---------- */
function cellAt(lng, lat) {
  const g = S.grid;
  const x = lng * Math.PI / 180 * 6378137, y = Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 6378137;
  const c = Math.floor((x - g.x0) / g.res), r = Math.floor((g.y1 - y) / g.res);
  if (c < 0 || r < 0 || c >= g.w || r >= g.h) return -1;
  return r * g.w + c;
}
function pip(pt, ring) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
function provinceAt(lng, lat) {
  for (const f of S.base.tinh.features) {
    const g = f.geometry, polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
    for (const p of polys) if (pip([lng, lat], p[0]) && !p.slice(1).some(h => pip([lng, lat], h))) return f.properties.ten_tinh;
  }
  // Ô nằm sát ranh giới (đường đã giản lược hở vài trăm mét): lấy tỉnh có cạnh gần nhất trong vòng ~3 km
  const k = Math.cos(lat * Math.PI / 180); let best = 0.03 * 0.03, name = null;
  for (const f of S.base.tinh.features) {
    const g = f.geometry, polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
    for (const p of polys) {
      const r = p[0];
      for (let i = 1; i < r.length; i++) {
        const ax = (r[i - 1][0] - lng) * k, ay = r[i - 1][1] - lat, bx = (r[i][0] - lng) * k, by = r[i][1] - lat;
        const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
        const ex = ax + t * dx, ey = ay + t * dy, d = ex * ex + ey * ey;
        if (d < best) { best = d; name = f.properties.ten_tinh; }
      }
    }
  }
  return name;
}
function siNow(i) {
  if (S.customOn) return S.custom[i] >= 0 ? S.custom[i] : NaN;
  return decode('SI', S.arrays.SI[i]);
}
let popup = null;
async function onMapClick(e) {
  const { lng, lat } = e.lngLat; const i = cellAt(lng, lat);
  if (i < 0 || !S.arrays.SI[i]) return;
  const prov = provinceAt(lng, lat);
  const cand = S.cand.find(c => c.tinh === prov);
  if (currentTab() === 'uv' && cand) { location.hash = SLUG[cand.ten]; return; }
  if (currentTab() === 'pt') { if (popup) popup.remove(); goPoint(lat, lng); return; }
  // lần bấm đầu phải tải 14 lớp: mở bảng ngay với SI đã có, điền phần còn lại khi tải xong
  const ll = `${lat.toFixed(4)},${lng.toFixed(4)}`, act = `<div class="popact"><button type="button" class="btn btn--sm btn--primary" data-open-pt="${ll}">Đêm nay tại đây</button><button type="button" class="btn btn--sm" data-pin-pt="${ll}">Ghim để so sánh</button></div>`;
  if (popup) popup.remove();
  const pop = popup = new maplibregl.Popup({ maxWidth: '300px', closeButton: true }).setLngLat(e.lngLat);
  const si0 = siNow(i), cls0 = siClass(si0);
  if (!KEYS.every(k => S.arrays[k] && S.arrays['D' + k]) || !S.arrays.PTB || !S.arrays.OnDinh) {
    pop.setHTML(`<div class="pop" aria-busy="true"><h3>${prov || 'Ngoài ranh giới tỉnh'}</h3><div class="sub">Ô lưới 1 km, khí hậu mùa khô 2015 đến 2025</div>
      <div class="si"><span>SI <span class="num">${fmt(si0, 2)}</span></span><span class="pill" style="background:${S.cfg.colors[cls0]}">${S.cfg.classes[cls0]}</span></div>
      <p class="xy">Đang tải 6 giá trị gốc và 6 điểm thành phần…</p>${act}</div>`).addTo(S.map);
    try { await loadRest(); } catch (err) { if (popup === pop) pop.setHTML(`<div class="pop"><h3>${prov || 'Ngoài ranh giới tỉnh'}</h3><p class="xy">Không tải được các lớp thành phần. Hãy bấm lại.</p>${act}</div>`); return; }
    if (popup !== pop || !pop.isOpen()) return;
  }
  const rows = KEYS.map(k => {
    const raw = decode(k, S.arrays[k][i]), sc = decode('D' + k, S.arrays['D' + k][i]);
    const unit = k === 'AnhSang' ? ' ' + lightUnit : '';
    return `<tr><td>${KNAME[k]}</td><td class="n">${fmtVal(k, raw)}${unit}</td><td class="n">${fmt(sc, 2)}</td></tr>`;
  }).join('');
  const si = siNow(i), cls = siClass(si), col = S.cfg.colors[cls];
  let xy = '';
  try { const p = window.proj4('EPSG:4326', VN2000, [lng, lat]); xy = `VN-2000 Lambert: x = ${fmt(p[0] / 1000, 1)} km, y = ${fmt(p[1] / 1000, 1)} km`; } catch (err) { xy = ''; }
  const html = `<div class="pop"><h3>${prov || 'Ngoài ranh giới tỉnh'}</h3><div class="sub">Ô lưới 1 km, khí hậu mùa khô 2015 đến 2025</div>
    <table><tr><td>Tiêu chí</td><td class="n">Giá trị gốc</td><td class="n">Điểm</td></tr>${rows}</table>
    <div class="si"><span>SI ${S.customOn ? '(trọng số của bạn) ' : ''}<span class="num">${fmt(si, 2)}</span></span><span class="pill" style="background:${col}">${S.cfg.classes[cls]}</span></div>
    <div class="xy">Khi trọng số dao động (1 000 lần Monte Carlo): giữ mức gốc ${fmt(decode('OnDinh', S.arrays.OnDinh[i]) * 100, 0)} % số lần; đạt mức Trung bình trở lên ${fmt(decode('PTB', S.arrays.PTB[i]) * 100, 0)} % số lần.</div>
    <div class="xy">WGS 84: ${fmt(lat, 4)}°B, ${fmt(lng, 4)}°Đ<br>${xy}</div>${act}</div>`;
  pop.setHTML(html); if (!pop.isOpen()) pop.addTo(S.map);
}

/* ---------- chú giải và chọn lớp ---------- */
function legendHTML() {
  const id = S.layer, c = layerCfg(id); let body = '', title = c.name, unit = c.unit;
  if (id === 'SI') {
    title = S.customOn ? 'SI theo trọng số của bạn' : 'Chỉ số phù hợp SI'; unit = 'Năm mức đều trên thang 0 đến 1 (mốc Fuzzy AHP)';
    const b = S.cfg.breaks, lab = [0, ...b, 1].slice(0, 5).map((x, k) => `${fmt(x, 1)} đến ${fmt([...b, 1][k], 1)}`);
    body = `<div class="cls">${S.cfg.classes.map((n, k) => `<div><i style="background:${S.cfg.colors[k]}"></i>${n} (${lab[k]})</div>`).join('')}</div>`;
  } else if (c.ramp.type === 'DISCRETE') {
    unit = c.unit;
    body = `<div class="cls">${c.ramp.items.map(x => `<div><i style="background:${x.c}"></i>${x.l.replace(/&lt;/g, '<')}</div>`).join('')}</div>`;
  } else {
    const it = c.ramp.items, lo = it[0].v, hi = it[it.length - 1].v;
    const grad = it.map(x => `${x.c} ${((x.v - lo) / (hi - lo) * 100).toFixed(1)}%`).join(',');
    let a = it[0].l, z = it[it.length - 1].l;
    if (c.group === 'score') {
      const raw = layerCfg(c.of); const k = c.of;
      const show = v => k === 'May' ? fmt(v * 100, 0) + ' %' : k === 'DoCao' ? fmt(v, 0) + ' m' : k === 'Seeing' ? fmt(v, 1) + '″' : k === 'PWV' ? fmt(v, 0) + ' mm' : k === 'AnhSang' ? fmt(v, 2) : fmt(v, 2);
      const better = k === 'DoCao' ? '≥' : '≤', worse = k === 'DoCao' ? '≤' : '≥';
      a = `0 (${worse} ${show(c.t0)})`; z = `1 (${better} ${show(c.t1)})`; unit = 'Điểm phù hợp sau phân ngưỡng (0 đến 1)';
    } else {
      a = '≤ ' + a; z = '≥ ' + z;
      if (id === 'May') unit = '% thời gian ban đêm có mây';
    }
    body = `<div class="ramp" style="background:linear-gradient(90deg,${grad})"></div><div class="ends"><span>${a}</span><span>${z}</span></div>`;
  }
  const extra = `<div class="extra"><div><svg width="18" height="12" aria-hidden="true"><path d="M9 1l2 4.4 4.7.4-3.6 3.1 1.1 4.6L9 11l-4.2 2.5 1.1-4.6L2.3 5.8 7 5.4z" stroke-width="0.8"/></svg>Điểm ứng viên</div></div>`;
  return `<div class="t"><span>${title}</span><button type="button" id="legtog" aria-expanded="true">Thu gọn</button></div><div class="body"><div class="u">${unit}</div>${body}${extra}</div>`;
}
const DESC = {
  SI: '<b>SI</b> là tổng có trọng số của 6 điểm thành phần, chia năm mức đều trên thang 0 đến 1. Ô tốt nhất chỉ đạt 0,54: 86,3 % diện tích ở mức Rất thấp, 13,5 % Thấp, 0,3 % Trung bình, không ô nào Cao hay Rất cao.',
  May: '<b>Mây</b> có trọng số lớn nhất (0,33). Trung vị cả nước 71,7 %; Tây Bắc có nơi dưới 40 % (thấp nhất 28,7 % ở Điện Biên). Ô gốc ERA5 khoảng 28 km nên ranh giới mềm.',
  DoCao: '<b>Độ cao</b>: chỉ 9,7 % diện tích cao trên 1 000 m, mốc bắt đầu có điểm. Ô cao nhất 2 921 m gần Fansipan (trung vị về ô 1 km).',
  Seeing: '<b>Seeing</b> mô hình chỉ dao động từ 3,04 đến 3,31″, đều vượt ngưỡng 2,0″, nên điểm bằng 0 ở mọi ô. Nên đọc như chỉ báo tương đối.',
  PWV: '<b>PWV</b> giảm dần từ Nam ra Bắc: trung vị 46,0 mm ở miền Nam, 26,1 mm ở miền Bắc. Dưới 30 mm mới bắt đầu có điểm.',
  AnhSang: '<b>Ánh sáng nhân tạo</b> trải hơn ba bậc độ lớn nên chia lớp theo bậc lũy thừa. 54 % diện tích tối hơn 0,3 nW·cm⁻²·sr⁻¹.',
  OnDinh: '<b>Độ ổn định của mức</b>: tỷ lệ trong 1 000 bộ trọng số ngẫu nhiên quanh Fuzzy AHP mà ô vẫn giữ mức gốc. 64,6 % diện tích giữ mức ở ≥ 95 % số lần; các ô kém bền là ô có SI sát mốc 0,2, chủ yếu ở Tây Bắc và Tây Nguyên.',
  PTB: '<b>Xác suất đạt mức Trung bình</b>: tỷ lệ số lần ô có SI ≥ 0,4. Chỉ 79 km² đạt ≥ 90 %, gần như cả ở Lai Châu quanh ô SI cao nhất; 866 km² đạt ≥ 50 %. Fansipan đứng hạng 1 trong cả 1 000 lần.',
  AOD: '<b>AOD</b> cao ở đồng bằng sông Hồng và Bắc Trung Bộ (trung vị tỉnh tới 0,40), thấp nhất ở Lâm Đồng và Tây Nguyên. Đo ban ngày, dùng làm đại diện ban đêm.',
};
function setLayer(id) {
  S.layer = id;
  $$('[data-layer]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.layer === id)));
  const k = id.replace(/^D/, '');
  $('#lyrdesc').innerHTML = DESC[id] || DESC[KEYS.includes(k) ? k : 'SI'];
  renderLegend();
  if (id !== 'SI' && !S.arrays[id]) {
    const L = $('#loading'); L.textContent = `Đang tải lớp ${layerCfg(id).name.toLowerCase()}…`; L.hidden = false;
    loadLayer(id).then(() => { if (S.layer === id) { L.hidden = true; paint(); } })
      .catch(() => { if (S.layer === id) L.textContent = 'Không tải được lớp này. Hãy thử lại.'; setTimeout(() => { if (S.layer === id) L.hidden = true; }, 2500); });
  } else paint();
}
function renderLegend() {
  const L = $('#legend');
  if (!L.dataset.init) { L.dataset.init = '1'; if (window.innerWidth < 600) L.classList.add('min'); }
  const min = L.classList.contains('min');
  L.innerHTML = legendHTML();
  const t = $('#legtog'); t.textContent = min ? 'Mở' : 'Thu gọn'; t.setAttribute('aria-expanded', String(!min));
  t.onclick = () => { L.classList.toggle('min'); const m = L.classList.contains('min'); t.textContent = m ? 'Mở' : 'Thu gọn'; t.setAttribute('aria-expanded', String(!m)); };
}
function buildLayerList() {
  const box = $('#lyrlist');
  for (const k of KEYS) {
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = layerCfg(k).name;
    const a = document.createElement('button'); a.type = 'button'; a.className = 'chip'; a.dataset.layer = k; a.textContent = 'Gốc'; a.setAttribute('aria-pressed', 'false'); a.setAttribute('aria-label', layerCfg(k).name + ', giá trị gốc');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.dataset.layer = 'D' + k; b.textContent = 'Điểm'; b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', layerCfg(k).name + ', điểm 0 đến 1');
    box.append(nm, a, b);
  }
  const nm2 = document.createElement('span'); nm2.className = 'nm'; nm2.textContent = 'Độ ổn định khi trọng số thay đổi';
  const c1 = document.createElement('button'); c1.type = 'button'; c1.className = 'chip'; c1.dataset.layer = 'OnDinh'; c1.textContent = 'Giữ mức'; c1.setAttribute('aria-pressed', 'false');
  const c2 = document.createElement('button'); c2.type = 'button'; c2.className = 'chip'; c2.dataset.layer = 'PTB'; c2.textContent = 'P(SI ≥ 0,4)'; c2.setAttribute('aria-pressed', 'false');
  box.append(nm2, c1, c2);
  $$('[data-layer]').forEach(b => b.addEventListener('click', () => setLayer(b.dataset.layer)));
  $('#opac').addEventListener('input', e => {
    S.opacity = e.target.value / 100; $('#opacv').textContent = e.target.value + ' %';
    if (S.map && S.map.getLayer('grid')) S.map.setPaintProperty('grid', 'raster-opacity', gridOpacity());
  });
}

/* ---------- trọng số ---------- */
function normW(w) { const s = KEYS.reduce((a, k) => a + w[k], 0) || 1; const o = {}; KEYS.forEach(k => (o[k] = w[k] / s)); return o; }
function candSI(c, w) { return KEYS.reduce((a, k) => a + w[k] * c['D_' + k], 0); }
function buildWeights() {
  const box = $('#wlist');
  for (const k of KEYS) {
    const r = document.createElement('div'); r.className = 'wrow';
    r.innerHTML = `<label for="w-${k}">${KNAME[k]}</label><input type="range" id="w-${k}" min="0" max="100" step="1" value="${Math.round(S.cfg.weights_round[k] * 100)}"><output id="wo-${k}">${fmt(S.cfg.weights_round[k], 2)}</output>`;
    box.append(r);
  }
  let t = null;
  const onIn = () => {
    KEYS.forEach(k => (S.weights[k] = +$('#w-' + k).value));
    updateWeightsUI();
    clearTimeout(t); t = setTimeout(recompute, 60);
  };
  KEYS.forEach(k => $('#w-' + k).addEventListener('input', onIn));
  $('#wreset').addEventListener('click', () => { KEYS.forEach(k => ($('#w-' + k).value = Math.round(S.cfg.weights_round[k] * 100))); onIn(); });
  KEYS.forEach(k => (S.weights[k] = Math.round(S.cfg.weights_round[k] * 100)));
  updateWeightsUI();
}
function isDefaultW() { return KEYS.every(k => Math.abs(normW(S.weights)[k] - S.cfg.weights_round[k]) < 0.004); }
function updateWeightsUI() {
  const w = normW(S.weights);
  KEYS.forEach(k => ($('#wo-' + k).textContent = fmt(w[k], 2)));
  $('#wsum').textContent = 'Tổng = ' + fmt(KEYS.reduce((a, k) => a + w[k], 0), 2);
  const base = S.cand.map(c => ({ c, si: candSI(c, S.cfg.weights_round) })).sort((a, b) => b.si - a.si);
  const now = S.cand.map(c => ({ c, si: candSI(c, w) })).sort((a, b) => b.si - a.si);
  $('#ranktab tbody').innerHTML = now.map((x, i) => {
    const r0 = base.findIndex(y => y.c === x.c); const d = r0 - i;
    const mv = d > 0 ? `<span class="mv up">▲ ${d}</span>` : d < 0 ? `<span class="mv dn">▼ ${-d}</span>` : '<span class="mv eq">=</span>';
    return `<tr><td class="num">${i + 1}</td><td>${x.c.ten}<br><span style="font-size:0.75rem;color:var(--muted)">${x.c.tinh}</span></td><td class="n num">${fmt(x.si, 3)}</td><td class="n">${mv}</td></tr>`;
  }).join('');
}
async function recompute() {
  await loadAll();
  const def = isDefaultW();
  if (def) { S.customOn = false; } else {
    await loadScores();
    const w = normW(S.weights), n = S.grid.w * S.grid.h;
    if (!S.custom) S.custom = new Float32Array(n).fill(-1); // ô thiếu một trong 6 điểm giữ −1
    const [A0, A1, A2, A3, A4, A5] = SCORE_IDS.map(id => S.arrays[id]), [W0, W1, W2, W3, W4, W5] = KEYS.map(k => w[k] * 1e-4);
    const si = S.custom, idx = scoreIdx();
    for (let j = 0; j < idx.length; j++) {
      const i = idx[j];
      si[i] = W0 * (A0[i] - 1) + W1 * (A1[i] - 1) + W2 * (A2[i] - 1) + W3 * (A3[i] - 1) + W4 * (A4[i] - 1) + W5 * (A5[i] - 1);
    }
    S.customOn = true;
  }
  areaBar();
  if (S.layer !== 'SI') setLayer('SI'); else { renderLegend(); paint(); }
}
let areaDone = false;
function areaOnce() { if (!areaDone && S.arrays.SI && S.rowW && $('#areabar')) { areaDone = true; areaBar(); } }
function areaBar() {
  const w = S.grid.w, acc = [0, 0, 0, 0, 0], rowW = S.rowW, b = S.cfg.breaks;
  const idx = S.customOn ? scoreIdx() : validIdx('SI'), cu = S.custom, SI = S.arrays.SI;
  for (let j = 0; j < idx.length; j++) {
    const i = idx[j], v = S.customOn ? cu[i] : (SI[i] - 1) * 1e-4;
    if (v < 0) continue;
    const k = v > b[0] ? v > b[1] ? v > b[2] ? v > b[3] ? 4 : 3 : 2 : 1 : 0; // = siClass(v)
    acc[k] += rowW[(i / w) | 0];
  }
  const tot = acc.reduce((a, b) => a + b, 0);
  $('#areabar').innerHTML = acc.map((a, k) => { const p = a / tot * 100; return `<div style="flex-basis:${p}%;background:${S.cfg.colors[k]}" title="${S.cfg.classes[k]}: ${fmt(p, 1)} %">${p >= 6 ? fmt(p, 0) : ''}</div>`; }).join('');
  $('#areanote').textContent = `Rất thấp ${fmt(acc[0] / tot * 100, 1)} %, Thấp ${fmt(acc[1] / tot * 100, 1)} %, Trung bình ${fmt(acc[2] / tot * 100, 1)} %, Cao ${fmt(acc[3] / tot * 100, 1)} %, Rất cao ${fmt(acc[4] / tot * 100, 1)} %. Mốc mức cố định 0,2; 0,4; 0,6; 0,8; diện tích hiệu chỉnh theo vĩ độ để khử phóng đại của Web Mercator.`;
}

/* ---------- điểm ứng viên ---------- */
function buildCands() {
  const box = $('#cands'), sel = $('#cselect');
  sel.innerHTML = '<option value="">Chọn điểm ứng viên…</option>';
  for (const c of S.cand) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.slug = SLUG[c.ten]; b.setAttribute('aria-pressed', 'false');
    b.innerHTML = `<span class="rk">${c.rank}</span><span><b>${c.ten}</b><span>${c.tinh}</span></span><span class="si">${fmt(c.SI, 3)}</span>`;
    b.addEventListener('click', () => pickCand(SLUG[c.ten]));
    box.append(b);
    const o = document.createElement('option'); o.value = SLUG[c.ten]; o.textContent = `${c.rank}. ${c.ten} (${c.tinh}), SI ${fmt(c.SI, 3)}`; sel.append(o);
  }
  sel.addEventListener('change', () => { if (sel.value) location.hash = sel.value; });
}
function provBounds(name) {
  const f = S.base.tinh.features.find(x => x.properties.ten_tinh === name); if (!f) return null;
  let a = [180, 90, -180, -90];
  const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
  for (const p of polys) for (const [x, y] of p[0]) { a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y); a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y); }
  return [[a[0], a[1]], [a[2], a[3]]];
}
function countUp(el, to, d) {
  if (REDUCED) { el.textContent = fmt(to, d); return; }
  const t0 = performance.now(), dur = 800;
  const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - (1 - k) ** 3; el.textContent = fmt(to * e, d); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function thrText(k) {
  const c = layerCfg('D' + k); const f = v => k === 'May' ? fmt(v * 100, 0) + ' %' : k === 'DoCao' ? fmt(v, 0) + ' m' : k === 'Seeing' ? fmt(v, 1) + '″' : k === 'PWV' ? fmt(v, 0) + ' mm' : fmt(v, 2);
  return k === 'DoCao' ? `0 ≤ ${f(c.t0)}; 1 ≥ ${f(c.t1)}` : `1 ≤ ${f(c.t1)}; 0 ≥ ${f(c.t0)}`;
}
async function selectCand(slug) {
  const c = S.cand.find(x => SLUG[x.ten] === slug); if (!c) return;
  S.sel = c; setTab('uv');
  $$('#cands button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.slug === slug)));
  $('#cselect').value = slug;
  // bản đồ: bay tới tỉnh, làm mờ tỉnh khác, viền tỉnh chọn
  const map = S.map;
  const go = () => {
    const bb = provBounds(c.tinh);
    if (bb) map.fitBounds(bb, { padding: 40, duration: REDUCED ? 0 : 1200, maxZoom: 8 });
    for (const f of S.base.tinh.features) map.setFeatureState({ source: 'tinh', id: f.properties.ten_tinh }, { dim: f.properties.ten_tinh !== c.tinh });
    map.setFilter('tinh-sel', ['==', ['get', 'ten_tinh'], c.tinh]);
    S.cand.forEach(x => x.el && x.el.classList.remove('on'));
    if (c.el) { void c.el.offsetWidth; c.el.classList.add('on'); }
  };
  if (S.ready) go(); else document.addEventListener('mapready', go, { once: true });
  renderDetail(c);
  $('#unsel').addEventListener('click', unselect);
  loadForecast(c);
}
// bỏ chọn: nút Bỏ chọn, phím Esc, hoặc bấm lại đúng điểm đang chọn
function unselect() {
  if (!S.sel) return;
  clearSel();
  $('#cselect').value = '';
  if (S.map) S.map.fitBounds([[101.6, 6.2], [117.6, 23.6]], { padding: 20, duration: REDUCED ? 0 : 1000 });
  if (location.hash !== '#diem-ung-vien') location.hash = 'diem-ung-vien';
}
const pickCand = slug => (S.sel && SLUG[S.sel.ten] === slug ? unselect() : (location.hash = slug));
function clearSel() {
  S.sel = null;
  $$('#cands button').forEach(b => b.setAttribute('aria-pressed', 'false'));
  $('#detail').hidden = true;
  S.cand && S.cand.forEach(x => x.el && x.el.classList.remove('on'));
  if (S.ready) {
    for (const f of S.base.tinh.features) S.map.setFeatureState({ source: 'tinh', id: f.properties.ten_tinh }, { dim: false });
    S.map.setFilter('tinh-sel', ['==', ['get', 'ten_tinh'], '']);
  }
}
function renderDetail(c) {
  const P = S.stats.provinces[c.tinh] || {};
  const ramp = layerCfg('DMay').ramp;
  const rows = KEYS.map(k => {
    const sc = c['D_' + k], col = rampColor(ramp, sc);
    const unit = k === 'AnhSang' ? '<small>nW·cm⁻²·sr⁻¹</small>' : '';
    return `<tr><td>${KNAME[k]}<small>${thrText(k)}</small></td><td class="n">${fmtVal(k, c[k])}${unit}</td><td class="n">${fmtVal(k, P[k])}</td>
      <td style="width:28%"><div class="bar"><i data-w="${(sc * 100).toFixed(1)}" style="background:rgb(${col.join(',')})"></i></div></td><td class="n">${fmt(sc, 2)}</td></tr>`;
  }).join('');
  const cls = siClass(c.SI); const cao = (P.cls ? P.cls[1] + P.cls[2] + P.cls[3] + P.cls[4] : NaN);
  const d = $('#detail'); d.hidden = false;
  d.innerHTML = `<div class="slide-in" style="display:grid;gap:0.9rem">
    <div class="dhead"><button type="button" class="xbtn" id="unsel" title="Bỏ chọn (phím Esc)"><span aria-hidden="true">×</span> Bỏ chọn</button><h2>${c.ten}</h2><span class="meta">Hạng ${c.rank} / 6, ${c.tinh}</span>
      <span class="meta num">${fmt(c.lat, 3)}°B, ${fmt(c.lon, 3)}°Đ; độ cao ô 1 km ${fmt(Math.round(c.DoCao / 10) * 10, 0)} m</span></div>
    <div><div class="row" style="justify-content:space-between;margin-bottom:0.3rem"><h3>Tiêu chí</h3><span class="kind">Khí hậu mùa khô 2015 đến 2025</span></div>
      <table class="ctab"><thead><tr><th>Tiêu chí, ngưỡng</th><th>Tại điểm</th><th>Trung vị tỉnh</th><th></th><th>Điểm</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="sumrow">
      <div><b class="num" id="cu-si">0</b><span>SI tại điểm, mức <strong>${S.cfg.classes[cls]}</strong></span></div>
      <div><b class="num" id="cu-cao">0</b><span>% diện tích ${c.tinh} từ mức Thấp trở lên, SI ≥ 0,2 (lưới VN-2000)</span></div>
    </div>
    <div class="fc" id="fc"></div></div>`;
  countUp($('#cu-si'), c.SI, 3); countUp($('#cu-cao'), cao, 1);
  requestAnimationFrame(() => requestAnimationFrame(() => $$('#detail .bar i').forEach(i => (i.style.width = i.dataset.w + '%'))));
  if (window.innerWidth <= 900 && !REDUCED) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ---------- dự báo đêm nay ---------- */
const MODELS = [['ecmwf_ifs025', 'ECMWF'], ['gfs_seamless', 'GFS'], ['icon_seamless', 'ICON']];
const VARS = ['cloud_cover', 'cloud_cover_high', 'precipitation_probability', 'relative_humidity_2m', 'temperature_2m', 'dew_point_2m', 'wind_speed_10m'];
const fcCache = {};
function nightWindow(lat, lon, now = new Date()) {
  const vnDate = d => new Date(new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10) + 'T12:00:00+07:00');
  const today = vnDate(now), day = 864e5;
  const tY = SunCalc.getTimes(new Date(today - day), lat, lon), t0 = SunCalc.getTimes(today, lat, lon), t1 = SunCalc.getTimes(new Date(+today + day), lat, lon);
  if (now < t0.nightEnd && now > tY.night) return { a: tY.night, b: t0.nightEnd, current: true };
  return { a: t0.night, b: t1.nightEnd, current: now > t0.night };
}
function hourLevel(v) {
  const has = x => x != null && isFinite(x);
  const sp = has(v.t) && has(v.td) ? v.t - v.td : null;
  const bad = (has(v.cc) && v.cc >= 60) || (has(v.pp) && v.pp >= 40) || (has(v.rh) && v.rh >= 95) || (sp != null && sp <= 1) || (has(v.ws) && v.ws >= 10);
  if (bad) return 0;
  const good = has(v.cc) && v.cc <= 20 && (!has(v.pp) || v.pp <= 10) && (!has(v.rh) || v.rh <= 85) && (sp == null || sp >= 4) && (!has(v.ws) || v.ws <= 6);
  return good ? 2 : 1;
}
function median(a) { const b = a.filter(x => x != null && isFinite(x)).sort((x, y) => x - y); if (!b.length) return null; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
function evaluate(fc, aq, c, win) {
  const H = fc.hourly; const times = H.time.map(t => new Date(t + ':00+07:00'));
  const idx = times.map((t, i) => [t, i]).filter(([t]) => t >= new Date(+win.a - 30 * 60e3) && t <= new Date(+win.b - 30 * 60e3)).map(x => x[1]);
  const get = (v, m, i) => { const a = H[`${v}_${m}`] || (MODELS.length === 1 ? H[v] : null); return a ? a[i] : null; };
  const hours = idx.map(i => {
    const per = MODELS.map(([m]) => {
      const v = { cc: get('cloud_cover', m, i), pp: get('precipitation_probability', m, i), rh: get('relative_humidity_2m', m, i), t: get('temperature_2m', m, i), td: get('dew_point_2m', m, i), ws: get('wind_speed_10m', m, i), hc: get('cloud_cover_high', m, i) };
      return v.cc == null ? null : { ...v, lvl: hourLevel(v) };
    });
    const lv = per.filter(Boolean).map(p => p.lvl).sort((a, b) => a - b);
    const lvl = lv.length ? lv[(lv.length - 1) >> 1] : null; // mô hình ở giữa; hai mô hình thì lấy mức thấp hơn
    return { t: times[i], per, lvl };
  });
  const valid = hours.filter(h => h.lvl != null);
  let run = 0, best = 0; for (const h of valid) { run = h.lvl === 2 ? run + 1 : 0; best = Math.max(best, run); }
  const nGood = valid.filter(h => h.lvl === 2).length, nMid = valid.filter(h => h.lvl === 1).length;
  let verdict = valid.length === 0 ? null : best >= 3 ? 2 : (nGood > 0 || nMid > valid.length / 2) ? 1 : 0;
  const agree = valid.filter(h => { const l = h.per.filter(Boolean).map(p => p.lvl); return l.length >= 2 && l.every(x => x === l[0]); }).length;
  const split = valid.some(h => { const l = h.per.filter(Boolean).map(p => p.lvl); return l.includes(2) && l.includes(0); });
  const conf = split ? 'Thấp' : agree > valid.length / 2 ? 'Cao' : 'Trung bình';
  const all = k => valid.flatMap(h => h.per.filter(Boolean).map(p => p[k]));
  const nightMed = k => median(MODELS.map((_, j) => median(valid.map(h => h.per[j] && h.per[j][k]))));
  const sum = {
    cc: nightMed('cc'), pp: Math.max(...all('pp').filter(x => x != null), -1), rh: nightMed('rh'),
    sp: median(MODELS.map((_, j) => { const s = valid.map(h => h.per[j] && h.per[j].t != null && h.per[j].td != null ? h.per[j].t - h.per[j].td : null).filter(x => x != null); return s.length ? Math.min(...s) : null; })),
    ws: Math.max(...all('ws').filter(x => x != null), -1), hc: nightMed('hc'),
  };
  // Mặt Trăng
  const mid = new Date((+win.a + +win.b) / 2), illum = SunCalc.getMoonIllumination(mid).fraction;
  const up = valid.filter(h => SunCalc.getMoonPosition(h.t, c.lat, c.lon).altitude > 0).length;
  let aod = null;
  if (aq && aq.hourly && aq.hourly.aerosol_optical_depth) {
    const at = aq.hourly.time.map(t => new Date(t + ':00+07:00'));
    const v = at.map((t, i) => [t, aq.hourly.aerosol_optical_depth[i]]).filter(([t, x]) => t >= win.a && t <= win.b && x != null).map(x => x[1]);
    aod = v.length ? Math.max(...v) : null;
  }
  return { hours, verdict, conf, sum, illum, moonUp: valid.length ? up / valid.length : 0, aod, best };
}
async function fetchFC(c) {
  const key = c.key || 'fc:' + SLUG[c.ten];
  const hit = fcCache[key] || (() => { try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : null; } catch (e) { return null; } })();
  if (hit && Date.now() - hit.at < 30 * 60e3) return hit;
  const q = `latitude=${c.lat}&longitude=${c.lon}&timezone=Asia%2FBangkok&forecast_days=3&past_days=1`;
  const u1 = `https://api.open-meteo.com/v1/forecast?${q}&hourly=${VARS.join(',')}&models=${MODELS.map(m => m[0]).join(',')}&wind_speed_unit=ms`;
  const u2 = `https://air-quality-api.open-meteo.com/v1/air-quality?${q}&hourly=aerosol_optical_depth`;
  const [r1, r2] = await Promise.allSettled([fetch(u1).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }), fetch(u2).then(r => r.ok ? r.json() : null)]);
  if (r1.status !== 'fulfilled') {
    // không gọi được Open-Meteo (mất mạng, bị chặn): dùng bản chụp GitHub Actions lấy gần nhất
    if (!SLUG[c.ten]) throw r1.reason;
    await loadLive();
    const d = S.live && S.live.diem[SLUG[c.ten]];
    if (d) return { at: Date.parse(S.live.cap_nhat), fc: d.fc, aq: d.aq, snap: true };
    throw r1.reason;
  }
  const res = { at: Date.now(), fc: r1.value, aq: r2.status === 'fulfilled' ? r2.value : null };
  fcCache[key] = res; lsPut(key, res);
  return res;
}
/* bộ nhớ đệm dự báo trong trình duyệt: mỗi điểm ~40 KB và chỉ dùng trong 30 phút, nên giữ một sổ ghi thời điểm
   (fc:idx) và xóa bản cũ hơn 6 giờ; bản ghi của phiên bản trước không có trong sổ cũng xóa. Hết chỗ thì xóa hết. */
let lsSwept = false;
function lsPut(key, res) {
  let idx = {};
  try {
    idx = JSON.parse(localStorage.getItem('fc:idx') || '{}') || {};
    const now = Date.now();
    for (const [k, t] of Object.entries(idx)) if (!(now - t < 6 * 36e5)) { localStorage.removeItem(k); delete idx[k]; }
    if (!lsSwept) { lsSwept = true; Object.keys(localStorage).forEach(k => { if (k.startsWith('fc:') && k !== 'fc:idx' && !(k in idx)) localStorage.removeItem(k); }); }
    localStorage.setItem(key, JSON.stringify(res)); idx[key] = res.at;
  } catch (e) { // hết chỗ hoặc bị chặn
    try { Object.keys(localStorage).forEach(k => { if (k.startsWith('fc:')) localStorage.removeItem(k); }); idx = {}; localStorage.setItem(key, JSON.stringify(res)); idx[key] = res.at; } catch (e2) { return; }
  }
  try { localStorage.setItem('fc:idx', JSON.stringify(idx)); } catch (e) { /* bỏ qua */ }
}
const hhmm = d => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(11, 16);
const dmy = d => { const s = new Date(d.getTime() + 7 * 3600e3).toISOString(); return `${s.slice(8, 10)}/${s.slice(5, 7)}`; };
// onDone(E) chạy mỗi khi có dự báo, kể cả sau khi bấm Thử lại; onFail() khi không tải được
async function loadForecast(c, box = $('#fc'), alive = () => S.sel === c, onDone = null, onFail = null) {
  if (!box) return null;
  const win = nightWindow(c.lat, c.lon);
  box.innerHTML = `<div class="hd"><h3>Dự báo ${win.current ? 'đêm này' : 'đêm nay'}</h3><span class="kind">Dự báo 3 mô hình</span></div>
    <div class="win">Tối thiên văn ${hhmm(win.a)} ${dmy(win.a)} → ${hhmm(win.b)} ${dmy(win.b)} (giờ Việt Nam)</div>
    <div class="skel" style="width:60%"></div><div class="skel"></div><div class="skel" style="width:80%"></div>`;
  let data;
  try { data = await fetchFC(c); } catch (err) {
    if (!alive()) return null;
    box.innerHTML = `<div class="hd"><h3>Dự báo đêm nay</h3><span class="kind">Dự báo</span></div>
      <div class="err"><span>Chưa tải được dự báo từ Open-Meteo. Bảng tiêu chí ở trên vẫn dùng được.${liveHint()}</span><button type="button" class="btn btn--sm" data-retry>Thử lại</button></div>`;
    $('[data-retry]', box).onclick = () => loadForecast(c, box, alive, onDone, onFail);
    if (onFail) onFail();
    return null;
  }
  if (!alive()) return null;
  const E = evaluate(data.fc, data.aq, c, win); E.data = data;
  const kind = data.snap ? `Bản chụp ${hhmm(new Date(data.at))} ${dmy(new Date(data.at))}` : 'Dự báo 3 mô hình';
  const VT = ['Không phù hợp', 'Tạm được', 'Phù hợp'], VC = ['bad', 'mid', 'good'];
  const cells = E.hours.map(h => `<div title="${hhmm(h.t)}: ${h.lvl == null ? 'không có số liệu' : ['Kém', 'Trung bình', 'Tốt'][h.lvl]}"><i class="${h.lvl == null ? 'na' : VC[h.lvl]}"></i><span>${hhmm(h.t).slice(0, 2)}</span></div>`).join('');
  const notes = [];
  if (E.illum > 0.5 && E.moonUp > 0.5) notes.push(`Trăng sáng ${fmt(E.illum * 100, 0)} % và ở trên trời phần lớn đêm: hợp quan sát Mặt Trăng và hành tinh, kém cho thiên thể mờ.`);
  else notes.push(`Mặt Trăng sáng ${fmt(E.illum * 100, 0)} %, ở trên đường chân trời ${fmt(E.moonUp * 100, 0)} % số giờ tối.`);
  if (E.sum.hc != null && E.sum.hc > 30) notes.push(`Mây cao (mây ti) khoảng ${fmt(E.sum.hc, 0)} %: bầu trời có thể kém trong dù mây tổng thấp.`);
  if (E.aod != null && E.aod > 0.4) notes.push(`AOD dự báo tới ${fmt(E.aod, 2)} (CAMS): không khí đục, sao mờ gần chân trời.`);
  if (c.elev_1km > 1300) notes.push('Điểm nằm trên núi cao; mô hình toàn cầu làm trơn địa hình nên mây và nhiệt độ ở đỉnh có thể khác dự báo.');
  const s = E.sum;
  box.innerHTML = `<div class="hd"><h3>Dự báo ${win.current ? 'đêm này' : 'đêm nay'}</h3><span class="kind">${kind}</span></div>
    <div class="win">Tối thiên văn ${hhmm(win.a)} ${dmy(win.a)} → ${hhmm(win.b)} ${dmy(win.b)} (giờ Việt Nam)</div>
    <div class="hours${REDUCED ? '' : ' anim'}" data-hrs>${cells || '<span class="hint">Không có giờ tối trong dữ liệu dự báo.</span>'}</div>
    <div class="fkey"><span><i style="background:var(--good)"></i>Tốt</span><span><i style="background:var(--mid)"></i>Trung bình</span><span><i style="background:var(--bad)"></i>Kém</span><span>mức theo mô hình ở giữa</span></div>
    <div class="chart" data-chart></div>
    <table class="fvals">
      <tr><td>Mây tổng (trung vị đêm)</td><td class="n">${fmt(s.cc, 0)} %</td></tr>
      <tr><td>Khả năng mưa (cao nhất)</td><td class="n">${s.pp >= 0 ? fmt(s.pp, 0) + ' %' : '–'}</td></tr>
      <tr><td>Độ ẩm tương đối (trung vị)</td><td class="n">${fmt(s.rh, 0)} %</td></tr>
      <tr><td>Nhiệt độ trừ điểm sương (thấp nhất)</td><td class="n">${fmt(s.sp, 1)} °C</td></tr>
      <tr><td>Gió 10 m (mạnh nhất)</td><td class="n">${s.ws >= 0 ? fmt(s.ws, 1) + ' m/s' : '–'}</td></tr>
    </table>
    <div class="verdict" data-verd ${REDUCED ? '' : 'style="opacity:0"'}><span class="v ${E.verdict == null ? 'mid' : VC[E.verdict]}">${E.verdict == null ? 'Chưa đủ số liệu' : VT[E.verdict]}</span><span class="conf">Độ tin cậy <b>${E.conf}</b>; ${E.best} giờ Tốt liền nhau dài nhất</span></div>
    <div class="notes">${notes.map(n => `<p>${n}</p>`).join('')}</div>
    <p class="src">Mức Tốt, Trung bình, Kém là quy tắc tham khảo của tác giả, không phải tiêu chuẩn (xem trang Phương pháp). Mặt Trời, Mặt Trăng: tính toán bằng SunCalc. Dữ liệu thời tiết: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0), mô hình ECMWF IFS 0,25°, GFS, ICON; AOD từ CAMS.</p>`;
  drawCloudChart($('[data-chart]', box), E);
  if (!REDUCED) {
    $$('[data-hrs] > div', box).forEach((d, i) => (d.style.animationDelay = i * 45 + 'ms'));
    setTimeout(() => { const v = $('[data-verd]', box); if (v) { v.style.transition = 'opacity .4s'; v.style.opacity = 1; } }, E.hours.length * 45 + 250);
  }
  if (onDone) onDone(E);
  return E;
}
function drawCloudChart(el, E) {
  const H = E.hours; if (!H.length) { el.innerHTML = ''; return; }
  const W = 360, Ht = 120, L = 30, R = 8, T = 10, B = 22, n = H.length;
  const x = i => L + (n === 1 ? 0 : i * (W - L - R) / (n - 1)), y = v => T + (100 - v) * (Ht - T - B) / 100;
  const lines = MODELS.map(([, nm], j) => {
    const pts = H.map((h, i) => h.per[j] && h.per[j].cc != null ? `${x(i).toFixed(1)},${y(h.per[j].cc).toFixed(1)}` : null).filter(Boolean);
    return pts.length ? `<polyline points="${pts.join(' ')}" fill="none" class="s${j + 1}" stroke-width="1.8" stroke-linejoin="round"/>` : '';
  }).join('');
  const grid = [0, 20, 60, 100].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" stroke-opacity="${v === 20 || v === 60 ? 0.35 : 0.15}" ${v === 20 || v === 60 ? 'stroke-dasharray="3 3"' : ''}/><text x="${L - 4}" y="${y(v) + 3}" text-anchor="end" font-size="9" fill="currentColor" fill-opacity="0.7">${v}</text>`).join('');
  const ticks = H.map((h, i) => (i % 2 === 0 || n < 8) ? `<text x="${x(i)}" y="${Ht - 6}" text-anchor="middle" font-size="9" fill="currentColor" fill-opacity="0.7">${hhmm(h.t).slice(0, 2)}h</text>` : '').join('');
  const leg = MODELS.map(([, nm], j) => `<span style="display:inline-flex;align-items:center;gap:4px"><i class="k${j + 1}" style="width:14px;height:2px;display:inline-block"></i>${nm}</span>`).join('');
  el.innerHTML = `<div style="font-size:0.78rem;color:var(--muted);margin-bottom:0.2rem">Mây tổng theo giờ của từng mô hình (%); vạch đứt là mốc Tốt 20 % và Kém 60 %</div>
    <svg viewBox="0 0 ${W} ${Ht}" role="img" aria-label="Mây tổng theo giờ của ba mô hình" style="color:var(--ink)">${grid}${lines}${ticks}</svg>
    <div style="display:flex;gap:0.9rem;font-size:0.75rem;color:var(--muted)">${leg}</div>`;
}

/* ---------- dữ liệu cập nhật định kỳ: data/live (GitHub Actions lấy mỗi 6 giờ) ---------- */
let liveP = null;
function loadLive() {
  if (liveP) return liveP;
  const wx = getJSON('data/live/thoi_tiet.json').catch(() => getJSON('data/live/may.json')); // may.json: bản chụp cũ chỉ có mây
  liveP = Promise.allSettled([wx, getJSON1('data/live/dem_nay.json')]).then(([a, b]) => {
    S.cloud = a.status === 'fulfilled' ? prepWx(a.value) : null;
    S.live = b.status === 'fulfilled' ? b.value : null;
    return S;
  });
  return liveP;
}
const VC3 = ['bad', 'mid', 'good'], VT3 = ['Không phù hợp', 'Tạm được', 'Phù hợp'];
function ago(ms) { const h = (Date.now() - ms) / 36e5; return h < 1 ? `${Math.max(1, Math.round(h * 60))} phút trước` : h < 48 ? `${fmt(h, 0)} giờ trước` : `${fmt(h / 24, 0)} ngày trước`; }
function tonightRows() {
  if (!S.live) return [];
  const rows = S.cand.map(c => {
    const d = S.live.diem[SLUG[c.ten]]; if (!d) return null;
    const E = evaluate(d.fc, d.aq, c, nightWindow(c.lat, c.lon)); return { c, E };
  }).filter(Boolean);
  const key = r => (r.E.verdict == null ? -1 : r.E.verdict) * 1000 - (r.E.sum.cc == null ? 999 : r.E.sum.cc);
  return rows.sort((a, b) => key(b) - key(a));
}
function renderTonight() {
  const meta = $('#livemeta'), box = $('#tonight');
  if (!S.live && !S.cloud) {
    meta.innerHTML = 'Chưa có bản chụp dự báo. Phần này do GitHub Actions cập nhật mỗi 6 giờ trên bản chạy ở GitHub Pages; khung dự báo của từng điểm ứng viên vẫn tự lấy dữ liệu trực tiếp.';
    box.innerHTML = ''; return;
  }
  const t = Date.parse((S.live || S.cloud).cap_nhat), old = Date.now() - t > 9 * 36e5;
  meta.innerHTML = `<span class="dot${old ? ' old' : ''}"></span>Cập nhật ${hhmm(new Date(t))} ngày ${dmy(new Date(t))} (giờ Việt Nam), ${ago(t)}${old ? '. Bản chụp đã cũ, nên xem thêm dự báo trực tiếp ở từng điểm.' : '.'}`;
  const rows = tonightRows();
  box.innerHTML = rows.map(({ c, E }, i) => {
    const cells = E.hours.map(h => `<i class="${h.lvl == null ? 'na' : VC3[h.lvl]}" title="${hhmm(h.t)}"></i>`).join('');
    return `<li><button type="button" data-slug="${SLUG[c.ten]}"><span class="rk">${i + 1}</span><span class="nm"><b>${c.ten}</b><span>${c.tinh}</span></span>
      <span class="v ${E.verdict == null ? 'mid' : VC3[E.verdict]}">${E.verdict == null ? 'Thiếu số liệu' : VT3[E.verdict]}</span>
      <span class="cc num">${E.sum.cc == null ? '–' : fmt(E.sum.cc, 0) + ' %'}<small>mây</small></span><span class="hrs">${cells}</span></button></li>`;
  }).join('');
  $$('button', box).forEach(b => b.addEventListener('click', () => (location.hash = b.dataset.slug)));
  // tô màu ngôi sao trên bản đồ theo đánh giá đêm nay
  for (const { c, E } of rows) if (c.el) { c.el.classList.remove('v-good', 'v-mid', 'v-bad'); if (E.verdict != null) c.el.classList.add('v-' + VC3[E.verdict]); }
}

/* ---------- hoạt ảnh thời tiết: mây, mưa, nhiệt độ (lớp màu) và gió (hạt chuyển động) ----------
   Lưới 0,5° nội suy song tuyến theo không gian, tuyến tính theo thời gian; canvas có hàng cách đều theo
   Mercator nên khớp đúng vị trí ở mọi mức thu phóng. */
function prepWx(g) {
  const F = a => a.map(row => Float32Array.from(row, v => (v == null || v < 0 ? NaN : v)));
  g.F = { cc: F(g.cc) };
  if (g.pr) g.F.pr = F(g.pr).map(r => r.map(v => v / 10));
  if (g.t2) g.F.t2 = F(g.t2).map(r => r.map(v => v / 10));
  if (g.ws && g.wd) { // hướng gió khí tượng là hướng gió thổi tới từ đó: u = -ws·sin, v = -ws·cos
    g.U = g.ws.map((row, t) => Float32Array.from(row, (w, k) => (w == null ? 0 : -(w / 10) * Math.sin(g.wd[t][k] * Math.PI / 180))));
    g.V = g.ws.map((row, t) => Float32Array.from(row, (w, k) => (w == null ? 0 : -(w / 10) * Math.cos(g.wd[t][k] * Math.PI / 180))));
  }
  return g;
}
const lerpC = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f];
function ramp(stops, v) { // stops: [[giá trị, [r,g,b,a]], ...]
  if (!(v > stops[0][0])) return stops[0][1];
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) return lerpC(stops[i - 1][1], stops[i][1], (v - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
  return stops[stops.length - 1][1];
}
const WXL = {
  cc: { ten: 'Mây', key: ['Quang', 'Kín mây'], stops: [[8, [246, 249, 254, 0]], [40, [228, 232, 240, 130]], [75, [196, 200, 210, 205]], [100, [168, 172, 182, 240]]] },
  pr: { ten: 'Mưa', key: ['0,1', '≥ 10 mm/h'], stops: [[0.05, [120, 170, 255, 0]], [0.3, [110, 165, 245, 150]], [1.5, [52, 110, 220, 200]], [5, [100, 60, 200, 225]], [12, [200, 40, 150, 240]]] },
  t2: { ten: 'Nhiệt độ', key: ['≤ 5 °C', '≥ 35 °C'], stops: [[5, [70, 60, 160, 190]], [12, [70, 140, 210, 180]], [18, [120, 200, 190, 170]], [24, [240, 220, 120, 170]], [29, [240, 150, 70, 185]], [35, [200, 40, 50, 200]]] },
};
const CL = { t: 0, playing: false, raf: 0, last: 0, on: true, layer: 'cc', wind: true };
function initCloud() {
  const map = S.map, g = S.cloud; if (!map || !g || CL.canvas) return;
  const W = 240, H = 480, lon1 = g.lon0 + (g.nx - 1) * g.buoc, lat1 = g.lat0 + (g.ny - 1) * g.buoc;
  CL.canvas = document.createElement('canvas'); CL.canvas.width = W; CL.canvas.height = H;
  CL.ctx = CL.canvas.getContext('2d'); CL.img = CL.ctx.createImageData(W, H);
  const my = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  const yT = my(lat1), yB = my(g.lat0);
  CL.rowF = new Float32Array(H); CL.colF = new Float32Array(W);
  for (let r = 0; r < H; r++) { const y = yT + (r + 0.5) / H * (yB - yT); const lat = (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI; CL.rowF[r] = (lat - g.lat0) / g.buoc; }
  for (let c = 0; c < W; c++) CL.colF[c] = (c + 0.5) / W * (g.nx - 1);
  CL.ext = [g.lon0, g.lat0, lon1, lat1];
  CL.times = g.gio.map(t => new Date(t + ':00+07:00'));
  const now = Date.now(); let i0 = CL.times.findIndex(t => +t > now - 36e5); if (i0 < 0) i0 = 0;
  CL.i0 = i0; CL.i1 = CL.times.length - 1;
  map.addSource('cloud', { type: 'canvas', canvas: CL.canvas, coordinates: [[g.lon0, lat1], [lon1, lat1], [lon1, g.lat0], [g.lon0, g.lat0]], animate: false });
  map.addLayer({ id: 'cloud', type: 'raster', source: 'cloud', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.92, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, 'ho');
  // các lớp có trong dữ liệu (bản chụp cũ chỉ có mây)
  $$('#wxlayers [data-wx]').forEach(b => { const k = b.dataset.wx; b.hidden = k === 'wind' ? !g.U : !g.F[k]; });
  // thanh trượt: mỗi nấc 1 giờ; vạch tối = giờ tối thiên văn ở giữa Việt Nam (16°B, 106°Đ)
  const r = $('#ctime'); r.min = CL.i0; r.max = CL.i1;
  const n = CL.i1 - CL.i0 + 1, stops = [], dark = k => SunCalc.getPosition(CL.times[k], 16, 106).altitude < -18 * Math.PI / 180;
  for (let k = 0; k < n; k++) stops.push(`${dark(CL.i0 + k) ? 'var(--night)' : 'var(--surface-2)'} ${k / n * 100}% ${(k + 1) / n * 100}%`);
  r.style.setProperty('--track', `linear-gradient(90deg, ${stops.join(', ')})`);
  let start = CL.i0; for (let k = CL.i0; k <= CL.i1; k++) if (dark(k)) { start = k; break; }
  initWind();
  setCloudT(start); setWxLayer('cc');
  r.addEventListener('input', () => { stopCloud(); setCloudT(+r.value); });
  $('#cplay').addEventListener('click', () => (CL.playing ? stopCloud() : playCloud()));
  $('#cshow').addEventListener('change', e => { CL.on = e.target.checked; showCloud(true); });
  $$('#wxlayers [data-wx]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.wx === 'wind') { CL.wind = !CL.wind; b.setAttribute('aria-pressed', String(CL.wind)); showCloud(true); }
    else setWxLayer(b.dataset.wx);
  }));
}
function setWxLayer(k) {
  CL.layer = k; const L = WXL[k];
  $$('#wxlayers [data-wx]').forEach(b => { if (b.dataset.wx !== 'wind') b.setAttribute('aria-pressed', String(b.dataset.wx === k)); });
  const st = L.stops, lo = st[0][0], hi = st[st.length - 1][0];
  const css = st.map(([v, c]) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0.08, c[3] / 255).toFixed(2)}) ${((v - lo) / (hi - lo) * 100).toFixed(0)}%`).join(', ');
  $('#ckey').innerHTML = `<span>${L.key[0]}</span><i style="background:linear-gradient(90deg, ${css})"></i><span>${L.key[1]}</span>`;
  $('#wxtitle').textContent = `${L.ten} dự báo theo giờ`;
  drawCloud(CL.t);
}
function fieldAt(A, B, f, k) { const x = A[k], y = B[k]; return x !== x ? y : y !== y ? x : x + (y - x) * f; }
function drawCloud(t) {
  const g = S.cloud; if (!CL.canvas) return;
  const W = CL.canvas.width, H = CL.canvas.height, px = CL.img.data, nx = g.nx, arr = g.F[CL.layer] || g.F.cc, st = (WXL[CL.layer] || WXL.cc).stops;
  const a = Math.floor(t), b = Math.min(a + 1, g.gio.length - 1), f = t - a, A = arr[a], B = arr[b];
  const cur = new Float32Array(nx * g.ny); for (let k = 0; k < cur.length; k++) { const v = fieldAt(A, B, f, k); cur[k] = v !== v ? (CL.layer === 't2' ? NaN : 0) : v; }
  // bảng màu tra sẵn 256 mức để vẽ nhanh
  const lo = st[0][0], hi = st[st.length - 1][0], lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) { const c = ramp(st, lo + (hi - lo) * i / 255); lut.set([c[0], c[1], c[2], c[3]], i * 4); }
  let o = 0;
  for (let r = 0; r < H; r++) {
    const fy = CL.rowF[r], j = Math.min(g.ny - 2, Math.max(0, Math.floor(fy))), wy = Math.min(1, Math.max(0, fy - j));
    for (let c = 0; c < W; c++, o += 4) {
      const fx = CL.colF[c], i = Math.min(nx - 2, Math.floor(fx)), wx = fx - i, k = j * nx + i;
      const v = (cur[k] * (1 - wx) + cur[k + 1] * wx) * (1 - wy) + (cur[k + nx] * (1 - wx) + cur[k + nx + 1] * wx) * wy;
      if (v !== v) { px[o + 3] = 0; continue; }
      const edge = Math.max(0, Math.min(1, fx / 1.2, (nx - 1 - fx) / 1.2, fy / 1.2, (g.ny - 1 - fy) / 1.2)); // mờ dần ở mép lưới
      const q = Math.max(0, Math.min(255, Math.round((v - lo) / (hi - lo) * 255))) * 4;
      px[o] = lut[q]; px[o + 1] = lut[q + 1]; px[o + 2] = lut[q + 2]; px[o + 3] = lut[q + 3] * edge;
    }
  }
  CL.ctx.putImageData(CL.img, 0, 0);
  const src = S.map.getSource('cloud');
  // chỉ cho nguồn canvas cập nhật đúng lúc vừa vẽ lại, không bắt bản đồ vẽ lại liên tục mọi khung hình
  if (src) { src.play(); S.map.triggerRepaint(); requestAnimationFrame(() => requestAnimationFrame(() => src.pause())); }
}
function setCloudT(t) {
  CL.t = t;
  // khi đang chạy chỉ vẽ lại lớp màu khoảng 12 lần/giây; gió vẫn chạy mượt theo từng khung hình
  const now = performance.now(); if (!CL.playing || now - (CL.drawn || 0) > 80) { drawCloud(t); CL.drawn = now; }
  const k = Math.round(t); $('#ctime').value = k;
  const d = CL.times[k]; $('#ctimev').textContent = `${hhmm(d)} ${['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(d.getTime() + 7 * 36e5).getUTCDay()]} ${dmy(d)}`;
  if (REDUCED) drawWindStatic();
}
function playCloud() {
  if (REDUCED) { setCloudT(CL.t >= CL.i1 ? CL.i0 : Math.round(CL.t) + 1); return; } // giảm chuyển động: mỗi lần bấm sang 1 giờ
  CL.playing = true; $('#cplay').classList.add('is-playing'); $('#cplay').setAttribute('aria-label', 'Dừng');
  CL.last = performance.now();
  const step = now => {
    if (!CL.playing) return;
    // mốc thời gian của khung hình có thể sớm hơn lúc bấm: không để thời gian chạy lùi ra ngoài dải dự báo
    const dt = Math.max(0, Math.min(100, now - CL.last)); CL.last = now;
    let t = Math.max(CL.i0, CL.t + dt / 700); if (t > CL.i1) t = CL.i0; // 0,7 giây mỗi giờ dự báo, hết thì quay lại
    setCloudT(t); CL.raf = requestAnimationFrame(step);
  };
  CL.raf = requestAnimationFrame(step);
}
function stopCloud() {
  CL.playing = false; cancelAnimationFrame(CL.raf);
  const b = $('#cplay'); if (b) { b.classList.remove('is-playing'); b.setAttribute('aria-label', 'Chạy dự báo theo giờ'); }
  const src = S.map && S.map.getSource('cloud'); if (src) src.pause();
}

/* gió: các hạt trôi theo trường gió nội suy (u, v), để lại vệt mờ; vẽ trên canvas phủ lên bản đồ */
const WD = { n: 0, raf: 0, on: false };
function initWind() {
  const box = S.map.getContainer();
  WD.cv = document.createElement('canvas'); WD.cv.className = 'windcv'; box.append(WD.cv);
  WD.ctx = WD.cv.getContext('2d');
  const fit = () => { const r = box.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); WD.w = r.width; WD.h = r.height; WD.cv.width = r.width * d; WD.cv.height = r.height * d; WD.cv.style.width = r.width + 'px'; WD.cv.style.height = r.height + 'px'; WD.ctx.setTransform(d, 0, 0, d, 0, 0); seedWind(); };
  WD.fit = fit; fit();
  S.map.on('resize', fit);
  S.map.on('movestart', () => WD.ctx.clearRect(0, 0, WD.w, WD.h));
  S.map.on('moveend', () => { seedWind(); if (REDUCED) drawWindStatic(); });
}
function windAt(lon, lat) {
  const g = S.cloud; const fx = (lon - g.lon0) / g.buoc, fy = (lat - g.lat0) / g.buoc;
  if (fx < 0 || fy < 0 || fx > g.nx - 1 || fy > g.ny - 1) return null;
  const a = Math.floor(CL.t), b = Math.min(a + 1, g.gio.length - 1), f = CL.t - a;
  const i = Math.min(g.nx - 2, Math.floor(fx)), j = Math.min(g.ny - 2, Math.floor(fy)), wx = fx - i, wy = fy - j, k = j * g.nx + i;
  const bil = (A, B) => { const v = q => A[q] + (B[q] - A[q]) * f; return (v(k) * (1 - wx) + v(k + 1) * wx) * (1 - wy) + (v(k + g.nx) * (1 - wx) + v(k + g.nx + 1) * wx) * wy; };
  return [bil(g.U[a], g.U[b]), bil(g.V[a], g.V[b])];
}
function seedWind() {
  if (!S.cloud || !S.cloud.U) return;
  const n = Math.round(Math.min(1300, WD.w * WD.h / 520));
  WD.p = Array.from({ length: n }, () => newParticle());
}
function newParticle() {
  const b = S.map.getBounds(), e = CL.ext;
  const w = Math.max(e[0], b.getWest()), s = Math.max(e[1], b.getSouth()), ea = Math.min(e[2], b.getEast()), no = Math.min(e[3], b.getNorth());
  if (w >= ea || s >= no) return { lon: 0, lat: 0, age: 999 };
  return { lon: w + Math.random() * (ea - w), lat: s + Math.random() * (no - s), age: Math.floor(Math.random() * 80) };
}
function mercProj() { // phép chiếu nhanh (bản đồ không xoay, không nghiêng) thay cho map.project từng hạt
  const map = S.map, ws = 512 * Math.pow(2, map.getZoom()), c = map.getCenter();
  const X = lon => (lon + 180) / 360 * ws, Y = lat => (0.5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI)) * ws;
  const cx = X(c.lng) - WD.w / 2, cy = Y(c.lat) - WD.h / 2;
  return [lon => X(lon) - cx, lat => Y(lat) - cy];
}
function windFrame() {
  if (!WD.on) return;
  const ctx = WD.ctx, z = S.map.getZoom(), k = 0.0055 / Math.pow(2, z - 5), [px, py] = mercProj();
  ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = 'rgba(0,0,0,0.9)'; ctx.fillRect(0, 0, WD.w, WD.h); // vệt mờ dần
  ctx.globalCompositeOperation = 'source-over'; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
  ctx.strokeStyle = CL.layer === 'cc' ? 'rgba(29,36,51,0.42)' : 'rgba(255,255,255,0.8)';
  ctx.beginPath();
  for (const p of WD.p) {
    const uv = p.age < 90 ? windAt(p.lon, p.lat) : null;
    if (!uv) { Object.assign(p, newParticle()); p.age = 0; continue; }
    const ax = px(p.lon), ay = py(p.lat);
    p.lon += uv[0] * k / Math.cos(p.lat * Math.PI / 180); p.lat += uv[1] * k; p.age++;
    ctx.moveTo(ax, ay); ctx.lineTo(px(p.lon), py(p.lat));
  }
  ctx.stroke();
  WD.raf = requestAnimationFrame(windFrame);
}
function drawWindStatic() { // giảm chuyển động: mũi tên tĩnh theo lưới
  if (!WD.ctx || !WD.on) return;
  const ctx = WD.ctx, map = S.map; ctx.clearRect(0, 0, WD.w, WD.h);
  ctx.strokeStyle = CL.layer === 'cc' ? 'rgba(29,36,51,0.7)' : 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.3; ctx.beginPath();
  for (let y = 20; y < WD.h; y += 38) for (let x = 20; x < WD.w; x += 38) {
    const ll = map.unproject([x, y]), uv = windAt(ll.lng, ll.lat); if (!uv) continue;
    const sp = Math.hypot(uv[0], uv[1]); if (sp < 0.3) continue;
    const L = Math.min(16, 4 + sp * 1.4), dx = uv[0] / sp * L, dy = -uv[1] / sp * L;
    ctx.moveTo(x - dx / 2, y - dy / 2); ctx.lineTo(x + dx / 2, y + dy / 2);
    const hx = x + dx / 2, hy = y + dy / 2, an = Math.atan2(dy, dx);
    ctx.moveTo(hx, hy); ctx.lineTo(hx - 4 * Math.cos(an - 0.5), hy - 4 * Math.sin(an - 0.5));
    ctx.moveTo(hx, hy); ctx.lineTo(hx - 4 * Math.cos(an + 0.5), hy - 4 * Math.sin(an + 0.5));
  }
  ctx.stroke();
}
function setWind(on) {
  on = on && !!(S.cloud && S.cloud.U && WD.ctx);
  if (on === WD.on) return;
  WD.on = on; cancelAnimationFrame(WD.raf);
  if (!WD.ctx) return;
  WD.ctx.clearRect(0, 0, WD.w, WD.h); WD.cv.hidden = !on;
  if (on) { WD.fit(); if (REDUCED) drawWindStatic(); else WD.raf = requestAnimationFrame(windFrame); }
}
// lớp SI lùi xuống làm nền khi lớp thời tiết hay ảnh vệ tinh đang hiện, để chúng đọc rõ
const gridOpacity = () => (S.map && S.map.getContainer().classList.contains('map-tonight') && (CL.on || SAT.on) ? 0.35 : 1) * S.opacity;
const onTonight = () => currentTab() === 'dn' && !$('#v-app').hidden;
// bật hoặc tắt mọi thứ của thẻ Đêm nay: lớp thời tiết, hạt gió, ảnh vệ tinh. Tắt cũng dừng mọi vòng chạy,
// để rời thẻ hay rời trang bản đồ thì không còn hoạt ảnh chạy ngầm
function showCloud(on) {
  const map = S.map; if (!map) return;
  map.getContainer().classList.toggle('map-tonight', on);
  if (map.getLayer('grid')) map.setPaintProperty('grid', 'raster-opacity', gridOpacity());
  if (map.getLayer('cloud')) map.setLayoutProperty('cloud', 'visibility', on && CL.on ? 'visible' : 'none');
  setWind(on && CL.on && CL.wind);
  satVisible(on && SAT.on);
  if (!on) stopCloud();
}
async function openTonight() {
  await loadLive();
  const ready = () => { initCloud(); $('#cloudbox').hidden = false; showCloud(onTonight()); };
  if (S.cloud && S.ready) ready();
  else if (S.cloud) document.addEventListener('mapready', ready, { once: true });
  renderTonight(); showCloud(onTonight());
}
function leaveMap() { tourOn = false; showCloud(false); }

/* ---------- bay qua 6 điểm ứng viên ---------- */
let tourOn = false;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function runTour() {
  const btn = $('#tourbtn'), cap = $('#tourcap'), map = S.map;
  if (tourOn || !map) { tourOn = false; return; }
  tourOn = true; btn.textContent = 'Dừng'; clearSel();
  const stop = () => { tourOn = false; };
  map.getCanvas().addEventListener('pointerdown', stop, { once: true }); map.getCanvas().addEventListener('wheel', stop, { once: true });
  const order = [...S.cand].sort((a, b) => b.lat - a.lat); // từ bắc vào nam
  for (const c of order) {
    if (!tourOn) break;
    cap.hidden = false; cap.innerHTML = `${c.ten}, ${c.tinh}<span>Hạng ${c.rank}, SI ${fmt(c.SI, 3)}, cao ${fmt(c.elev_1km, 0)} m</span>`;
    map.flyTo({ center: [c.lon, c.lat], zoom: 9, speed: 0.9, curve: 1.5 });
    await new Promise(r => map.once('moveend', r));
    if (!tourOn) break;
    S.cand.forEach(x => x.el && x.el.classList.remove('on')); if (c.el) { void c.el.offsetWidth; c.el.classList.add('on'); }
    await sleep(2200);
  }
  if (tourOn) map.fitBounds([[101.6, 6.2], [117.6, 23.6]], { padding: 20, duration: REDUCED ? 0 : 1800 });
  tourOn = false; cap.hidden = true; btn.textContent = 'Bay qua 6 điểm';
}

/* ---------- câu chuyện: một lần hiện dần (nội dung vẫn hiện khi không có script) ---------- */
function revealOnScroll() {
  const els = $$('[data-reveal]');
  if (REDUCED || !('IntersectionObserver' in window)) { els.forEach(el => el.classList.add('is-in')); return; }
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -10% 0px' });
  els.forEach(el => io.observe(el));
}

/* ---------- trang chủ: đường chân trời và lát cắt, vẽ từ data/horizon.json ----------
   Lát cắt Phong Thổ, Fansipan, Hà Nội của tiểu luận: độ cao thật làm dáng núi, bức xạ đèn VIIRS làm các đốm sáng,
   độ che phủ mây ban đêm quyết định độ đậm của các vệt mây trôi qua từng đoạn. */
let HZP = null;
const loadHorizon = () => HZP || (HZP = getJSON('data/horizon.json'));
function drawProfile(h) {
  const box = $('#profile'); if (!box || box.dataset.done) return;
  const W = 420, H = 210, L = 40, R = 34, T = 26, B = 28, n = h.d.length, dmax = h.d[n - 1];
  const x = d => L + d / dmax * (W - L - R), ye = e => H - B - e / 3200 * (H - T - B), ys = v => H - B - v / 0.6 * (H - T - B);
  const ok = i => h.elev[i] != null;
  let land = `M${x(0)},${H - B}`; for (let i = 0; i < n; i++) if (ok(i)) land += `L${x(h.d[i]).toFixed(1)},${ye(h.elev[i]).toFixed(1)}`; land += `L${x(dmax)},${H - B}Z`;
  const si = h.d.map((d, i) => (h.si[i] == null ? null : `${x(d).toFixed(1)},${ys(h.si[i]).toFixed(1)}`)).filter(Boolean).join(' ');
  const marks = [[0.2, 'mức Thấp 0,2'], [0.4, 'mức Trung bình 0,4']].map(([v, t]) => `<line class="mark" x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}"/><text x="${W - R - 2}" y="${ys(v) - 4}" text-anchor="end">${t}</text>`).join('');
  const names = h.moc.map((m, i) => `<line class="tick" x1="${x(m.d)}" x2="${x(m.d)}" y1="${i === 1 ? T + 8 : T - 6}" y2="${H - B}"/><text class="lbl-name" x="${x(m.d) + (i === 1 ? 4 : 0)}" y="${i === 1 ? T + 4 : T - 10}" text-anchor="${i === h.moc.length - 1 ? 'end' : 'start'}">${m.ten}</text>`).join('');
  const ey = [0, 1000, 2000, 3000].map(e => `<text x="${L - 6}" y="${ye(e) + 4}" text-anchor="end">${e ? fmt(e, 0) : '0 m'}</text>`).join('');
  const sy = [0, 0.2, 0.4, 0.6].map(v => `<text x="${W - R + 6}" y="${ys(v) + 4}">${fmt(v, 1)}</text>`).join('');
  const xt = [0, 100, 200, 300].map(d => `<text x="${x(d)}" y="${H - B + 18}" text-anchor="middle">${d} km</text>`).join('');
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Lát cắt Phong Thổ, Fansipan, Hà Nội: độ cao cao nhất khoảng ${fmt(Math.max(...h.elev.filter(v => v != null)), 0)} m quanh Fansipan, SI trên 0,4 ở đoạn đầu tuyến rồi giảm về 0 khi vào đồng bằng."><path class="land" d="${land}"/>${marks}${names}<polyline class="si" points="${si}"/>${ey}${sy}${xt}</svg>`;
  box.dataset.done = '1';
}
const HZ = { run: false, raf: 0, streaks: [], last: 0 };
function startHorizon(h) {
  const cv = $('#horizon'), fig = cv && cv.closest('figure'); if (!cv) return;
  const ctx = cv.getContext('2d'), n = h.d.length, dmax = h.d[n - 1];
  let W = 0, Ht = 0, dpr = 1, ridge = [];
  const col = { land: TK('--color-paper-3'), rim: TK('--color-muted'), light: TK('--color-accent'), cloud: TK('--color-ink-2') };
  const at = (arr, d) => { const k = Math.max(0, Math.min(n - 1, Math.round(d / dmax * (n - 1)))); return arr[k]; };
  const size = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1); W = cv.clientWidth; Ht = cv.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(Ht * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ridge = h.d.map((d, i) => [d / dmax * W, Ht - Ht * 0.1 - (h.elev[i] == null ? 0 : h.elev[i]) / 3200 * Ht * 0.62]);
  };
  // các vệt mây: vị trí cố định theo hạt giống để mỗi lần vẽ đều giống nhau
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  HZ.streaks = Array.from({ length: 22 }, () => ({ x: rnd(), y: 0.08 + rnd() * 0.42, len: 0.08 + rnd() * 0.16, v: 0.004 + rnd() * 0.006 }));
  // đốm đèn: mỗi mẫu có đèn sinh vài đốm, số đốm và độ sáng theo log bức xạ
  const lights = [];
  h.d.forEach((d, i) => { const r = h.light[i] || 0; if (r < 0.6) return; const k = Math.min(7, Math.ceil(Math.log2(r + 1))); for (let j = 0; j < k; j++) lights.push({ i, dx: (rnd() - 0.5) * 6, dy: 3 + rnd() * 10, a: Math.min(1, 0.45 + Math.log10(r + 1) / 1.6), s: 0.7 + rnd() * (r > 20 ? 1.3 : 0.6) }); });
  const draw = t => {
    ctx.clearRect(0, 0, W, Ht);
    for (const s of HZ.streaks) {
      const cx = ((s.x + t * s.v) % 1.2) - 0.1, d = Math.max(0, Math.min(dmax, cx * dmax)), c = at(h.cloud, d);
      if (c == null) continue;
      const a = Math.max(0, (c - 0.4) * 0.9), x0 = cx * W, y = s.y * Ht, len = s.len * W;
      const g = ctx.createLinearGradient(x0 - len / 2, 0, x0 + len / 2, 0);
      g.addColorStop(0, 'transparent'); g.addColorStop(0.5, col.cloud); g.addColorStop(1, 'transparent');
      ctx.globalAlpha = a; ctx.strokeStyle = g; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x0 - len / 2, y); ctx.lineTo(x0 + len / 2, y); ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.fillStyle = col.land; ctx.beginPath(); ctx.moveTo(0, Ht);
    ridge.forEach(([x, y]) => ctx.lineTo(x, y)); ctx.lineTo(W, Ht); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = col.rim; ctx.lineWidth = 1.25; ctx.globalAlpha = 0.85; ctx.beginPath(); ridge.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    ctx.globalAlpha = 1; ctx.fillStyle = col.light; ctx.shadowColor = col.light; ctx.shadowBlur = 6;
    for (const p of lights) { const [x, y] = ridge[p.i]; ctx.globalAlpha = p.a; ctx.beginPath(); ctx.arc(x + p.dx, y + p.dy, p.s * 1.4, 0, 7); ctx.fill(); }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  };
  size(); draw(0);
  new ResizeObserver(() => { size(); draw(HZ.last); }).observe(cv);
  if (REDUCED || !fig) return;
  const t0 = performance.now();
  const frame = now => { HZ.raf = 0; if (!fig.classList.contains('is-running')) return; HZ.last = (now - t0) / 1000; draw(HZ.last); HZ.raf = requestAnimationFrame(frame); };
  new MutationObserver(() => { if (fig.classList.contains('is-running') && !HZ.raf) HZ.raf = requestAnimationFrame(frame); }).observe(fig, { attributes: true, attributeFilter: ['class'] });
  if (fig.classList.contains('is-running')) HZ.raf = requestAnimationFrame(frame);
}
// vòng lặp có nút dừng: chạy khi thấy trên màn hình, dừng khi rê chuột hay đặt tiêu điểm vào, và khi bấm Dừng
function loops() {
  $$('[data-loop]').forEach(el => {
    const btn = el.querySelector('[data-loop-toggle]');
    const st = { seen: false, hover: false, focus: false, held: REDUCED };
    const sync = () => { const run = st.seen && !st.hover && !st.focus && !st.held; el.classList.toggle('is-running', run); if (btn) btn.textContent = st.held ? 'Chạy' : 'Dừng'; };
    if (btn) btn.addEventListener('click', () => { st.held = !st.held; sync(); });
    [['pointerenter', 'hover', true], ['pointerleave', 'hover', false], ['focusin', 'focus', true], ['focusout', 'focus', false]].forEach(([t, k, v]) => el.addEventListener(t, () => { st[k] = v; sync(); }));
    new IntersectionObserver(([e]) => { st.seen = e.isIntersecting; sync(); }).observe(el);
  });
}
function initStory() {
  loops();
  loadHorizon().then(h => { startHorizon(h); drawProfile(h); }).catch(err => console.error(err));
}

/* ---------- thư viện và bảng ngưỡng ---------- */
// Danh mục bản đồ in nằm trong data/figures.json (tools/maps_to_web.py ghi cả kích thước ảnh xem trước),
// nên thêm hay sửa một bản đồ không cần đụng tới mã này.
const FIG = {};
async function loadFigs() {
  const man = await getJSON(`data/figures.json?v=${FIGV}`);
  for (const f of man.figures) FIG[f.id] = f;
  // ảnh trong phần câu chuyện: đúng tỷ lệ khung theo ảnh hiện có
  $$('img[data-fig]').forEach(im => { const f = FIG[im.dataset.fig]; if (f && f.w) { im.width = f.w; im.height = f.h; } });
  buildGallery(man.figures);
}
function buildGallery(figs) {
  $('#gallery').innerHTML = figs.map(f => { const t = `Hình ${f.so}. ${f.ten}`; return `<article class="card"><a class="thumb" href="maps/${f.id}.png?v=${FIGV}" target="_blank" rel="noopener"><img src="maps/xem/nho/${f.id}.webp?v=${FIGV}" srcset="maps/xem/nho/${f.id}.webp?v=${FIGV} 720w, maps/xem/${f.id}.webp?v=${FIGV} 1600w" sizes="(max-width: 640px) 92vw, 380px" alt="${t}" loading="lazy" decoding="async" width="${f.w || 1600}" height="${f.h || 1400}"></a>
    <div class="c"><b>${t}</b><span>${f.mo_ta}</span><div class="links"><a href="maps/${f.id}.png?v=${FIGV}" target="_blank" rel="noopener">PNG 300 dpi</a><a href="maps/${f.id}.pdf?v=${FIGV}" target="_blank" rel="noopener">PDF</a></div></div></article>`; }).join('');
  const n = $('#gallery-count'); if (n) n.textContent = figs.length;
}
function buildThr() {
  $('#thr').innerHTML = KEYS.map(k => {
    const c = layerCfg('D' + k); const f = v => k === 'May' ? fmt(v * 100, 0) + ' %' : k === 'DoCao' ? fmt(v, 0) + ' m' : k === 'Seeing' ? fmt(v, 1) + '″' : k === 'PWV' ? fmt(v, 0) + ' mm' : k === 'AnhSang' ? fmt(v, 2) + ' nW·cm⁻²·sr⁻¹' : fmt(v, 2);
    const [a, b] = k === 'DoCao' ? ['≥ ' + f(c.t1), '≤ ' + f(c.t0)] : ['≤ ' + f(c.t1), '≥ ' + f(c.t0)];
    return `<tr><td>${KNAME[k]}</td><td class="n">${a}</td><td class="n">${b}</td><td class="n">${fmt(S.cfg.weights_round[k], 2)}</td></tr>`;
  }).join('');
}

/* ---------- điều hướng theo hash ---------- */
const MAPVIEWS = { 'ban-do': 'lop', 'trong-so': 'ts', 'diem-ung-vien': 'uv', 'dem-nay': 'dn', 'tai-diem': 'pt' };
// địa chỉ dạng #tai-diem?p=21.03,105.85&g=...: phần trước dấu ? là trang, phần sau là trạng thái để chia sẻ
const hashName = () => (location.hash || '#ke-chuyen').slice(1).split('?')[0] || 'ke-chuyen';
const hashQuery = () => new URLSearchParams((location.hash.split('?')[1]) || '');
function currentTab() { const b = $('.tabs [aria-selected="true"]'); return b ? b.dataset.tab : 'lop'; }
function setTab(t) {
  $$('.tabs [data-tab]').forEach(b => { const on = b.dataset.tab === t; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }); // một thẻ nhận Tab, mũi tên chuyển thẻ
  ['lop', 'ts', 'uv', 'dn', 'pt'].forEach(k => ($('#pane-' + k).hidden = t !== k));
  if (t === 'dn') openTonight(); else showCloud(false);
  $('#map').classList.toggle('pick', t === 'pt');
  if (t === 'pt' && popup) popup.remove(); // thẻ Tại điểm thay popup bằng bảng bên phải
  if (S.map && S.map.getLayer('near-r')) S.map.setLayoutProperty('near-r', 'visibility', t === 'pt' ? 'visible' : 'none');
  const tb = $('#tab-' + t), bar = $('.tabs');
  if (tb && bar && bar.scrollWidth > bar.clientWidth) { const cr = tb.getBoundingClientRect(), br = bar.getBoundingClientRect(); bar.scrollLeft += cr.left - br.left - (br.width - cr.width) / 2; }
  if (t === 'pt' && !PT.cur) showEmpty();
}
function showView(id, nav) {
  // trang đang mở đứng trước các trang ẩn trong DOM, để thứ tự đọc và tiêu đề h1 đầu tiên là của chính nó
  const v = document.getElementById(id), first = $('.view'); if (v && first && v !== first) first.before(v);
  $$('.view').forEach(v => (v.hidden = v.id !== id));
  $$('[data-nav]').forEach(a => (a.getAttribute('data-nav') === nav ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  // màn hình hẹp: thanh điều hướng cuộn ngang, đưa mục đang chọn vào giữa để không bị khuất
  const cur = $('.nav [aria-current]'), bar = $('.nav');
  if (cur && bar && bar.scrollWidth > bar.clientWidth) {
    const cr = cur.getBoundingClientRect(), br = bar.getBoundingClientRect();
    const left = bar.scrollLeft + (cr.left - br.left) - (br.width - cr.width) / 2;
    bar.scrollTo({ left: Math.max(0, Math.min(bar.scrollWidth - bar.clientWidth, left)), behavior: REDUCED ? 'auto' : 'smooth' });
  }
}
async function route() {
  const h = hashName();
  const slugs = Object.values(SLUG);
  if (h === 'thu-vien') { leaveMap(); showView('v-thu-vien', 'thu-vien'); window.scrollTo(0, 0); return; }
  if (h === 'phuong-phap') { leaveMap(); showView('v-phuong-phap', 'phuong-phap'); window.scrollTo(0, 0); return; }
  if (MAPVIEWS[h] || slugs.includes(h)) {
    showView('v-app', slugs.includes(h) || h === 'diem-ung-vien' ? 'diem-ung-vien' : h === 'dem-nay' ? 'dem-nay' : 'ban-do');
    const L = $('#loading');
    if (!S.ready) { L.textContent = 'Đang tải bản đồ và lưới 1 km…'; L.hidden = false; }
    try { await Promise.all([loadAll(), mapLibs()]); } catch (err) {
      L.textContent = 'Không tải được bản đồ hoặc dữ liệu lưới. Hãy kiểm tra kết nối rồi tải lại trang.'; L.hidden = false; console.error(err); return;
    }
    if (hashName() !== h) return; // người xem đã sang trang khác trong lúc chờ
    areaOnce();
    initMap(); if (S.map) S.map.resize();
    applyQuery(hashQuery());
    if (slugs.includes(h)) { selectCand(h); return; }
    setTab(MAPVIEWS[h]);
    if (h !== 'diem-ung-vien') clearSel();
    if (h === 'trong-so') loadScores().catch(() => {});
    if (h === 'tai-diem') openPointFromQuery(hashQuery());
    return;
  }
  leaveMap();
  showView('v-ke-chuyen', 'ke-chuyen');
}

/* ---------- khởi động ---------- */
document.documentElement.classList.add('js');
document.addEventListener('DOMContentLoaded', async () => {
  // câu chuyện: chọn yếu tố
  $$('.strip6 button').forEach(b => b.addEventListener('click', () => {
    $$('.strip6 button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    const f = FIG[b.dataset.fig], id = b.dataset.fig, im = $('#fig6'); im.srcset = `maps/xem/nho/${id}.webp?v=${FIGV} 720w, maps/xem/${id}.webp?v=${FIGV} 1600w`; im.src = `maps/xem/${id}.webp?v=${FIGV}`; im.dataset.fig = id; if (f) { if (f.w) { im.width = f.w; im.height = f.h; } $('#fig6cap').textContent = f.chu_thich; }
  }));
  document.addEventListener('click', e => { const a = e.target.closest('[data-goto]'); if (a) { setTimeout(() => setLayer(a.dataset.goto), 50); } });
  // phím mũi tên, Home, End chuyển giữa các thẻ (theo mẫu tab của WAI-ARIA)
  $('.tabs').addEventListener('keydown', e => {
    const tabs = $$('.tabs [data-tab]'); const i = tabs.indexOf(document.activeElement); if (i < 0) return;
    const j = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
    if (j < 0) return; e.preventDefault(); tabs[j].focus(); tabs[j].click();
  });
  $$('.tabs [data-tab]').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.tab; const target = t === 'lop' ? 'ban-do' : t === 'ts' ? 'trong-so' : t === 'dn' ? 'dem-nay' : t === 'pt' ? ptHash() : (S.sel ? SLUG[S.sel.ten] : 'diem-ung-vien');
    if (location.hash !== '#' + target) location.hash = target; else setTab(t);
  }));
  window.addEventListener('hashchange', route);
  loadFigs().catch(err => console.error(err));
  revealOnScroll();
  initStory();
  initPoint(); liveChip();
  // trang chủ, thư viện, phương pháp hiện ngay. Thư viện bản đồ (~800 KB) và lưới 1 km tải sau: lúc trình duyệt rảnh,
  // hoặc ngay khi người xem rê chuột, chạm hay đặt tiêu điểm vào một liên kết tới bản đồ; khi bật tiết kiệm dữ liệu
  // thì chờ tới lúc mở bản đồ mới tải
  const h0 = hashName(), mapFirst = !!(MAPVIEWS[h0] || Object.values(SLUG).includes(h0));
  if (!mapFirst) route();
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.sel && !$('#v-app').hidden) unselect(); });
  $('#tourbtn').addEventListener('click', runTour);
  try {
    await loadMeta();
    buildLayerList(); buildWeights(); buildCands(); buildThr();
    setLayer('SI');
  } catch (err) {
    $('#loading').textContent = 'Không tải được dữ liệu bản đồ. Hãy tải lại trang.';
    console.error(err); return;
  }
  const warm = () => { mapLibs().catch(() => {}); loadAll().then(areaOnce).catch(() => {}); };
  if (mapFirst) { warm(); route(); return; }
  const isMapLink = a => { const h = (a.getAttribute('href') || '').slice(1).split('?')[0]; return MAPVIEWS[h] || Object.values(SLUG).includes(h); };
  const intent = e => { const a = e.target.closest && e.target.closest('a[href^="#"]'); if (a && isMapLink(a)) warm(); };
  ['pointerover', 'focusin', 'touchstart'].forEach(t => document.addEventListener(t, intent, { passive: true }));
  const net = navigator.connection || {};
  if (!net.saveData && !/(^|-)2g$/.test(net.effectiveType || '')) {
    await new Promise(r => (document.readyState === 'complete' ? r() : window.addEventListener('load', r, { once: true })));
    (window.requestIdleCallback || (f => setTimeout(f, 1200)))(warm, { timeout: 4000 });
  }
});
