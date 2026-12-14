# Luyện Nghe Speaking (10 Chủ Đề)

Trang web tĩnh (static web app) giúp luyện nghe và luyện nói (shadowing) tiếng Anh theo 10 chủ đề Speaking, tối ưu cho cả điện thoại và máy tính.

## Tính năng chính
- **Đầy đủ 10 chủ đề Speaking** với cấu trúc rõ ràng (Mở bài, 4 ý chính, Kết bài) và in đậm từ khóa quan trọng.
- **Giọng đọc AI tự nhiên (MP3 thật)**: hỗ trợ chuyển đổi 2 giọng **US Nam (Andrew)** và **UK Nữ (Sonia)**, chạy mượt trên iPhone Safari & Android Chrome.
- **Highlight theo từng câu (Karaoke Sync)**: chạm vào bất kỳ câu nào để nghe lại ngay câu đó.
- **Điều chỉnh tốc độ linh hoạt**: các mức nhanh `0.6x` → `1.5x` và tinh chỉnh `±0.05x` (từ `0.50x` đến `2.00x`).
- **Chế độ lặp**: Tắt lặp / Lặp câu / Lặp bài / Tự chuyển bài.
- **Chế độ Ẩn chữ (Làm mờ)**: giúp luyện nghe chủ động, chạm vào từng câu mờ để xem đáp án.
- **Tăng/giảm cỡ chữ, chế độ Sáng/Tối, đánh dấu chủ đề đã luyện** (tự lưu trên trình duyệt).

## Chạy cục bộ
Mở bằng bất kỳ static server nào:
```bash
npx serve .
```

## Tạo lại file âm thanh (nếu sửa nội dung trong `scripts/topics-source.json`)
```bash
npm install
node scripts/generate-audio.js
```
