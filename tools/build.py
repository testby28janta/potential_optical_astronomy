"""Ghép src/ thành index.html một tệp (CSS và JS nội tuyến, thư viện tải từ CDN).

    python3 tools/build.py                       # ghi index.html cho GitHub Pages
    python3 tools/build.py --fragment out.html   # thêm bản không có <html>/<head> (dùng cho Claude Artifact)
"""
import argparse, hashlib, json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'src'
ap = argparse.ArgumentParser()
ap.add_argument('--fragment', help='ghi thêm bản rút gọn không có khung tài liệu')
a = ap.parse_args()

rd = lambda p: (SRC / p).read_text(encoding='utf-8')
HEAD = '''<title>Atlas tiềm năng thiên văn Việt Nam</title>
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="claude:search" content="Atlas web về tiềm năng quan sát thiên văn quang học ở Việt Nam, lưới 1 km. Người xem khám phá bản đồ chỉ số phù hợp, tự đặt trọng số, xem 6 điểm ứng viên, dự báo mây và bầu trời đêm tại bất kỳ điểm nào, ảnh mây vệ tinh Himawari và so sánh các điểm đã ghim. Giao diện tối màu đêm với điểm nhấn hổ phách.">
<meta name="description" content="Tiềm năng quan sát thiên văn quang học Việt Nam trên lưới 1 km, mùa khô 2015 đến 2025: bản đồ khám phá, tự đặt trọng số, 6 điểm ứng viên, dự báo trực tiếp và bầu trời đêm tại mọi điểm, ảnh mây vệ tinh.">
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
<link rel="dns-prefetch" href="https://api.open-meteo.com">
<link rel="dns-prefetch" href="https://gibs.earthdata.nasa.gov">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500&family=Be+Vietnam+Pro:wght@400;500&display=swap">'''
# CSS: khối dấu Hallmark của style.css đứng đầu, rồi token, base, CSS của trang (các dòng @import được thay bằng nội dung tệp).
# CSS của MapLibre: GitHub Pages nạp từ CDN như thư viện JS; bản Artifact (không được nạp stylesheet ngoài) nhúng thẳng.
css = rd('style.css')
head_css, body_css = css.split('@import url("./tokens.css");\n@import url("./base.css");\n', 1)
OWN = f"{head_css}{rd('tokens.css')}\n{rd('base.css')}\n{body_css}"
MAPLIBRE_LINK = '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css">'
STYLE = f"{MAPLIBRE_LINK}\n<style>\n{OWN}\n</style>"
STYLE_FRAG = f"<style>\n{rd('vendor/maplibre-gl.css')}\n</style>\n<style>\n{OWN}\n</style>"
# MapLibre (~800 KB) và proj4 chỉ cần khi mở bản đồ: app.js nạp chúng theo LIBS lúc cần (hoặc lúc rảnh),
# để trang chủ, thư viện, phương pháp không phải chờ. SunCalc nhỏ và dùng ngay ở trang chủ nên nạp sẵn.
LIBS = {'maplibre': 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js',
        'proj4': 'https://cdn.jsdelivr.net/npm/proj4@2.11.0/dist/proj4.js'}
SCRIPTS = '''<script src="https://cdn.jsdelivr.net/npm/suncalc@1.9.0/suncalc.js"></script>
<script>\n''' + f'const LIBS = {json.dumps(LIBS)};\n' + rd('app.js') + '\n' + rd('diem.js') + '\n</script>'
# dấu phiên bản bản đồ (đổi khi bất kỳ ảnh nào đổi, xem maps_to_web.py): gắn vào URL ảnh và figures.json,
# vì GitHub Pages cho trình duyệt giữ tệp tĩnh 10 phút nên ảnh cùng tên sẽ hiện bản cũ.
FIGS = json.loads((ROOT / 'data' / 'figures.json').read_text(encoding='utf-8'))
FIGV = hashlib.md5(json.dumps(FIGS, sort_keys=True).encode()).hexdigest()[:8]
SCRIPTS = SCRIPTS.replace('<script>\n', f"<script>\nconst FIGV = '{FIGV}';\n", 1)
BODY = re.sub(r'(maps/(?:xem/(?:nho/)?)?[\w-]+\.(?:webp|png|pdf))(?=[" ])', rf'\1?v={FIGV}', rd('body.html'))
# khung ảnh tĩnh lấy đúng tỷ lệ của ảnh hiện tại
for f in FIGS['figures']:
    BODY = re.sub(rf'(<img data-fig="{f["id"]}"[^>]*?width=")\d+(" height=")\d+', rf'\g<1>{f["w"]}\g<2>{f["h"]}', BODY)
    BODY = re.sub(rf'(<img id="fig6" data-fig="{f["id"]}"[^>]*?width=")\d+(" height=")\d+', rf'\g<1>{f["w"]}\g<2>{f["h"]}', BODY)

full = f'''<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
{HEAD}
{STYLE}
</head>
<body>
{BODY}
{SCRIPTS}
</body>
</html>
'''
(ROOT / 'index.html').write_text(full, encoding='utf-8')
print('index.html', len(full) // 1024, 'KB')
if a.fragment:
    Path(a.fragment).write_text(f'{HEAD}\n{STYLE_FRAG}\n{BODY}\n{SCRIPTS}\n', encoding='utf-8')
    print(a.fragment)
