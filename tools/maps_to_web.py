"""Đưa bản đồ in vào website theo danh mục data/figures.json.

Với mỗi hình: chép <thư mục bản đồ>/<nguon>.png và .pdf thành maps/<id>.png, .pdf,
tạo ảnh xem trước maps/xem/<id>.jpg rộng 1600 px, rồi ghi kích thước ảnh vào figures.json
để trang web đặt đúng tỷ lệ khung ảnh.

    python3 tools/maps_to_web.py --maps /đường/dẫn/thư/mục/bản/đồ
"""
import argparse, json, shutil, sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ap = argparse.ArgumentParser()
ap.add_argument('--maps', required=True, help='thư mục chứa PNG/PDF xuất từ QGIS')
ap.add_argument('--width', type=int, default=1600)
a = ap.parse_args()
src = Path(a.maps)
man_p = ROOT / 'data' / 'figures.json'
man = json.loads(man_p.read_text(encoding='utf-8'))
(ROOT / 'maps' / 'xem' / 'nho').mkdir(parents=True, exist_ok=True)
missing = []
for f in man['figures']:
    png, pdf = src / f"{f['nguon']}.png", src / f"{f['nguon']}.pdf"
    if not png.exists():
        missing.append(png.name); continue
    shutil.copyfile(png, ROOT / 'maps' / f"{f['id']}.png")
    if pdf.exists():
        shutil.copyfile(pdf, ROOT / 'maps' / f"{f['id']}.pdf")
    im = Image.open(png).convert('RGB')
    h = round(im.height * a.width / im.width)
    im.resize((a.width, h), Image.LANCZOS).save(ROOT / 'maps' / 'xem' / f"{f['id']}.jpg", quality=84, optimize=True, progressive=True)
    # ảnh nhỏ cho thẻ thư viện (đủ nét ở màn hình mật độ cao, nhẹ hơn khoảng 4 lần)
    im.resize((720, round(im.height * 720 / im.width)), Image.LANCZOS).save(ROOT / 'maps' / 'xem' / 'nho' / f"{f['id']}.jpg", quality=82, optimize=True, progressive=True)
    f['w'], f['h'] = a.width, h
    print(f"Hình {f['so']:<5} {f['nguon']:<16} -> {f['id']} ({a.width}×{h})")
man_p.write_text(json.dumps(man, ensure_ascii=False, indent=1), encoding='utf-8')
if missing:
    sys.exit('Thiếu tệp: ' + ', '.join(missing))
