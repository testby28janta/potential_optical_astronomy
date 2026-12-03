# Atlas thiên văn Việt Nam

Website tĩnh đi kèm tiểu luận môn **Trực quan hóa địa lý** (Trường Đại học Khoa học Tự nhiên, ĐHQGHN, 2026):
tiềm năng quan sát thiên văn quang học Việt Nam trên lưới 1 km, mùa khô 2015–2025.

## Chức năng

- **Câu chuyện**: bốn đoạn ngắn kèm bản đồ in, từ sáu yếu tố tới kết quả Tây Bắc.
- **Bản đồ khám phá**: 13 lớp (6 giá trị gốc, 6 điểm 0–1, chỉ số SI), cùng thang màu với bản đồ in; bấm vào bản đồ để xem giá trị tại ô 1 km, kèm tọa độ WGS 84 và VN-2000.
- **Độ bền khi trọng số thay đổi**: hai lớp từ 1 000 lần Monte Carlo (tỷ lệ lần giữ mức gốc, xác suất thuộc mức Rất cao); tạo bằng `tools/sens.py`.
- **Tự đặt trọng số**: 6 thanh trượt, SI tính lại trên toàn lưới trong trình duyệt; xếp hạng 6 điểm ứng viên và diện tích theo mức (hiệu chỉnh theo vĩ độ).
- **Điểm ứng viên**: 6 tỉnh, bảng tiêu chí khí hậu, dự báo đêm nay từ ba mô hình ECMWF, GFS, ICON (Open-Meteo) và đánh giá có hợp quan sát không. Đường link giữ tỉnh đang chọn, ví dụ `#lao-cai`, `#lam-dong`.
- **Thư viện**: các bản đồ in của tiểu luận theo QCVN 80:2024 (PNG 300 dpi, PDF), liệt kê trong `data/figures.json`.
- **Phương pháp**: nguồn dữ liệu, ngưỡng, trọng số, quy tắc dự báo, hạn chế.

## Chạy và đưa lên mạng

Không cần bước build hay máy chủ. Thư viện tải từ CDN (MapLibre GL JS 4.7.1, SunCalc 1.9.0, proj4js 2.11.0).

- Xem trên máy: `python3 -m http.server` trong thư mục này rồi mở `http://localhost:8000`.
- GitHub Pages: Settings → Pages → Deploy from a branch → `main`, thư mục `/ (root)`.

## Cấu trúc

```
index.html            trang hoàn chỉnh, do tools/build.py sinh ra (không sửa tay)
src/                  mã nguồn trang: body.html, style.css, app.js, vendor/maplibre-gl.css
data/figures.json     danh mục bản đồ in: số hình, tên, mô tả, chú thích, tệp nguồn, kích thước ảnh xem trước
data/*.png, *.json    lưới dữ liệu, thang màu, bản đồ nền, thống kê (tools/prep_web.py)
maps/                 bản đồ in PNG 300 dpi, PDF và ảnh xem trước maps/xem/*.jpg (tools/maps_to_web.py)
tools/                các bước dựng lại
```

## Khi sửa bản đồ

Mọi chỗ trên trang nhắc tới bản đồ in (thư viện, chú thích trong phần câu chuyện, số lượng bản đồ, tỷ lệ khung ảnh) đều đọc từ `data/figures.json`, nên:

- **Sửa nội dung một bản đồ** (màu, chú giải, khung, lưới…): xuất lại PNG/PDF từ QGIS rồi chạy
  `python3 tools/rebuild.py --maps <thư mục bản đồ>`. Ảnh, PDF, ảnh xem trước và kích thước khung được cập nhật; không phải sửa HTML hay JS.
- **Thêm, bớt, đổi tên hoặc đổi chú thích một bản đồ**: sửa `data/figures.json` (trường `nguon` là tên tệp xuất từ QGIS, không kèm đuôi), rồi chạy lệnh trên.
- **Sửa dữ liệu hoặc thang màu (.qml)**: `python3 tools/rebuild.py --maps <...> --proj <bộ mẫu QGIS> --stats <thư mục thống kê>`; thêm `--sens` nếu muốn chạy lại phân tích độ nhạy. Bước này cần GDAL cho Python.
- **Chỉ sửa giao diện** (`src/`): `python3 tools/rebuild.py`.

Sau khi chạy, commit và đẩy lên nhánh `main`: workflow `.github/workflows/pages.yml` tự xuất bản lại trang (Settings → Pages → Source để là "GitHub Actions").

Các bước cần Python 3 với Pillow; bước dữ liệu cần thêm NumPy và GDAL.

## Dữ liệu

`data/*.png` là lưới uint16 trên EPSG:3857, ô 1 km, gói vào PNG RGB (R = byte cao, G = byte thấp; 0 = không có dữ liệu); cách giải mã ghi trong `data/layers.json`.
Bản đồ nền trong `data/base/*.json` (GeoJSON) dựng từ dữ liệu nền của tiểu luận, thể hiện quần đảo Hoàng Sa và Trường Sa.
Số liệu diện tích trong `data/stats.json` và `data/sensitivity.json` tính trên lưới VN-2000 1 km².

## Nguồn

- Dữ liệu tiêu chí, trọng số Fuzzy AHP và điểm ứng viên: Tô Khánh Ly (2026), khóa luận tốt nghiệp, USTH.
- Dữ liệu thời tiết: [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0).
- Tác giả: Vương Sỹ Tú Anh.
