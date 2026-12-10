"""Đưa bản đồ in vào website theo danh mục data/figures.json.

Với mỗi hình: chép <thư mục bản đồ>/<nguon>.png và .pdf thành maps/<id>.png, .pdf,
tạo ảnh xem trước WebP maps/xem/<id>.webp rộng 1600 px và maps/xem/nho/<id>.webp rộng 720 px,
rồi ghi kích thước ảnh vào figures.json để trang web đặt đúng tỷ lệ khung ảnh.

    python3 tools/maps_to_web.py --maps /đường/dẫn/thư/mục/bản/đồ
    python3 tools/maps_to_web.py --xem      # chỉ tạo lại ảnh xem trước từ maps/<id>.png đã có
"""
import argparse, hashlib, json, shutil, sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ap = argparse.ArgumentParser()
g = ap.add_mutually_exclusive_group(required=True)
g.add_argument('--maps', help='thư mục chứa PNG/PDF xuất từ QGIS')
g.add_argument('--xem', action='store_true', help='chỉ tạo lại ảnh xem trước từ maps/<id>.png')
ap.add_argument('--width', type=int, default=1600)
a = ap.parse_args()
src = Path(a.maps) if a.maps else ROOT / 'maps'


def previews(png, fid):
    """WebP nhẹ hơn JPEG cùng độ nét khoảng 40 % (chữ nhỏ trên bản đồ vẫn rõ ở chất lượng 80)."""
    im = Image.open(png).convert('RGB')
    h = round(im.height * a.width / im.width)
    im.resize((a.width, h), Image.LANCZOS).save(ROOT / 'maps' / 'xem' / f'{fid}.webp', quality=82, method=6)
    # ảnh nhỏ cho thẻ thư viện (đủ nét ở màn hình mật độ cao, nhẹ hơn khoảng 4 lần)
    im.resize((720, round(im.height * 720 / im.width)), Image.LANCZOS).save(ROOT / 'maps' / 'xem' / 'nho' / f'{fid}.webp', quality=80, method=6)
    return h

man_p = ROOT / 'data' / 'figures.json'
man = json.loads(man_p.read_text(encoding='utf-8'))
(ROOT / 'maps' / 'xem' / 'nho').mkdir(parents=True, exist_ok=True)
missing = []
for f in man['figures']:
    name = f['id'] if a.xem else f['nguon']
    png, pdf = src / f'{name}.png', src / f'{name}.pdf'
    if not png.exists():
        missing.append(png.name); continue
    if not a.xem:
        shutil.copyfile(png, ROOT / 'maps' / f"{f['id']}.png")
        if pdf.exists():
            shutil.copyfile(pdf, ROOT / 'maps' / f"{f['id']}.pdf")
    h = previews(png, f['id'])
    f['w'], f['h'] = a.width, h
    f['v'] = hashlib.md5(png.read_bytes()).hexdigest()[:8]  # dấu phiên bản: build.py gắn vào URL ảnh để trình duyệt không dùng bản cũ
    print(f"Hình {f['so']:<5} {f['nguon']:<16} -> {f['id']} ({a.width}×{h})")
man_p.write_text(json.dumps(man, ensure_ascii=False, indent=1), encoding='utf-8')
if missing:
    sys.exit('Thiếu tệp: ' + ', '.join(missing))
