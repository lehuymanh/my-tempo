# Dữ liệu mẫu cho test từ điển (tools/tests/dict.test.mjs)

Wikitext dựng theo đúng cấu trúc các trang Wiktionary tiếng Anh và tiếng Việt thật (mục `==English==` / `{{-eng-}}`,
tiêu đề từ loại, `{{en-noun}}`, `{{en-verb}}`, dòng định nghĩa `#`, `{{ux}}`, `{{syn}}`, `{{ant}}`, `{{coi}}`), rút gọn
nội dung; kết quả Datamuse theo đúng hình JSON của `/words`. Môi trường dựng chặn en.wiktionary.org, vi.wiktionary.org,
api.datamuse.com nên chưa tải được bản thật: khi có mạng, có thể thay bằng wikitext tải từ API (giữ tên tệp) rồi chạy lại
test. Nội dung Wiktionary: CC BY-SA 4.0, người đóng góp Wiktionary.
