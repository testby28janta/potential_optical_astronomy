"""Phân tích độ nhạy trọng số (OAT ±20 % và Monte Carlo Dirichlet) trên lưới VN-2000 1 km."""
import argparse, json, numpy as np
from osgeo import gdal
gdal.UseExceptions()
_ap = argparse.ArgumentParser(description='python3 tools/sens.py --proj <bộ mẫu QGIS> --stats <thư mục thống kê>')
_ap.add_argument('--proj', required=True); _ap.add_argument('--stats', required=True)
_a = _ap.parse_args()
P, STATS = _a.proj, _a.stats; OUT = f'{P}/du_lieu/do_nhay'
K = ['May', 'DoCao', 'Seeing', 'PWV', 'AnhSang', 'AOD']
W0 = np.array([0.33, 0.22, 0.18, 0.13, 0.08, 0.06])
BR = np.array([0.2, 0.4, 0.6, 0.8])  # năm mức đều trên thang 0–1 (FAHP)
TOP = 2  # mức cao nhất có ô đạt được: Trung bình (SI ≥ 0,4); hai mức Cao, Rất cao không có ô nào
ref = gdal.Open(f'{P}/du_lieu/FAHP_MuaKho.tif')
SI0 = ref.ReadAsArray().astype('float64')
D = np.stack([gdal.Open(f'{P}/du_lieu/diem_phu_hop/Diem_{k}.tif').ReadAsArray().astype('float64') for k in K])
m = np.isfinite(SI0) & np.all(np.isfinite(D), 0)
A = D[:, m].T  # n×6
base = A @ W0
print('max |base - SI0|', np.abs(base - SI0[m]).max(), 'cells', m.sum())
c0 = np.digitize(base, BR)
n = len(base)
cands = json.load(open(f'{STATS}/candidates.json'))
gt = ref.GetGeoTransform()
def cell(x, y): return int((gt[3] - y) // 1000), int((x - gt[0]) // 1000)
idx = np.full(SI0.shape, -1); idx[m] = np.arange(n)
def snap(c):
    # ô trong lân cận 3×3 có SI khớp giá trị công bố (như khi làm bản đồ in)
    r0, k0 = cell(c['x'], c['y'])
    best = min(((abs(SI0[r0 + dr, k0 + dk] - c['SI']), r0 + dr, k0 + dk) for dr in (-1, 0, 1) for dk in (-1, 0, 1) if np.isfinite(SI0[r0 + dr, k0 + dk])))
    return idx[best[1], best[2]]
ci = [snap(c) for c in cands]
names = [c['ten'] for c in cands]
assert min(ci) >= 0
def order(si): return [names[i] for i in np.argsort(-si[ci])]
oat = []
for j, k in enumerate(K):
    for f in (0.8, 1.2):
        w = W0.copy(); w[j] *= f; w /= w.sum()
        s = A @ w; c = np.digitize(s, BR)
        oat.append(dict(k=k, f=f, changed=round(float((c != c0).mean() * 100), 1),
                        up=round(float((c > c0).mean() * 100), 1), down=round(float((c < c0).mean() * 100), 1),
                        top_km2=int((c >= TOP).sum()), top=order(s)[:2], order=order(s)))
rng = np.random.default_rng(2026)
N, CONC = 1000, 50
Ws = rng.dirichlet(W0 * CONC, N)
same = np.zeros(n); prc = np.zeros(n); rank_counts = {nm: np.zeros(6, int) for nm in names}
rc_area = []
for b in range(0, N, 100):
    S = A @ Ws[b:b + 100].T  # n×100
    C = np.digitize(S, BR)
    same += (C == c0[:, None]).sum(1); prc += (C >= TOP).sum(1)
    rc_area += list((C >= TOP).sum(0))
    for r in range(S.shape[1]):
        for pos, nm in enumerate(order(S[:, r])):
            rank_counts[nm][pos] += 1
same /= N; prc /= N
def save(arr, name):
    out = np.full(SI0.shape, np.nan, dtype='float32'); out[m] = arr
    ds = gdal.GetDriverByName('GTiff').Create(f'{OUT}/{name}.tif', SI0.shape[1], SI0.shape[0], 1, gdal.GDT_Float32, ['COMPRESS=DEFLATE', 'PREDICTOR=3'])
    ds.SetGeoTransform(gt); ds.SetProjection(ref.GetProjection()); b = ds.GetRasterBand(1); b.SetNoDataValue(float('nan')); b.WriteArray(out); ds = None
save(prc, 'XacSuat_TuTrungBinh'); save(same, 'OnDinh_Muc')
base_rc = c0 >= TOP
res = dict(
    n_runs=N, conc=CONC, w_sd={k: round(float(Ws[:, j].std()), 3) for j, k in enumerate(K)},
    w_p5_p95={k: [round(float(np.percentile(Ws[:, j], 5)), 3), round(float(np.percentile(Ws[:, j], 95)), 3)] for j, k in enumerate(K)},
    stable_ge95=round(float((same >= 0.95).mean() * 100), 1), stable_ge80=round(float((same >= 0.8).mean() * 100), 1),
    stable_lt50=round(float((same < 0.5).mean() * 100), 1),
    top_base_km2=int(base_rc.sum()), top_robust90_km2=int((prc >= 0.9).sum()), top_base_robust90=round(float((prc[base_rc] >= 0.9).mean() * 100), 1),
    top_any_km2=int((prc > 0).sum()), top_robust50_km2=int((prc >= 0.5).sum()), top_area_p5_p95=[int(np.percentile(rc_area, 5)), int(np.percentile(rc_area, 95))],
    rank_freq={nm: [round(float(v / N * 100), 1) for v in rank_counts[nm]] for nm in names}, oat=oat)
# độ ổn định theo miền và theo mức gốc
reg = json.load(open(f'{STATS}/regions.json'))
res['stable_by_class'] = [round(float((same[c0 == k] >= 0.95).mean() * 100), 1) if (c0 == k).any() else None for k in range(5)]
# P(SI ≥ 0,4) >= 0.9 theo tỉnh (gán ô theo tâm ô)
from osgeo import ogr
mr = gdal.GetDriverByName('MEM').Create('', SI0.shape[1], SI0.shape[0], 1, gdal.GDT_Int16)
mr.SetGeoTransform(gt); mr.SetProjection(ref.GetProjection())
vds = ogr.Open(f'{P}/du_lieu_nen/nen_ban_do.gpkg'); vl = vds.GetLayerByName('ranh_gioi_tinh')
tl = [f.GetField('ten_tinh') for f in vl]
for i, nm in enumerate(tl):
    vl.SetAttributeFilter(f"ten_tinh = '{nm}'"); gdal.RasterizeLayer(mr, [1], vl, burn_values=[i + 1])
pv = mr.ReadAsArray()[m]
rob = prc >= 0.9
res['robust50_by_prov'] = sorted([(nm, int(((prc >= 0.5) & (pv == i + 1)).sum())) for i, nm in enumerate(tl) if ((prc >= 0.5) & (pv == i + 1)).any()], key=lambda x: -x[1])
res['robust_by_prov'] = sorted([(nm, int((rob & (pv == i + 1)).sum())) for i, nm in enumerate(tl) if (rob & (pv == i + 1)).any()], key=lambda x: -x[1])
json.dump(res, open(f'{STATS}/sensitivity.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in res.items() if k != 'oat'}, ensure_ascii=False, indent=1))
for o in oat: print(o['k'], o['f'], o['changed'], o['up'], o['down'], o['top_km2'], o['order'])
