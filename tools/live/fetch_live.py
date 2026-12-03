"""Lấy dự báo cho website (chạy định kỳ trên GitHub Actions, chỉ cần thư viện chuẩn của Python).

Ghi ra thư mục --out:
  may.json     mây tổng (%) theo giờ trên lưới 0,5° phủ Việt Nam, mô hình best_match của Open-Meteo;
               trang web dùng để vẽ lớp mây dự báo chạy theo giờ.
  dem_nay.json phản hồi Open-Meteo (3 mô hình ECMWF, GFS, ICON) và CAMS AOD cho 6 điểm ứng viên,
               đúng dạng trang web tự gọi, để xếp hạng đêm nay ngay khi mở trang và làm dự phòng.
  trang_thai.json thời điểm cập nhật và số điểm đã lấy.

    python3 tools/live/fetch_live.py --out data/live
"""
import argparse, json, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
API = 'https://api.open-meteo.com/v1/forecast'
AQ = 'https://air-quality-api.open-meteo.com/v1/air-quality'
# lưới mây: kinh độ 102–110°Đ, vĩ độ 8–23,5°B, bước 0,5° (544 điểm)
LON0, LAT0, STEP, NX, NY = 102.0, 8.0, 0.5, 17, 32
# giống hằng số MODELS, VARS trong src/app.js
MODELS = ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless']
VARS = ['cloud_cover', 'cloud_cover_high', 'precipitation_probability', 'relative_humidity_2m', 'temperature_2m', 'dew_point_2m', 'wind_speed_10m']
SLUG = {'Fansipan': 'lao-cai', 'Phong Thổ': 'lai-chau', 'Lang Biang': 'lam-dong', 'Kon Ka Kinh': 'gia-lai', 'Chư Yang Sin': 'dak-lak', 'Ngọc Linh': 'da-nang'}


def get(url, params, tries=3):
    q = urllib.parse.urlencode(params, safe=',')
    for k in range(tries):
        try:
            req = urllib.request.Request(f'{url}?{q}', headers={'User-Agent': 'atlas-thien-van-vn (GitHub Actions)'})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception as e:  # mạng chập chờn hoặc giới hạn tần suất: chờ rồi thử lại
            if k == tries - 1:
                raise
            print('  thử lại sau lỗi:', e, file=sys.stderr)
            time.sleep(10 * (k + 1))


def cloud_grid():
    pts = [(LAT0 + j * STEP, LON0 + i * STEP) for j in range(NY) for i in range(NX)]
    out, times = [None] * len(pts), None
    for s in range(0, len(pts), 100):
        chunk = pts[s:s + 100]
        res = get(API, {'latitude': ','.join(f'{a:.2f}' for a, _ in chunk), 'longitude': ','.join(f'{b:.2f}' for _, b in chunk),
                        'hourly': 'cloud_cover', 'timezone': 'Asia/Bangkok', 'forecast_days': 3})
        res = res if isinstance(res, list) else [res]
        if len(res) != len(chunk):
            raise RuntimeError(f'Open-Meteo trả {len(res)} điểm, cần {len(chunk)}')
        for k, r in enumerate(res):
            h = r['hourly']
            times = times or h['time']
            out[s + k] = [None if v is None else int(round(v)) for v in h['cloud_cover']]
        time.sleep(1)
    nt = len(times)
    # cc[t] = mảng NY×NX theo hàng (vĩ độ tăng dần), giá trị 0–100, -1 khi thiếu
    cc = [[(-1 if out[p][t] is None else out[p][t]) for p in range(len(pts))] for t in range(nt)]
    miss = sum(v < 0 for row in cc for v in row)
    if miss > 0.2 * nt * len(pts):
        raise RuntimeError(f'thiếu quá nhiều giá trị mây ({miss})')
    return dict(lon0=LON0, lat0=LAT0, buoc=STEP, nx=NX, ny=NY, gio=times, cc=cc,
                nguon='Open-Meteo best_match, mây tổng (%)')


def candidates():
    st = json.loads((ROOT / 'data' / 'stats.json').read_text(encoding='utf-8'))
    out = {}
    for c in st['candidates']:
        q = {'latitude': c['lat'], 'longitude': c['lon'], 'timezone': 'Asia/Bangkok', 'forecast_days': 3, 'past_days': 1}
        fc = get(API, {**q, 'hourly': ','.join(VARS), 'models': ','.join(MODELS), 'wind_speed_unit': 'ms'})
        try:
            aq = get(AQ, {**q, 'hourly': 'aerosol_optical_depth'})
        except Exception as e:
            print('  không lấy được AOD cho', c['ten'], e, file=sys.stderr); aq = None
        if 'hourly' not in fc:
            raise RuntimeError(f"thiếu dữ liệu giờ cho {c['ten']}")
        out[SLUG[c['ten']]] = {'fc': fc, 'aq': aq}
        time.sleep(1)
    return out


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--out', default=str(ROOT / 'data' / 'live'))
    out = Path(ap.parse_args().out); out.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
    g = cloud_grid(); g['cap_nhat'] = now
    d = candidates()
    (out / 'may.json').write_text(json.dumps(g, separators=(',', ':')), encoding='utf-8')
    (out / 'dem_nay.json').write_text(json.dumps({'cap_nhat': now, 'diem': d}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    (out / 'trang_thai.json').write_text(json.dumps({'cap_nhat': now, 'so_gio': len(g['gio']), 'so_o': NX * NY, 'diem': list(d)}, ensure_ascii=False), encoding='utf-8')
    print('cập nhật', now, len(g['gio']), 'giờ,', NX * NY, 'ô,', len(d), 'điểm ứng viên')


if __name__ == '__main__':
    main()
