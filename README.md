# Thiệp online + "Thiệp trong 24 giờ qua"

## Chạy
```
node server.js        # cần Node 18 trở lên, không phải cài gói nào
```
Mở http://localhost:3000. Thiệp được lưu trong `data/cards.json` (tự tạo) và tự xoá sau 24 giờ.

Biến môi trường tuỳ chọn: `DAILY_LIMIT` (số thiệp mỗi người đăng được trong 24 giờ, mặc định 4), `UNLOCK_PW` (mật mã mở khoá ô nhập tên/ngày sinh, mặc định `123456`, **nên đổi**; mật mã chỉ nằm ở máy chủ, không có trong trang web), `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (lưu bền, xem phần Đưa lên Render), `PORT`, `HOST`, `DATA_DIR`, `CARD_TTL_HOURS` (mặc định 24), `TRUST_PROXY=1` (đặt khi chạy sau nginx, Cloudflare hoặc Render để giới hạn tốc độ theo IP), `PROXY_HOPS=2` (tuỳ chọn, chống giả mạo IP; xem ghi chú bên dưới).

## Cách hoạt động
- **Trình phát nhạc ở cuối trang chủ**: bấm vào để mở, chọn bài, tự chuyển bài khi hết, có phát/tạm dừng, bài trước/sau, tua, âm lượng, tắt tiếng, ngẫu nhiên, lặp lại (tắt · cả danh sách · một bài). Danh sách bài nằm ở hằng `MPL` trong `index.html`; thêm bài mới thì bỏ file `.mp3` cạnh `index.html` (server chỉ phục vụ file `.mp3` nằm cạnh `server.js`) rồi thêm một dòng vào `MPL`. Hiện có 21 bài (3 bài đầu và 18 bài thêm sau, tên file khớp với tên bài không dấu); mỗi bài chỉ dài khoảng 18 đến 35 giây vì tách từ clip ngắn (đã cắt đoạn "tút tút" cuối của TikTok; riêng `Phiasauem.mp3` vốn không có).
- **Hồi tưởng & tri ân** (mục ở trang chủ, không bắt buộc): chọn *Hồi tưởng* (nhớ về người đã lâu không gặp, có thể điền ngày quen nhau và lần cuối gặp) hoặc *Tri ân* (cảm ơn người đã đồng hành), thêm một kỷ niệm nếu muốn. Tờ giấy chúc có thêm đoạn về thời gian đã qua, hoài niệm hoặc lời cảm ơn, rồi lời chúc để cùng bước tiếp. Mục tiêu (*Gửi cho*): bản thân, người yêu, người xưa cũ, cha, mẹ, bạn bè, anh, chị, em, gia đình, hàng xóm (còn bố mẹ, thầy cô, đồng nghiệp), cách xưng hô đổi theo mục tiêu. Chọn *Không* thì thiệp giữ nguyên như cũ. Thông tin đi theo link (`mm`, `qn`, `ls`, `kn`), mã QR và thiệp đăng trong 24 giờ.
- **Hộp hỏi sau lời chúc cuối**: khi thiệp gõ xong lời chúc cuối, ở phần dưới màn hình (chỗ bàn trống dưới tờ giấy) hiện câu *"Bạn có muốn đăng thiệp này trong vòng 24 giờ không?"* với 3 lựa chọn: **Có, có mật khẩu** (nhập 4–32 ký tự, có nút Hiện/Ẩn), **Có, không mật khẩu** (công khai) và **Từ chối**. Hộp này chỉ hiện cho người tạo thiệp (người mở bằng link không thấy), chỉ khi web chạy cùng máy chủ, và bị ẩn trong chế độ quay màn hình (chạm 2 lần để hiện lại nút thì hộp hiện lại nếu chưa trả lời).
- **Lấy link**: nút nằm ở màn hình mở thiệp (màn "Một tấm thiệp dành riêng cho …", hiện khi mở thiệp từ link hoặc từ danh sách 24 giờ), không còn ở trang chủ. Bấm để hiện link, Sao chép, Chia sẻ, Mã QR.
- **Chế độ quay màn hình** (nút tròn góc trên bên phải) chỉ ẩn nút, **không chạy lại thiệp từ đầu** nữa. Muốn chạy lại từ đầu thì bấm biểu tượng bút chì rồi *Chạy lại*.
- Ngoài ra vẫn có cách đăng cũ ở trang chủ và nút đăng trên thanh nút: chọn **Công khai**, **Đặt mật khẩu để xem** hoặc **Không đăng** (từ chối đăng), rồi bấm **Đăng thiệp**. Cụ thể: sau khi tạo thiệp, người dùng chọn **Công khai**, **Đặt mật khẩu để xem** hoặc **Không đăng** (từ chối đăng), rồi bấm **Đăng thiệp**. Không bấm thì thiệp cũng không được đăng.
- Khi chưa mở khoá, thiệp đăng vẫn là thiệp mẫu Ngọc Khánh. Thiệp mở từ link của người khác (chưa mở khoá) không đăng được.
- Danh sách chỉ hiện dịp, tên người nhận (thiệp công khai) và thời gian. Thiệp có mật khẩu hiện "riêng tư", **không lộ tên**.
- Mật khẩu được băm bằng scrypt, không lưu dạng chữ thường. Nhập sai bao nhiêu lần cũng được, không bị khoá (đặt `PW_TRIES=N` nếu muốn tạm khoá 10 phút sau N lần sai).
- **Mỗi người chỉ đăng được 4 thiệp trong 24 giờ** (đếm theo IP, tính cuốn chiếu: đăng đủ 4 thiệp thì chờ đến khi thiệp cũ nhất đủ 24 giờ). Hết lượt, web báo "Bạn đã đăng đủ 4 thiệp trong 24 giờ qua, thử lại sau …". Thiệp lỗi hoặc bị từ chối không tốn lượt. Đổi số lượt bằng biến `DAILY_LIMIT` (đặt `0` để bỏ giới hạn). Nhiều người dùng chung một mạng wifi (lớp học, cơ quan) sẽ dùng chung 4 lượt này, nên tăng lên, ví dụ `DAILY_LIMIT=40`. Hạn mức được lưu cùng nơi lưu thiệp (Upstash thì bền qua các lần Render ngủ/khởi động lại), máy chủ chỉ lưu bản băm của IP. Vì đếm theo IP nên đổi sang mạng khác (wifi sang 4G) thì được tính là người khác. Biến `POST_LIMIT` (10 thiệp/giờ) cũ đã bỏ, thay bằng `DAILY_LIMIT`. Tối đa 500 thiệp cùng lúc trong danh sách.
- **Nhiều người có thể đăng thiệp giống nhau**, kể cả thiệp mẫu Ngọc Khánh hoặc trùng tên. Máy chủ không còn gộp thiệp trùng, mỗi lần đăng là một dòng riêng trong danh sách. Riêng trên cùng một trình duyệt, web không hỏi lại với cùng một thiệp đã đăng hoặc đã từ chối.
- Mật mã mở khoá cũng không giới hạn số lần nhập (cùng biến `PW_TRIES`).
- Ai cũng đăng được, không cần mở khoá. Sau khi tạo thiệp (bấm *Mở thiệp*), nút **Đăng thiệp** mới hiện ra; thiệp chỉ được đăng khi bấm nút này (không tự đăng nữa). Sửa lại nội dung thì nút ẩn đi cho tới khi tạo lại thiệp.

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
Render nối thêm IP vào cuối `X-Forwarded-For` nhưng không xoá phần người dùng tự gửi, nên với `TRUST_PROXY=1` đơn thuần một người cố tình (dùng công cụ gửi request tay, không phải bấm trên web) có thể giả IP để vượt giới hạn `DAILY_LIMIT`. Nếu cần chặn việc này, thêm biến `PROXY_HOPS=2` (theo thảo luận trên cộng đồng Render, IP thật nằm ở vị trí thứ 2 từ phải sang). Mình chưa kiểm tra trên Render thật, nên nếu đặt biến này mà thấy mọi người cùng bị giới hạn chung thì xoá biến đi.
