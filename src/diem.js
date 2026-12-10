
/* =====================================================================================================
   TẠI ĐIỂM: dự báo trực tiếp từ Open-Meteo cho bất kỳ ô nào, biểu đồ bầu trời đêm (Mặt Trời, Mặt Trăng,
   tâm Ngân Hà), ghim tối đa 3 điểm để so sánh, liên kết giữ nguyên trạng thái để chia sẻ.
   MÂY VỆ TINH: ảnh hồng ngoại Himawari-9 (NASA GIBS) 3 giờ gần nhất, chạy thành hoạt cảnh.
   Tất cả chạy trong trình duyệt, không cần máy chủ riêng.
   ===================================================================================================== */
const PT = { cur: null, pins: [], marker: null, seq: 0, night: 0, wins: [], cal: [], E: [], R: 100, near: [], nearSeq: 0 };
const PAGES = 'https://testby28janta.github.io/potential_optical_astronomy/';
const MAXPIN = 3;
// bản sao trong khung nhúng (ví dụ Claude) chặn kết nối ra ngoài: chỉ đường tới bản GitHub Pages
const offPages = () => !/github\.io$|^localhost$|^127\./.test(location.hostname);
const liveHint = () => (offPages() ? ` Nơi đang mở trang có thể chặn kết nối ra ngoài; dữ liệu trực tiếp chạy đầy đủ ở <a href="${PAGES}" target="_blank" rel="noopener">bản GitHub Pages</a>.` : '');
const ll4 = (lat, lon) => `${lat.toFixed(4)},${lon.toFixed(4)}`;
function parseLL(s) {
  if (!s) return null; const [a, b] = s.split(',').map(Number);
  return isFinite(a) && isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 ? [a, b] : null;
}
const hm = ms => { const m = Math.round(ms / 6e4); return `${Math.floor(m / 60)} giờ ${String(m % 60).padStart(2, '0')} phút`; };
const deg = r => r * 180 / Math.PI;

/* ---------- giá trị lưới tại một điểm ---------- */
function pointInfo(lat, lon) {
  const i = cellAt(lon, lat); if (i < 0 || !S.arrays.SI[i]) return null;
  const tinh = provinceAt(lon, lat);
  const raw = {}, sc = {}; KEYS.forEach(k => { raw[k] = decode(k, S.arrays[k][i]); sc[k] = decode('D' + k, S.arrays['D' + k][i]); });
  // gần một điểm ứng viên (dưới 4 km) thì mang tên điểm đó
  const near = S.cand.find(c => Math.hypot((c.lat - lat) * 111, (c.lon - lon) * 111 * Math.cos(lat * Math.PI / 180)) < 4);
  return {
    lat, lon, i, tinh, raw, sc, si: siNow(i), elev_1km: raw.DoCao,
    ten: near ? near.ten : tinh ? `Điểm ở ${tinh}` : 'Điểm ngoài ranh giới tỉnh',
    key: `fc:pt:${lat.toFixed(2)},${lon.toFixed(2)}`, id: ll4(lat, lon),
  };
}

/* ---------- địa chỉ trang: #tai-diem?p=...&g=...;... ---------- */
function ptHash() {
  const q = new URLSearchParams();
  if (PT.cur) q.set('p', PT.cur.id);
  if (PT.pins.length) q.set('g', PT.pins.map(p => p.id).join(';'));
  const s = q.toString().replace(/%2C/g, ',').replace(/%3B/g, ';');
  return 'tai-diem' + (s ? '?' + s : '');
}
function writeURL() { if (hashName() === 'tai-diem') history.replaceState(null, '', '#' + ptHash()); }
function shareURL() {
  let s = ptHash(); const q = [];
  if (S.map) { const c = S.map.getCenter(); q.push('v=' + `${c.lng.toFixed(3)},${c.lat.toFixed(3)},${S.map.getZoom().toFixed(1)}`); }
  if (S.layer && S.layer !== 'SI') q.push('l=' + S.layer);
  if (S.customOn) q.push('w=' + KEYS.map(k => Math.round(S.weights[k])).join(','));
  if (q.length) s += (s.includes('?') ? '&' : '?') + q.join('&');
  const base = /github\.io$/.test(location.hostname) || /^(localhost|127\.)/.test(location.hostname) ? location.href.split('#')[0] : PAGES;
  return base + '#' + s;
}
// trạng thái bản đồ đi kèm liên kết: khung nhìn, lớp, trọng số
let qApplied = '';
function applyQuery(q) {
  const sig = q.toString(); if (!sig || sig === qApplied) return; qApplied = sig;
  const v = (q.get('v') || '').split(',').map(Number);
  if (v.length === 3 && v.every(isFinite) && S.map) S.map.jumpTo({ center: [v[0], v[1]], zoom: v[2] });
  const w = (q.get('w') || '').split(',').map(Number);
  if (w.length === 6 && w.every(x => isFinite(x) && x >= 0 && x <= 100) && $('#w-May')) {
    KEYS.forEach((k, j) => { $('#w-' + k).value = w[j]; S.weights[k] = w[j]; });
    updateWeightsUI(); recompute();
  }
  const l = q.get('l'); if (l && S.cfg && layerCfg(l)) setLayer(l);
}
async function openPointFromQuery(q) {
  await loadPoint();
  const g = (q.get('g') || '').split(';').map(parseLL).filter(Boolean).slice(0, MAXPIN);
  const ids = g.map(([a, b]) => ll4(a, b));
  if (ids.join(';') !== PT.pins.map(p => p.id).join(';')) {
    PT.pins.forEach(p => p.marker && p.marker.remove());
    PT.pins = g.map(([a, b]) => pointInfo(a, b)).filter(Boolean);
    PT.pins.forEach(addPinMarker);
  }
  const p = parseLL(q.get('p'));
  if (p) { if (!PT.cur || PT.cur.id !== ll4(p[0], p[1])) openPoint(p[0], p[1], true); else renderCompare(); }
  else { renderCompare(); if (!PT.cur) showEmpty(); }
}
function goPoint(lat, lon, fly = false) {
  lat = Math.round(lat * 1e4) / 1e4; lon = Math.round(lon * 1e4) / 1e4;
  if (hashName() !== 'tai-diem') { PT.cur = { id: ll4(lat, lon) }; location.hash = ptHash(); return; }
  openPoint(lat, lon, fly).then(writeURL);
}
function showEmpty(msg) {
  $('#ptdetail').hidden = true; $('#ptempty').hidden = false;
  if (msg) $('#ptmsg').textContent = msg;
}

/* ---------- mở một điểm ---------- */
async function openPoint(lat, lon, fly = false) {
  await loadPoint();
  const P = pointInfo(lat, lon);
  if (!P) { PT.cur = null; if (PT.marker) PT.marker.remove(); clearNear(); showEmpty('Điểm này nằm ngoài lưới dữ liệu đất liền Việt Nam. Hãy bấm vào một điểm trên đất liền.'); return; }
  PT.cur = P; const seq = ++PT.seq; const alive = () => PT.seq === seq;
  $('#ptempty').hidden = true; const box = $('#ptdetail'); box.hidden = false;
  setPtMarker(P, fly);
  const cls = siClass(P.si), ramp = layerCfg('DMay').ramp;
  const bars = KEYS.map(k => {
    const col = rampColor(ramp, P.sc[k]), unit = k === 'AnhSang' ? ' nW' : '';
    return `<div class="mrow"><span>${KNAME[k]}</span><span class="mbar"><i data-w="${(P.sc[k] * 100).toFixed(1)}" style="background:rgb(${col.join(',')})"></i></span><span class="num">${fmtVal(k, P.raw[k])}${unit}</span></div>`;
  }).join('');
  box.innerHTML = `<div class="slide-in ptwrap">
    <div class="dhead"><h2>${P.ten}</h2>
      <span class="meta num">${fmt(lat, 4)}°B, ${fmt(lon, 4)}°Đ; độ cao ô 1 km ${fmt(Math.round(P.raw.DoCao / 10) * 10, 0)} m</span>
      <div class="ptact"><button type="button" class="btn btn--sm" data-pin-cur aria-pressed="false">Ghim để so sánh</button><button type="button" class="btn btn--sm" data-share>Chép liên kết</button><output class="shared" aria-live="polite"></output></div></div>
    <div class="ptsi"><div><b class="num">${fmt(P.si, 2)}</b><span>SI ${S.customOn ? 'theo trọng số của bạn' : 'Fuzzy AHP'}, mức <strong>${S.cfg.classes[cls]}</strong></span></div><div class="mini">${bars}</div></div>
    <div class="near" id="ptnear"></div>
    <div class="outlook" id="ptout" role="group" aria-label="Chọn đêm"></div>
    <div class="sky" id="ptsky"></div>
    <div class="cal" id="ptcal"></div>
    <div class="cal" id="ptmet"></div>
    <div class="fc" id="ptfc"></div></div>`;
  requestAnimationFrame(() => requestAnimationFrame(() => $$('.mbar i', box).forEach(i => (i.style.transform = `scaleX(${i.dataset.w / 100})`))));
  updatePinButtons();
  // 30 đêm tới: đêm nay (hoặc đêm đang diễn ra) trước; ba đêm đầu có dự báo, cả 30 có lịch trăng
  PT.cal = nightsAhead(lat, lon, 30); PT.wins = PT.cal.slice(0, 3); PT.E = []; PT.night = 0;
  const w0 = PT.wins[0];
  renderOutlook(P);
  drawSky($('#ptsky'), P, w0, null);
  renderNear(P);
  setTimeout(() => { if (alive()) { PT.met = upcomingShowers(P, 4); renderCal(P); renderMet(P); } }, 0); // 30 đêm tính bằng SunCalc: sau khi phần trên đã hiện
  // khi có dự báo (cả sau khi bấm Thử lại) thì điền ba đêm; không tải được thì ghi rõ thay vì "đang tải" mãi
  await loadForecast(P, $('#ptfc'), alive, E => {
    if (!alive()) return;
    PT.E = PT.wins.map((w, k) => (k === 0 ? E : evaluate(E.data.fc, E.data.aq, P, w)));
    renderOutlook(P); drawSky($('#ptsky'), P, PT.wins[PT.night] || w0, PT.E[PT.night] || null);
    renderCompare();
  }, () => { if (alive()) { PT.E = PT.wins.map(() => false); renderOutlook(P); } });
}
function setPtMarker(P, fly) {
  if (!S.map) return;
  if (!PT.marker) { const el = document.createElement('div'); el.className = 'ptmark'; el.setAttribute('aria-hidden', 'true'); PT.marker = new maplibregl.Marker({ element: el }); }
  PT.marker.setLngLat([P.lon, P.lat]).addTo(S.map);
  if (fly) {
    const b = S.map.getBounds(), inView = b.contains([P.lon, P.lat]);
    if (!inView || S.map.getZoom() < 6) S.map.easeTo({ center: [P.lon, P.lat], zoom: Math.max(S.map.getZoom(), 7), duration: REDUCED ? 0 : 1000 });
  }
}
const NIGHTN = ['Đêm nay', 'Đêm mai', 'Đêm kia'];
function renderOutlook(P) {
  const box = $('#ptout'); if (!box) return;
  box.innerHTML = PT.wins.map((w, k) => {
    const E = PT.E[k], name = k === 0 && w.current ? 'Đêm này' : NIGHTN[k];
    const exp = (w.b - w.a) / 36e5, part = E && E.hours.filter(h => h.lvl != null).length < exp * 0.7;
    const v = E === false ? '<span class="v na">không tải được</span>' : !E ? '<span class="v na">đang tải</span>' : E.verdict == null || part ? '<span class="v mid">chưa đủ số liệu</span>' : `<span class="v ${VC3[E.verdict]}">${VT3[E.verdict]}</span>`;
    const cc = E && E.sum.cc != null && !part ? `mây ${fmt(E.sum.cc, 0)} %` : '';
    return `<button type="button" data-night="${k}" aria-pressed="${k === PT.night}"><b>${name}<span class="num">${dmy(w.a)}</span></b>${v}<span class="cc num">${cc}</span></button>`;
  }).join('');
  $$('[data-night]', box).forEach(b => b.addEventListener('click', () => pickNight(P, +b.dataset.night)));
}
// chọn một đêm (từ ba thẻ dự báo hoặc từ lịch 30 đêm): vẽ lại bầu trời của đêm đó, đánh dấu ở cả hai nơi
function pickNight(P, k) {
  PT.night = k;
  $$('#ptout [data-night]').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.night === k)));
  $$('#ptcal [data-cal]').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.cal === k)));
  $$('#ptmet [data-met]').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.met === k)));
  drawSky($('#ptsky'), P, PT.cal[k] || PT.wins[k], PT.E[k] || null);
}
function nightsAhead(lat, lon, n) {
  const out = [nightWindow(lat, lon)];
  while (out.length < n) out.push(nightWindow(lat, lon, new Date(+out[out.length - 1].b + 6 * 36e5)));
  return out;
}

/* ---------- bầu trời đêm: tính bằng SunCalc, tâm Ngân Hà từ giờ sao địa phương ---------- */
function gcAlt(t, lat, lon) { // tâm Ngân Hà (Sgr A*): xích kinh 266,405°, xích vĩ −29,008°
  const d = t / 864e5 + 2440587.5 - 2451545, gmst = (280.46061837 + 360.98564736629 * d) % 360;
  const ha = (gmst + lon - 266.405) * Math.PI / 180, f = lat * Math.PI / 180, dec = -29.008 * Math.PI / 180;
  return deg(Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(ha)));
}
function moonName(ph) {
  if (ph < 0.03 || ph > 0.97) return 'Trăng mới'; if (ph < 0.22) return 'Trăng lưỡi liềm đầu tháng'; if (ph < 0.28) return 'Trăng bán nguyệt đầu tháng';
  if (ph < 0.47) return 'Trăng gần rằm'; if (ph < 0.53) return 'Trăng tròn'; if (ph < 0.72) return 'Trăng khuyết sau rằm'; if (ph < 0.78) return 'Trăng bán nguyệt cuối tháng'; return 'Trăng lưỡi liềm cuối tháng';
}
function moonIcon(ph, r = 9) {
  const wax = ph < 0.5, k = Math.cos(2 * Math.PI * ph), rx = Math.abs(k * r).toFixed(2);
  const s2 = wax ? (k > 0 ? 0 : 1) : (k > 0 ? 1 : 0);
  return `<svg class="moon" width="${2 * r + 2}" height="${2 * r + 2}" viewBox="${-r - 1} ${-r - 1} ${2 * r + 2} ${2 * r + 2}" aria-hidden="true"><circle r="${r}" class="dark"/><path class="lit" d="M0,${-r} A${r},${r} 0 0 ${wax ? 1 : 0} 0,${r} A${rx},${r} 0 0 ${s2} 0,${-r}Z"/></svg>`;
}
function skyModel(P, win) {
  const t0g = SunCalc.getTimes(new Date(+win.a - 2 * 36e5), P.lat, P.lon).sunset, t1g = SunCalc.getTimes(new Date(+win.b + 2 * 36e5), P.lat, P.lon).sunrise;
  const a = t0g && t0g < win.a && win.a - t0g < 3 * 36e5 ? +t0g : +win.a - 75 * 6e4;
  const b = t1g && t1g > win.b && t1g - win.b < 3 * 36e5 ? +t1g : +win.b + 75 * 6e4;
  const step = 10 * 6e4, S0 = [];
  for (let t = a; t <= b; t += step) {
    const d = new Date(t);
    S0.push({ t, sun: deg(SunCalc.getPosition(d, P.lat, P.lon).altitude), moon: deg(SunCalc.getMoonPosition(d, P.lat, P.lon).altitude), gc: gcAlt(t, P.lat, P.lon) });
  }
  const mid = new Date((+win.a + +win.b) / 2), mi = SunCalc.getMoonIllumination(mid);
  // khoảng tối hẳn không trăng (Mặt Trời dưới −18°, Mặt Trăng dưới chân trời hoặc gần như không sáng)
  const spans = []; let cur = null;
  for (const s of S0) {
    const ok = s.sun < -18 && (s.moon < 0 || mi.fraction < 0.08);
    if (ok && !cur) cur = { a: s.t, b: s.t }; else if (ok) cur.b = s.t; else if (cur) { spans.push(cur); cur = null; }
  }
  if (cur) spans.push(cur);
  const gcUp = S0.filter(s => s.sun < -18 && s.gc > 10), gcMax = gcUp.reduce((m, s) => (!m || s.gc > m.gc ? s : m), null);
  return { a, b, S: S0, illum: mi.fraction, phase: mi.phase, spans, gcMax };
}
let skyN = 0;
function drawSky(el, P, win, E) {
  if (!el) return;
  const M = skyModel(P, win), W = 360, H = 190, L = 26, R = 6, T = 8, CB = 12, B = 18 + CB, lo = -40, hi = 90, id = 'sk' + (++skyN);
  const x = t => L + (t - M.a) / (M.b - M.a) * (W - L - R), y = v => T + (hi - Math.max(lo, Math.min(hi, v))) / (hi - lo) * (H - T - B);
  const step = M.S.length > 1 ? M.S[1].t - M.S[0].t : 6e5, y0 = y(0), yb = y(lo);
  // nền theo độ cao Mặt Trời: chạng vạng dân dụng, hàng hải, thiên văn, tối hẳn
  const tw = s => (s.sun > -6 ? 'tw1' : s.sun > -12 ? 'tw2' : s.sun > -18 ? 'tw3' : '');
  const bg = M.S.map(s => tw(s) ? `<rect class="${tw(s)}" x="${x(s.t).toFixed(1)}" y="${T}" width="${(x(s.t + step) - x(s.t) + 0.6).toFixed(1)}" height="${(y0 - T).toFixed(1)}"/>` : '').join('');
  const line = k => M.S.map(s => `${x(s.t).toFixed(1)},${y(s[k]).toFixed(1)}`).join(' ');
  const moonFill = `${x(M.a).toFixed(1)},${y0.toFixed(1)} ` + M.S.map(s => `${x(s.t).toFixed(1)},${y(Math.max(0, s.moon)).toFixed(1)}`).join(' ') + ` ${x(M.b).toFixed(1)},${y0.toFixed(1)}`;
  const grid = [30, 60].map(v => `<line class="g" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 4}" y="${y(v) + 3}" text-anchor="end">${v}°</text>`).join('')
    + `<rect class="ground" x="${L}" y="${y0}" width="${W - L - R}" height="${(yb - y0).toFixed(1)}"/><line class="g hz" x1="${L}" x2="${W - R}" y1="${y0}" y2="${y0}"/><text x="${L - 4}" y="${y0 + 3}" text-anchor="end">0°</text>`
    + `<text class="gl" x="${W - R - 4}" y="${(yb - 4).toFixed(1)}" text-anchor="end">dưới chân trời</text>`;
  const ticks = []; const h0 = new Date(M.a); h0.setUTCMinutes(0, 0, 0);
  for (let t = +h0 + 36e5; t < M.b; t += 36e5) { const hh = +hhmm(new Date(t)).slice(0, 2); if (hh % 2 === 0) ticks.push(`<text x="${x(t).toFixed(1)}" y="${H - 4}" text-anchor="middle">${hh}h</text>`); }
  // dải mây dự báo (trung vị các mô hình) ngay dưới trục
  let clouds = '';
  if (E && E.data) {
    const H0 = E.data.fc.hourly, times = H0.time.map(t => +new Date(t + ':00+07:00'));
    times.forEach((t, i) => {
      if (t + 36e5 < M.a || t > M.b) return;
      const v = median(MODELS.map(([m]) => (H0[`cloud_cover_${m}`] || [])[i]));
      if (v == null) return;
      const xa = Math.max(L, x(t - 18e5)), xb = Math.min(W - R, x(t + 18e5));
      clouds += `<rect class="cl" x="${xa.toFixed(1)}" y="${(yb + 3).toFixed(1)}" width="${Math.max(0, xb - xa - 0.8).toFixed(1)}" height="${CB - 3}" style="opacity:${(0.12 + v / 100 * 0.88).toFixed(2)}"><title>${hhmm(new Date(t))}: mây ${fmt(v, 0)} %</title></rect>`;
    });
  }
  const mo = 0.35 + 0.65 * M.illum;
  const dark = M.spans.reduce((a, s) => a + (s.b - s.a + step), 0), longest = M.spans.reduce((m, s) => (!m || s.b - s.a > m.b - m.a ? s : m), null);
  const now = Date.now(), nowX = now > M.a && now < M.b ? `<line class="now" x1="${x(now)}" x2="${x(now)}" y1="${T}" y2="${yb + CB}"/>` : '';
  const darkTxt = dark > 0 ? `Tối hẳn, không trăng: ${hm(dark)}${longest ? `, dài nhất ${hhmm(new Date(longest.a))} đến ${hhmm(new Date(longest.b + step))}` : ''}.` : 'Đêm này không có lúc nào vừa tối hẳn vừa không trăng.';
  const gcTxt = M.gcMax ? `Tâm Ngân Hà cao nhất ${fmt(M.gcMax.gc, 0)}° lúc ${hhmm(new Date(M.gcMax.t))}.` : 'Tâm Ngân Hà không lên quá 10° trong giờ tối (mùa này nó mọc cùng Mặt Trời).';
  const up = `<clipPath id="${id}u"><rect x="0" y="0" width="${W}" height="${y0.toFixed(1)}"/></clipPath><clipPath id="${id}d"><rect x="0" y="${y0.toFixed(1)}" width="${W}" height="${H}"/></clipPath>`;
  const curves = (cl, o) => `<g clip-path="url(#${id}${cl})" ${o}><polyline class="gc" points="${line('gc')}"/><polyline class="mo" points="${line('moon')}" style="opacity:${mo.toFixed(2)}"/></g>`;
  const title = PT.night >= 3 ? `đêm ${dmy(win.a)}` : PT.night ? NIGHTN[PT.night].toLowerCase() : win.current ? 'đêm này' : 'đêm nay';
  el.innerHTML = `<div class="hd"><h3>Bầu trời ${title}</h3><span class="kind">${moonIcon(M.phase)}${moonName(M.phase)}, sáng ${fmt(M.illum * 100, 0)} %</span></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Độ cao Mặt Trăng và tâm Ngân Hà theo giờ, nền tô theo chạng vạng; dải dưới là mây dự báo">
      <defs>${up}</defs>${bg}${grid}<polygon class="mfill" points="${moonFill}" style="opacity:${(0.06 + 0.16 * M.illum).toFixed(2)}"/>
      ${curves('u', '')}${curves('d', 'class="below"')}${clouds}${nowX}${ticks.join('')}</svg>
    <div class="skykey"><span><i class="k-mo"></i>Mặt Trăng</span><span><i class="k-gc"></i>Tâm Ngân Hà</span><span><i class="k-tw"></i>Chạng vạng</span>${clouds ? '<span><i class="k-cl"></i>Mây dự báo</span>' : ''}</div>
    <p class="skytxt">${darkTxt} ${gcTxt}</p>`;
}

/* ---------- lịch trăng 30 đêm: mỗi đêm bao nhiêu giờ tối hẳn mà không có trăng ----------
   Cùng quy tắc với biểu đồ bầu trời (Mặt Trời dưới −18°, Mặt Trăng dưới chân trời hoặc sáng dưới 8 %), tính bằng SunCalc.
   Lịch xếp theo thứ trong tuần để dễ chọn cuối tuần; bấm một đêm thì biểu đồ bầu trời vẽ lại đêm đó. */
const WDAY = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'], WDAYL = ['thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy', 'Chủ nhật'];
const vnDay = d => (new Date(d.getTime() + 7 * 36e5).getUTCDay() + 6) % 7; // 0 = thứ Hai, theo giờ Việt Nam
const hrs = ms => fmt(ms / 36e5, 1);
function calModel(P) {
  return PT.cal.map(w => {
    const M = skyModel(P, w), step = M.S.length > 1 ? M.S[1].t - M.S[0].t : 6e5;
    const dark = M.spans.reduce((a, sp) => a + (sp.b - sp.a + step), 0);
    return { w, dark, len: w.b - w.a, illum: M.illum, phase: M.phase, day: vnDay(w.a) };
  });
}
function renderCal(P) {
  const box = $('#ptcal'); if (!box) return;
  const C = PT.calM = calModel(P);
  const lead = C[0].day, cells = [];
  for (let k = 0; k < lead; k++) cells.push('<span class="blank" aria-hidden="true"></span>');
  const metAt = k => (PT.met || []).filter(m => m.k === k);
  C.forEach((c, k) => {
    const d = new Date(c.w.a.getTime() + 7 * 36e5), dd = d.getUTCDate(), mm = d.getUTCMonth() + 1, met = metAt(k);
    const label = k === 0 || dd === 1 ? `${dd}/${mm}` : String(dd);
    const share = Math.max(0, Math.min(1, c.dark / c.len));
    cells.push(`<button type="button" data-cal="${k}"${met.length ? ' class="met"' : ''} aria-pressed="${k === PT.night}" style="--d: ${share.toFixed(2)}" aria-label="Đêm ${WDAYL[c.day]} ${dmy(c.w.a)}: ${c.dark ? `tối không trăng ${hm(c.dark)}` : 'không có giờ tối không trăng'}, trăng sáng ${fmt(c.illum * 100, 0)} %${met.map(m => `, cực đại mưa sao băng ${m.vn}`).join('')}"><span class="cd num">${label}</span>${moonIcon(c.phase, 6)}<span class="ch num">${c.dark ? hrs(c.dark) : '0'}</span></button>`);
  });
  // tóm tắt: trăng mới, trăng tròn, chuỗi đêm tối nhất, cuối tuần tối nhất
  const iMin = C.reduce((m, c, k) => (c.illum < C[m].illum ? k : m), 0), iMax = C.reduce((m, c, k) => (c.illum > C[m].illum ? k : m), 0);
  const top = Math.max(...C.map(c => c.dark)), kTop = C.findIndex(c => c.dark === top);
  let a = kTop, b = kTop; while (a > 0 && C[a - 1].dark >= 0.8 * top) a--; while (b < C.length - 1 && C[b + 1].dark >= 0.8 * top) b++;
  const runMin = Math.min(...C.slice(a, b + 1).map(c => c.dark));
  const wk = C.map((c, k) => [c, k]).filter(([c]) => c.day === 4 || c.day === 5).sort((x, y) => y[0].dark - x[0].dark)[0];
  const lines = [];
  lines.push(`Trăng mới quanh đêm ${dmy(C[iMin].w.a)}, trăng tròn quanh đêm ${dmy(C[iMax].w.a)}.`);
  if (top > 0) lines.push(a === b ? `Đêm tối nhất là ${dmy(C[a].w.a)}, ${hrs(top)} giờ tối không trăng.` : `Tối nhất từ đêm ${dmy(C[a].w.a)} đến đêm ${dmy(C[b].w.a)}, mỗi đêm từ ${hrs(runMin)} giờ tối không trăng trở lên.`);
  if (wk && wk[0].dark > 0) lines.push(`Cuối tuần tối nhất: đêm ${WDAYL[wk[0].day]} ${dmy(wk[0].w.a)}, ${hrs(wk[0].dark)} giờ.`);
  const mets = (PT.met || []).filter(m => m.k >= 0);
  if (mets.length) lines.push(`Cực đại mưa sao băng: ${mets.map(m => `${m.vn} đêm ${dmy(m.w.a)}`).join(', ')} (ô có vạch hổ phách).`);
  box.innerHTML = `<div class="hd"><h3>Lịch trăng 30 đêm</h3><span class="kind">Tính bằng SunCalc</span></div>
    <p class="hint">Số trong ô là số giờ tối hẳn, không trăng của đêm bắt đầu hôm đó; ô càng sáng màu, đêm càng tối. Bấm một đêm để xem bầu trời.</p>
    <div class="calgrid" role="group" aria-label="Chọn một trong 30 đêm tới">${WDAY.map(x => `<span class="wd" aria-hidden="true">${x}</span>`).join('')}${cells.join('')}</div>
    <p class="skytxt">${lines.join(' ')}</p>`;
  $$('[data-cal]', box).forEach(btn => btn.addEventListener('click', () => pickNight(P, +btn.dataset.cal)));
}

/* ---------- mưa sao băng: các trận chính trong danh mục của IMO (International Meteor Organization) ----------
   ls: kinh độ Mặt Trời J2000 lúc cực đại, zhr: số sao băng mỗi giờ khi trời thật tối và radiant ở thiên đỉnh,
   ra/de: xích kinh, xích vĩ của radiant lúc cực đại (độ), v: vận tốc vào khí quyển (km/s). Ngày cực đại tính lại
   mỗi năm từ ls nên có thể lệch vài giờ so với lịch IMO từng năm; các đợt bùng phát bất thường không dự đoán ở đây. */
const SHOWERS = [
  { ten: 'Quadrantids', vn: 'Mục Phu', ls: 283.15, zhr: 80, ra: 230, de: 49, v: 41 },
  { ten: 'Lyrids', vn: 'Thiên Cầm', ls: 32.32, zhr: 18, ra: 271, de: 34, v: 49 },
  { ten: 'Eta Aquariids', vn: 'Eta Bảo Bình', ls: 45.5, zhr: 50, ra: 338, de: -1, v: 66 },
  { ten: 'Southern Delta Aquariids', vn: 'Delta Bảo Bình Nam', ls: 127, zhr: 25, ra: 340, de: -16, v: 41 },
  { ten: 'Perseids', vn: 'Anh Tiên', ls: 140.0, zhr: 100, ra: 48, de: 58, v: 59 },
  { ten: 'Orionids', vn: 'Lạp Hộ', ls: 208, zhr: 20, ra: 95, de: 16, v: 66 },
  { ten: 'Leonids', vn: 'Sư Tử', ls: 235.27, zhr: 15, ra: 152, de: 22, v: 71 },
  { ten: 'Geminids', vn: 'Song Tử', ls: 262.2, zhr: 150, ra: 112, de: 33, v: 35 },
  { ten: 'Ursids', vn: 'Tiểu Hùng', ls: 270.7, zhr: 10, ra: 217, de: 76, v: 33 },
];
const MET_ALT = 25; // radiant thấp hơn 25° thì số sao băng thấy được chưa tới một nửa ZHR
function solarLon(t) { // kinh độ hoàng đạo của Mặt Trời quy về J2000 (công thức rút gọn, sai số dưới 0,02°)
  const n = t / 864e5 + 2440587.5 - 2451545, g = (357.528 + 0.9856003 * n) * RAD;
  return ((280.460 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g) - 1.397 * n / 36525) % 360 + 360) % 360;
}
function peakTime(ls, near) { // lúc Mặt Trời tới kinh độ ls, gần thời điểm near nhất
  let t = +near;
  for (let k = 0; k < 4; k++) t += (((ls - solarLon(t)) % 360 + 540) % 360 - 180) / 0.98565 * 864e5;
  return t;
}
function raDecAlt(t, lat, lon, ra, de) {
  const d = t / 864e5 + 2440587.5 - 2451545, gmst = (280.46061837 + 360.98564736629 * d) % 360;
  const ha = (gmst + lon - ra) * RAD, f = lat * RAD, dc = de * RAD;
  return Math.asin(Math.sin(f) * Math.sin(dc) + Math.cos(f) * Math.cos(dc) * Math.cos(ha)) / RAD;
}
function upcomingShowers(P, n) {
  const now = Date.now(), cal = PT.cal || [];
  return SHOWERS.map(m => {
    let t = peakTime(m.ls, now); if (t < now - 1.5 * 864e5) t = peakTime(m.ls, t + 365.25 * 864e5);
    // đêm chứa cực đại: đêm có điểm giữa gần lúc cực đại nhất
    const ws = [nightWindow(P.lat, P.lon, new Date(t - 864e5)), nightWindow(P.lat, P.lon, new Date(t))];
    const w = ws.sort((x, y) => Math.abs((+x.a + +x.b) / 2 - t) - Math.abs((+y.a + +y.b) / 2 - t))[0];
    const k = cal.findIndex(c => Math.abs(c.a - w.a) < 3 * 36e5);
    const mi = SunCalc.getMoonIllumination(new Date((+w.a + +w.b) / 2));
    let top = null, good = 0, g0 = null, g1 = null;
    for (let x = +w.a; x <= +w.b; x += 10 * 6e4) {
      const h = raDecAlt(x, P.lat, P.lon, m.ra, m.de);
      if (!top || h > top.h) top = { h, t: x };
      if (h >= MET_ALT && (mi.fraction < 0.08 || SunCalc.getMoonPosition(new Date(x), P.lat, P.lon).altitude < 0)) { good += 10 * 6e4; g0 = g0 || x; g1 = x; }
    }
    return Object.assign({}, m, { t, w, k, illum: mi.fraction, phase: mi.phase, top, good, g0, g1 });
  }).sort((a, b) => a.t - b.t).slice(0, n);
}
function renderMet(P) {
  const box = $('#ptmet'); if (!box || !PT.met) return;
  const row = m => {
    const when = m.good ? `Tối, không trăng, radiant trên ${MET_ALT}°: ${hrs(m.good)} giờ, từ ${hhmm(new Date(m.g0))} đến ${hhmm(new Date(m.g1 + 10 * 6e4))}.`
      : m.top.h < MET_ALT ? `Radiant không lên quá ${MET_ALT}° trong giờ tối ở đây.` : 'Trăng ở trên trời suốt lúc radiant lên cao.';
    const inner = `${moonIcon(m.phase, 6)}<span class="nm"><b>${m.vn} <span class="en">(${m.ten})</span></b><span>Cực đại đêm ${WDAYL[vnDay(m.w.a)]} ${dmy(m.w.a)}; ZHR ${m.zhr}, ${m.v} km/giây; trăng sáng ${fmt(m.illum * 100, 0)} %.</span>
      <span>Radiant cao nhất ${fmt(Math.max(0, m.top.h), 0)}° lúc ${hhmm(new Date(m.top.t))}. ${when}</span></span>`;
    return m.k >= 0 ? `<li><button type="button" data-met="${m.k}" aria-pressed="${m.k === PT.night}">${inner}</button></li>` : `<li><div class="row">${inner}</div></li>`;
  };
  box.innerHTML = `<div class="hd"><h3>Mưa sao băng sắp tới</h3><span class="kind">Danh mục IMO</span></div>
    <ol class="nlist mlist">${PT.met.map(row).join('')}</ol>
    <p class="hint">ZHR là số sao băng mỗi giờ khi trời thật tối và radiant ở thiên đỉnh; thực tế thường thấy ít hơn nhiều. Trận rơi vào 30 đêm tới bấm được để xem bầu trời đêm đó.</p>`;
  $$('[data-met]', box).forEach(b => b.addEventListener('click', () => pickNight(P, +b.dataset.met)));
}

/* ---------- nơi tối và trong hơn gần đây: các ô SI cao nhất trong bán kính chọn ----------
   Quét lưới quanh điểm (cùng SI đang hiện, kể cả trọng số tự đặt), giữ các ô cao hơn điểm đang xem, rồi lấy tối đa
   5 nơi cách nhau ít nhất R/8 để không trả về 5 ô cạnh nhau của cùng một sườn núi. Khoảng cách là đường chim bay. */
const NEAR_R = [50, 100, 200];
const DIR8 = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'];
const RAD = Math.PI / 180;
function hav(la1, lo1, la2, lo2) {
  const a = Math.sin((la2 - la1) * RAD / 2) ** 2 + Math.cos(la1 * RAD) * Math.cos(la2 * RAD) * Math.sin((lo2 - lo1) * RAD / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
}
function bearing(a, b) {
  const p1 = a.lat * RAD, p2 = b.lat * RAD, dl = (b.lon - a.lon) * RAD;
  return (Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / RAD + 360) % 360;
}
function nearBest(P, Rkm, n = 5) {
  const g = S.grid, E = 6378137, x = P.lon * RAD * E, y = Math.log(Math.tan(Math.PI / 4 + P.lat * RAD / 2)) * E;
  const c0 = Math.floor((x - g.x0) / g.res), r0 = Math.floor((g.y1 - y) / g.res);
  const span = Math.ceil(Rkm * 1000 / Math.cos(P.lat * RAD) / g.res) + 1, floor = P.si + 0.005, found = [];
  for (let r = Math.max(0, r0 - span); r <= Math.min(g.h - 1, r0 + span); r++) {
    const lat = Math.atan(Math.sinh((g.y1 - (r + 0.5) * g.res) / E)) / RAD;
    for (let c = Math.max(0, c0 - span); c <= Math.min(g.w - 1, c0 + span); c++) {
      const si = siNow(r * g.w + c); if (!(si > floor)) continue;
      const lon = (g.x0 + (c + 0.5) * g.res) / E / RAD, d = hav(P.lat, P.lon, lat, lon);
      if (d <= Rkm) found.push([si, lat, lon, d]);
    }
  }
  found.sort((p, q) => q[0] - p[0]);
  const sep = Math.max(5, Rkm / 8), out = [];
  for (const f of found) {
    if (out.length >= n) break;
    if (!out.some(o => hav(o[1], o[2], f[1], f[2]) < sep)) out.push(f);
  }
  return out;
}
function clearNear() {
  PT.near.forEach(s => s.mk && s.mk.remove()); PT.near = [];
  const src = S.map && S.map.getSource('near-r'); if (src) src.setData({ type: 'FeatureCollection', features: [] });
}
function nearCircle(P, Rkm) { // đường tròn bán kính R km quanh điểm, 96 đỉnh
  const d = Rkm / 6371, p1 = P.lat * RAD, l1 = P.lon * RAD, ring = [];
  for (let k = 0; k <= 96; k++) {
    const t = k / 96 * 2 * Math.PI, p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t));
    const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    ring.push([l2 / RAD, p2 / RAD]);
  }
  return { type: 'Feature', geometry: { type: 'LineString', coordinates: ring }, properties: {} };
}
function renderNear(P, fromSeg) {
  const box = $('#ptnear'); if (!box) return;
  clearNear();
  const R = PT.R, tok = ++PT.nearSeq;
  const sites = nearBest(P, R).map(([si, lat, lon, d]) => {
    const q = pointInfo(lat, lon); if (!q) return null;
    return Object.assign(q, { si, d, dir: DIR8[Math.round(bearing(P, q) / 45) % 8] });
  }).filter(Boolean);
  PT.near = sites;
  const seg = `<div class="seg" role="group" aria-label="Bán kính tìm">${NEAR_R.map(r => `<button type="button" data-r="${r}" aria-pressed="${r === R}">${r} km</button>`).join('')}</div>`;
  const w = S.customOn ? ' theo trọng số của bạn' : '';
  const body = sites.length
    ? `<ol class="nlist">${sites.map((q, k) => `<li><button type="button" data-near="${k}"><span class="rk num">${k + 1}</span>
        <span class="nm"><b>${q.ten.startsWith('Điểm') ? q.tinh || 'Ngoài ranh giới tỉnh' : `${q.ten}, ${q.tinh}`}</b><span>${fmt(q.d, 0)} km về phía ${q.dir}, cao ${fmt(Math.round(q.raw.DoCao / 10) * 10, 0)} m, mây ${fmt(q.raw.May * 100, 0)} %</span></span>
        <span class="si"><b class="num">${fmt(q.si, 2)}</b><small>${S.cfg.classes[siClass(q.si)]}</small></span>
        <span class="fv" data-fv="${k}"><span class="v na">đang tải</span></span></button></li>`).join('')}</ol>
      <p class="hint">SI khí hậu mùa khô${w} trên lưới 1 km; khoảng cách đường chim bay, chưa tính đường đi. Nhãn bên phải là dự báo đêm nay tại đó.</p>`
    : `<p class="skytxt">Trong ${R} km quanh đây không ô nào có SI cao hơn ${fmt(P.si, 2)}${w}: theo khí hậu mùa khô, đây đã là nơi tốt nhất vùng này.${R < 200 ? ' Thử bán kính lớn hơn.' : ''}</p>`;
  box.innerHTML = `<div class="hd"><h3>Nơi tối và trong hơn gần đây</h3>${seg}</div>${body}`;
  $$('[data-r]', box).forEach(b => b.addEventListener('click', () => { PT.R = +b.dataset.r; renderNear(P, true); }));
  if (fromSeg) { const b = $(`[data-r="${R}"]`, box); if (b) b.focus(); } // nút cũ bị thay, giữ tiêu điểm bàn phím
  $$('[data-near]', box).forEach(b => b.addEventListener('click', () => { const q = sites[+b.dataset.near]; goPoint(q.lat, q.lon, true); }));
  // trên bản đồ: vòng bán kính và số thứ tự từng nơi
  if (S.map) {
    if (!S.map.getSource('near-r')) {
      S.map.addSource('near-r', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      S.map.addLayer({ id: 'near-r', type: 'line', source: 'near-r', paint: { 'line-color': TK('--map-sel'), 'line-width': 1.2, 'line-dasharray': [2, 2], 'line-opacity': 0.75 } });
    }
    const circ = nearCircle(P, R); S.map.getSource('near-r').setData(circ);
    if (fromSeg) { // đổi bán kính: thu phóng cho vừa vòng tìm
      const xs = circ.geometry.coordinates.map(c => c[0]), ys = circ.geometry.coordinates.map(c => c[1]);
      S.map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 30, duration: REDUCED ? 0 : 800 });
    }
    S.map.setLayoutProperty('near-r', 'visibility', currentTab() === 'pt' ? 'visible' : 'none');
    sites.forEach((q, k) => {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'near-mk'; el.textContent = k + 1;
      el.setAttribute('aria-label', `Nơi tốt hơn số ${k + 1}: ${q.tinh || ''}, ${fmt(q.d, 0)} km về phía ${q.dir}`);
      el.addEventListener('click', e => { e.stopPropagation(); goPoint(q.lat, q.lon, true); });
      q.mk = new maplibregl.Marker({ element: el }).setLngLat([q.lon, q.lat]).addTo(S.map);
    });
  }
  // dự báo đêm nay ở từng nơi (Open-Meteo, cùng bộ nhớ đệm 30 phút với các điểm khác)
  sites.forEach((q, k) => {
    fetchFC(q).then(d => {
      if (tok !== PT.nearSeq) return;
      const E = evaluate(d.fc, d.aq, q, nightWindow(q.lat, q.lon)), el = $(`[data-fv="${k}"]`, box); if (!el) return;
      el.innerHTML = E.verdict == null ? '<span class="v mid">thiếu số liệu</span>' : `<span class="v ${VC3[E.verdict]}">${VT3[E.verdict]}</span>`;
      if (E.sum.cc != null) el.title = `Đêm nay mây ${fmt(E.sum.cc, 0)} %`;
    }).catch(() => { const el = tok === PT.nearSeq && $(`[data-fv="${k}"]`, box); if (el) { el.innerHTML = '<span class="v na">không tải được</span>'; } });
  });
}

/* ---------- ghim và so sánh ---------- */
function addPinMarker(p) {
  if (!S.map || !p) return;
  const el = document.createElement('button'); el.type = 'button'; el.className = 'pin';
  p.marker = new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(S.map);
  el.addEventListener('click', e => { e.stopPropagation(); goPoint(p.lat, p.lon); });
  numberPins();
}
function numberPins() { PT.pins.forEach((p, k) => { const el = p.marker && p.marker.getElement(); if (el) { el.textContent = k + 1; el.setAttribute('aria-label', `Điểm ghim ${k + 1}: ${p.ten}`); } }); }
function togglePin(P) {
  if (!P) return;
  const j = PT.pins.findIndex(p => p.id === P.id);
  if (j >= 0) { const [p] = PT.pins.splice(j, 1); if (p.marker) p.marker.remove(); }
  else {
    if (PT.pins.length >= MAXPIN) { const [old] = PT.pins.splice(0, 1); if (old.marker) old.marker.remove(); }
    const p = { ...P }; PT.pins.push(p); addPinMarker(p);
  }
  numberPins(); updatePinButtons(); renderCompare(); writeURL();
}
function updatePinButtons() {
  const b = $('[data-pin-cur]'); if (!b || !PT.cur) return;
  const on = PT.pins.some(p => p.id === PT.cur.id); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? 'Bỏ ghim' : 'Ghim để so sánh';
}
async function pinForecast(p) {
  if (p.E !== undefined) return p.E;
  p.E = null;
  try { const d = await fetchFC(p); p.E = evaluate(d.fc, d.aq, p, nightWindow(p.lat, p.lon)); } catch (e) { p.E = false; }
  return p.E;
}
function renderCompare() {
  const box = $('#cmp'); if (!box) return;
  const P = PT.pins; box.hidden = !P.length; if (!P.length) return;
  const best = (vals, hiGood = true) => { const v = vals.filter(x => x != null && isFinite(x)); if (v.length < 2) return -1; const m = hiGood ? Math.max(...v) : Math.min(...v); return vals.indexOf(m); };
  const sky = P.map(p => skyModel(p, nightWindow(p.lat, p.lon)));
  const row = (label, cells, bi = -1) => `<tr><th scope="row">${label}</th>${cells.map((c, k) => `<td${k === bi ? ' class="best"' : ''}>${c}</td>`).join('')}</tr>`;
  const si = P.map(p => p.si);
  let rows = row('SI', P.map((p, k) => `<b class="num">${fmt(p.si, 2)}</b><small>${S.cfg.classes[siClass(p.si)]}</small>`), best(si));
  rows += KEYS.map(k => row(KNAME[k], P.map(p => `<span class="num">${fmt(p.sc[k], 2)}</span><small>${fmtVal(k, p.raw[k])}</small>`), best(P.map(p => p.sc[k])))).join('');
  const dk = sky.map(m => m.spans.reduce((a, s) => a + (s.b - s.a + 6e5), 0));
  rows += row('Tối không trăng đêm nay', dk.map(v => `<span class="num">${v ? hm(v) : 'không có'}</span>`), best(dk));
  rows += row('Dự báo đêm nay', P.map(p => p.E === undefined || p.E === null ? '<span class="v na">đang tải</span>' : p.E === false ? '<small>không tải được</small>' : `<span class="v ${p.E.verdict == null ? 'mid' : VC3[p.E.verdict]}">${p.E.verdict == null ? 'thiếu số liệu' : VT3[p.E.verdict]}</span><small>mây ${fmt(p.E.sum.cc, 0)} %</small>`),
    best(P.map(p => (p.E ? (p.E.verdict == null ? null : p.E.verdict * 1000 - (p.E.sum.cc || 0)) : null))));
  const head = `<tr><td></td>${P.map((p, k) => `<th scope="col"><button type="button" class="pinhead" data-go="${p.id}"><span class="pinno">${k + 1}</span>${p.ten}</button><button type="button" class="xbtn" data-unpin="${p.id}" aria-label="Bỏ ghim ${p.ten}">Bỏ ghim</button></th>`).join('')}</tr>`;
  $('#cmptab').innerHTML = `<thead>${head}</thead><tbody>${rows}</tbody>`;
  $$('[data-go]', box).forEach(b => b.addEventListener('click', () => { const [a, c] = parseLL(b.dataset.go); goPoint(a, c, true); }));
  $$('[data-unpin]', box).forEach(b => b.addEventListener('click', () => togglePin(PT.pins.find(p => p.id === b.dataset.unpin))));
  P.forEach(p => { if (p.E === undefined) pinForecast(p).then(() => { if (PT.pins.includes(p)) renderCompare(); }); });
}

/* ---------- chia sẻ, vị trí của tôi ---------- */
async function copyShare(btn) {
  const url = shareURL(), out = btn.parentElement.querySelector('.shared');
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: 'Atlas tiềm năng thiên văn Việt Nam', url }); return; }
    await navigator.clipboard.writeText(url); if (out) out.textContent = 'Đã chép liên kết.';
  } catch (e) { if (out) out.textContent = url; }
}
function locateMe(btn) {
  const msg = $('#ptmsg');
  if (!navigator.geolocation) { msg.textContent = 'Trình duyệt này không cho lấy vị trí.'; return; }
  btn.disabled = true; msg.textContent = 'Đang lấy vị trí…';
  navigator.geolocation.getCurrentPosition(pos => { btn.disabled = false; goPoint(pos.coords.latitude, pos.coords.longitude, true); },
    () => { btn.disabled = false; msg.textContent = 'Không lấy được vị trí (chưa cho phép, hoặc trang đang mở trong khung nhúng). Hãy bấm vào bản đồ.'; }, { timeout: 10000, maximumAge: 6e5 });
}

/* ---------- mây vệ tinh Himawari-9, kênh hồng ngoại 13 (10,4 µm), NASA GIBS ---------- */
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Himawari_AHI_Band13_Clean_Infrared/default/';
const SAT = { frames: [], k: 0, on: false, playing: false, timer: 0, ready: null };
const mkCanvas = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));
const toPNG = cv => (cv.convertToBlob ? cv.convertToBlob({ type: 'image/png' }) : new Promise(r => cv.toBlob(r, 'image/png'))).then(b => b.arrayBuffer());
let emptyPNG = null;
const emptyTile = () => emptyPNG || (emptyPNG = toPNG(mkCanvas(256, 256)));
function satProtocol() {
  if (SAT.proto) return; SAT.proto = true;
  const rgb = hex2rgb(TK('--map-cloud') || '#e6ebf2');
  maplibregl.addProtocol('hima', async (params, ac) => {
    const m = params.url.match(/^hima:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)/);
    let r; try { r = await fetch(`${GIBS}${m[1]}/GoogleMapsCompatible_Level6/${m[2]}/${m[3]}/${m[4]}.png`, { signal: ac.signal }); } catch (e) { if (ac.signal.aborted) throw e; return { data: await emptyTile() }; }
    if (!r.ok) return { data: await emptyTile() };
    const bmp = await createImageBitmap(await r.blob());
    const cv = mkCanvas(bmp.width, bmp.height), cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(bmp, 0, 0);
    const im = cx.getImageData(0, 0, cv.width, cv.height), d = im.data;
    // thang màu GIBS: xám cho mặt đất ấm, xám sáng cho mây, màu cho đỉnh mây rất lạnh; đổi thành mây trắng trên nền trong suốt
    for (let o = 0; o < d.length; o += 4) {
      const R = d[o], G = d[o + 1], B = d[o + 2], grey = Math.abs(R - G) < 12 && Math.abs(G - B) < 12;
      const a = grey ? Math.min(1, Math.max(0, ((R + G + B) / 3 - 132) / 95)) : 0.97;
      d[o] = rgb[0]; d[o + 1] = rgb[1]; d[o + 2] = rgb[2]; d[o + 3] = Math.round(Math.pow(a, 0.8) * 0.9 * d[o + 3]);
    }
    cx.putImageData(im, 0, 0);
    return { data: await toPNG(cv) };
  });
}
const isoZ = t => new Date(t).toISOString().slice(0, 19) + 'Z';
const gap = t => { const d = new Date(t); return (d.getUTCHours() === 2 || d.getUTCHours() === 14) && d.getUTCMinutes() === 40; }; // giờ bảo trì của vệ tinh
const probe = t => fetch(`${GIBS}${isoZ(t)}/GoogleMapsCompatible_Level6/2/1/3.png`).then(r => r.ok).catch(() => false);
function satFrames() {
  if (SAT.ready) return SAT.ready;
  SAT.ready = (async () => {
    let t = Math.floor((Date.now() - 25 * 6e4) / 6e5) * 6e5, latest = 0;
    for (let k = 0; k < 9 && !latest; k++, t -= 6e5) if (!gap(t) && await probe(t)) latest = t;
    if (!latest) throw new Error('GIBS');
    const want = []; for (let k = 9; k >= 0; k--) { let f = latest - k * 20 * 6e4; if (gap(f)) f -= 6e5; want.push(f); }
    const ok = await Promise.all(want.map((f, k) => (k === want.length - 1 ? true : probe(f))));
    return want.filter((_, k) => ok[k]);
  })();
  SAT.ready.catch(() => (SAT.ready = null));
  return SAT.ready;
}
async function satOn(on) {
  SAT.on = on; const note = $('#satv');
  if (!on) { SAT.resume = false; satVisible(false); $('#satctl').hidden = true; note.textContent = ''; showCloud(onTonight()); return; }
  note.textContent = 'Đang lấy ảnh vệ tinh…';
  let F; try { F = await satFrames(); } catch (e) { note.innerHTML = 'Chưa lấy được ảnh từ dịch vụ GIBS của NASA. Thử lại sau ít phút.' + liveHint(); $('#satshow').checked = false; SAT.on = false; return; }
  if (!SAT.on) return;
  satProtocol();
  const map = S.map;
  if (!SAT.frames.length) {
    SAT.frames = F;
    F.forEach((t, k) => {
      map.addSource('sat' + k, { type: 'raster', tiles: [`hima://${isoZ(t)}/{z}/{y}/{x}`], tileSize: 256, minzoom: 2, maxzoom: 6, bounds: [95, 3, 123, 28] });
      map.addLayer({ id: 'sat' + k, type: 'raster', source: 'sat' + k, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0 }, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, 'tinh-l');
    });
    const r = $('#sattime'); r.min = 0; r.max = F.length - 1; r.value = F.length - 1;
  }
  SAT.frames.forEach((_, k) => map.setLayoutProperty('sat' + k, 'visibility', 'visible'));
  $('#satctl').hidden = false;
  satShow(SAT.frames.length - 1);
  // dự báo mây cùng lúc dễ rối: tắt lớp dự báo khi xem ảnh thật
  if (CL.on && $('#cshow')) { $('#cshow').checked = false; CL.on = false; }
  SAT.resume = false; showCloud(onTonight());
  if (!REDUCED && onTonight()) satPlay();
}
// ẩn ảnh vệ tinh khi rời thẻ Đêm nay (và dừng vòng chạy), hiện lại đúng như cũ khi quay về
function satVisible(v) {
  if (!S.map || !SAT.frames.length) return;
  SAT.frames.forEach((_, k) => S.map.getLayer('sat' + k) && S.map.setLayoutProperty('sat' + k, 'visibility', v ? 'visible' : 'none'));
  if (!v) { if (SAT.playing) SAT.resume = true; satStop(); }
  else if (SAT.resume && !SAT.playing && !REDUCED) { SAT.resume = false; satPlay(); }
}
function satShow(k) {
  SAT.k = k; const map = S.map;
  SAT.frames.forEach((_, j) => map.getLayer('sat' + j) && map.setPaintProperty('sat' + j, 'raster-opacity', j === k ? 1 : 0));
  $('#sattime').value = k;
  const t = SAT.frames[k], ago0 = Math.round((Date.now() - t) / 6e4);
  $('#satv').textContent = `${hhmm(new Date(t))} ${dmy(new Date(t))}, ${ago0 < 90 ? ago0 + ' phút' : fmt(ago0 / 60, 1) + ' giờ'} trước`;
}
function satPlay() {
  SAT.playing = true; const b = $('#satplay'); b.classList.add('is-playing'); b.setAttribute('aria-label', 'Dừng ảnh vệ tinh');
  clearInterval(SAT.timer);
  SAT.timer = setInterval(() => { if (!SAT.on) return satStop(); if (document.hidden) return; satShow((SAT.k + 1) % SAT.frames.length); }, 650);
}
function satStop() {
  SAT.playing = false; clearInterval(SAT.timer); const b = $('#satplay');
  if (b) { b.classList.remove('is-playing'); b.setAttribute('aria-label', 'Chạy ảnh vệ tinh 3 giờ qua'); }
}

/* ---------- đêm nay trên trang chủ: một dòng từ bản chụp dự báo ---------- */
async function liveChip() {
  const el = $('#livechip'); if (!el) return;
  try {
    const d = await getJSON1('data/live/dem_nay.json'); const t = Date.parse(d.cap_nhat); if (!t || Date.now() - t > 30 * 36e5) return;
    const st = await getJSON1('data/stats.json');
    const rows = st.candidates.map(c => { const x = d.diem[SLUG[c.ten]]; return x ? { c, E: evaluate(x.fc, x.aq, c, nightWindow(c.lat, c.lon)) } : null; }).filter(r => r && r.E.verdict != null);
    if (!rows.length) return;
    rows.sort((a, b) => (b.E.verdict * 1000 - (b.E.sum.cc || 0)) - (a.E.verdict * 1000 - (a.E.sum.cc || 0)));
    const { c, E } = rows[0], good = rows.filter(r => r.E.verdict === 2);
    const txt = good.length
      ? `<span class="v good">${good.length} trên 6</span><span>điểm ứng viên hợp quan sát đêm nay; tốt nhất ${c.ten}, mây ${fmt(E.sum.cc, 0)} %. Dự báo lúc ${hhmm(new Date(t))}.</span>`
      : `<span class="v ${VC3[E.verdict]}">${E.verdict === 1 ? 'Tạm được' : 'Nhiều mây'}</span><span>Đêm nay ${E.verdict === 1 ? 'khá nhất là' : 'chưa điểm ứng viên nào hợp quan sát; ít mây nhất là'} ${c.ten}, mây ${fmt(E.sum.cc, 0)} %. Dự báo lúc ${hhmm(new Date(t))}.</span>`;
    el.innerHTML = `<a href="#dem-nay">${txt}</a>`;
    el.hidden = false;
  } catch (e) { /* không có bản chụp: giữ trang như cũ */ }
}

/* ---------- gắn sự kiện ---------- */
function initPoint() {
  document.addEventListener('click', e => {
    const o = e.target.closest('[data-open-pt]'), p = e.target.closest('[data-pin-pt]'), pc = e.target.closest('[data-pin-cur]'), sh = e.target.closest('[data-share]');
    if (o) { const [a, b] = parseLL(o.dataset.openPt); if (popup) popup.remove(); goPoint(a, b); }
    if (p) {
      const [a, b] = parseLL(p.dataset.pinPt); if (popup) popup.remove();
      loadPoint().then(() => { const P = pointInfo(Math.round(a * 1e4) / 1e4, Math.round(b * 1e4) / 1e4); if (P && !PT.pins.some(x => x.id === P.id)) togglePin(P); goPoint(a, b); });
    }
    if (pc && PT.cur) togglePin(PT.cur);
    if (sh) copyShare(sh);
  });
  $('#ptlocate').addEventListener('click', e => locateMe(e.currentTarget));
  $('#satshow').addEventListener('change', e => { if (S.map) satOn(e.target.checked); });
  $('#satplay').addEventListener('click', () => (SAT.playing ? satStop() : satPlay()));
  $('#sattime').addEventListener('input', e => { satStop(); satShow(+e.target.value); });
}
