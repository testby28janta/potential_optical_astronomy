"""Chuyển dữ liệu bộ mẫu QGIS (VN-2000 Lambert, lưới 1 km) sang dạng dùng cho website.

    python3 tools/prep_web.py --proj /đường/dẫn/bộ/mẫu/QGIS --stats /đường/dẫn/stats

Đầu ra (data/):
  grid.json        khung lưới EPSG:3857 và góc ảnh theo kinh vĩ độ WGS 84
  <id>.png         lưới uint16 gói vào PNG RGB, R = byte cao, G = byte thấp (0 = không có dữ liệu)
  layers.json      tên lớp, đơn vị, mã hóa, thang màu lấy từ tệp .qml
  base/*.geojson   bản đồ nền WGS 84 đã rút gọn đỉnh
  stats.json       thống kê theo tỉnh, điểm ứng viên, diện tích theo mức (lưới VN-2000)
"""
import argparse, json, gzip, os, re, subprocess, tempfile, xml.etree.ElementTree as ET
from pathlib import Path
import numpy as np
from osgeo import gdal, ogr, osr

gdal.UseExceptions()
_ap = argparse.ArgumentParser()
_ap.add_argument('--proj', required=True, help='thư mục bộ mẫu QGIS (có du_lieu/, du_lieu_nen/, kieu/)')
_ap.add_argument('--stats', required=True, help='thư mục thống kê (candidates.json, regions.json)')
_a = _ap.parse_args()
P = _a.proj
STATS = _a.stats
OUT = str(Path(__file__).resolve().parents[1] / 'data')
BREAKS = [0.2, 0.4, 0.6, 0.8]  # năm mức đều trên thang 0–1 của SI (mốc Fuzzy AHP, không tính từ dữ liệu)
os.makedirs(f'{OUT}/base', exist_ok=True)
# VN-2000 Lambert theo QCVN 80:2024, kèm 7 tham số chuyển sang WGS 84 (QĐ 05/2007/QĐ-BTNMT)
# EPSG:6960 (QĐ 05/2007/QĐ-BTNMT) cho góc xoay theo quy ước Coordinate Frame; +towgs84 của PROJ dùng Position Vector nên đổi dấu ba góc xoay
TOWGS = '-191.90441429,-39.30318279,-111.45032835,0.00928836,-0.01975479,0.00427372,0.252906278'
VN2000 = f'+proj=lcc +lat_0=4 +lon_0=108 +lat_1=11 +lat_2=21 +x_0=0 +y_0=0 +ellps=WGS84 +towgs84={TOWGS} +units=m +no_defs'

RAW = [  # id, tệp, tên, đơn vị, offset, scale, qml
    ('May', 'May_MuaKho.tif', 'Tỉ lệ che phủ mây ban đêm', '%', 0, 0.001, '01_May.qml'),
    ('DoCao', 'DoCao.tif', 'Độ cao địa hình', 'm', -20, 1, '02_DoCao.qml'),
    ('Seeing', 'Seeing_MuaKho.tif', 'Seeing thiên văn (mô hình)', '″', 2, 0.0001, '03_Seeing.qml'),
    ('PWV', 'PWV_MuaKho.tif', 'Lượng hơi nước khả giáng (PWV)', 'mm', 0, 0.01, '04_PWV.qml'),
    ('AnhSang', 'AnhSang_MuaKho.tif', 'Ánh sáng nhân tạo ban đêm', 'nW·cm⁻²·sr⁻¹', 0, 0.01, '05_AnhSang.qml'),
    ('AOD', 'AOD_MuaKho.tif', 'Độ sâu quang học sol khí (AOD)', 'không thứ nguyên', 0, 0.0001, '06_AOD.qml'),
]
KEYS = [r[0] for r in RAW]
NG = json.load(open(f'{P}/nguong.json'))
NGK = {'May': '01_May', 'DoCao': '02_DoCao', 'Seeing': '03_Seeing', 'PWV': '04_PWV', 'AnhSang': '05_AnhSang', 'AOD': '06_AOD'}


def qml(path):
    r = ET.parse(path).getroot()
    sh = r.find('.//colorrampshader')
    items = [dict(v=float(i.get('value')), c=i.get('color'), l=i.get('label')) for i in sh.findall('item')]
    return dict(type=sh.get('colorRampType'), items=items)


def warp(src, dst, te=None):
    kw = dict(srcSRS=VN2000, dstSRS='EPSG:3857', xRes=1000, yRes=1000, resampleAlg='near',
              dstNodata=np.nan, format='GTiff', targetAlignedPixels=True)
    if te:
        kw['outputBounds'] = te
    gdal.Warp(dst, src, **kw)
    ds = gdal.Open(dst)
    return ds.ReadAsArray().astype('float64'), ds.GetGeoTransform()


tmp = tempfile.mkdtemp(prefix='prep_web_')
os.makedirs(tmp, exist_ok=True)
si, gt = warp(f'{P}/du_lieu/FAHP_MuaKho.tif', f'{tmp}/si.tif')
ok = np.isfinite(si)
rows, cols = np.where(ok)
x0 = gt[0] + cols.min() * 1000; x1 = gt[0] + (cols.max() + 1) * 1000
y1 = gt[3] - rows.min() * 1000; y0 = gt[3] - (rows.max() + 1) * 1000
TE = (x0 - 2000, y0 - 2000, x1 + 2000, y1 + 2000)


def pack(arr, off, scale, name):
    q = np.zeros(arr.shape, dtype='<u2')
    m = np.isfinite(arr)
    v = np.round((arr[m] - off) / scale) + 1
    assert v.min() >= 1 and v.max() < 65535, (name, v.min(), v.max())
    q[m] = v.astype('<u2')
    # PNG RGB: R = byte cao, G = byte thấp (trang tĩnh nào cũng phục vụ được PNG)
    from PIL import Image
    rgb = np.zeros(q.shape + (3,), dtype=np.uint8); rgb[..., 0] = q >> 8; rgb[..., 1] = q & 255
    Image.fromarray(rgb, 'RGB').save(f'{OUT}/{name}.png', optimize=True)
    shrink_png(f'{OUT}/{name}.png')
    return int(m.sum())


def shrink_png(path):
    """Nén lại PNG không mất dữ liệu bằng oxipng nếu có (pip install pyoxipng): nhẹ hơn chừng 8 %,
    điểm ảnh giải mã ra giống hệt. Không có oxipng thì giữ tệp của Pillow."""
    try:
        import oxipng
    except ImportError:
        return
    oxipng.optimize(path, level=6, strip=oxipng.StripChunks.all(), optimize_alpha=False)


layers = []
grid = None
for k, f, ten, dv, off, sc, qf in RAW:
    a, g = warp(f'{P}/du_lieu/{f}', f'{tmp}/{k}.tif', TE)
    if grid is None:
        grid = dict(w=a.shape[1], h=a.shape[0], x0=g[0], y1=g[3], res=1000)
    n = pack(a, off, sc, k)
    layers.append(dict(id=k, group='raw', name=ten, unit=dv, off=off, scale=sc, ramp=qml(f'{P}/kieu_hien_thi/{qf}'), cells=n))
    print(k, a.shape, n)
dq = qml(f'{P}/kieu_hien_thi/diem_phu_hop_0_1.qml')
for k, f, ten, dv, off, sc, qf in RAW:
    a, _ = warp(f'{P}/du_lieu/diem_phu_hop/Diem_{k}.tif', f'{tmp}/D{k}.tif', TE)
    pack(a, 0, 0.0001, 'D' + k)
    ng = NG[NGK[k]]
    layers.append(dict(id='D' + k, group='score', name=NG[NGK[k]]['ten_diem'], unit='0–1', off=0, scale=0.0001, ramp=dq,
                       t1=ng['nguong_1'], t0=ng['nguong_0'], of=k))
a, _ = warp(f'{P}/du_lieu/FAHP_MuaKho.tif', f'{tmp}/SI.tif', TE)
pack(a, 0, 0.0001, 'SI')
layers.append(dict(id='SI', group='si', name='Chỉ số phù hợp SI (Fuzzy AHP)', unit='0–1', off=0, scale=0.0001,
                   ramp=qml(f'{P}/kieu_hien_thi/07_FAHP.qml')))

# độ ổn định (Monte Carlo trọng số, tools/sens.py)
SENS = [('OnDinh', 'OnDinh_Muc.tif', 'Tỷ lệ giá trị tiềm năng giữ nguyên', [(0.5, '#f3e7d3', '< 50 %'), (0.8, '#9cc4c0', '50 – 80 %'), (0.95, '#3a8597', '80 – 95 %'), (1.01, '#173f5f', '≥ 95 %')]),
        ('PTB', 'XacSuat_TuTrungBinh.tif', 'Xác suất đạt mức Trung bình trở lên (SI ≥ 0,4)', [(0.05, '#f1ece4', '< 5 %'), (0.5, '#c6b4d6', '5 – 50 %'), (0.9, '#7a5aa6', '50 – 90 %'), (1.01, '#202071', '≥ 90 %')])]
for k, f, ten, items in SENS:
    a, _ = warp(f'{P}/du_lieu/do_nhay/{f}', f'{tmp}/{k}.tif', TE)
    pack(a, 0, 0.001, k)
    layers.append(dict(id=k, group='sens', name=ten, unit='tỷ lệ trong 1 000 lần Monte Carlo', off=0, scale=0.001,
                       ramp=dict(type='DISCRETE', items=[dict(v=v, c=c, l=l) for v, c, l in items])))

# góc lưới theo kinh vĩ độ để đặt ảnh trên MapLibre
s3857 = osr.SpatialReference(); s3857.ImportFromEPSG(3857)
s4326 = osr.SpatialReference(); s4326.ImportFromEPSG(4326); s4326.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
s3857.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
ct = osr.CoordinateTransformation(s3857, s4326)
X0, Y1 = grid['x0'], grid['y1']; X1 = X0 + grid['w'] * 1000; Y0 = Y1 - grid['h'] * 1000
corners = [ct.TransformPoint(X0, Y1)[:2], ct.TransformPoint(X1, Y1)[:2], ct.TransformPoint(X1, Y0)[:2], ct.TransformPoint(X0, Y0)[:2]]
grid['corners'] = [[round(c[0], 6), round(c[1], 6)] for c in corners]
json.dump(grid, open(f'{OUT}/grid.json', 'w'))

# trọng số: khớp lại từ chính lớp SI và 6 lớp điểm trên lưới VN-2000 gốc
src = {k: gdal.Open(f'{P}/du_lieu/diem_phu_hop/Diem_{k}.tif').ReadAsArray().astype('float64') for k in KEYS}
S = gdal.Open(f'{P}/du_lieu/FAHP_MuaKho.tif').ReadAsArray().astype('float64')
m = np.isfinite(S)
for k in KEYS:
    m &= np.isfinite(src[k])
A = np.stack([src[k][m] for k in KEYS], 1)
w, res, *_ = np.linalg.lstsq(A, S[m], rcond=None)
fit = A @ w
print('weights fit', dict(zip(KEYS, np.round(w, 5))), 'rmse', np.sqrt(np.mean((fit - S[m]) ** 2)), 'maxerr', np.abs(fit - S[m]).max())
WEIGHTS = {k: round(float(v), 5) for k, v in zip(KEYS, w)}

json.dump(dict(layers=layers, weights=WEIGHTS, weights_round={'May': 0.33, 'DoCao': 0.22, 'Seeing': 0.18, 'PWV': 0.13, 'AnhSang': 0.08, 'AOD': 0.06},
               breaks=BREAKS, classes=['Rất thấp', 'Thấp', 'Trung bình', 'Cao', 'Rất cao'],
               colors=['#dfc5ad', '#879f9b', '#497ea3', '#2d5393', '#202071']),
          open(f'{OUT}/layers.json', 'w'), ensure_ascii=False)

# bản đồ nền
GP = f'{P}/du_lieu_nen/nen_ban_do.gpkg'
BASE = [('lang_gieng', 'nuoc_lang_gieng', 1500, None), ('lanh_tho', 'lanh_tho_viet_nam', 500, None),
        ('tinh', 'ranh_gioi_tinh', 700, None), ('bien_gioi', 'duong_bien_gioi', 300, None),
        ('song', 'song', 800, None), ('ho', 'ho', 500, None), ('thanh_pho', 'thanh_pho', 0, None),
        ('dai_thien_van', 'dai_thien_van', 0, None), ('nhan', 'nhan_ban_do', 0, None)]
for name, lyr, simp, where in BASE:
    dst = f'{OUT}/base/{name}.json'
    if os.path.exists(dst):
        os.remove(dst)
    cmd = ['ogr2ogr', '-f', 'GeoJSON', dst, GP, lyr, '-s_srs', VN2000, '-t_srs', 'EPSG:4326', '-lco', 'COORDINATE_PRECISION=3',
           '-lco', 'RFC7946=YES']
    if simp:
        cmd += ['-simplify', str(simp)]

    if lyr == 'song':
        cmd += ['-clipsrc', '-1000000', '0', '1300000', '2600000']
    subprocess.run(cmd, check=True)
    if name in ('lang_gieng', 'lanh_tho', 'tinh', 'ho'):
        # rút gọn đỉnh có thể sinh GeometryCollection; chỉ giữ phần đa giác, gộp thành MultiPolygon
        gj = json.load(open(dst))
        # GeometryCollection có thể lồng nhau (đã gặp ở Hải Phòng, Hưng Yên, Ninh Bình): tách đệ quy
        def flat(g):
            if g['type'] == 'GeometryCollection':
                return [p for m in g['geometries'] for p in flat(m)]
            return [g['coordinates']] if g['type'] == 'Polygon' else list(g['coordinates']) if g['type'] == 'MultiPolygon' else []
        for f in gj['features']:
            g = f['geometry']
            if g and g['type'] == 'GeometryCollection':
                f['geometry'] = {'type': 'MultiPolygon', 'coordinates': flat(g)}
            if f['geometry'] and f['geometry']['type'] == 'MultiPolygon' and not f['geometry']['coordinates']:
                raise SystemExit(f"{name}: mất toàn bộ đa giác của {f['properties']}")
        json.dump(gj, open(dst, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(name, os.path.getsize(dst) // 1024, 'KB')

from coast_web import write_coast
print('bo_bien', write_coast(GP, f'{OUT}/base/bo_bien.json', VN2000), 'đoạn')

# thống kê theo tỉnh trên lưới VN-2000 (gán ô theo tâm ô)
ref = gdal.Open(f'{P}/du_lieu/FAHP_MuaKho.tif')
drv = gdal.GetDriverByName('MEM')
mr = drv.Create('', ref.RasterXSize, ref.RasterYSize, 1, gdal.GDT_Int16)
mr.SetGeoTransform(ref.GetGeoTransform()); mr.SetProjection(ref.GetProjection())
vds = ogr.Open(GP); vl = vds.GetLayerByName('ranh_gioi_tinh')
names = {}
tlist = [f.GetField('ten_tinh') for f in vl]
for i, nm in enumerate(tlist):
    names[i + 1] = nm
    vl.SetAttributeFilter(f"ten_tinh = '{nm}'")
    gdal.RasterizeLayer(mr, [1], vl, burn_values=[i + 1])
vl.SetAttributeFilter(None)
vl = vds.GetLayerByName('ranh_gioi_tinh')
prov = mr.ReadAsArray()
rawv = {k: gdal.Open(f'{P}/du_lieu/{f}').ReadAsArray().astype('float64') for k, f, *_ in RAW}
br = BREAKS
pst = {}
for fid, nm in names.items():
    mm = (prov == fid) & np.isfinite(S)
    cls = np.digitize(S[mm], br)
    d = dict(km2=int(mm.sum()), si_med=round(float(np.median(S[mm])), 3), si_max=round(float(S[mm].max()), 3),
             cls=[round(float((cls == i).mean() * 100), 1) for i in range(5)])
    for k in KEYS:
        v = rawv[k][mm]; v = v[np.isfinite(v)]
        d[k] = round(float(np.median(v)), 4)
    pst[nm] = d
cands = json.load(open(f'{STATS}/candidates.json'))
s_vn = osr.SpatialReference(); s_vn.ImportFromProj4(VN2000); s_vn.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
ct2 = osr.CoordinateTransformation(s_vn, s4326)
# toạ độ điểm ứng viên gốc (chưa gắn ô) từ lớp diem_ung_vien
orig = {}
for f in vds.GetLayerByName('diem_ung_vien'):
    gx, gy = f.GetGeometryRef().GetX(), f.GetGeometryRef().GetY()
    orig[f.GetField('ten')] = (gx, gy, f.GetField('elev_1km'))
for c in cands:
    gx, gy, el = orig[c['ten']]
    lon, lat = ct2.TransformPoint(gx, gy)[:2]
    c['lon'], c['lat'] = round(lon, 5), round(lat, 5)
    c['elev_1km'] = el
regions = json.load(open(f'{STATS}/regions.json'))
json.dump(dict(provinces=pst, candidates=cands, regions=regions), open(f'{OUT}/stats.json', 'w'), ensure_ascii=False)
print('grid', grid['w'], grid['h'])
for c in cands:
    print(c['ten'], c['lon'], c['lat'], c['SI'])
