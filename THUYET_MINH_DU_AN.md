# THUYẾT MINH DỰ ÁN: MÔ HÌNH CẢNH BÁO AN TOÀN CHẠY TÀU ĐƯỜNG SẮT TỐC ĐỘ CAO (`hsr-obstruction-warning`)

---

## PHẦN 1: MÔ TẢ Ý TƯỞNG

### 1.1. Mục tiêu cốt lõi
Xây dựng hệ thống giám sát và cảnh báo sớm nhằm phát hiện kịp thời các nguy cơ mất an toàn (vật cản xâm nhập như cây đổ, đá lở trên một làn ray hoặc chắn cả hai làn ray, vượt quá giới hạn tốc độ vào đường cong hoặc quá ngưỡng phanh dừng an toàn) trên hành lang đường sắt tốc độ cao, từ đó cảnh báo trực quan đa kênh, đề xuất hoặc tự động kích hoạt chế độ hãm tàu bảo vệ tự động (**ATP – Automatic Train Protection**).

### 1.2. Giới thiệu tổng quan dự án
**Mô hình Cảnh báo An toàn Chạy tàu Đường sắt Tốc độ cao** (`hsr-obstruction-warning`, phiên bản `1.0.0`, gắn với nhận diện của **Trường Đại học Công nghệ Giao thông Vận tải – UTT**) là một hệ thống mô phỏng kỹ thuật kết hợp giám sát – điều khiển và đồng bộ phần cứng thực tế.

Hệ thống tái hiện một tuyến đường sắt đôi dài `3000 m` gồm **Ray 01** và **Ray 02**, được số hóa thành `20` phân đoạn khối (`Đ1–Đ20`, mỗi khối dài `150 m`), tích hợp `5` cụm cảm biến giám sát (`CB1–CB5`), `5` cột đèn tín hiệu `S1–S5` (tại các khối `Đ3`, `Đ7`, `Đ11`, `Đ15`, `Đ19`) và bộ **ghi chuyển ray chữ X** (Scissors Crossover) tại lý trình `330–450 m` cho phép điều hướng tàu tránh vật cản từ làn này sang làn song song.

### 1.3. Nguyên lý vận hành tổng thể
- **Tỷ lệ mô hình hóa & thời gian thực**: Sử dụng tỷ lệ quy đổi `KINEMATIC_METERS_PER_TRACK_M = 10` (`1 m` trên mô hình tương ứng `10 m` quãng đường động học thực tế của tàu cao tốc chạy đến `350 km/h`) và hệ số thời gian mô phỏng `SIM_TIME_SCALE = 54` để quan sát trực quan toàn bộ quá trình tăng tốc, vượt đèo dốc, vào cua và hãm dừng trên tuyến `3000 m`.
- **Cảnh báo tín hiệu 3 cấp độ**:
  - **Xanh (`safe`) – An toàn**: Đường ray phía trước thông thoáng (hoặc vật cản nằm trên ray song song không giao cắt lộ trình dự kiến).
  - **Vàng/Cam (`risk`) – Nguy cơ**: Phát hiện vật cản trong vùng cảnh báo sớm (trước ngưỡng đèn Đỏ tối thiểu `120 m` hoặc `24 s` di chuyển), đề xuất giảm tốc và sẵn sàng phanh thường.
  - **Đỏ (`danger`) – Nguy hiểm**: Vật cản lọt vào ngưỡng không thể dừng kịp nếu tiếp tục chần chừ (tính theo quãng đường hãm thường + khoảng đệm an toàn `6 m`, tối thiểu `40 m`), bắt buộc hãm khẩn cấp.
- **Tuân thủ tiêu chuẩn EN 13803:2017**: Ở chế độ Đường cong đồi núi khép kín, tàu tự động tuân thủ giới hạn tốc độ theo bán kính cong, siêu cao (`D = 160 mm`), thiếu siêu cao (`I_lim`), tốc độ biến thiên siêu cao (`dD/dt`, `dI/dt`), bán kính đứng (`R_v`) và bù ảnh hưởng trọng lực của độ dốc dọc ($\pm 30\text{‰}$) vào cả lực kéo lẫn lực hãm.

---

## PHẦN 2: SẢN PHẨM DỰ KIẾN

Hệ thống dự kiến gồm **2 thành phần sản phẩm chính** kết nối đồng bộ theo thời gian thực (mô hình vật lý + phần mềm điều hành trên nền tảng Web), đi kèm hệ thống quản trị và hỗ trợ vận hành hoàn chỉnh.

```mermaid
flowchart LR
  HW["Mô hình vật lý (ESP32 / Arduino + Cảm biến + Đèn LED + Rơ-le)"] <-->|"Web Serial API (JSON 115200 baud)"| FE["Front-end Dashboard (React 19 + Ant Design + Canvas 3D + ApexCharts)"]
  FE <-->|"HTTP + HttpOnly Cookie (AES-256-GCM)"| BE["Back-end Serverless API (/api/auth, /api/accounts, /api/tickets)"]
  BE <-->|"Supabase JS SDK (Service Role + RLS)"| DB["Supabase PostgreSQL & Auth (7 bảng dữ liệu + Triggers)"]
```

### 2.1. Mô hình vật lý (Sa bàn mô phỏng)
- **Cấu trúc sa bàn**: Mô hình tuyến đường sắt đôi vòng lặp `3000 m` quy mô phòng thí nghiệm/trình diễn, bố trí `5` cụm cảm biến phát hiện vật cản dọc tuyến (`CB1`–`CB5` tại các lý trình `375`, `975`, `1575`, `2175`, `2775 m`), `5` cột đèn tín hiệu 3 màu (`S1`–`S5`), cụm ghi chuyển ray (`330–450 m`), kết nối với vi điều khiển **ESP32 / Arduino**.
- **Giao tiếp đồng bộ Web Serial (`115200 baud`)**:
  - **Chiều từ phần cứng lên Dashboard**: Mạch gửi các gói JSON từng dòng gồm `speed_kmh`, `train_m`, `obstacle_m`, `obstacle_active` để cập nhật tức thời vị trí đoàn tàu, tốc độ và trạng thái vật cản lên giao diện giám sát.
  - **Chiều từ Dashboard xuống phần cứng**: Ngăn kéo **Kết nối phần cứng** (`HardwareDrawer.tsx`) đóng gói và hiển thị trực tiếp bản tin JSON `livePayload` chứa chế độ tuyến, cao độ, độ dốc, bán kính cong, siêu cao, thiếu siêu cao, gia tốc ngang, giới hạn tốc độ tuyến, danh sách vật cản, trạng thái từng cột đèn `S1..S5`, và lệnh điều khiển rơ-le hãm động cơ (`BINH_THUONG`, `DE_XUAT_HAM_TAU`, `HAM_THUONG`, `HAM_KHAN_CAP`) tương ứng 3 đèn Xanh/Vàng/Đỏ.

### 2.2. Màn hình giám sát & điều hành trung tâm cho người lái tàu (Dashboard) và Nền tảng Web
#### a. Nền tảng triển khai và Công nghệ sử dụng
- **Nền tảng**: **Ứng dụng Web (Single-Page Application – SPA)** kết hợp **Serverless Backend API**, triển khai trên hạ tầng đám mây **Vercel** (Node.js `24.x`) và **Supabase** (PostgreSQL + Auth). Người dùng truy cập trực tiếp qua trình duyệt trên cả máy tính và điện thoại (Responsive); tính năng kết nối phần cứng Web Serial hỗ trợ trên Google Chrome và Microsoft Edge.
- **Công nghệ Front-end**: `React ^19.3.1`, `TypeScript ^7.0.2`, `Vite ^8.4.1`, `Ant Design ^6.7.2` (`@ant-design/icons ^6.3.4`), `ApexCharts ^8.10.0` (kèm `react-apexcharts`, `apex-grid`, `lit` khai báo trong `package.json`), đồ họa **SVG tương tác 2D**, **Engine chiếu phối cảnh 3D tự viết trên HTML5 Canvas 2D**, **Web Audio API**, **Web Serial API**, `dayjs`, phông chữ `Be Vietnam Pro`.
- **Công nghệ Back-end & CSDL**: `Vercel Serverless Functions` hợp nhất theo 3 entrypoint (`/api/auth.ts`, `/api/accounts.ts`, `/api/tickets.ts`), `@supabase/supabase-js ^2.120.0`, **PostgreSQL** với `7` bảng nghiệp vụ + Triggers + chính sách **Row Level Security (RLS)**, mã hóa đối xứng **AES-256-GCM** (`node:crypto`) và xác thực **OAuth 2.0 PKCE** (**Google** & **Zalo**).

#### b. Kiến trúc và cách vận hành Front-end & Back-end
- **Front-end (`src/`)**: Định tuyến phía client bằng hàm `resolveRouteMode` trong `App.tsx` (hỗ trợ 6 chế độ: `/`, `/auth`, `/auth/callback`, `/tickets`, `/accounts`, `/accounts/temp`) mà không cần cài thư viện router ngoài. Màn hình mô phỏng chính `/` và trang quản trị `/accounts` dùng React + Ant Design (hỗ trợ Light/Dark mode và màn hình khởi động kính mờ `LoadingScreen`); trong khi màn hình `/auth` và `/tickets` được triển khai bằng Vanilla TypeScript DOM thuần gọn nhẹ kết hợp nhúng icon/spinner AntD cục bộ. Vòng lặp mô phỏng chạy qua `requestAnimationFrame` (~30 FPS) và chia bước con (`substeps`) để bảo đảm độ chính xác tích phân vật lý.
- **Back-end (`api/`)**: Khi chạy production, `vercel.json` điều hướng các API con qua tham số `?__path=...` về 3 hàm Serverless; khi chạy cục bộ, `vite.config.ts` mô phỏng chính xác 19 route qua `devApiPlugin` (`ssrLoadModule`). Server sử dụng `SUPABASE_SECRET_KEY` (Service Role) sau khi xác thực phiên bằng hàm `resolveAppSession` đọc cookie `HttpOnly; SameSite=Lax` (`hsr_sid` mã hóa AES-256-GCM) đối chiếu với bảng `public.app_sessions` — **tuyệt đối không lưu JWT hay session vào `localStorage`**.

#### c. Chi tiết tính năng trên Dashboard & Hệ thống Hỗ trợ đi kèm
1. **HUD Buồng lái & Bảng cảnh báo (`SimulationHudPanel.tsx`)**: Banner trạng thái nhấp nháy khi nguy hiểm; điều khiển **Hãm thường** (`1.1 m/s²`), **Hãm khẩn cấp** (`1.48 m/s²`), **Nhả phanh**; đồng hồ tốc độ SVG (`SpeedometerGauge`) hiển thị cả kim tốc độ thực và cung giới hạn ATP; 8 thẻ đo lường (tốc độ, nguy cơ, khoảng cách vật cản, quãng đường hãm thường/khẩn cấp, thời gian ước tính chạm vật cản, cảm biến kích hoạt, giới hạn đường cong EN 13803 & gia tốc ngang $a_q$, độ dốc & gia tốc giảm tốc hiệu dụng); cột đèn 3 màu trực quan kèm âm báo buồng lái Web Audio API (`audioAlert.ts`).
2. **Sơ đồ đường ray 2D tương tác (`TrackSchematicPanel.tsx`) & Menu vòng tròn (`ObstacleRadialMenu.tsx`)**: Chuyển đổi chế độ **Đường thẳng** ↔ **Đường cong**; hiển thị `20` phân đoạn khối `Đ1–Đ20`, vùng hãm vàng/đỏ, `5` cảm biến, `5` cột đèn, bộ ghi chuyển ray `330–450 m`. Hỗ trợ kéo-thả trực tiếp đoàn tàu để đổi vị trí/đổi ray, nhấp ray trống để thêm vật cản (Ray 01, Ray 02 hoặc Cả 2 ray), kéo-thả vật cản dọc tuyến, và nhấp vào vật cản để mở Menu vòng tròn kính mờ chọn loại (**Cây** / **Đá**) hoặc **Xóa**.
3. **Biểu đồ Trắc dọc & Mô hình Địa hình 3D (`ElevationProfileChart.tsx`, `Topology3DView.tsx`)**: Ở chế độ Đường cong, hiển thị biểu đồ cao độ ApexCharts (`0` đến `+23.70 m`) với biểu tượng tàu nghiêng theo độ dốc thực thời, song song với khung nhìn **3D Canvas đẳng hướng** dựng lưới địa hình đồng mức, nền đá ba-lát nghiêng siêu cao, trụ cầu cạn, tà vẹt, 4 thanh ray thép đổi màu, ghi chữ X có lưỡi ghi đóng/mở động, cảm biến, cột đèn có mũ che nắng, vật cản 3D và đoàn tàu 3 toa khí động học. Popup **Xem chi tiết** cho phép zoom, xoay chuột, di chuyển tự do `WASD + E/Q + Shift` hoặc khóa camera **Theo tàu**.
4. **Bảng điều khiển & Đường cong Giám sát Hãm (`ControlDeckPanel.tsx`, `BrakingCurveCard.tsx`)**: Cung cấp 3 kịch bản mẫu (*Kịch bản đề tài 300 km/h*, *Vận hành an toàn 300 km/h*, *Vật cản lớn chắn cả 2 ray*), cấu hình **Tự động hãm (ATP)** (`service` hoặc `emergency`), bật/tắt **Chạy tuần hoàn**; vẽ biểu đồ 4 đường (*Hãm thường*, *Hãm khẩn cấp*, *Giới hạn tốc độ tuyến*, *Quỹ đạo tàu chạy*) với tính năng giữ zoom khi tàu chạy và xuất báo cáo **PNG (2x) / SVG / CSV**.
5. **Nhật ký sự kiện (`EventLogPanel.tsx`)**: Lưu `60` sự kiện gần nhất kèm thời điểm, cấp cảnh báo, tốc độ và khoảng cách.
6. **Các cơ chế Hỗ trợ người dùng & Quản trị hệ thống**:
   - **Xác thực & Liên kết tài khoản (`/auth`)**: Đăng nhập bằng SĐT (tự chuẩn hóa đầu số VN), Gmail, tên đăng nhập tạm hoặc OAuth 2.0 PKCE (**Google** / **Zalo**); quy trình đăng ký 3 bước bắt buộc tạo mật khẩu và gợi ý liên kết nhà cung cấp thứ hai; chỉnh sửa hồ sơ & nén ảnh đại diện `128×128 px` (`AntdEditProfileModal.tsx`).
   - **Hòm thư hỗ trợ kỹ thuật (`/tickets`)**: Tạo yêu cầu theo 4 phân loại (`technical`, `simulation`, `account`, `other`), trao đổi phản hồi hai chiều User–Admin, khóa sửa/xóa sau khi Admin thao tác (`adminTouched`), chuyển 4 trạng thái (`open`, `in_progress`, `answered`, `closed`) và xem popup thông tin người gửi.
   - **Quản trị tài khoản, Nhóm & Tài khoản tạm thời (`/accounts`, `/accounts/temp`)**: Dành cho `admin`; hỗ trợ tạo đơn lẻ hoặc tạo hàng loạt (tối đa `100` tài khoản/lần, xuất CSV Excel), tạo **Nhóm tài khoản tạm thời** đồng bộ lịch kích hoạt (`activation_at`) và hết hạn (`expires_at`), chế độ **Bảo mật nâng cao** giới hạn số phiên đồng thời (`max_sessions`) và thời lượng mỗi phiên (`session_ttl_minutes`), cấp liên kết đăng nhập nhanh (`?temp_token=...`) và quản lý/thu hồi từng phiên trực tuyến.

---

## PHẦN 3: TÍNH CẤP THIẾT

- **Phù hợp định hướng phát triển đường sắt tốc độ cao quốc gia**: Trong bối cảnh Việt Nam đang thúc đẩy đầu tư mạng lưới đường sắt tốc độ cao và đường sắt đô thị, yêu cầu đảm bảo an toàn chạy tàu ở dải tốc độ `250–350 km/h` đặt ra bài toán cấp bách về công nghệ giám sát hành lang tuyến và cảnh báo chướng ngại vật từ xa, bởi ở vận tốc cao khoảng cách hãm dừng lên tới hàng nghìn mét vượt xa tầm nhìn trực tiếp của lái tàu.
- **Từng bước làm chủ giải pháp công nghệ nội địa**: Dự án giúp đội ngũ kỹ sư và sinh viên ngành Giao thông Vận tải tiếp cận, thiết kế và làm chủ trọn vẹn chuỗi công nghệ: từ mô hình toán học hình học đường sắt theo tiêu chuẩn quốc tế (**EN 13803:2017**), thuật toán đường cong hãm có bù độ dốc, cho đến phần mềm điều hành và giao tiếp vi điều khiển phần cứng ngay trong nước, giảm phụ thuộc vào các hệ thống mô phỏng đóng đắt đỏ của nước ngoài.
- **Nhu cầu công cụ đào tạo và kiểm thử an toàn**: Hệ thống đóng vai trò phòng thí nghiệm ảo & bán vật lý (Hardware-in-the-Loop) phục vụ giảng dạy, thực hành nhận biết tín hiệu ATP, diễn tập xử lý tình huống khẩn cấp (vật cản bất ngờ, sạt lở 2 làn, chuyển ray qua ghi) mà không gây rủi ro mất an toàn hoặc gián đoạn vận hành thực tế.

---

## PHẦN 4: TÍNH MỚI VÀ SÁNG TẠO

### 4.1. Kiến trúc Web gọn nhẹ, truy cập đa thiết bị
- **Không cần cài đặt, đa nền tảng**: Đóng gói toàn bộ Dashboard điều hành, trình mô phỏng vật lý và đồ họa 3D trên nền tảng Web SPA (`React 19` + `TypeScript` + `Vite`), kết hợp Back-end Serverless gọn nhẹ trên Vercel và Supabase. Người vận hành hoặc học viên có thể truy cập tức thời bằng trình duyệt trên PC, Laptop, Tablet hoặc Điện thoại với giao diện Responsive và chế độ Sáng/Tối đồng bộ.
- **Engine 3D Canvas thuần & Tối ưu hiệu năng 60fps**: Thay vì phụ thuộc vào các thư viện WebGL nặng hàng megabyte, dự án tự xây dựng bộ dựng hình phối cảnh 3D nhẹ hoàn toàn trên **HTML5 Canvas 2D** (gồm địa hình, đường ray 4 thanh, ghi chữ X động, tàu 3 toa uốn cong mượt và thiết bị đường ray), đồng thời tối ưu ApexCharts bằng cập nhật SVG DOM trực tiếp để vừa hiển thị 60fps vừa giữ nguyên vùng zoom khi người dùng soi chi tiết điểm phanh.
- **Bảo mật phiên hiện đại & Hệ thống tài khoản tạm theo nhóm**: Quản lý phiên bằng cookie `HttpOnly` mã hóa **AES-256-GCM** kết hợp bảng `app_sessions` phía server (loại bỏ hoàn toàn rủi ro rò rỉ token trong `localStorage`), cùng tính năng cấp tài khoản tạm thời theo nhóm hẹn giờ phục vụ tổ chức thi, thực hành hoặc trình diễn hội đồng.

### 4.2. Số hóa tuyến đường theo từng phân khu & Chuẩn hóa EN 13803:2017
- **Số hóa phân khu chi tiết**: Toàn tuyến `3000 m` được chia thành `20` phân đoạn khối (`Đ1–Đ20`, `150 m/khối`), `2` làn ray song song (`Ray 01` / `Ray 02`), `5` cụm cảm biến phân khu (`CB1–CB5`), `5` cột đèn tín hiệu (`S1–S5`), và khu vực ghi chuyển ray (`330–450 m`). Mỗi phân đoạn tính toán độc lập trạng thái thông thoáng, có tàu chiếm dụng hay có vật cản trên lộ trình dự kiến.
- **Mô hình hóa toán học đầy đủ mặt bằng & trắc dọc**: Xây dựng tuyến vòng lặp khép kín liên tục $C^2$ (sai số khép vòng `< 1e-10 m`) gồm 3 đoạn thẳng xen kẽ 3 đường cong chuyển tiếp **Clothoid** + cung tròn (`R = 200 m`, `R = 450 m`, `R = 235 m`) và trắc dọc parabol (`-30‰` đến `+30‰`, cao độ đỉnh $+23.70\text{ m}$, $R_v = 6000\text{ m}/8000\text{ m}$), tích phân trước thành bảng tra cứu $O(1)$ gồm `3000` điểm mẫu kèm kiểm tra tự động ngưỡng thiếu siêu cao, tốc độ biến thiên siêu cao và thuật toán giảm tốc êm dịu nhìn trước `580 m`.
- **Tương tác trực quan sáng tạo**: Hỗ trợ kéo-thả tàu/vật cản ngay trên sơ đồ SVG, Menu vòng tròn kính mờ (`ObstacleRadialMenu`) bằng `clipPath` + CSS keyframes, và phản ánh tức thì đồng bộ lên cả Sơ đồ 2D, Biểu đồ trắc dọc, Mô hình 3D và Đường cong Giám sát Hãm tàu.

---

## PHẦN 5: TÍNH KHẢ THI CỦA Ý TƯỞNG

### 5.1. Phần cứng phổ biến, chi phí tối ưu
- **Linh kiện thông dụng dễ tìm**: Mô hình vật lý sử dụng các bo mạch vi điều khiển giá thành thấp và phổ biến rộng rãi tại Việt Nam như **ESP32 / Arduino**, kết hợp cảm biến tiệm cận/siêu âm/hồng ngoại/LiDAR tầm ngắn, đèn LED tín hiệu và mô-đun rơ-le đóng ngắt động cơ.
- **Chuẩn giao tiếp mở không cần driver phức tạp**: Sử dụng chuẩn truyền thông **Web Serial API** tích hợp sẵn trong trình duyệt Chrome/Edge với giao thức JSON đơn giản ở tốc độ `115200 baud`, giúp rút ngắn thời gian tích hợp phần cứng – phần mềm và dễ thay thế linh kiện khi bảo trì.
- **Chi phí vận hành đám mây tối ưu**: Hạ tầng Web & CSDL triển khai trên kiến trúc Serverless (**Vercel** + **Supabase**), tận dụng hiệu quả các gói tài nguyên tiêu chuẩn mà không tốn chi phí đầu tư máy chủ vật lý riêng.

### 5.2. Dễ dàng triển khai thí điểm tại các vị trí có xung yếu
- **Phù hợp triển khai tại các điểm đen/xung yếu trên tuyến**: Vì hệ thống số hóa tuyến theo từng phân khu khối (`Đ1–Đ20`) và từng cụm cảm biến độc lập (`CB1–CB5`), giải pháp có thể triển khai thí điểm nhanh tại các khu vực nguy cơ cao như: đoạn đường cong bán kính nhỏ, sườn dốc đồi núi dễ sạt lở đá/cây đổ, khu vực ghi chuyển ray hoặc các đường ngang giao cắt.
- **Sẵn sàng vận hành thực tế**: Mã nguồn đã hoàn thiện đồng bộ cả mô phỏng vật lý, kết nối phần cứng, phân quyền `Admin` / `Người dùng`, cấp phát tài khoản tạm theo nhóm/ca vận hành và kênh tiếp nhận phản hồi kỹ thuật (`Hòm thư hỗ trợ`), cho phép đưa vào thí điểm giảng dạy, đánh giá hội đồng hoặc thử nghiệm bán thực tế ngay lập tức.

---

## PHẦN 6: TIỀM NĂNG PHÁT TRIỂN

### 6.1. Tích hợp AI và Machine Learning
- **Thị giác máy tính nhận diện vật cản thông minh**: Tích hợp camera AI (Edge AI / YOLO) tại các điểm xung yếu hoặc đầu tàu để tự động nhận diện, phân loại chính xác vật cản (cây đổ, đá lở, súc vật, phương tiện xâm nhập) và ước lượng kích thước (chắn 1 ray hay cả 2 ray) rồi gửi dữ liệu JSON trực tiếp về hệ thống cảnh báo.
- **Học máy dự báo phanh và điều kiện thời tiết**: Áp dụng Machine Learning điều chỉnh động hệ số bám đường ray và gia tốc hãm hiệu dụng theo dữ liệu thời tiết (mưa, sương mù, độ ẩm ray) cũng như phân tích lịch sử sự kiện để tối ưu hóa thời điểm giảm tốc êm dịu.

### 6.2. Nâng cấp thành Bản sao số (Digital Twin)
- **Kết nối IoT thời gian thực qua mạng diện rộng**: Mở rộng kênh giao tiếp từ Web Serial cục bộ sang **MQTT / WebSocket / 5G** để đồng bộ dữ liệu trực tiếp từ các trạm cảm biến thực địa ngoài hiện trường về trung tâm điều hành theo thời gian thực.
- **Bản sao số & Bảo trì dự đoán (Predictive Maintenance)**: Kết hợp dữ liệu rung động ghi chuyển ray, độ mài mòn ray/tà vẹt và lịch sử đóng cắt tín hiệu để dựng bản sao số toàn tuyến trên nền bản đồ địa lý GIS thực tế (có thể nâng cấp bộ dựng 3D lên WebGL/Three.js), hỗ trợ cảnh báo sớm hư hỏng hạ tầng trước khi xảy ra sự cố.

### 6.3. Mở rộng sang các hạ tầng giao thông khác
- **Đường sắt đô thị (Metro) và đường sắt hàng hóa**: Dễ dàng tùy biến tham số khối đóng (block length), gia tốc hãm và chuẩn giới hạn tốc độ để áp dụng cho các tuyến Metro trên cao/ngầm hoặc tuyến đường sắt quốc gia hiện hữu.
- **Hạ tầng giao thông thông minh (ITS) đường bộ & đèo dốc**: Mô hình phân khu cảm biến kết hợp cảnh báo sớm dựa trên quãng đường dừng an toàn theo độ dốc và bán kính cong có thể mở rộng sang bài toán cảnh báo sạt lở đất đá trên quốc lộ/cao tốc đèo núi, cảnh báo vượt tốc tại các khúc cua nguy hiểm và giao cắt đường bộ – đường sắt.

---

## PHẦN 7: PHỤ LỤC — DIỄN GIẢI TOÀN THỂ CÁC PHẦN NỘI DUNG CODE TRONG DỰ ÁN

Phụ lục này diễn giải đầy đủ và chi tiết toàn bộ mã nguồn, tệp cấu hình, lược đồ cơ sở dữ liệu, Back-end API, Engine tính toán/3D và giao diện Front-end hiện có trong kho mã nguồn của dự án.

### A. Tệp cấu hình, Khởi tạo & Cơ sở dữ liệu

1. **[package.json](package.json)**:
   - Khai báo thông tin gói `hsr-obstruction-warning` (`1.0.0`, `"type": "module"`, Node `24.x`), các câu lệnh `dev` (`vite`), `build` (`tsc -b && vite build`), `preview` (`vite preview`).
   - Liệt kê các thư viện phụ thuộc: `react ^19.3.1`, `react-dom ^19.3.1`, `antd ^6.7.2`, `@ant-design/icons ^6.3.4`, `@supabase/supabase-js ^2.120.0`, `apexcharts ^8.10.0`, `react-apexcharts ^2.2.1`, `apex-grid ^5.3.0`, `lit ^3.3.3` và các gói dev (`typescript ^7.0.2`, `vite ^8.4.1`, `@vitejs/plugin-react ^6.3.1`, `@types/node`, `@types/react`, `@types/react-dom`).
2. **[tsconfig.json](tsconfig.json)** & **[tsconfig.api.json](tsconfig.api.json)**:
   - `tsconfig.json` thiết lập cấu hình biên dịch TypeScript nghiêm ngặt cho thư mục `src` (`target: ES2022`, `moduleResolution: bundler`, `jsx: react-jsx`, `strict: true`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`).
   - `tsconfig.api.json` cấu hình kiểm tra kiểu riêng cho các hàm Serverless tại thư mục `api` (`module: NodeNext`, `moduleResolution: NodeNext`, `types: ["node"]`).
3. **[vite.config.ts](vite.config.ts)**:
   - Khai báo `API_ROUTE_MAP` ánh xạ `19` đường dẫn `/api/...` về 3 module hợp nhất `/api/auth.ts`, `/api/accounts.ts`, `/api/tickets.ts`.
   - Hàm `devApiPlugin()` dùng `loadEnv` nạp biến môi trường vào `process.env` và gắn middleware cho Vite dev server để thực thi trực tiếp các handler TypeScript bằng `server.ssrLoadModule` khi phát triển cục bộ.
4. **[vercel.json](vercel.json)**:
   - Cấu hình triển khai Vercel (`framework: vite`, `buildCommand: npm run build`, `outputDirectory: dist`).
   - Định nghĩa các luật `rewrites` chuyển `/api/auth/:path*`, `/api/accounts/:path*`, `/api/tickets/:path*` kèm query `__path=:path*` về 3 Serverless Function tương ứng, và điều hướng toàn bộ đường dẫn SPA khác về `/index.html`.
5. **[.env.example](.env.example)** & **[.gitignore](.gitignore)**:
   - `.env.example` mô tả các biến môi trường phía client (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) và server (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `ZALO_APP_ID`, `ZALO_APP_SECRET`, `ZALO_REDIRECT_URI`, `ZALO_PROFILE_RELAY_URL`, `ZALO_RELAY_SECRET`).
   - `.gitignore` bỏ qua `node_modules/`, `dist/`, `dist-ssr/`, `*.tsbuildinfo`, logs và tệp `.env*`.
6. **[index.html](index.html)**:
   - Tài liệu HTML gốc (`lang="vi"`), nạp Google Font `Be Vietnam Pro`, định nghĩa CSS nội tuyến cho `.hsr-boot-splash` (được ẩn mặc định `display: none` để nhường cho component `LoadingScreen`), chứa `<div id="root">` và tải điểm vào `/src/main.tsx`.
7. **[public/zalo_verifierHVcq2gpLC21wzOe5XyPP2LRCWmEwkL5SCpSt.html](public/zalo_verifierHVcq2gpLC21wzOe5XyPP2LRCWmEwkL5SCpSt.html)**:
   - Tệp xác minh quyền sở hữu website (`zalo-platform-site-verification`) phục vụ tích hợp Zalo OAuth.
8. **[supabase/schema.sql](supabase/schema.sql)**:
   - Kịch bản khởi tạo CSDL PostgreSQL trên Supabase gồm:
     - Extension `pgcrypto`.
     - `7` bảng chính: `public.users`, `public.temporary_account_groups`, `public.temporary_accounts`, `public.app_sessions`, `public.oauth_flows`, `public.support_tickets`, `public.ticket_replies` kèm các index tối ưu truy vấn.
     - Hàm trigger `touch_updated_at()` tự động cập nhật dấu thời gian `updated_at` trên 5 bảng; hàm `handle_new_auth_user()` (`SECURITY DEFINER`) tự động đồng bộ user mới từ `auth.users` sang `public.users`; hàm `is_admin()` (`SECURITY DEFINER`) kiểm tra quyền Admin tránh lỗi đệ quy RLS.
     - Cấp quyền `GRANT` cho `service_role` và `authenticated`, kích hoạt RLS và tạo các `POLICY` bảo vệ dữ liệu trên từng bảng.

---

### B. Mã nguồn Back-end API (`api/`)

#### B.1. Các Router đầu mối (`api/*.ts`)
1. **[api/auth.ts](api/auth.ts)**:
   - Phân tích sub-path qua `extractSubPath(req, '/api/auth')` và định tuyến tới 12 handler xác thực trong bảng `ROUTES`; trả lỗi `404` nếu không khớp.
2. **[api/accounts.ts](api/accounts.ts)**:
   - Phân tích sub-path qua `extractSubPath(req, '/api/accounts')` và điều phối tới `accounts/index`, `temp`, `temp-groups`, `sessions`.
3. **[api/tickets.ts](api/tickets.ts)**:
   - Phân tích sub-path qua `extractSubPath(req, '/api/tickets')` và điều phối tới `tickets/index`, `reply`, `status`.

#### B.2. Thư viện dùng chung phía Server (`api/_lib/`)
1. **[api/_lib/authHelpers.ts](api/_lib/authHelpers.ts)**:
   - Đọc cấu hình & xác thực môi trường: `getServerConfig`, `assertCookieSecret`, `assertProviderConfig`, `getSupabaseAdmin`, `getSupabasePublic`.
   - Chuẩn hóa & sinh khóa: `normalizePhoneNumber` (đồng nhất các dạng SĐT Việt Nam `0xxx`, `+84xxx`, `84xxx` thành `displayPhone`, `canonicalDigits` và email tổng hợp `p<digits>@utt-hsr1.vercel.app`), `generatePkcePair` (PKCE `S256` 43 ký tự + `state`).
   - Mã hóa & HTTP: `sealPayload` / `unsealPayload` (mã hóa xác thực **AES-256-GCM** kèm hạn `exp`), `parseCookies`, `serializeCookie` (`HttpOnly`, `SameSite=Lax`, tự bật `Secure` trên HTTPS/Vercel), `clearCookieHeader`, `appendSetCookies`, `extractSubPath`, `readJsonBody`, `sendJson`, `timingSafeEqualStr`.
   - Truy vấn & đồng bộ tài khoản: `findUserByProviderId`, `findConflictingUserByContact` (ngăn trùng lặp Gmail/SĐT), `resolveUserRoleFromAuthUser`, `resolveUserProviderFromAuthUser`, `resolveUsernameFromAuthUser`, `syncPublicUserRow`, `issueSupabaseSessionForEmail` (sinh magiclink + `verifyOtp` để phát hành phiên Supabase).
   - Hỗ trợ ticket & schema: `isMissingSchemaError`, `isTicketAdminTouched`, `updateSupportTicketSafely`.
2. **[api/_lib/sessionStore.ts](api/_lib/sessionStore.ts)**:
   - Quản lý phiên đăng nhập & luồng OAuth kết hợp CSDL và cookie mã hóa dự phòng:
     - `createAppSession`, `resolveAppSession` (tự làm mới token khi hết hạn, kiểm tra trạng thái vô hiệu hóa `isUserDisabled` và khung giờ tài khoản tạm `validateTempAccountAccess`), `revokeAppSession` (đánh dấu `revoked_at` và gọi `oauth2.googleapis.com/revoke` nếu có Google token), `buildClearAllAuthCookies`.
     - `createOAuthPkceFlow` / `consumeOAuthPkceFlow` (kiểm tra `state` chống CSRF bằng `timingSafeEqualStr`, đánh dấu đã dùng `consumed_at`).
     - `createOAuthSignupFlow` / `readOAuthSignupFlow` / `markOAuthSignupFlowConsumed`.
     - `createOAuthLinkFlow` / `readOAuthLinkFlow` / `markOAuthLinkFlowConsumed`.
3. **[api/_lib/tempAccountHelpers.ts](api/_lib/tempAccountHelpers.ts)**:
   - Khai báo kiểu `TempAccountStatus`, `TempAccountGroupRecord`, `TempAccountRecord`.
   - Kiểm tra trạng thái & hợp lệ: `isUserDisabled`, `computeTempAccountStatus`, `validateTempAccountAccess`, `computeTempSessionTtlSeconds`.
   - Lưu trữ & đồng bộ metadata/bảng: `extractTempAccountFromAuthUser`, `mapDbTempRowToRecord`, `getTempAccountForUser`, `saveTempAccountRecord`, `markTempAccountActivated`.
   - Kiểm soát phiên & bảo mật: `countActiveUserSessions`, `revokeAllUserSessions`, `createTempAccessToken` / `verifyTempAccessToken` (token đăng nhập nhanh), `requireAdminSession` (middleware chặn quyền Admin).
   - Tạo/xóa tài khoản & nhóm: `createSingleTempAccount`, `deleteAccountCompletely`, `listAllAuthUsers` (lọc bỏ user hệ thống `__sys_temp_groups__@utt-hsr1.vercel.app`), `loadActiveSessionsCountByUser`, `loadAllTempGroupRecords`, `createTempGroupRecord`, `updateTempGroupRecord`, `deleteTempGroupRecord` (kèm fallback lưu danh sách nhóm vào metadata user hệ thống nếu bảng chưa migrate).

#### B.3. Các Handler Xác thực (`api/_handlers/auth/`)
1. **[session.ts](api/_handlers/auth/session.ts)**: `GET` — kiểm tra phiên qua `resolveAppSession`, trả thông tin `user` + `accessToken` hoặc xóa sạch cookie nếu không hợp lệ.
2. **[login-password.ts](api/_handlers/auth/login-password.ts)**: `POST` — đăng nhập bằng Gmail, SĐT hoặc username tài khoản tạm + mật khẩu; tra cứu dự phòng `resolveFallbackAuthEmail`, kiểm tra `isUserDisabled`, khung giờ tài khoản tạm, giới hạn `maxSessions`, kích hoạt tài khoản tạm và cấp cookie `hsr_sid`.
3. **[logout.ts](api/_handlers/auth/logout.ts)**: `POST` — thu hồi phiên qua `revokeAppSession` và xóa tất cả cookie hiện tại lẫn `LEGACY_COOKIES`.
4. **[profile.ts](api/_handlers/auth/profile.ts)**: `POST` — cập nhật `fullName` (1–80 ký tự) và `avatarUrl` (`validateAvatarInput` cho phép ảnh base64 tối đa 300.000 ký tự lưu tại `public.users.avatar_url` hoặc URL `http/https`).
5. **[signup-complete.ts](api/_handlers/auth/signup-complete.ts)**: `POST` — hoàn tất bước 2 của đăng ký: đọc `readOAuthSignupFlow`, kiểm tra mật khẩu (6–128 ký tự), lấy Gmail hoặc chuẩn hóa SĐT (với Zalo), kiểm tra trùng lặp, tạo user trên Supabase Auth và trả `needs_link_offer` kèm cookie `hsr_link`.
6. **[link-pending.ts](api/_handlers/auth/link-pending.ts)**: `GET` — kiểm tra phiên gợi ý liên kết tài khoản thứ hai (`readOAuthLinkFlow`).
7. **[link-skip.ts](api/_handlers/auth/link-skip.ts)**: `POST` — bỏ qua liên kết bổ sung sau khi đăng ký, phát hành phiên đăng nhập chính thức và đóng luồng `link`.
8. **[unlink-provider.ts](api/_handlers/auth/unlink-provider.ts)**: `POST` — gỡ liên kết Google hoặc Zalo khi tài khoản đang liên kết cả hai và chuyển đổi email/username định danh chính sang nhà cung cấp còn lại.
9. **[temp-session.ts](api/_handlers/auth/temp-session.ts)**: `POST` — xác thực `token` từ `?temp_token=...`, kiểm tra hiệu lực, giới hạn phiên và cấp phiên `hsr_sid` trực tiếp.
10. **[oauth/start.ts](api/_handlers/auth/oauth/start.ts)**: `POST` — khởi tạo PKCE (`createOAuthPkceFlow`) cho các mục đích `signin`, `signup`, `link` (kiểm tra xung đột SĐT nếu liên kết Zalo, cấm tài khoản tạm liên kết) và trả URL ủy quyền Google/Zalo.
11. **[oauth/callback.ts](api/_handlers/auth/oauth/callback.ts)**: `POST` — xác minh PKCE theo `state`, đổi `code` lấy profile từ Google (`exchangeGoogleProfile`) hoặc Zalo (`exchangeZaloProfile` qua Graph API hoặc Relay URL), xử lý rẽ nhánh `signin` (từ chối nếu chưa có tài khoản), `link` (gộp nhà cung cấp mới vào tài khoản), và `signup` (lưu `hsr_signup` yêu cầu tạo mật khẩu).
12. **[oauth/pending.ts](api/_handlers/auth/oauth/pending.ts)**: `GET` — trả lại thông tin profile OAuth đang chờ hoàn tất đăng ký từ `readOAuthSignupFlow`.

#### B.4. Các Handler Quản lý Tài khoản (`api/_handlers/accounts/`)
1. **[accounts/index.ts](api/_handlers/accounts/index.ts)**:
   - `GET`: Hợp nhất dữ liệu từ `auth.users`, `public.users`, `temporary_accounts`, `app_sessions` trả danh sách `accounts` và thống kê `summary`.
   - `POST`: Tạo đơn lẻ hoặc hàng loạt (`bulkItems` tối đa `100`) tài khoản thường/admin.
   - `PATCH`: Cập nhật `fullName`, `role`, `newPassword`, bật/tắt `isDisabled` (ban `876000h` + thu hồi phiên; chặn tự khóa chính mình).
   - `DELETE`: Xóa vĩnh viễn tài khoản (chặn tự xóa chính mình).
2. **[accounts/temp.ts](api/_handlers/accounts/temp.ts)**:
   - `GET`: Lấy danh sách tài khoản tạm thời kèm `status`, `activeSessionCount`, `accessTokenLinkPath`.
   - `POST`: Tạo 1 hoặc tối đa `100` tài khoản tạm thời; hỗ trợ gắn nhóm cũ hoặc tạo nhóm mới tại chỗ, tự sinh mật khẩu `HSR-...`, cấu hình bảo mật nâng cao và tùy chọn `preCreateSession`.
   - `PATCH`: Chỉnh sửa thông tin, chuyển nhóm, đổi lịch kích hoạt/hết hạn, thu hồi (`isRevoked`) và tự động thu hồi phiên đang mở khi cần.
   - `DELETE`: Xóa vĩnh viễn tài khoản tạm thời.
3. **[accounts/temp-groups.ts](api/_handlers/accounts/temp-groups.ts)**:
   - `GET`: Lấy danh sách nhóm cùng số lượng thành viên theo trạng thái.
   - `POST`: Tạo nhóm mới (kiểm tra trùng tên) và đồng bộ lịch cho `memberUserIds`.
   - `PATCH`: Cập nhật thông tin/lịch của nhóm, đồng bộ toàn bộ thành viên giữ lại và xóa vĩnh viễn thành viên bị gỡ khỏi nhóm.
   - `DELETE`: Xóa nhóm và xóa toàn bộ thành viên trong nhóm (mặc định `deleteMembers !== false`).
4. **[accounts/sessions.ts](api/_handlers/accounts/sessions.ts)**:
   - `GET`: Trả tối đa `100` phiên gần nhất trong `app_sessions`.
   - `POST`: Tạo sẵn phiên DB mới cho tài khoản tạm (`createDbSession`) và/hoặc trả link đăng nhập nhanh.
   - `DELETE`: Thu hồi 1 phiên (`sessionId`) hoặc toàn bộ phiên của tài khoản (`revokeAll: true`).

#### B.5. Các Handler Hòm thư Hỗ trợ (`api/_handlers/tickets/`)
1. **[tickets/index.ts](api/_handlers/tickets/index.ts)**:
   - `GET`: Trả danh sách ticket (Admin xem tất cả, Normal xem của mình) kèm `replies`, cờ `adminTouched` và thông tin `creator`.
   - `POST`: Tạo ticket mới với mã `TKT-<timestamp6>-<rand3>`.
   - `PATCH` / `DELETE`: Cho phép chủ sở hữu sửa/xóa khi `!adminTouched`, hoặc Admin thao tác bất kỳ lúc nào.
2. **[tickets/reply.ts](api/_handlers/tickets/reply.ts)**:
   - `POST`: Thêm phản hồi và tự động chuyển trạng thái ticket (`answered` khi Admin trả lời; `open` khi user phản hồi tiếp).
   - `PATCH` / `DELETE`: Sửa hoặc xóa phản hồi theo quyền hạn (`resolveAuthorizedReply`).
3. **[tickets/status.ts](api/_handlers/tickets/status.ts)**:
   - `POST`: Đổi trạng thái ticket (`open`, `in_progress`, `answered`, `closed`); user thường chỉ được đóng hoặc mở lại ticket của chính mình.

---

### C. Tầng Kiểu dữ liệu, Engine Vật lý & Đồ họa 3D (`src/types/`, `src/engine/`)

1. **[src/types/signalling.ts](src/types/signalling.ts)**:
   - Khai báo toàn bộ định nghĩa TypeScript cho mô phỏng: `SignalAspect`, `TrackId`, `ObstacleTrack`, `ObstacleType`, `BrakeMode`, `AutoAtpBrakeMode`, `TrackMode`, `DecelSource`, `ScenarioId`, `ObstacleItem`, `TrajectoryPoint`, `AlignmentGeometrySnapshot`, `SimulationState`, `BrakingMetrics`, `SignallingEvaluation`, `EventLogEntry`.
2. **[src/engine/alignment.ts](src/engine/alignment.ts)**:
   - Lưu hằng số kích thước tuyến (`MODEL_LENGTH_M = 3000`, `BLOCK_COUNT = 20`, `BLOCK_LENGTH_M = 150`, `TRAIN_LENGTH_M = 78`, `CROSSOVER_START_M = 330`, `CROSSOVER_END_M = 450`, `MAX_SPEED_KMH = 350`) và bộ tham số tiêu chuẩn **EN 13803:2017** (`GRAVITY_MS2`, `EN13803_CANT_CONSTANT = 11.8`, `EN13803_EFFECTIVE_GAUGE_MM = 1500`, `EN13803_NORMAL_MAX_CANT_MM = 160`, `EN13803_CANT_DEF_LIMIT_LE_300_MM = 153`, `EN13803_CANT_DEF_LIMIT_GT_300_MM = 100`, `EN13803_MAX_CANT_GRADIENT_MM_M = 2.25`, `EN13803_MAX_CANT_RATE_MM_S = 50`, `EN13803_MAX_CANT_DEF_RATE_MM_S = 55`, `EN13803_COMFORT_DECEL_MS2 = 0.85`).
   - Định nghĩa `HORIZONTAL_SEGMENTS` (12 phân đoạn thẳng, chuyển tiếp Clothoid và cung tròn cho 3 khúc cua `C1`: R=200 m, `C2`: R=450 m, `C3`: R=235 m) và hàm `evaluateVerticalProfileAt` (trắc dọc parabol khép kín lên đỉnh $+23.70\text{ m}$).
   - Khối IIFE `buildAlignmentLut` tích phân tọa độ mặt bằng theo bước `0.25 m` để tạo mảng `ALIGNMENT_LUT` gồm `3000` điểm, `CURVE_SUMMARIES` và `ALIGNMENT_BOUNDS`.
   - Cung cấp `computeEn13803CurveSpeedLimitKmh`, `getTrackSampleAt`, `getAlignmentLutPoints`, `evaluateEn13803At`.
3. **[src/engine/physics.ts](src/engine/physics.ts)**:
   - Hằng số động lực học (`KINEMATIC_METERS_PER_TRACK_M = 10`, `SERVICE_DECEL_MS2 = 1.1`, `EMERGENCY_DECEL_MS2 = 1.48`, `TRACTION_ACCEL_MS2 = 1.6`, `DRIVER_REACTION_SEC = 1.2`, `ATP_REACTION_SEC = 0.55`, `SAFE_STOP_BUFFER_M = 6`, `MIN_DANGER_THRESHOLD_M = 40`, `MIN_YELLOW_LEAD_M = 120`, `SIM_TIME_SCALE = 54`), `SENSOR_NODES` (`CB1..CB5`) và `SIGNAL_MASTS` (`S1..S5`).
   - Các hàm tính khoảng cách, bù dốc, nhìn trước và chuyển ray: `getSlopeCompensatedDecelMs2`, `getForwardDistanceM`, `computeBrakingMetrics`, `getTrackSampleForMode`, `getEn13803LookaheadCeilingKmh`, `getSensorForPosition`, `getProjectedTrackAt`, `crossoverEaseS`, `crossoverEaseSDeriv`, `getCrossoverGeometry`, `getTrainSampleTrackAtM`, `isObstacleOnProjectedRoute`, `getSpeedLimitsForDistanceM`.
   - Các hàm lõi điều khiển mô phỏng: `evaluateSignalling` (đánh giá trạng thái tín hiệu buồng lái, 5 cột đèn và cảm biến), `stepSimulation` / `stepSimulationSubstep` (tích phân chia bước con cập nhật vận tốc, vị trí, tự động hãm ATP, va chạm, bẻ ghi 450 m, lặp vòng 3000 m, vết `trailPoints`), `createIdleInitialState`, `createScenarioState` (3 kịch bản mẫu), và `getCorridorBrakingProfile` (tích phân ngược tạo đường cong giám sát hãm có bù độ dốc).
4. **[src/engine/train3dMesh.ts](src/engine/train3dMesh.ts)**:
   - Hàm `buildHsrTrain3DPrimitives` dựng đoàn tàu cao tốc 3 toa khớp nối (`coachSpecs`) + phần mũi thuôn 10 lát cắt (`noseLenM = 28`) theo tiết diện 8 điểm `COACH_PROFILE`, gồm cửa sổ kính, cửa hành khách màu vàng, giá chuyển hướng bánh xe, điều hòa nóc toa, cần tiếp điện hình thoi, màng cao su khớp nối và đèn pha đổi màu theo trạng thái phanh. Dùng `frameAt` để từng lát cắt uốn cong mượt theo đường ray và nghiêng theo siêu cao, kèm backface culling & chiếu sáng Lambertian.
5. **[src/engine/trackHardware3dMesh.ts](src/engine/trackHardware3dMesh.ts)**:
   - Hàm `buildTrackHardware3DPrimitives` dựng khối 3D cho:
     - `5` cụm cảm biến trên cả 2 ray (tấm đế thép, hộp bậc vàng, dốc tôn mạ kẽm, khung bảo vệ thép, cáp tín hiệu và đèn LED đỏ khi phát hiện vật cản).
     - `5` cột đèn tín hiệu 3 màu (bệ móng, trụ thép, tấm phản quang trắng, hộp đèn đen, 3 thấu kính bát giác Đỏ–Vàng–Xanh kèm mũ che nắng 3 mặt và chấm đèn phụ phía sau).
6. **[src/engine/obstacle3dMesh.ts](src/engine/obstacle3dMesh.ts)**:
   - Hàm `buildObstacle3DPrimitives` dựng hình hộp và kim tự tháp 4 mặt tạo mô hình 3D cho cây đổ (`emitTree`) và cụm đá sạt lở (`emitRock`), phóng đại tỷ lệ khi chắn cả 2 ray (`track === 'both'`) và đổi màu viền theo việc có nằm trên lộ trình tàu chạy hay không.

---

### D. Tầng Dịch vụ Client, Theme, Âm thanh & Ngôn ngữ (`src/lib/`, `src/i18n/`, `src/theme/`, `src/utils/`)

1. **[src/i18n/translations.ts](src/i18n/translations.ts)**:
   - Xuất đối tượng `VI_TEXT` và kiểu `TranslationPack` quản lý toàn bộ chuỗi giao diện tiếng Việt cho mô phỏng, bảng cảnh báo, kịch bản, phần cứng, biểu đồ hãm và màn hình loading.
2. **[src/lib/supabase.ts](src/lib/supabase.ts)**:
   - Khai báo `UserRole`, `AuthenticatedUserProfile`, lưu giữ token tạm trong RAM (`setInMemoryAccessToken`, `getAccessToken`), dọn key `localStorage` cũ (`clearLegacySupabaseLocalStorage`), gọi `/api/auth/session` (`verifySupabaseSession`) và `/api/auth/logout` (`signOutAll`).
3. **[src/lib/profileHelpers.ts](src/lib/profileHelpers.ts)**:
   - Chứa `compressImageFileToDataUrl` (cắt vuông và nén ảnh về `128×128 px` JPEG), `saveUserProfile`, `unlinkUserProvider`, `startUserAccountLink`.
4. **[src/theme/antdTheme.ts](src/theme/antdTheme.ts)**:
   - Hàm `getAntdTheme(isDark)` trả về cấu hình Ant Design `ThemeConfig` sử dụng font `Be Vietnam Pro`, màu chủ đạo `#282460` (Light mode) và `#F69322` (Dark mode).
5. **[src/utils/audioAlert.ts](src/utils/audioAlert.ts)**:
   - Hàm `playSignallingTone(aspect, enabled)` sử dụng Web Audio API (`AudioContext`, `OscillatorNode`, `GainNode`) phát âm cảnh báo buồng lái ATP khi tín hiệu chuyển cấp.

---

### E. Giao diện, Thành phần React & Vanilla Views (`src/`)

1. **[src/main.tsx](src/main.tsx)** & **[src/vite-env.d.ts](src/vite-env.d.ts)**:
   - `main.tsx` nạp `global.css` và render `<App />` trong `<StrictMode>`; `vite-env.d.ts` khai báo kiểu `vite/client`.
2. **[src/App.tsx](src/App.tsx)**:
   - Thành phần gốc `App` điều phối định tuyến (`resolveRouteMode`), kiểm tra phiên (`syncSession`), chuyển hướng bắt buộc đăng nhập (`/auth`), quản lý `LoadingScreen` (tiền tải logo, nền UTT, web fonts và `LazyBrakingCurveCard` với độ trễ mượt tối thiểu `1600 ms`), `RootErrorBoundary` và `ConfigProvider`.
   - `DashboardContent` quản lý `SimulationState`, vòng lặp `requestAnimationFrame` gọi `stepSimulation`, ghi `EventLogEntry` khi đổi tín hiệu/va chạm/chuyển ray/phanh/giảm tốc cua, xử lý thao tác vật cản và luồng Web Serial (`handleConnectSerial`, `handleDisconnectSerial`).
   - `AuthRouteHost` và `TicketsRouteHost` gắn các view Vanilla TS vào DOM React qua `useEffect`.
3. **[src/components/TopControlBar.tsx](src/components/TopControlBar.tsx)**:
   - Thanh điều hướng dính trên cùng (`sticky`): Logo UTT theo theme, tiêu đề ứng dụng, cụm nút Play/Pause, Reset, Âm thanh, Phần cứng, và menu thả xuống tài khoản (Hòm thư, Quản lý tài khoản/Tài khoản tạm nếu là Admin, Chỉnh sửa hồ sơ, Sáng/Tối, Đăng xuất).
4. **[src/components/SimulationHudPanel.tsx](src/components/SimulationHudPanel.tsx)**:
   - Hiển thị thanh `Alert` trạng thái kèm hiệu ứng nhấp nháy `hsr-danger-pulse`, nút Hãm thường/Hãm khẩn cấp/Nhả phanh, đồng hồ tốc độ SVG `SpeedometerGauge`, 8 ô chỉ số vận hành và khối **Bảng cảnh báo** cột đèn 3 màu.
5. **[src/components/TrackSchematicPanel.tsx](src/components/TrackSchematicPanel.tsx)**:
   - Thành phần hiển thị sơ đồ 2D cho cả 2 chế độ Đường thẳng (`1600×290`) và Đường cong (`860×512`) với 20 khối `Đ1–Đ20`, vùng hãm, ghi chữ X bấm đổi trực tiếp, 5 cảm biến, 5 cột đèn, kéo-thả tàu và vật cản, mở Modal `Cấu hình tàu` & `Danh sách vật cản`, kích hoạt `ObstacleRadialMenu`, và bố cục 2 cột tích hợp `ElevationProfileChart` + `Topology3DView` ở chế độ Đường cong.
6. **[src/components/ObstacleRadialMenu.tsx](src/components/ObstacleRadialMenu.tsx)**:
   - Menu hình quạt tròn 3 rẻ quạt (`tree`, `rock`, `delete`) + nút Hủy ở tâm, render bằng `createPortal` với `backdrop-filter` kính mờ và hoạt ảnh CSS bung/thu mượt mà.
7. **[src/components/ElevationProfileChart.tsx](src/components/ElevationProfileChart.tsx)**:
   - Biểu đồ miền `ApexCharts` thể hiện trắc dọc cao độ `0–3000 m`, đánh dấu 3 vùng cong và nhãn độ dốc, dùng `syncLiveElevationOverlay` cập nhật trực tiếp biểu tượng tàu nghiêng theo độ dốc trên SVG.
8. **[src/components/Topology3DView.tsx](src/components/Topology3DView.tsx)**:
   - Chứa `Topology3DScene` (chế độ `preview` và `detail` trong Modal) dựng lưới địa hình `TERRAIN_GRID` (`32×22`), đường đồng mức `CONTOUR_LEVELS`, thành lát cắt, cầu cạn/trụ cầu, nền đá ba-lát nghiêng siêu cao, tà vẹt, 4 thanh ray, bộ ghi chữ X (lưỡi ghi động, thanh giằng, ray hộ bánh, đèn mô-tơ ghi), ghép các primitive từ `obstacle3dMesh.ts`, `trackHardware3dMesh.ts`, `train3dMesh.ts`, sắp xếp theo chiều sâu và vẽ trên `<canvas>` tại ~30 FPS, hỗ trợ xoay chuột, cuộn zoom, `WASD/E/Q/Shift` và khóa camera **Theo tàu**.
9. **[src/components/ControlDeckPanel.tsx](src/components/ControlDeckPanel.tsx)**:
   - Trình bày 3 kịch bản mẫu, thẻ cấu hình **Tự động hãm** (Modal chọn chế độ `service` / `emergency`) và công tắc **Chạy tuần hoàn**.
10. **[src/components/BrakingCurveCard.tsx](src/components/BrakingCurveCard.tsx)**:
    - Biểu đồ `ApexCharts` vẽ 4 đường giám sát và quỹ đạo tàu chạy kèm vùng tô Đèn cam, Đèn đỏ, vùng Sau vật cản kẻ sọc chéo (`syncHatchPattern`), cập nhật chấm tàu tức thời (`syncLiveTrainDot`) và dùng `_replaceSeries` giữ nguyên vùng zoom, kèm Modal xem trước và tải **PNG / SVG / CSV**.
11. **[src/components/EventLogPanel.tsx](src/components/EventLogPanel.tsx)**:
    - Bảng Ant Design `Table` liệt kê nhật ký sự kiện phân trang 5 dòng/trang và nút xóa nhật ký.
12. **[src/components/HardwareDrawer.tsx](src/components/HardwareDrawer.tsx)**:
    - Ngăn kéo bên phải kết nối/ngắt kết nối Web Serial (`115200`), hiển thị trạng thái đèn GPIO mô hình và khối dữ liệu JSON `livePayload` thời gian thực.
13. **[src/components/LoadingScreen.tsx](src/components/LoadingScreen.tsx)**:
    - Màn hình khởi tạo kính mờ toàn màn hình trên nền phác họa khuôn viên UTT (`/utt-sketch-bg.jpg`), logo UTT và thanh tiến trình `%`.
14. **[src/components/AntdEditProfileModal.tsx](src/components/AntdEditProfileModal.tsx)**:
    - Modal cập nhật tên hiển thị, ảnh đại diện (tải lên/nén hoặc dán URL) và quản lý liên kết/hủy liên kết Google & Zalo.
15. **[src/components/AccountsManagementPage.tsx](src/components/AccountsManagementPage.tsx)**:
    - Trang quản trị tài khoản (`/accounts` và `/accounts/temp`) cho Admin: thống kê tổng quan, tìm kiếm & lọc, giao diện bảng Desktop / thẻ Mobile, Modal tạo/sửa tài khoản thường, Modal tạo/sửa tài khoản tạm thời, Modal tạo/sửa Nhóm tài khoản tạm thời, Modal tạo hàng loạt (`Bulk Create`) tự động hoặc dán danh sách + xuất CSV, hiển thị link kích hoạt nhanh và Drawer quản lý/thu hồi từng phiên đăng nhập.
16. **[src/auth/mountAuthView.ts](src/auth/mountAuthView.ts)** & **[src/auth/auth.css](src/auth/auth.css)**:
    - Giao diện xác thực Vanilla TS (`/auth` và `/auth/callback`): đăng nhập mật khẩu hoặc Google/Zalo OAuth, đăng ký 3 bước, xử lý callback chống gọi trùng (`inflightCallbackRequests`), và tự kích hoạt phiên qua `?temp_token=...`.
17. **[src/ticket/mountTicketsView.ts](src/ticket/mountTicketsView.ts)** & **[src/ticket/tickets.css](src/ticket/tickets.css)**:
    - Giao diện Hòm thư hỗ trợ Vanilla TS (`/tickets`) hỗ trợ Light/Dark mode và Mobile responsive: lọc theo trạng thái, danh sách yêu cầu, chi tiết trao đổi & phản hồi, menu kebab sửa/xóa, các modal tạo/sửa/xóa, chỉnh sửa hồ sơ và popup thông tin người gửi.
18. **[src/styles/global.css](src/styles/global.css)**:
    - Khai báo stylesheet toàn cục: font `Be Vietnam Pro`, `.hsr-tabular`, animation `hsrDangerPulse`, style công cụ ApexCharts, bố cục responsive cho topbar/nội dung chính và các keyframe animation cho `ObstacleRadialMenu`.
