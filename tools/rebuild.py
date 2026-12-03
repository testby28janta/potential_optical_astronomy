"""Cập nhật website sau khi sửa bản đồ hoặc dữ liệu, chạy từ gốc repo.

    python3 tools/rebuild.py --maps <thư mục PNG/PDF bản đồ>                  # chỉ sửa bản đồ in
    python3 tools/rebuild.py --maps <...> --proj <bộ mẫu QGIS> --stats <...>  # sửa cả dữ liệu
    python3 tools/rebuild.py                                                  # chỉ ghép lại index.html

Thứ tự: (1) maps_to_web: chép bản đồ theo data/figures.json và tạo ảnh xem trước;
(2) prep_web: dựng lại lưới, thang màu và thống kê trong data/ (cần GDAL);
(3) chép sensitivity.json; (4) build: ghép src/ thành index.html.
"""
import argparse, shutil, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
T = ROOT / 'tools'
ap = argparse.ArgumentParser()
ap.add_argument('--maps'); ap.add_argument('--proj'); ap.add_argument('--stats')
ap.add_argument('--sens', action='store_true', help='chạy lại phân tích độ nhạy trước khi dựng dữ liệu (lâu)')
ap.add_argument('--fragment', help='ghi thêm bản không có khung tài liệu (Claude Artifact)')
a = ap.parse_args()
run = lambda *c: subprocess.run([sys.executable, *map(str, c)], check=True, cwd=ROOT)
if a.maps:
    run(T / 'maps_to_web.py', '--maps', a.maps)
if a.proj or a.stats:
    if not (a.proj and a.stats):
        sys.exit('--proj và --stats phải đi cùng nhau')
    if a.sens:
        run(T / 'sens.py', '--proj', a.proj, '--stats', a.stats)
    run(T / 'prep_web.py', '--proj', a.proj, '--stats', a.stats)
    s = Path(a.stats) / 'sensitivity.json'
    if s.exists():
        shutil.copyfile(s, ROOT / 'data' / 'sensitivity.json')
run(T / 'build.py', *(['--fragment', a.fragment] if a.fragment else []))
