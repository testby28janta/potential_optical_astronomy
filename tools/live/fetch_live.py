"""Lấy dự báo cho website (chạy định kỳ trên GitHub Actions, chỉ cần thư viện chuẩn của Python).

Ghi ra thư mục --out:
  thoi_tiet.json  thời tiết theo giờ trên lưới 0,5° phủ Việt Nam (mô hình best_match của Open-Meteo), từ 1 giờ
               trước lúc lấy: mây tổng (%), mưa (0,1 mm/h), gió 10 m (0,1 m/s làm tròn 0,5 m/s; hướng gió thổi tới,
               độ, làm tròn 10°), nhiệt độ 2 m (0,1 °C làm tròn 0,5 °C);
               trang web dùng để chạy hoạt ảnh mây, mưa, nhiệt độ và hạt gió.
  dem_nay.json phản hồi Open-Meteo (3 mô hình ECMWF, GFS, ICON) và CAMS AOD cho 6 điểm ứng viên,
               đúng dạng trang web tự gọi, để xếp hạng đêm nay ngay khi mở trang và làm dự phòng.
  trang_thai.json thời điểm cập nhật và số điểm đã lấy.

    python3 tools/live/fetch_live.py --out data/live
"""
import argparse, json, sys, time, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
API = 'https://api.open-meteo.com/v1/forecast'
AQ = 'https://air-quality-api.open-meteo.com/v1/air-quality'
# lưới thời tiết: kinh độ 101–117°Đ, vĩ độ 6,5–23,5°B (đất liền, Biển Đông, Hoàng Sa, Trường Sa), bước 0,5° (1 155 điểm).
# Open-Meteo tính mỗi điểm là một lượt gọi (giới hạn miễn phí 600 lượt/phút, 10 000 lượt/ngày):
# mỗi lần chạy ~1 170 lượt, chạy 6 giờ một lần (khớp nhịp cập nhật của mô hình) là ~4 700 lượt/ngày.
LON0, LAT0, STEP, NX, NY = 101.0, 6.5, 0.5, 33, 35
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


GRID_VARS = {  # tên trong tệp: (biến Open-Meteo, hệ số nhân trước khi làm tròn)
    'cc': ('cloud_cover', 1), 'pr': ('precipitation', 10), 'ws': ('wind_speed_10m', 10),
    'wd': ('wind_direction_10m', 1), 't2': ('temperature_2m', 10)}
# làm tròn thêm cho nhẹ tệp (đơn vị giữ nguyên): gió 0,5 m/s và 10°, nhiệt độ 0,5 °C; đủ cho hoạt ảnh và thang màu.
# Gzip nhỏ đi khoảng 30 % so với giữ đủ số lẻ.
QUANT = {'ws': 5, 'wd': 10, 't2': 5}


def quant(v, key):
    if v is None:
        return None
    s = QUANT.get(key)
    return int(round(v / s) * s) % 360 if key == 'wd' else int(round(v / s) * s) if s else v


def drop_past(g, now_utc):
    """Bỏ các giờ đã qua trước lúc lấy (giữ từ 1 giờ trước): trang chỉ chạy hoạt ảnh từ giờ hiện tại trở đi."""
    local = (now_utc + timedelta(hours=7)).replace(minute=0, second=0, microsecond=0) - timedelta(hours=1)
    i0 = next((i for i, t in enumerate(g['gio']) if datetime.strptime(t, '%Y-%m-%dT%H:%M') >= local), 0)
    for key in ['gio', *GRID_VARS]:
        g[key] = g[key][i0:]
    return g


def weather_grid():
    pts = [(LAT0 + j * STEP, LON0 + i * STEP) for j in range(NY) for i in range(NX)]
    out = {k: [None] * len(pts) for k in GRID_VARS}
    times = None
    for s in range(0, len(pts), 100):
        chunk = pts[s:s + 100]
        res = get(API, {'latitude': ','.join(f'{a:.2f}' for a, _ in chunk), 'longitude': ','.join(f'{b:.2f}' for _, b in chunk),
                        'hourly': ','.join(v for v, _ in GRID_VARS.values()), 'wind_speed_unit': 'ms',
                        'timezone': 'Asia/Bangkok', 'forecast_days': 3})
        res = res if isinstance(res, list) else [res]
        if len(res) != len(chunk):
            raise RuntimeError(f'Open-Meteo trả {len(res)} điểm, cần {len(chunk)}')
        for k, r in enumerate(res):
            h = r['hourly']
            times = times or h['time']
            for key, (var, mul) in GRID_VARS.items():
                out[key][s + k] = [quant(None if v is None else int(round(v * mul)), key) for v in h[var]]
        time.sleep(12)  # giữ dưới 600 lượt/phút
    nt, n = len(times), len(pts)
    # mỗi biến: [giờ][điểm], điểm xếp theo hàng (vĩ độ tăng dần), null khi thiếu
    grid = {key: [[out[key][p][t] for p in range(n)] for t in range(nt)] for key in GRID_VARS}
    miss = sum(v is None for row in grid['cc'] for v in row)
    if miss > 0.2 * nt * n:
        raise RuntimeError(f'thiếu quá nhiều giá trị mây ({miss})')
    return dict(lon0=LON0, lat0=LAT0, buoc=STEP, nx=NX, ny=NY, gio=times, **grid,
                don_vi={'cc': '%', 'pr': '0,1 mm/h', 'ws': '0,1 m/s', 'wd': 'độ, hướng gió đến từ', 't2': '0,1 °C'},
                nguon='Open-Meteo best_match')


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
    t_now = datetime.now(timezone.utc); now = t_now.strftime('%Y-%m-%dT%H:%MZ')
    g = drop_past(weather_grid(), t_now.replace(tzinfo=None)); g['cap_nhat'] = now
    d = candidates()
    (out / 'thoi_tiet.json').write_text(json.dumps(g, separators=(',', ':')), encoding='utf-8')
    (out / 'dem_nay.json').write_text(json.dumps({'cap_nhat': now, 'diem': d}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    (out / 'trang_thai.json').write_text(json.dumps({'cap_nhat': now, 'so_gio': len(g['gio']), 'so_o': NX * NY, 'diem': list(d)}, ensure_ascii=False), encoding='utf-8')
    print('cập nhật', now, len(g['gio']), 'giờ,', NX * NY, 'ô,', len(d), 'điểm ứng viên')


if __name__ == '__main__':
    main()
