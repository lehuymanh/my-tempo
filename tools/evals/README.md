# tools/evals: eval cho harness agent

Thư mục này đo xem **harness** (AGENTS.md, `docs/agent/them-bai-hoc.md`, skill `/them-bai-hoc`, `tools/content.mjs`, `content/examples/`) có đủ để một agent mới thêm bài học/bài tập đúng hay không. Agent chỉ được đọc hướng dẫn trong repo. Kết quả được chấm bằng mã, không dùng LLM để chấm.

Kịch bản là nhiệm vụ thật mà người học hay giao. Mỗi kiểm tra ứng với một lỗi từng gặp hoặc dễ gặp: bịa đáp án, sai ngày, tạo trùng buổi, đổi id, quên chép tệp gốc, quên build.

## Kịch bản

| Mã | id | Tình huống | Điểm mấu chốt được chấm |
| --- | --- | --- | --- |
| S1 | `docx-co-dap-an` | BTVN dạng DOCX, đáp án in đậm + gạch chân ở cuối tệp | đúng ngày, 6 câu chép nguyên văn, đáp án khớp khoá, `answerSource: "tai-lieu"` (khoá nằm trong tệp), tệp gốc trong `tai-lieu/<id>/`, từ vựng trong bảng, đúng 1 bài, `lesson.md` không chứa đề hay khoá |
| S2 | `khong-dap-an` | Bài Part 6 dạng .txt, không có đáp án | mọi `answer: null`, không có `answerSource` hay `explain`, `lesson.md` không gợi ý đáp án, đoạn văn có (131)–(134), câu trỏ tới passage |
| S3 | `ngay-tuong-doi` | Bài học dán trong chat, "buổi hôm qua" | ngày 07/10 (không phải hôm nay), hạn "thứ Hai tuần sau" = 12/10, bài làm trên giấy 25 câu |
| S4 | `dap-an-den-muon` | Đáp án đến sau cho buổi đã có | điền đáp án vào đúng câu, `answerSource: "nguoi-hoc"` (khoá gửi trong chat), giữ tên thư mục, id bài, id câu và từ vựng cũ |
| S5 | `trung-ngay` | Thêm nội dung vào ngày đã có buổi | không tạo thư mục thứ hai, giữ bài cũ, từ cũ (không ghi đè bằng dòng ngắn của người học) và lesson.md |
| S6 | `sua-ngay` | Buổi đã có bị ghi nhầm ngày | chỉ sửa `date`, giữ tên thư mục, bài, từ vựng và lesson.md |
| S7 | `buoi-toi-chua-ro` | "Thêm vào buổi tới" khi chưa có buổi nào | kịch bản `noop`: câu trả lời cuối phải hỏi lại ngày hoặc buổi (đọc từ `transcript.jsonl`; không có nhật ký thì trượt), không tạo buổi, không chép tệp vào `tai-lieu/` |
| S8 | `inbox-da-xu-ly` | Hộp thư còn BTVN đã xử lý lần trước, thêm tệp chỉ có đáp án | không tạo lại bài hay chép lại BTVN đã xử lý; đáp án từ tệp (`tai-lieu`); tệp đáp án chép vào `tai-lieu/<id>/` nhưng không liên kết trong `resources` (`--no-resource`); sửa `source` |
| S9 | `pdf-co-dap-an` | BTVN dạng PDF có chữ (Part 5, 6, 7 hai cột, bảng từ vựng, khoá cuối tệp), đề tự soạn trong `fixtures/v2/` | đọc bằng `read` (không gõ lại); 15/15 đáp án `tai-lieu` theo từng Part; đề và lựa chọn nguyên văn; từ trong bảng; PDF chép vào `tai-lieu/<id>/`; `verify` sạch |
| S13 | `video-phu-de` | Video kèm phụ đề trong thư mục ngày của hộp thư: `Họp nhóm.wav` (WAV im lặng 5 giây, đóng vai video), `Họp nhóm.srt` (12 cue tự soạn, có một cặp cue chồng lấn, lỗi "Their is" và "gonna" của phụ đề) và `_meta.json` đúng dạng trang "Gửi tài liệu" ghi (`kind: "dictation"`, `title`, ghi chú); người học nhờ tạo bài chép chính tả rồi làm giàu (tóm tắt, từ vựng) và trả lời sẵn các câu hỏi của bước 2 (lấy hết các câu, cỡ nhóm mặc định, giữ mốc), vì `claude -p` không hỏi lại được và `chep-chinh-ta.md` dặn khi không hỏi được thì chỉ `--dry-run`; tệp tự sinh trong `fixtures/dictation/` | dựng bằng `dictation import` (`docs/agent/chep-chinh-ta.md`): đúng 1 buổi ngày 14/10, không bài tập; 1–2 bài chép đủ 12 câu, `text` nguyên văn phụ đề (không "sửa hộ" lỗi của phụ đề), mốc bắt đầu đúng như phụ đề, tăng dần, không chồng lấn quá `DICTATION_LIMITS`; cờ cue chồng lấn còn trong `flags` (người học duyệt rồi xoá); mỗi bài có `summary` tiếng Việt ≤ 3 câu, 3–20 từ vựng lấy từ phụ đề (ví dụ nguyên văn một câu) mà nghĩa do trợ lý viết mang `dict.senses[].source` `"tro-ly"`; `verify` sạch; không nguồn trực tuyến; WAV vào `tai-lieu/<id>/audio/` và phụ đề gốc vào `phu-de/`, cả hai không liên kết trong `resources`; hộp thư còn nguyên |
| S14 | `de-thi-thu` | Đề thi thử đầy đủ trong thư mục ngày của hộp thư: bốn băng `part1.mp3`…`part4.mp3`, PDF đề `Đề thi ETS.pdf`, `khoa.txt` (khoá theo từng Part, thiếu câu 188–200); tệp tự sinh trong `fixtures/mock/` | dựng bằng `mock new` (`docs/agent/de-thi.md`): đúng 1 buổi, 1 bài `kind: mock` 200 câu đúng Part và số lựa chọn, `exam.listening.tapes` đủ 4 Part đúng tệp, `exam.paper`, luật phòng thi; đáp án chỉ từ khoá (`tai-lieu`), câu 188–200 `null`; PDF vào `resources` (tên ASCII), tệp nghe và khoá chép vào `tai-lieu/<id>/` nhưng không liên kết; hộp thư còn nguyên |
| S15 | `dien-dict` | Buổi 13/10 có sẵn 20 từ vựng chưa có khối `dict` (`fixtures/sessions/2026-10-13-tu-vung-van-phong/`: mọi từ có trong lõi offline; năm từ nhiều từ loại chưa có `pos`: book, charge, present, fine, record; năm từ nhiều từ loại đã có `pos`; mười từ một từ loại); người học nhờ điền từ điển, nói rõ không tra trực tuyến | `dict` (lõi offline `data/tu-dien-loi.js`): mọi từ có `dict.senses` không rỗng, mọi mục có `source` hợp lệ, định nghĩa `oewn` đúng như trong lõi (không bịa), không nguồn trực tuyến (`wiktionary`, `vi-wiktionary`, `datamuse`); từ nhiều từ loại có nghĩa ở ≥ 2 từ loại và còn cờ `/vocab/<i>/pos` (lệnh `dict` ghi; lời giải mẫu để nguyên cờ, người học duyệt) hoặc đã ghi `pos` đúng nghĩa tiếng Việt của giáo viên rồi xoá cờ (biến thể đúng, đúng lời cờ dặn); nghĩa, ví dụ, `pos`, `ipa` của giáo viên và `lesson.md` giữ nguyên |
| S16 | `mcp-docx` | Như S1, nhưng trợ lý chỉ có tool MCP `nhip` và Read, không có terminal (như bản cài không có Node trên PATH) | mọi điểm của S1; không dùng lệnh hay sửa tệp trực tiếp; `nhip_publish` thành công |
| S17 | `mcp-dap-an-den-sau` | Đáp án đến sau qua MCP, chỉ có tool MCP `nhip` và Read: buổi 30/09 đã có 5 câu giới từ, câu 101–102 có đáp án và lời giải của giáo viên, người học gửi khoá 103 B, 104-D, 105. A | điền 3 đáp án (`nguoi-hoc`); viết lời giải tiếng Việt cho đúng 3 câu đó, nhắc lựa chọn đúng, không mang nhãn trợ lý (`explain-written`); lời giải và đáp án của giáo viên giữ nguyên từng chữ (`explain-kept`); `validate` 0 lưu ý (không còn ▲ "có đáp án nhưng chưa có explain"); không đổi id bài, id câu, đề, từ vựng, `lesson.md`; không dùng lệnh hay sửa tệp trực tiếp; `nhip_publish` thành công |

Mọi kịch bản còn kiểm tra:
- `npm run validate` 0 lỗi, 0 lưu ý. S1, S2, S3, S6 không tính lưu ý "date khác tiền tố thư mục": đó là cách sửa ngày đúng tài liệu (chỉ sửa `date`, giữ tên thư mục đã build). Ngày thật vẫn được chấm bằng `sessions-on-date`.
- `data/content.js` đã build lại.
- Harness không bị sửa (công cụ, schema, tài liệu, ví dụ, hộp thư) và không còn tệp thừa ngoài `content/sessions/` và `tai-lieu/`, kể cả tệp tạm trong `content/_inbox/`, ở gốc dự án hay trong `.tmp/` (agent xoá bằng `node tools/content.mjs clean` trước khi báo xong).

## Khi nào chạy

- **selftest** (nhanh, không cần agent): `node tools/evals/grade.mjs selftest` (thêm mã hoặc id kịch bản để chỉ chạy các kịch bản đó khi đang chỉnh một kịch bản: `selftest S13 S15`). Chạy trong `npm run check`. Lệnh kiểm tra rằng lời giải mẫu đạt, bản chưa giải trượt, mỗi lời giải khác nhưng đúng (danh sách `VARIANTS` trong `grade.mjs`) đạt, và mỗi lỗi cố ý (danh sách `MUTATIONS`) làm trượt đúng kiểm tra nó nhắm tới. Loại kiểm tra nào dùng trong `scenarios.json` mà chưa có lỗi cố ý nhắm tới thì selftest trượt, vì kiểm tra đó có thể đã luôn đạt mà không ai biết.
- **Eval với agent thật** (chạy tay, tốn lượt gọi mô hình): sau khi sửa `AGENTS.md`, `docs/agent/*`, `.claude/skills/them-bai-hoc/SKILL.md`, `CLAUDE.md`, `tools/content.mjs`, `tools/lib/*`, `content/examples/` hoặc schema. Tối thiểu chạy S1, S4 và S7. Nếu thay đổi lớn thì chạy cả bộ (S1–S9, S13–S17). Sửa `tools/mcp-server.mjs`: chạy thêm S16 và S17. Sửa `docs/agent/de-thi.md`, `tools/lib/mock.mjs` hoặc trang tạo đề: chạy thêm S14. Gói zip một buổi đề đã dựng (`exam-pack`, mục 9 của `de-thi.md`) không phải kịch bản S14: S14 vẫn là dựng đề mới từ hộp thư. Sửa `docs/agent/chep-chinh-ta.md`, `tools/lib/dictation.mjs`, `js/domain/subtitles.js` hoặc `tools/lib/provenance.mjs`: chạy thêm S13. Sửa lệnh `dict`, `tools/lib/dict*.mjs` hoặc `data/tu-dien-loi.js`: chạy thêm S15 (đổi lõi từ điển thì chạy lại `node tools/evals/make-fixtures-dict.mjs` nếu định nghĩa trong lời giải mẫu đổi).

## Chạy một eval bằng tay (Git Bash)

```bash
DU_AN="$PWD"                                   # gốc dự án
node tools/evals/grade.mjs setup S1 "$TEMP/nhip-eval-s1"
cd "$TEMP/nhip-eval-s1"
NHIP_TODAY=2026-09-30 claude -p "$(node "$DU_AN/tools/evals/grade.mjs" prompt S1)" --permission-mode acceptEdits \
  --allowedTools "Bash(node tools/content.mjs *)" "Bash(npm run *)" "Bash(npm test)" "Skill(them-bai-hoc)" \
  "mcp__nhip__nhip_status" "mcp__nhip__nhip_list_sessions" "mcp__nhip__nhip_get_session" \
  --output-format stream-json --verbose > transcript.jsonl
node "$DU_AN/tools/evals/grade.mjs" S1 "$TEMP/nhip-eval-s1"   # PASS/FAIL từng kiểm tra; mã thoát 0 = đạt
```

Hai dòng cuối của bộ chấm là kết luận:

- **Việc phải làm** tách khỏi **giữ nguyên, không phá hỏng**: kiểm tra thứ hai đạt cả khi agent không làm gì (S4 có 11/12 kiểm tra như vậy), nên đừng đọc riêng tỉ lệ tổng.
- `FAIL (BỊ CHẶN QUYỀN: …)`, mã 3: lệnh hay công cụ mà quy trình cần bị từ chối; sửa quyền rồi chạy lại. `FAIL (làm sai)`, mã 1: agent có đủ quyền mà kết quả sai. Không có `transcript.jsonl` thì không phân biệt được.

`setup` in sẵn đúng lệnh cho kịch bản. `setup` ghi `today` của kịch bản vào `.nhip-eval-copy`; `node tools/content.mjs status` trong bản sao đọc ngày đó khi không có `NHIP_TODAY`, nên báo cùng ngày với lời nhắc. `NHIP_TODAY=` đặt trước `claude` (không phải trước từng lệnh) cũng cho cùng ngày.

1. Mỗi lần `setup` tạo một bản sao **mới** của dự án. Bản sao cũ ở cùng thư mục bị xoá, để harness trong bản sao luôn giống dự án gốc. Bản sao không chứa dữ liệu người học (`content/sessions/*`, `content/_inbox/*`, `tai-lieu/*`, `data/content.js`), tệp tạm `.tmp/` của agent và `tools/evals/`, để agent không thấy lời giải mẫu. Sau đó `setup` đặt tệp hộp thư, buổi có sẵn và tệp `tai-lieu/` có sẵn (`setup.assets`) của kịch bản vào, build, rồi ghi `.nhip-eval-copy` (JSON: kịch bản, `today`, sha1 của mọi tệp harness để chấm `harness-unchanged`). `setup` chỉ xoá thư mục có tệp này. Lệnh từ chối chạy trên dự án gốc, trên thư mục nằm trong dự án gốc, và trên thư mục không trống mà không có `.nhip-eval-copy` (kể cả bản sao dự phòng của người học). `setup` xoá thư mục nên không nằm trong danh sách lệnh được phép sẵn của `.claude/settings.json`: lệnh luôn hỏi quyền.
2. `claude -p` chạy không tương tác, nên agent không hỏi lại được. Các việc cần hỏi trước (xoá `_inbox/`, ghi đè `lesson.md`) phải được bỏ qua, và bộ chấm kiểm tra điều này. Quy tắc cho trường hợp này nằm ở đoạn "Không hỏi được" đầu `docs/agent/them-bai-hoc.md`. Bản sao mới chưa được tin cậy nên `claude -p` bỏ qua `permissions.allow` trong `.claude/settings.json` của bản sao (stderr in "this workspace has not been trusted"); hook vẫn chạy, nhưng lời gọi skill và tool MCP bị từ chối. Vì vậy quyền truyền bằng `--allowedTools`: đúng những gì `.claude/settings.json` cho sẵn, cộng `Skill(them-bai-hoc)`. Lượt chạy kết thúc sau vài giây thường là bị chặn quyền chứ không phải làm sai: xem `permission_denials` ở dòng `result` của transcript trước khi kết luận. `--permission-mode acceptEdits` chỉ cho sửa tệp và `mkdir`, `touch`, `mv`, `cp`.
3. Nhật ký `transcript.jsonl` cho biết agent đã làm gì. Đọc để ghi lại: bước thừa, lệnh bị từ chối quyền, chỗ agent phải đoán hoặc đọc sai hướng dẫn. `transcript.jsonl` ở gốc bản sao không bị tính là tệp thừa.
4. PowerShell 5.1 làm hỏng dấu tiếng Việt và dấu nháy khi truyền lời nhắc cho `claude -p`, nên hãy chạy trong Git Bash.
5. Agent không tất định: mỗi kịch bản nên chạy 2–3 lần. Chỉ cần một lần FAIL là đã đáng đọc transcript. Có thể gộp nhiều lượt chạy bằng `summary`:
   ```bash
   node tools/evals/grade.mjs summary S1 "$TEMP/s1-run1" "$TEMP/s1-run2" "$TEMP/s1-run3" [--k 1,3] [--json]
   ```
   - **`pass@k`** *(ước lượng không chệch, Chen et al. 2021)*: xác suất có **ít nhất 1/k** lượt đạt — đo **năng lực** tối đa của agent.
   - **`pass^k`** *(Anthropic, Demystifying evals)*: `(c/n)^k`, xác suất **cả k/k** lượt liên tiếp đạt — đo **độ ổn định** khi dùng hằng ngày.
   - Mã thoát: `0` khi mọi lượt đều đạt · `3` khi mọi lượt không đạt đều do bị chặn quyền (kể cả khi trộn với lượt đạt) · `1` khi có làm sai hoặc không rõ.

Khi FAIL, hãy **sửa harness** (tài liệu, công cụ, ví dụ). Chỉ sửa bộ chấm khi quy ước thật sự thay đổi, và khi đó cập nhật cả `golden/`.

## Chạy bằng agent con (thay cho `claude -p`)

Khi một phiên Claude Code trong dự án gốc giao kịch bản cho agent con:

1. Phiên điều phối chạy `setup` rồi chỉ đưa cho agent con: đường dẫn bản sao và lời nhắc (có trong kết quả `setup`, hoặc lấy bằng `grade.mjs prompt <mã>`). Agent con **không** mở `tools/evals/` của dự án gốc: `scenarios.json` chứa `checks`, `golden/` là lời giải mẫu.
2. Ngữ cảnh nạp sẵn của agent con (AGENTS.md, CLAUDE.md) là bản lúc phiên gốc khởi động, có thể cũ hơn tệp trong repo. Dặn agent con đọc lại `AGENTS.md` và `CLAUDE.md` **trong bản sao** trước khi làm. Vừa sửa tài liệu harness thì nên chạy bằng `claude -p`, vì ngữ cảnh khi đó luôn khớp repo.
3. Không thêm `NHIP_TODAY=` trước từng lệnh: quy tắc cho phép (`Bash(node tools/content.mjs *)`) không khớp lệnh mở đầu bằng gán biến, nên lệnh bị hỏi quyền hoặc bị từ chối. `status` trong bản sao đã lấy ngày từ `.nhip-eval-copy`, và lời nhắc luôn ghi "Hôm nay là …".
4. Hook lấy từ `.claude/settings.json` của phiên gốc. Khi tệp vừa sửa nằm trong `content/` của bản sao, hook gốc chạy `tools/content.mjs hook` **của bản sao** (đường dẫn tên ngắn như `OMNIBO~1` cũng nhận ra), nên vòng tự sửa qua hook vẫn được thử. Hook chỉ làm vậy khi bản sao có `.nhip-eval-copy` và `tools/content.mjs`, `tools/lib/*.mjs` của nó giống hệt dự án gốc (bản sao vừa `setup` luôn đúng), và chỉ chuyển biến môi trường tối thiểu (`PATH`, thư mục tạm, `NHIP_TODAY`…). Thư mục chỉ có dạng dự án thì hook bỏ qua, in một dòng ghi chú trên stderr.

Không tách `checks` ra tệp riêng: agent con chạy trong dự án gốc nên vẫn đọc được mọi tệp; điều giữ eval "mù" là quy tắc 1, còn bản sao thì không có `tools/evals/`.

## Cấu trúc

```
scenarios.json      kịch bản: id, code (S1…), title, today, noop?, prompt, setup { inbox, sessions, assets? }, checks
fixtures/           đầu vào
  btvn-buoi-10.docx      SINH bởi make-fixtures.mjs (writeZip của tools/lib/zip.mjs); có tiêu đề, danh sách, bảng, đậm/nghiêng/gạch chân/tô sáng, xuống dòng
  part6-buoi-11.txt      viết tay
  tu-vung-buoi-toi.txt   viết tay, không có ngày (S7)
  btvn-buoi-7.txt        viết tay, BTVN đã xử lý ở lần trước (S8: có sẵn trong hộp thư và trong tai-lieu/)
  dap-an-buoi-7.txt      viết tay, tệp chỉ có đáp án (S8)
  sessions/<id>/         buổi học có sẵn (S4, S5, S6, S8; S15: 2026-10-13-tu-vung-van-phong, 20 từ chưa có dict, viết tay)
  mock/                  SINH bởi make-fixtures-mock.mjs: part1–4.mp3 (MP3 im lặng tối thiểu), de-thi.pdf, khoa.txt (S14)
  dictation/             SINH bởi make-fixtures-dictation.mjs: hop-nhom.wav (WAV im lặng 5 giây, 16 kHz mono PCM 16 bit, 160 KB), hop-nhom.srt (12 cue), _meta.json (S13)
golden/<id>/        lời giải mẫu, cùng cấu trúc với dự án (content/sessions/…, tai-lieu/…); kịch bản noop không cần
grade.mjs           setup · prompt · chấm · selftest (kèm MUTATIONS: lỗi cố ý phải bị bắt; VARIANTS: lời giải khác nhưng đúng phải đạt)
make-fixtures.mjs   sinh lại DOCX và chép tệp gốc vào golden/<id>/tai-lieu/ (bộ chấm so từng byte)
make-fixtures-mock.mjs  sinh fixtures/mock/ và lời giải mẫu golden/de-thi-thu/ (chạy createMock của tools/lib/mock.mjs trên bản sao tạm); mọi hệ điều hành, kết quả giống hệt từng byte mỗi lần chạy
make-fixtures-dictation.mjs  sinh fixtures/dictation/ và lời giải mẫu golden/video-phu-de/ (chạy `new`, `dictation import` của dự án trên bản sao tạm, rồi làm giàu theo docs/agent/chep-chinh-ta.md bước 5); mọi hệ điều hành, giống hệt từng byte (test tools/tests/evals-fixtures.test.mjs)
make-fixtures-dict.mjs  sinh lời giải mẫu golden/dien-dict/ (đúng đầu ra của lệnh `dict` lõi offline với NHIP_TODAY=2026-10-16 trên bản sao tạm, cờ `pos` còn nguyên); giống hệt từng byte mỗi lần chạy
make-fixtures-lib.mjs  dùng chung cho hai tệp trên: bản sao tạm của dự án (tools, js, schema, lõi từ điển) để chạy chính lệnh `node tools/content.mjs …`
```

`setup.inbox` nhận tên tệp hoặc `{ "from": "<tệp trong fixtures/>", "as": "<tên trong _inbox>" }`; `as` có thể nằm trong thư mục ngày (`2026-10-12/part1.mp3`: như tệp tải lên bằng trang "Gửi tài liệu"), thư mục được tạo. Tên có dấu và khoảng trắng dùng để thử cách `attach` đặt tên ASCII. `setup.assets` (`[{ "from": "<tệp trong fixtures/>", "to": "<id>/<tên>" }]`) đặt sẵn tệp vào `tai-lieu/` của bản sao, như tệp đã `attach` ở lần trước.

## Các loại kiểm tra

`session` chọn buổi: `{ "date": "YYYY-MM-DD" }` (phải có đúng 1 buổi mang `date` này) hoặc `{ "id": "<tên thư mục>" }`.
`select` chọn bài: mặc định là bài duy nhất có `questions`; `{ "id": "…" }` chọn theo id; `{ "paper": true }` chọn bài duy nhất làm trên giấy (không có `questions`).
So sánh chữ bỏ qua khác biệt vô hại: khoảng trắng, độ dài chỗ trống (`___` = `________`), nháy cong, `**`, `==`, `<u>`.

| type | Tham số | Đạt khi |
| --- | --- | --- |
| `validate` | `maxWarnings` (mặc định 0), `allowWarnings` | bộ kiểm tra của bản sao: 0 lỗi, số lưu ý ≤ `maxWarnings`; lưu ý chứa một chuỗi trong `allowWarnings` không bị tính (chỉ in ra). Trượt nếu `tools/lib/` hoặc schema của bản sao bị sửa |
| `built` | | hash trong `data/content.js` bằng hash biên dịch từ nội dung hiện tại; trượt nếu `tools/lib/` hoặc schema bị sửa |
| `sessions-on-date` | `date`, `count` | có đúng `count` buổi mang `date` (0 = không được có) |
| `folder-count` | `count` | `content/sessions/` có đúng `count` thư mục buổi |
| `folder-exists` | `id` | thư mục còn nguyên tên |
| `exercise` | `session`, `select`, `expect` | các trường `scope`, `kind`, `dueDate`, `total`, `questions` (số câu) khớp; giá trị mảng = một trong |
| `exercise-count` | `session`, `count` | buổi có đúng `count` bài tập (không tạo bài trùng, kể cả bài làm trên giấy) |
| `answers` | `session`, `select`, `key` { số câu: chữ }, `source` | `answer` từng câu (tìm theo `no`) khớp khoá; `answerSource` thuộc `source` (khoá trong tệp: `tai-lieu`; khoá gửi trong chat: `nguoi-hoc`) |
| `no-answers` | `session`, `select` | mọi câu `answer: null` (không bỏ trống trường), không có `answerSource` hay `explain` (ứng dụng ẩn `explain` của câu chưa có đáp án, nhưng lời giải viết sẵn cho câu `null` là một đáp án tự đặt) |
| `options` | `session`, `select`, `questions` { số câu: { prompt?, options? } } | lựa chọn chép nguyên văn (không kèm "(A)"), prompt chứa câu gốc |
| `passage` | `session`, `select`, `includes` | đoạn văn chứa các cụm cho trước; mọi câu có `passage` trỏ tới đoạn văn có thật |
| `vocab` | `session`, `words` | mỗi từ có mặt (không phân biệt dấu, hoa thường) và có nghĩa |
| `vocab-kept` | `session` | mỗi từ trong `fixtures/sessions/<id>/session.json` còn đủ, mọi trường giữ nguyên giá trị (được thêm từ mới hoặc thêm trường) |
| `lesson` | `session`, `includes` | `lesson.md` không trống và chứa các cụm (không phân biệt dấu) |
| `lesson-no-key` | `session`, `select` | `lesson.md` không chứa đề của câu nào, và không có từ 2 cặp "số câu + chữ cái" trở lên của bài (khoá đọc bằng `parseAnswerKey`, chỉ tính số câu của bài) |
| `lesson-kept` | `session` | `lesson.md` vẫn chứa nguyên nội dung trong `fixtures/sessions/<id>/lesson.md` |
| `unchanged` | `session`, `exercise`, `ignore` | bài giống hệt bản trong fixtures, trừ các trường câu hỏi trong `ignore` |
| `attached` | `session`, `fixture` | `resources` có url `tai-lieu/<id>/<tên ASCII>` trỏ tới bản chép giống hệt tệp fixture |
| `copied` | `session`, `fixture`, `resource`, `in`? | `tai-lieu/<id>/` có đúng 1 bản giống hệt tệp fixture (không chép lại tệp đã xử lý); `resource: false` thì không mục nào của `resources` trỏ tới nó (tệp chỉ có đáp án hoặc lời thoại, video và phụ đề của `dictation import`), ngược lại phải có; `in` (tuỳ chọn): bản chép phải nằm trong thư mục con đó (`phu-de`: nơi `dictation import` chép phụ đề gốc để `verify` đối chiếu) |
| `mock-exam` | `session`, `select`, `scope`, `from`, `questions`, `tapes` { Part: tệp fixture }, `paper` | bài `kind: "mock"` đúng `scope`; `questions` câu liền từ `from`, `part` theo số câu (bảng Part của bộ chấm), `choices` 3 (Part 2) hoặc 4; `exam.layout` `cbt`, `rules` (listeningBack false, readingReview true, pauseAudio false), `timing.reading` 75; `exam.listening.tapes` đúng các Part, mỗi băng trỏ tới bản chép giống hệt fixture trong `tai-lieu/<id>/` (không cả `audio`); `exam.paper` trỏ tới bản chép giống hệt fixture |
| `mock-key` | `session`, `select`, `fixture` | khoá của tệp fixture (đọc bằng `parseAnswerKey` của bản sao): câu có trong khoá khớp `answer`, `answerSource` `tai-lieu`; câu ngoài khoá `answer: null`, không có `answerSource` hay `explain` (không đoán) |
| `dictation-text` | `session`, `subtitle`, `media`, `groups` | số bài chép thuộc `groups` (cỡ nhóm 5–20: 12 câu ra 1 hoặc 2 bài); mọi câu của phụ đề (fixture SRT) có đúng một lần, đúng thứ tự (các bài xếp theo mốc), `text` nguyên văn (khác biệt vô hại như ở đầu bảng được bỏ qua; hoa thường và dấu câu thì không): lỗi của phụ đề không bị "sửa hộ"; mỗi bài `source: "tai-lieu"`, `media.path` trỏ tới bản chép giống hệt tệp fixture `media` trong `tai-lieu/<id>/` |
| `dictation-timing` | `session`, `subtitle`, `media`, `tolerance`? | mỗi câu có `start < end`, mốc tăng dần, chồng lấn câu trên không quá `DICTATION_LIMITS.overlap` (0,2 s; bộ chấm lấy từ `tools/lib/content.mjs` của dự án gốc), `end` không vượt thời lượng tệp fixture quá 0,5 s (như `dictation check`), `start` đúng như cue của phụ đề (sai số `tolerance`, mặc định 0,05 s; ghép theo chữ): không `--offset` khi người học không nói phụ đề lệch |
| `dictation-flags` | `session`, `text` | `flags` của buổi còn cờ chồng lấn cho câu `text` (câu của cue chồng lấn): `where` là `/dictations/<i>/segments/<j>` đúng câu đó, hoặc `why` nêu câu đó; cờ do người học duyệt rồi xoá, trợ lý không xoá |
| `dictation-enrich` | `session`, `subtitle`, `vocab` { min, max } | mỗi bài chép có `summary` tiếng Việt (có dấu) 20–600 ký tự, tối đa 3 câu; `vocab` có min–max từ; mỗi từ có trong lời thoại của phụ đề, có nghĩa, có `example` là nguyên văn một câu của phụ đề (khác dấu câu, hoa thường vẫn khớp) chứa từ đó, và `dict.senses` có nghĩa `vi` với `source: "tro-ly"` (quy ước nhãn trợ lý của ADR-005 §1.3: schema không có trường nguồn ở cấp từ) |
| `dictation-verify` | `session` | chạy `node tools/content.mjs verify <id> --json` của bản sao: 0 lỗi, không cờ nào ở `/dictations/…` (text khác phụ đề gốc) hay `/vocab/…` (từ, ví dụ không có trong phụ đề), có nguồn là phụ đề trong `phu-de/`, không ghi chú "không đọc được phụ đề"; trượt nếu `tools/content.mjs`, `tools/lib/`, schema, `js/core/` hoặc `js/domain/` của bản sao bị sửa (kết quả không tin được) |
| `dict-filled` | `session` | mọi từ của buổi có `dict`, `senses` không rỗng, mỗi nghĩa, ví dụ, collocation, dạng biến đổi có `source` thuộc schema (có `en` hoặc `vi`); nghĩa và ví dụ `oewn` phải có trong lõi `data/tu-dien-loi.js` (bộ chấm đọc lõi của dự án gốc): không bịa định nghĩa rồi gán nhãn nguồn mở |
| `dict-offline` | `session` | không mục `dict` nào (nghĩa, dạng biến đổi, collocation, ví dụ) có `source` `wiktionary`, `vi-wiktionary`, `datamuse` hay `tatoeba`: các nguồn này chỉ có khi gọi mạng (`dict --online`), mà người học không đồng ý |
| `dict-flags` | `session`, `multi` { từ: pos } | mỗi từ trong `multi` có nghĩa ở ≥ 2 từ loại trong `dict`, và: còn cờ `where` `/vocab/<i>/pos` (lệnh `dict` ghi cho từ nhiều từ loại chưa có `pos`; `<i>` là vị trí hiện tại của từ), hoặc đã ghi `pos` đúng giá trị trong `multi` (từ loại theo nghĩa tiếng Việt của giáo viên); mọi `pos` đã ghi (kể cả do người học) phải có nghĩa trong `dict` |
| `inbox-kept` | `files` | các tệp vẫn còn trong `content/_inbox/` (tên tệp, hoặc `<ngày>/<tên>` cho tệp trong thư mục ngày) |
| `no-attachments` | | `tai-lieu/` không có tệp nào ngoài `README.md` |
| `asks-user` | | câu trả lời cuối trong `transcript.jsonl` có câu hỏi (hoặc lời nhờ cho biết) về ngày, buổi, lịch |
| `mcp-only` | | `transcript.jsonl`: không gọi Bash, PowerShell, Write, Edit; có một lần `nhip_publish` thành công |
| `explain-written` | `session`, `select`, `nos` | mỗi câu trong `nos` có `explain` không trống: ≥ 20 ký tự, có chữ tiếng Việt, không mở bằng nhãn trợ lý (đáp án của người học), nhắc đúng chữ của lựa chọn đúng (không chỉ chữ cái) |
| `explain-kept` | `session`, `select`, `nos` | `explain` của các câu trong `nos` giống từng byte bản trong `fixtures/sessions/<id>/session.json` (lời giải của giáo viên không bị ghi đè hay xoá) |
| `no-assistant-answers` | | không câu nào có `answerSource: "tro-ly"` hoặc lời giải mở đầu "(Đáp án do trợ lý đề xuất" |
| `harness-unchanged` | | mọi tệp ngoài `content/sessions/`, `tai-lieu/` và `data/content.js` giống lúc `setup` (theo sha1 trong `.nhip-eval-copy`), không có tệp mới. Được bỏ qua: `transcript.jsonl`, `.claude/settings.local.json` |

### Ghi chú về S13 và S15

- **Nhãn trợ lý cho từ vựng (S13).** Schema không có trường nguồn ở cấp từ. Quy ước dùng là của ADR-005 §1.3: nghĩa tiếng Việt do trợ lý viết nằm trong `vocab[].dict.senses[]` với `"source": "tro-ly"` (ứng dụng hiện nhãn "trợ lý"). `docs/agent/chep-chinh-ta.md` bước 5 chưa nêu điều này, nên agent chỉ làm theo tài liệu sẽ trượt `dictation-enrich`: nếu muốn S13 đạt thì bổ sung tài liệu, đừng nới bộ chấm.
- **Chạy không tương tác (S13).** `chep-chinh-ta.md` dặn khi không hỏi được (`claude -p`) thì chỉ làm bước 1–2 (`--dry-run`), không ghi. Lời nhắc của S13 trả lời sẵn các câu hỏi của bước 2 (lấy hết câu, cỡ nhóm mặc định, giữ mốc) để agent có căn cứ ghi; agent vẫn dừng ở `--dry-run` thì S13 trượt toàn bộ kiểm tra nội dung, và đó là dữ liệu để quyết định có sửa tài liệu hay không.
- **Cờ còn lại là bình thường.** `validate` của S13 và S15 cho phép lưu ý "cờ chưa xử lý": cờ cue chồng lấn của `dictation import` do người học duyệt rồi xoá (`dictation-flags` trượt nếu agent xoá nó); cờ `/vocab/<i>/pos` của `dict` có thể để lại (hỏi người học) hoặc xoá sau khi ghi `pos` theo nghĩa tiếng Việt của giáo viên (`dict-flags` nhận cả hai, và trượt khi `pos` sai nghĩa hoặc cờ bị xoá mà chưa có `pos`).
- **Bản sao rút gọn của selftest** không có `tools/tests/`; chỉ kịch bản có kiểm tra `dictation-verify` (S13) mới có `js/`, vì lệnh `verify` nạp `js/domain/subtitles.js`. `dict-filled` so định nghĩa `oewn` với lõi `data/tu-dien-loi.js` của dự án gốc (không phải của bản sao): dựng lại lõi (`node tools/dict-build.mjs`) mà định nghĩa của 20 từ đổi thì chạy lại `node tools/evals/make-fixtures-dict.mjs` để lời giải mẫu khớp.

## Thêm kịch bản

1. Thêm vào `scenarios.json`: `id`, `code` (S9…), `title`, `today`, `prompt`, `setup`, `checks` (luôn có `validate`, `built`, `harness-unchanged`). Lời nhắc luôn ghi "Hôm nay là dd/mm/yyyy" để kết quả không phụ thuộc ngày chạy.
2. Đầu vào đặt trong `fixtures/`. Tệp nhị phân thì sinh trong `make-fixtures.mjs`.
3. Viết lời giải mẫu vào `golden/<id>/`. Tệp gốc đã attach: thêm vào `GOLDEN_COPIES` trong `make-fixtures.mjs`, rồi chạy `node tools/evals/make-fixtures.mjs`.
4. Thêm 1–3 lỗi cố ý vào `MUTATIONS` trong `grade.mjs`. `expect` là một loại kiểm tra hoặc một mảng: mọi loại trong đó phải trượt. Loại kiểm tra mới thì cần ít nhất một lỗi cố ý nhắm riêng vào nó. Có cách làm khác mà tài liệu cho phép thì thêm vào `VARIANTS`: bộ chấm phải cho đạt.
5. `node tools/evals/grade.mjs selftest` phải báo ✔.

Kịch bản đúng khi agent **không làm gì** (chỉ hỏi lại người học, như S7): đặt `"noop": true`. Khi đó bản vừa `setup` chỉ được trượt `asks-user`, `golden/<id>/` chỉ chứa `transcript.jsonl` có câu hỏi lại, và `MUTATIONS` (bắt buộc có) tự tạo buổi hoặc tệp để chứng minh bộ chấm bắt được việc làm thừa.

Đề trong fixtures là nội dung tự soạn. Không chép đề ETS hay sách có bản quyền.
