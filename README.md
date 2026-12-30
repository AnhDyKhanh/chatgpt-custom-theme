# ChatGPT Custom Theme

> Unofficial community project. Not affiliated with or endorsed by OpenAI.
> ChatGPT is a trademark of OpenAI. Use at your own risk; app updates may
> break the theme until it is updated.

Tùy chỉnh ChatGPT Desktop trên Windows bằng CSS và JavaScript trong profile riêng. Không sửa tệp cài đặt ChatGPT. Cần lệnh `chatgpt-desktop.exe` và Node.js từ 22.4. Không cần cài thư viện để chạy.

## Chạy nhanh

Nhấp đúp `chatgpt-theme.cmd` hoặc dùng PowerShell trong thư mục dự án.

| Lệnh | Tác dụng |
| --- | --- |
| `.\chatgpt-theme.cmd --install` | Tạo shortcut **ChatGPT Custom Theme** trong Start Menu và chạy ngay |
| `.\chatgpt-theme.cmd --start` | Mở hoặc kết nối lại profile riêng, chạy trình theo dõi nền |
| `.\chatgpt-theme.cmd --stop` | Dừng theo dõi, gỡ giao diện khỏi cửa sổ đang mở, giữ ChatGPT chạy |
| `.\chatgpt-theme.cmd --uninstall` | Dừng và xóa shortcut của dự án, giữ profile và cấu hình |

Giữ nguyên vị trí thư mục dự án khi sử dụng shortcut. Không tự khởi động cùng Windows. Dùng `npm start` để chạy ở terminal, nhấn Ctrl+C để dừng.

## Tùy chỉnh

1. Mở cửa sổ bằng launcher hoặc shortcut **ChatGPT Custom Theme**. Profile riêng có thể yêu cầu đăng nhập lần đầu.
2. Vào **Settings → Appearance → Custom theme**, ngay dưới hàng **Theme**. Bật **Enable custom theme**. **Ctrl+Alt+T** mở hoặc đóng các tùy chọn ngay trong Appearance hoặc mở bảng riêng ở màn hình khác.
3. Chọn **Dark**, **Light** hoặc **Custom**. Ở Custom, bật hình nền rồi chọn ảnh PNG/JPG/WebP hoặc video MP4/WebM tối đa 50 MB. Ảnh được thu nhỏ còn tối đa 2560 px và lưu WebP. Video lặp, tắt tiếng và tạm dừng khi cửa sổ bị ẩn. Khả năng phát phụ thuộc codec.
4. Điều chỉnh blur 0–16 px, độ tối 15–92% và độ đậm bảng 20–100%. Tắt **Match colors to image** để tự chọn màu nhấn. Tắt hình nền vẫn giữ các tệp. **Reset** xóa hình nền đã lưu của theme sau khi xác nhận và trở về chế độ Tối.

Thay đổi được áp dụng ngay và đồng bộ giữa các cửa sổ cùng profile. Trình theo dõi tự gắn lại khi tải lại hoặc mở thêm cửa sổ. Ngôn ngữ tùy chọn theo thuộc tính `lang` của ứng dụng, hỗ trợ tiếng Anh và tiếng Việt.

## Dữ liệu và giới hạn

Profile mặc định nằm tại `%LOCALAPPDATA%\ChatGPT-Custom-Theme\Profile`. Cấu hình dùng localStorage, tệp nền dùng IndexedDB. Có thể dùng biến môi trường `CHATGPT_THEME_HOME` trỏ đến thư mục thử nghiệm riêng chứa thư mục con `Profile`. Dùng cùng giá trị cho cả lệnh chạy và dừng.

Launcher xác thực mã phiên trong `DevToolsActivePort` trên 127.0.0.1 và chỉ gắn theme vào trang `app://-/` của Desktop. CDP cho phép chương trình cục bộ điều khiển phiên này. Chỉ dùng trên máy tin cậy, không chuyển tiếp cổng. **Stop và uninstall không đóng cổng CDP**. Thoát hẳn phiên ChatGPT của theme, kể cả biểu tượng ở khay hệ thống, để đóng cổng.

Đây là tùy biến không chính thức. Nếu ChatGPT thay đổi bố cục, dùng Ctrl+Alt+T. Bộ lấy màu và hai preset có nguồn từ Antigravity Custom Theme theo giấy phép MIT trong LICENSE.

## Kiểm thử

Chạy `npm install --no-package-lock` rồi `npm test`. jsdom chỉ dùng cho kiểm thử. Bộ test tự động không mở ChatGPT. Kiểm tra riêng trên ứng dụng thật cho việc hiển thị, phát video, đồng bộ giữa các cửa sổ và khởi động lại.
