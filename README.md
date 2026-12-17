# Thiệp online + "Thiệp trong 24 giờ qua"

## Chạy
```
node server.js        # cần Node 18 trở lên, không phải cài gói nào
```
Mở http://localhost:3000. Thiệp được lưu trong `data/cards.json` (tự tạo) và tự xoá sau 24 giờ.

Biến môi trường tuỳ chọn: `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (lưu bền, xem phần Đưa lên Render), `PORT`, `HOST`, `DATA_DIR`, `CARD_TTL_HOURS` (mặc định 24), `TRUST_PROXY=1` (đặt khi chạy sau nginx hoặc Cloudflare để giới hạn tốc độ theo đúng IP).

## Cách hoạt động
- Người tạo thiệp chọn: **Công khai**, **Đặt mật khẩu để xem**, hoặc **Không đăng**.
- Danh sách chỉ hiện dịp, tên người nhận (thiệp công khai) và thời gian. Thiệp có mật khẩu hiện "riêng tư", **không lộ tên**.
- Mật khẩu được băm bằng scrypt, không lưu dạng chữ thường. Nhập sai 5 lần thì bị khoá 10 phút (theo IP và thiệp).
- Mỗi IP đăng tối đa 10 thiệp/giờ, tối đa 500 thiệp cùng lúc.
- Thiệp mẫu (chưa mở khoá) không được đăng vào danh sách.

## Lưu ý
- Mật khẩu chỉ bảo vệ việc xem **từ danh sách**. Link người tạo gửi trực tiếp (có tên, lời nhắn trong link) vẫn mở bình thường.
- Chạy `index.html` trực tiếp từ file hoặc trên hosting tĩnh (GitHub Pages, Netlify...) thì mục này tự ẩn, phần còn lại của thiệp vẫn dùng bình thường.
- Nên chạy sau HTTPS, vì mật khẩu xem thiệp được gửi lên máy chủ.

## Đưa lên Render (làm hoàn toàn trên điện thoại)
1. **GitHub**: tạo repo mới, chọn *Add file → Upload files*, tải lên toàn bộ tệp (để ở gốc repo, không bọc trong thư mục).
2. **Upstash (lưu thiệp không bị mất, miễn phí)**: đăng ký upstash.com, tạo một Redis database (chọn vùng gần nhất, ví dụ Singapore). Trong tab *REST API* chép `UPSTASH_REDIS_REST_URL` và `UPSTASH_REDIS_REST_TOKEN`.
3. **Render**: *New → Blueprint* (đọc `render.yaml`) hoặc *New → Web Service* với Start Command `node server.js`. Dán hai biến Upstash ở bước 2 và đặt `TRUST_PROXY=1`.
4. Mở link `.onrender.com` được cấp. Dòng log đầu tiên sẽ ghi "nơi lưu: Upstash Redis".

Không có hai biến Upstash thì thiệp lưu ở tệp trên đĩa của Render, mà đĩa gói Free bị xoá mỗi lần khởi động lại hoặc deploy lại.

### Chống "ngủ" (gói Free)
Render Free ngủ sau ~15 phút không ai vào. Tạo monitor miễn phí ở uptimerobot.com, loại HTTP(s), địa chỉ `https://<tên-của-bạn>.onrender.com/api/health`, chu kỳ 5 phút.
