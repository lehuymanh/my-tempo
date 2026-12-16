# Spec swarm cho Nhịp TOEIC (Google Antigravity)

Nguồn:
- Yêu cầu của người học (2026-12-05): ba lớp Carbon, Neon, Hydrogen; năm luật chạy.
- PDF "Gemini 4 Neon AI Agents Swarms" (11/2026). Những chỗ lấy từ PDF ghi (PDF §…).

Tên trường cấu hình, bậc model, tên tool lấy theo PDF. Trước lần chạy đầu, đối chiếu với tài liệu Antigravity bản đang
dùng: PDF ghi rằng gõ sai tên tool có thể làm agent con treo (PDF §IX-B).

## 1. Ba lớp

| Lớp | Thành viên | Model | Số lượng | Việc |
| --- | --- | --- | --- | --- |
| 1 Orchestrator | `@coordinator`, tức cuộc trò chuyện gõ `/swarm` | Gemini 4 Carbon | 1 | Cầm spec, chia task thành lane, viết brief, quyết, tổng hợp, chịu trách nhiệm cuối. Không sửa mã |
| 2 Sub-agent | `@code`, `@test`, `@security`, `@docs`, `@ui` | Gemini 4 Neon | 5 | Mỗi con một mảng (mục 2) |
| 3 Executor | `@exec-1` … `@exec-N` | Gemini 4 Hydrogen | thường 1–3 | Lint, format, test nhỏ, tóm tắt log, trích xuất dữ liệu. Không tự sửa mã nguồn |

PDF mặc định chia khác (PDF §III): Neon điều phối, Hydrogen làm, Carbon kiểm. Ở đây theo yêu cầu của bạn: Carbon điều
phối, Neon làm phần chuyên môn, Hydrogen chạy việc máy móc.

PDF khuyên verifier chạy trên model khác với người làm (PDF §III-D). Để giữ điều đó, mọi lời "xong" của sub-agent
(Neon) được một `@exec-N` (Hydrogen) chạy lại lệnh kiểm tra một cách độc lập, rồi `@coordinator` (Carbon) đọc bằng
chứng và ký duyệt.

Cấu hình từng agent: `.agents/agents/<tên>.md`. Quy tắc tool: `docs/swarm/QUY-TAC-TOOL.md`.

## 2. Năm sub-agent và lane trong Nhịp

| Agent | Sở hữu (được sửa) | Không được đụng | Xong khi |
| --- | --- | --- | --- |
| `@code` | Tệp mã mà brief giao: `js/**`, `css/**`, `index.html`, `tools/*.mjs`, `tools/lib/**`, `engine/src/**` | test, tài liệu, cấu hình agent | Lệnh trong brief thoát 0 và `@exec` chạy lại thấy PASS |
| `@test` | `tools/test.mjs`, `tools/tests/**`, `engine/tests/**` | mã sản phẩm (chỉ báo lỗi cho `@code`) | Test mới đỏ trước khi sửa, xanh sau khi sửa; không xoá assertion |
| `@security` | không tệp nào (chỉ đọc), báo cáo lên board | mọi tệp | Mỗi phát hiện có tệp:dòng, cách tái hiện cục bộ, đề xuất vá; xác minh lại sau khi `@code` vá |
| `@docs` | `docs/**`, `README.md`, `huong-dan.html`, `AGENTS.md` (khi được giao), `engine/README.md`, `engine/CHANGELOG.md` | mã, test | Tài liệu khớp diff; chữ NFC; test Harness qua |
| `@ui` | không tệp nào (chỉ đọc); ảnh gửi lên board | mã (báo cho `@code`) | Ảnh ở 1366 và 1920 px, sáng và tối; danh sách lỗi giao diện kèm ảnh |

Chỉ người học được sửa: `.agents/**`, `.claude/**`, `.github/**`, `.mcp.json`.

Không agent nào đụng tới, trừ khi người học giao việc theo `docs/agent/them-bai-hoc.md`:
- nội dung lớp: `content/sessions/**`, `content/_inbox/**`, `tai-lieu/**`;
- dữ liệu học: `du-lieu/**`.

## 3. Luật chạy và cách thực thi

1. **Mỗi task một chủ.**
   - Brief ghi rõ `OWNS`, `MUST NOT TOUCH`, `DONE MEANS` (PDF §II-C).
   - Hai lane không dùng chung tệp. Cần chung thì `@coordinator` tách lại lane hoặc cho chạy nối tiếp.
   - Nhiều worker cùng sửa hay cùng build thì mỗi worker một working copy, tức git worktree (PDF §IV-F). Worker phải
     land thay đổi trước khi bị gỡ khỏi swarm.
2. **Tool theo phạm vi.**
   - Mỗi agent chỉ dùng những gì `docs/swarm/QUY-TAC-TOOL.md` cho phép.
   - Agent chỉ đọc khoá bằng frontmatter: `permissionMode: plan` và danh sách `tools`.
   - Agent được sửa tệp chỉ sửa trong `OWNS`. `@coordinator` kiểm bằng `git diff --stat` của từng working copy.
3. **Mọi output kèm bằng chứng.**
   - Báo cáo `[done]` gồm lệnh đã chạy, mã thoát, dòng tóm tắt (ví dụ dòng cuối của `npm run check`), đường dẫn tệp
     kèm số dòng (đếm từ 1) và diff tóm tắt.
   - Không có lệnh đứng sau thì không đưa ra con số nào.
   - Không xoá hay nới assertion, không bỏ qua test để cho xanh (PDF §XII).
4. **Cùng spec, cùng quy tắc, cùng bộ nhớ.** Mọi thành viên đọc:
   - `AGENTS.md`: luật dự án, Antigravity tự nạp;
   - `docs/swarm/SPEC.md` và `docs/swarm/QUY-TAC-TOOL.md`;
   - `docs/swarm/BO-NHO.md`: bộ nhớ chung;
   - spec của việc được giao (với G5 là `docs/luu-tru/ke-hoach-v4-gop-noi-viet.md` mục 10).

   Trong một lần chạy, board là nơi trao đổi duy nhất (PDF §II-C). Các tệp trên giữ nguyên trong suốt lần chạy để mọi
   thành viên có chung một phần đầu ngữ cảnh và được cache (PDF §XI: cache với phần đầu từ 4.096 token).
5. **Không tự deploy.**
   - Không `git push`, không merge, không gắn tag, không phát hành, không đóng gói, không `setup-ai --apply`.
   - Không gọi mạng, trừ các lệnh mà `docs/swarm/QUY-TAC-TOOL.md` cho phép.
   - `@coordinator` nộp bản tổng hợp, diff trên nhánh làm việc và nháp mô tả PR. Người học duyệt, rồi tự quyết push,
     merge, phát hành.

## 4. Vòng chạy một task

1. Người học mở một cuộc trò chuyện dùng **Gemini 4 Carbon** và gõ `/swarm` kèm prompt (mẫu ở
   `docs/swarm/PROMPT-G5.md`).
2. `@coordinator` đọc spec, chia lane, đăng brief công khai theo mẫu ở mục 6, rồi ghim model cho từng thành viên:
   - sub-agent: Neon; executor: Hydrogen;
   - phải ghim qua coordinator vì frontmatter không ghim được Neon (PDF §IX-B);
   - kiểm lại ở tab Members.
3. **Đọc trước, viết sau.** Lần đầu đụng tới một phần việc mới thì chạy một vòng chỉ đọc (PDF §XIII-7).
4. Sub-agent làm trong lane của mình, đăng `[done]` kèm bằng chứng và nhắc `@exec-N` chạy lại lệnh kiểm.
5. `@exec-N` chạy lại, đăng `PASS` hoặc `FAIL` kèm 10–20 dòng log tóm tắt.
6. `FAIL` thì trả về tác giả sửa. `PASS` thì `@coordinator` đối chiếu với `DONE MEANS`.
7. `@coordinator` viết bản tổng hợp, ghi một dòng vào `docs/swarm/BO-NHO.md`, rồi dừng chờ người học.

**Điều kiện dừng** (bắt buộc với mọi swarm, PDF §II-B):
- mọi lane `PASS` và `@coordinator` ký duyệt; hoặc
- vượt ngân sách trong brief; hoặc
- một lane `FAIL` 3 vòng liên tiếp: dừng và hỏi người học.

Thành viên hết quota sẽ dừng hẳn và không tự chạy lại (PDF §IV-E): báo người học.

## 5. Tối ưu chi phí

Giá niêm yết, USD cho mỗi 1 triệu token vào / ra (PDF §XI): Neon 3 / 15, Hydrogen 1,50 / 7,50, Carbon 4 / 20 (từ
01/12/2026). Một swarm tốn khoảng 4–5 lần một agent đơn (PDF §XI).

- **Chỉ swarm việc chia được thành lane độc lập.** Việc nối tiếp, mỗi bước cần kết quả bước trước, thì chạy một agent;
  ép song song mất 39–70% (PDF §XII).
- **Carbon ngồi ghế viết ít.** `@coordinator` chỉ chia việc, đọc tóm tắt, quyết. Không đọc log thô hay cả tệp lớn; việc
  đó giao `@exec` tóm tắt.
- **Báo cáo ngắn.** Token ra đắt gấp 5 lần token vào và chiếm phần lớn chi phí (PDF §XI). `[done]` tối đa khoảng 15
  dòng cộng bằng chứng.
- **Brief chặt.** Chỉ liệt kê đúng các tệp cần đọc, không bao giờ "đọc toàn repo".
- **Giữ phần đầu ngữ cảnh ổn định để được cache.** `AGENTS.md`, spec và mẫu brief giống nhau cho mọi thành viên.
- **Gỡ thành viên đã xong**, sau khi đã land thay đổi (PDF §IV-F). Thành viên đang chờ không tốn token (PDF §IV-E).
- **Test theo bậc.** `@exec` chạy test hẹp của phần vừa sửa (`node --test tools/tests/<tệp>.test.mjs`,
  `cd engine; uv run pytest -k <tên>`). `npm run check` đầy đủ chỉ chạy một lần ở cuối; pytest của engine (khoảng 5,5
  phút) chỉ chạy khi `engine/` đổi.
- **Ngân sách ghi trong brief** (số vòng sửa, số `@exec`). Vượt thì dừng và hỏi.
- **Kiểm quota trước khi chạy** (PDF phụ lục C).

## 6. Mẫu brief (dán nguyên, điền chỗ `<…>`)

```
@<tên>: <tiêu đề task>
OWNS: <glob tệp được sửa, hoặc "không (chỉ đọc)">
MUST NOT TOUCH: <glob>
READ FIRST: AGENTS.md, docs/swarm/SPEC.md, docs/swarm/QUY-TAC-TOOL.md, docs/swarm/BO-NHO.md, <spec của việc>
DO: <3–6 gạch đầu dòng>
DONE MEANS: <lệnh> thoát 0 và <kiểm tra thấy được>
EVIDENCE: lệnh + mã thoát + dòng tóm tắt; tệp:dòng (đếm từ 1); không xoá assertion
REPORT TO: @exec-<n> chạy lại <lệnh>; PASS thì báo @coordinator
BUDGET: tối đa <n> vòng sửa; báo cáo ≤ 15 dòng
```

## 7. Các tệp của swarm

- `.agents/agents/coordinator.md`, `code.md`, `test.md`, `security.md`, `docs.md`, `ui.md`, `exec.md`: cấu hình từng
  agent.
- `docs/swarm/QUY-TAC-TOOL.md`: agent nào được dùng tool và lệnh nào.
- `docs/swarm/BO-NHO.md`: bộ nhớ chung (quyết định đã chốt, trạng thái, bài học, nhật ký).
- `docs/swarm/PROMPT-G5.md`: prompt để chạy G5.
- `docs/swarm/thu-nghiem/`: task mẫu và repo nhỏ để chạy thử trước khi đưa swarm vào dự án thật.
