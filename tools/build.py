"""Ghép src/ thành index.html một tệp (CSS và JS nội tuyến, thư viện tải từ CDN).

    python3 tools/build.py                       # ghi index.html cho GitHub Pages
    python3 tools/build.py --fragment out.html   # thêm bản không có <html>/<head> (dùng cho Claude Artifact)
"""
import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'src'
ap = argparse.ArgumentParser()
ap.add_argument('--fragment', help='ghi thêm bản rút gọn không có khung tài liệu')
a = ap.parse_args()

rd = lambda p: (SRC / p).read_text(encoding='utf-8')
HEAD = '''<title>Atlas thiên văn Việt Nam</title>
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="description" content="Tiềm năng quan sát thiên văn quang học Việt Nam trên lưới 1 km, mùa khô 2015–2025: bản đồ khám phá, tự đặt trọng số, 6 điểm ứng viên và dự báo đêm nay.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap">'''
STYLE = f"<style>\n{rd('vendor/maplibre-gl.css')}\n{rd('style.css')}\n</style>"
SCRIPTS = '''<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
<script src="https://cdn.jsdelivr.net/npm/suncalc@1.9.0/suncalc.js"></script>
<script src="https://cdn.jsdelivr.net/npm/proj4@2.11.0/dist/proj4.js"></script>
<script>\n''' + rd('app.js') + '\n</script>'
BODY = rd('body.html')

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
    Path(a.fragment).write_text(f'{HEAD}\n{STYLE}\n{BODY}\n{SCRIPTS}\n', encoding='utf-8')
    print(a.fragment)
