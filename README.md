# Thiệp online + "Thiệp trong 24 giờ qua"

## Chạy
```
node server.js        # cần Node 18 trở lên, không phải cài gói nào
```
Mở http://localhost:3000. Thiệp được lưu trong `data/cards.json` (tự tạo) và tự xoá sau 24 giờ.

Biến môi trường tuỳ chọn: `UNLOCK_PW` (mật mã mở khoá ô nhập tên/ngày sinh, mặc định `123456`, **nên đổi**; mật mã chỉ nằm ở máy chủ, không có trong trang web), `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (lưu bền, xem phần Đưa lên Render), `PORT`, `HOST`, `DATA_DIR`, `CARD_TTL_HOURS` (mặc định 24), `TRUST_PROXY=1` (đặt khi chạy sau nginx, Cloudflare hoặc Render để giới hạn tốc độ theo IP), `PROXY_HOPS=2` (tuỳ chọn, chống giả mạo IP; xem ghi chú bên dưới).

## Cách hoạt động
- Sau khi tạo thiệp, người dùng chọn **Công khai**, **Đặt mật khẩu để xem** hoặc **Không đăng** (từ chối đăng), rồi bấm **Đăng thiệp**. Không bấm thì thiệp cũng không được đăng.
- Khi chưa mở khoá, thiệp đăng vẫn là thiệp mẫu Ngọc Khánh. Thiệp mở từ link của người khác (chưa mở khoá) không đăng được.
- Danh sách chỉ hiện dịp, tên người nhận (thiệp công khai) và thời gian. Thiệp có mật khẩu hiện "riêng tư", **không lộ tên**.
- Mật khẩu được băm bằng scrypt, không lưu dạng chữ thường. Nhập sai bao nhiêu lần cũng được, không bị khoá (đặt `PW_TRIES=N` nếu muốn tạm khoá 10 phút sau N lần sai).
- Mỗi IP đăng tối đa 10 thiệp/giờ, tối đa 500 thiệp cùng lúc. Thiệp công khai giống hệt một thiệp đang có trong danh sách thì không thêm bản sao.
- Mật mã mở khoá cũng không giới hạn số lần nhập (cùng biến `PW_TRIES`).
- Ai cũng đăng được, không cần mở khoá. Sau khi tạo thiệp (bấm *Mở thiệp* hoặc *Lấy link*), nút **Đăng thiệp** mới hiện ra; thiệp chỉ được đăng khi bấm nút này (không tự đăng nữa). Sửa lại nội dung thì nút ẩn đi cho tới khi tạo lại thiệp.

## Lưu ý
- Mật khẩu chỉ bảo vệ việc xem **từ danh sách**. Link người tạo gửi trực tiếp (có tên, lời nhắn trong link) vẫn mở bình thường.
- Chạy `index.html` trực tiếp từ file hoặc trên hosting tĩnh (GitHub Pages, Netlify...) thì mục danh sách tự ẩn và **không mở khoá được** (vì mật mã do máy chủ kiểm tra); phần còn lại của thiệp, gồm thiệp mẫu và thiệp mở bằng link, vẫn dùng bình thường.
- Nên chạy sau HTTPS, vì mật khẩu xem thiệp được gửi lên máy chủ.

## Đưa lên Render (làm hoàn toàn trên điện thoại)
1. **GitHub**: tạo repo mới, chọn *Add file → Upload files*, tải lên toàn bộ tệp (để ở gốc repo, không bọc trong thư mục).
2. **Upstash (lưu thiệp không bị mất, miễn phí)**: đăng ký upstash.com, tạo một Redis database (chọn vùng gần nhất, ví dụ Singapore). Trong tab *REST API* chép `UPSTASH_REDIS_REST_URL` và `UPSTASH_REDIS_REST_TOKEN`.
3. **Render**: *New → Blueprint* (đọc `render.yaml`) hoặc *New → Web Service* với Start Command `node server.js`. Dán hai biến Upstash ở bước 2 và đặt `TRUST_PROXY=1`.
4. Mở link `.onrender.com` được cấp. Dòng log đầu tiên sẽ ghi "nơi lưu: Upstash Redis".

Không có hai biến Upstash thì thiệp lưu ở tệp trên đĩa của Render, mà đĩa gói Free bị xoá mỗi lần khởi động lại hoặc deploy lại.

### Chống "ngủ" (gói Free)
Render Free ngủ sau ~15 phút không ai vào. Tạo monitor miễn phí ở uptimerobot.com, loại HTTP(s), địa chỉ `https://<tên-của-bạn>.onrender.com/api/health`, chu kỳ 5 phút.

### Ghi chú về giới hạn tốc độ trên Render
Render nối thêm IP vào cuối `X-Forwarded-For` nhưng không xoá phần người dùng tự gửi, nên với `TRUST_PROXY=1` đơn thuần một người cố tình có thể giả IP để vượt giới hạn 10 thiệp/giờ. Nếu cần chặn việc này, thêm biến `PROXY_HOPS=2` (theo thảo luận trên cộng đồng Render, IP thật nằm ở vị trí thứ 2 từ phải sang). Mình chưa kiểm tra trên Render thật, nên nếu đặt biến này mà thấy mọi người cùng bị giới hạn chung thì xoá biến đi.
