# Atlas tiềm năng thiên văn Việt Nam

Website tĩnh đi kèm tiểu luận môn **Trực quan hóa địa lý** (Trường Đại học Khoa học Tự nhiên, ĐHQGHN, 2026):
tiềm năng quan sát thiên văn quang học Việt Nam độ phân giải 1km, mùa khô 2015–2025.

## Chức năng

- **Câu chuyện**: bốn đoạn ngắn kèm bản đồ in, từ sáu yếu tố tới kết quả Tây Bắc.
- **Bản đồ khám phá**: 13 lớp (6 giá trị gốc, 6 điểm 0–1, chỉ số SI), cùng thang màu với bản đồ in; bấm vào bản đồ để xem giá trị tại ô 1 km, kèm tọa độ WGS 84 và VN-2000.
- **Độ bền khi trọng số thay đổi**: hai lớp từ 1 000 lần Monte Carlo (tỷ lệ lần giữ mức gốc, xác suất đạt mức Trung bình trở lên, SI ≥ 0,4); tạo bằng `tools/sens.py`.
- **Tự đặt trọng số**: 6 thanh trượt, SI tính lại trên toàn lưới trong trình duyệt; xếp hạng 6 điểm ứng viên và diện tích theo mức (hiệu chỉnh theo vĩ độ).
- **Điểm ứng viên**: 6 tỉnh, bảng tiêu chí khí hậu, dự báo đêm nay từ ba mô hình ECMWF, GFS, ICON (Open-Meteo) và đánh giá có hợp quan sát không. Đường link giữ tỉnh đang chọn, ví dụ `#lao-cai`, `#lam-dong`.
- **Dự báo** (thẻ trên trang Bản đồ, `#tai-diem?p=<vĩ độ>,<kinh độ>`): một ô 1 km bất kỳ (bấm vào bản đồ hoặc nút "Tìm nơi tối gần tôi"):
  - SI và 6 tiêu chí của ô, triển vọng 3 đêm tới, biểu đồ bầu trời đêm (độ cao Mặt Trăng, giờ tối thiên văn) và dự báo theo giờ;
  - **Nơi tối và trong hơn gần đây**: tối đa 5 ô có SI cao hơn trong bán kính 50, 100 hoặc 200 km, cách nhau đủ xa, kèm khoảng cách, hướng, độ cao, tỉ lệ che phủ mây và dự báo đêm nay ở từng nơi; vòng bán kính và số thứ tự hiện trên bản đồ;
  - **Lịch trăng 30 đêm**: lưới theo tuần, mỗi ô ghi số giờ tối hẳn và không trăng của đêm đó (SunCalc), kèm đêm trăng mới, trăng tròn, chuỗi đêm tối nhất và đêm cuối tuần tối nhất; bấm một đêm để vẽ lại biểu đồ bầu trời. Đêm cực đại mưa sao băng có vạch màu hổ phách.
  - **Mưa sao băng sắp tới**: 4 trận chính kế tiếp trong danh mục IMO (Song Tử, Anh Tiên, Mục Phu…), ngày cực đại tính từ kinh độ Mặt Trời, ZHR, độ sáng trăng, độ cao radiant tại điểm đang xem và số giờ trời tối, không trăng, radiant trên 25°.
- **Thư viện**: các bản đồ in của tiểu luận theo QCVN 80:2024 (PNG 300 dpi, PDF), liệt kê trong `data/figures.json`.
- **Phương pháp**: nguồn dữ liệu, ngưỡng, trọng số, quy tắc dự báo, hạn chế.

## Animation

- **Đêm nay** (`#dem-nay`): hoạt ảnh thời tiết theo giờ trên bản đồ: mây, mưa, nhiệt độ và gió dạng hạt chuyển động (nút ▶, thanh trượt có vạch giờ tối thiên văn) và xếp hạng 6 điểm ứng viên cho đêm nay; ngôi sao trên bản đồ đổi màu theo đánh giá.
- Dữ liệu do workflow `.github/workflows/pages.yml` lấy từ Open-Meteo **mỗi 6 giờ** (nhịp cập nhật của mô hình; lưới 0,5° có 1 155 điểm, giữ dưới giới hạn miễn phí 10 000 lượt/ngày) (`tools/live/fetch_live.py`), chỉ giữ từ 1 giờ trước lúc lấy, làm tròn gió 0,5 m/s và 10°, nhiệt độ 0,5 °C (tệp nén gzip nhỏ đi khoảng 40 %), ghi vào `data/live/` của bản xuất bản và lưu bản chụp ở nhánh `du-lieu-truc-tiep`. Nếu lần lấy nào lỗi, trang dùng bản chụp gần nhất.
- Khung dự báo của từng điểm vẫn gọi Open-Meteo trực tiếp từ trình duyệt; khi không gọi được thì dùng bản chụp.
- Hiệu ứng: bay qua 6 điểm ứng viên (tab Điểm ứng viên), các chương trong phần Câu chuyện hiện dần khi cuộn. Mọi chuyển động tắt khi hệ điều hành bật "giảm chuyển động".
- GitHub tạm dừng lịch chạy định kỳ nếu repo không có hoạt động trong 60 ngày; khi đó vào tab Actions bấm bật lại hoặc chạy tay (Run workflow).

## Tải trang

- Trang chủ chỉ tải phần chữ, ảnh và SunCalc. MapLibre, proj4, bản đồ nền và lớp SI được tải sẵn lúc trình duyệt rảnh (bỏ qua khi bật tiết kiệm dữ liệu hoặc mạng 2G), hoặc ngay khi rê chuột, chạm vào đường link sang bản đồ.
- Mỗi lớp lưới chỉ tải khi được chọn; 6 lớp điểm tải khi mở thẻ Trọng số, các lớp còn lại khi bấm vào một ô.
- Tính lại SI và vẽ lưới chỉ duyệt ô có dữ liệu (khoảng 12 % lưới).
- Dự báo Open-Meteo từng điểm được nhớ 30 phút trong `localStorage`; bản cũ hơn 6 giờ tự xóa.
- Hoạt ảnh gió, mây và ảnh vệ tinh dừng khi rời thẻ Đêm nay hoặc khi tab trình duyệt bị ẩn.

## Cấu trúc

```
index.html            trang hoàn chỉnh, do tools/build.py sinh ra (không sửa tay)
src/                  mã nguồn trang: body.html, style.css, app.js, vendor/maplibre-gl.css
data/figures.json     danh mục bản đồ in: số hình, tên, mô tả, chú thích, tệp nguồn, kích thước ảnh xem trước
data/live/            dự báo do GitHub Actions ghi lúc xuất bản (không commit)
data/*.png, *.json    lưới dữ liệu, thang màu, bản đồ nền, thống kê (tools/prep_web.py)
maps/                 bản đồ in PNG 300 dpi, PDF và ảnh xem trước WebP maps/xem/*.webp (tools/maps_to_web.py; `--xem` chỉ tạo lại ảnh xem trước)
tools/                các bước dựng lại
```

## Lưu ý sửa bản đồ

Mọi chỗ trên trang nhắc tới bản đồ in (thư viện, chú thích trong phần câu chuyện, số lượng bản đồ, tỷ lệ khung ảnh) đều đọc từ `data/figures.json`, nên:

- **Sửa nội dung một bản đồ** (màu, chú giải, khung, lưới…): xuất lại PNG/PDF từ QGIS rồi chạy
  `python3 tools/rebuild.py --maps <thư mục bản đồ>`. Ảnh, PDF, ảnh xem trước và kích thước khung được cập nhật; không phải sửa HTML hay JS.
- **Thêm, bớt, đổi tên hoặc đổi chú thích một bản đồ**: sửa `data/figures.json` (trường `nguon` là tên tệp xuất từ QGIS, không kèm đuôi), rồi chạy lệnh trên.
- **Sửa dữ liệu hoặc thang màu (.qml)**: `python3 tools/rebuild.py --maps <...> --proj <bộ mẫu QGIS> --stats <thư mục thống kê>`; thêm `--sens` nếu muốn chạy lại phân tích độ nhạy. Bước này cần GDAL cho Python.
- **Chỉ sửa giao diện** (`src/`): `python3 tools/rebuild.py`.

Sau khi chạy, commit và đẩy lên nhánh `main`: workflow `.github/workflows/pages.yml` tự xuất bản lại trang (Settings → Pages → Source để là "GitHub Actions").

Các bước cần Python 3 với Pillow; bước dữ liệu cần thêm NumPy và GDAL.

## Dữ liệu

`data/*.png` là lưới uint16 trên EPSG:3857, ô 1 km, gói vào PNG RGB (R = byte cao, G = byte thấp; 0 = không có dữ liệu); cách giải mã ghi trong `data/layers.json`. Nếu có `pyoxipng` (`pip install pyoxipng`), `tools/prep_web.py` nén lại các PNG này không mất dữ liệu (nhẹ hơn khoảng 8 %).
Bản đồ nền trong `data/base/*.json` (GeoJSON) dựng từ dữ liệu nền của tiểu luận, thể hiện quần đảo Hoàng Sa và Trường Sa.
Số liệu diện tích trong `data/stats.json` và `data/sensitivity.json` tính trên lưới VN-2000 1 km².

## Nguồn

- Dữ liệu tiêu chí: ERA5 (ECMWF), ALOS AW3D30 (JAXA), VIIRS DNB (NOAA/NASA), MODIS MCD19A2 (NASA), xử lý trên Google Earth Engine.
- Dữ liệu thời tiết: [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0).
- Tác giả: Vương Sỹ Tú Anh.
