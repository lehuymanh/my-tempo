# ADR-005: Từ điển tự động, nghe chép chính tả, đề thi thử trên máy

**Status:** Đang thực hiện (từ 2026-10-02): người học chọn các phương án khuyến nghị; đợt 0, B1, C1, A1 + A2 đã vào `main`, B2 và C2 dở dang. Tiến độ, tồn đọng và cách tiếp tục: `docs/luu-tru/ke-hoach-v3.md` mục 0; phần còn lại của tệp này là nghiên cứu và lý do chọn.
**Deciders:** người học (chủ dự án).
**Liên quan:** ADR-003 (giọng đọc, máy chủ SQLite, MCP), ADR-004 (phiên âm Wiktionary, chính tả Windows, ảnh, gói Windows).

Người học yêu cầu: "nâng cấp tính năng nghe chép chính tả và tính năng từ điển: thêm từ mới đang thủ công, thiếu nghĩa của các cặp từ, plural nouns, thesaurus, collocation; nguồn nào uy tín dùng được? Tính năng chép chính tả: các trang học tiếng Anh, dự án mã nguồn mở lấy video YouTube và làm chức năng này thế nào? Tính năng bài thi TOEIC: giống giao diện thi trên máy hiện nay nhất, cho upload câu hỏi và file nghe thuận tiện. Nghiên cứu và đưa ra plan để tôi quyết định."

Cùng ngày, người học bổ sung hai yêu cầu: "cho phép upload video cùng subtitle theo chuẩn phổ biến, hệ thống tự động hoặc kết hợp AI agent tạo ra bài dictation" (mục 2.5) và "phiên âm phần từ điển cũng cần chuẩn xác" (mục 1.6).

Tài liệu này có ba phần (từ điển và phiên âm; nghe chép chính tả, kể cả từ video kèm phụ đề; đề thi thử trên máy), mỗi mục kết thúc bằng bảng phương án và khuyến nghị; mục cuối là **các câu hỏi cần người học trả lời**. Nguồn ngoài có liên kết. Ký hiệu độ tin cậy: "(V)" là đã tải hoặc đọc tệp, trang thật trong phiên này; "(trích)" là chỉ đọc được đoạn trích của trang đó trong kết quả tìm kiếm (môi trường tra cứu chặn nhiều trang gốc); "(chưa xác minh)" là chưa kiểm được. Số sao GitHub lấy ngày 2026-10-02.

---

## 0. Hiện trạng theo mã và ràng buộc chung

### Từ vựng hiện có gì

- Thẻ từ (`js/domain/vocab.js`, schema `content/schema/session.schema.json`): `word`, `meaning` (một chuỗi tiếng Việt), `pos` (một trong n, v, adj, adv, prep, conj, phr), `ipa` (+ `ipaSource: "wiktionary"`), `example` (một câu), `collocations` (một chuỗi tự do), `note`, `tags`, `audio` theo 4 giọng + `audioCredit`, `image` + `imageCredit`, `emoji`, `family` ([{ word, pos }], chỉ khi agent "chắc chắn").
- Thêm từ: panel "Thêm từ vựng" (2 trường), "Nhập nhiều từ" (dán danh sách hoặc bảng tính), tab Từ vựng của buổi, lệnh `vocab`, công cụ MCP `nhip_save_draft`. Mọi nghĩa đều do người gõ.
- Đã tự động: chính tả (Windows, offline), phiên âm (Wiktionary, nút "Tìm phiên âm" hoặc tự tìm), bản ghi phát âm (Wikimedia Commons), ảnh (Wikidata + Commons + Openverse). Tất cả gọi mạng qua một client duy nhất `tools/lib/wikimedia.mjs`: danh sách máy chủ cho phép, tối đa 10 yêu cầu/phút, User-Agent chung, không dữ liệu cá nhân.
- Điểm yếu đúng như người học nêu:
  - một `meaning` cho mỗi từ, nên cặp đồng tự khác từ loại (*record* n./v., *object*, *present*, *increase*) chỉ giữ được một nghĩa; muốn hai nghĩa phải tạo hai thẻ;
  - `inflections()` chỉ suy theo quy tắc (-s, -es, -ies, -ed, -ing); không biết bất quy tắc (*analysis → analyses*, *criterion → criteria*, *staff* không đếm được), nên thẻ "điền từ" bỏ sót;
  - `family` không có nguồn tự động; thẻ "Dạng từ" vì thế hiếm khi dùng được;
  - không có đồng nghĩa, trái nghĩa; `collocations` là chữ tự do, không có căn cứ tần suất;
  - không có mức độ (CEFR, tần suất, "có trong danh sách TOEIC không").

### Nghe

- Chưa có chép chính tả. Có sẵn: `<audio controls>` cho câu và đoạn trong bài tập, `transcript` hiện sau khi kiểm tra, `TA.speech` (giọng Windows trên máy, tốc độ 0,6–1,2×, tệp phát bằng `playbackRate` giữ cao độ), thẻ "nghe → nghĩa".
- Âm thanh lớp nằm ở `tai-lieu/<session-id>/`; máy chủ phục vụ `tai-lieu/` và `content/examples/`.

### Bài tập, đề thi

- Màn làm bài `#/quiz/:id` (`js/features/quiz.js`): từng câu, **kiểm tra ngay** và hiện giải thích, đồng hồ đếm lên, không có giới hạn giờ, không có màn "Review". Đây là chế độ luyện, không phải chế độ thi.
- `kind: "mock"` chỉ dùng để **ghi tay** điểm Listening và Reading (5–495); trang Tiến độ vẽ biểu đồ từ hai số này.
- Mô hình câu hỏi đã đủ cho cả 7 Part: `passages` (audio, image, text), `questions` (prompt, options hoặc choices, answer, explain, transcript, audio, image, part), tối đa 200 câu một bài, `scope: "full"`. Nghĩa là **không cần mô hình đề mới**, chỉ cần thêm một khối mô tả cách thi.
- Nhập đề: trang Gửi tài liệu → `content/_inbox/<ngày>/` → trợ lý (`read`, `render`, `verify`, `answers`) → `session.json` → `npm run build`. Chưa có lệnh dựng khung đề 200 câu, chưa có cách nhập "chỉ đáp án + PDF + MP3" không cần trợ lý.

### Ràng buộc giữ nguyên (AGENTS.md, ADR-001, ADR-003)

1. 0 thư viện trong ứng dụng và công cụ; chạy được cả `file://` lẫn máy chủ `127.0.0.1`.
2. Gọi mạng chỉ khi người học đồng ý; không gửi tài liệu lớp, không gửi dữ liệu cá nhân.
3. Không bịa đáp án, phiên âm, ví dụ gán cho giáo viên; thứ gì máy hoặc trợ lý điền phải có nhãn nguồn.
4. Dữ liệu người học trong `du-lieu/` (SQLite) hoặc trình duyệt; nội dung lớp trong `content/` + `tai-lieu/`.
5. Mọi tính năng mới phải hợp các nguyên tắc học (`docs/khoa-hoc-hoc-tap.md`): tự kiểm tra, giãn cách, phản hồi cụ thể, học từ lỗi.

---

## 1. Từ điển: nguồn uy tín và phương án

### 1.1 Cần gì cho một mục từ "đủ"

| Nhu cầu | Ví dụ | Hiện có |
| --- | --- | --- |
| a. Nhiều nghĩa theo từ loại (cặp đồng tự) | *record* (n.) hồ sơ · (v.) ghi lại | Một nghĩa |
| b. Dạng biến đổi, nhất là số nhiều bất quy tắc | *analysis → analyses*, *criterion → criteria* | Suy quy tắc |
| c. Họ từ (dạng từ cho Part 5) | *compete, competition, competitive, competitively* | Ghi tay |
| d. Đồng nghĩa, trái nghĩa | *postpone ≈ put off, delay; ≠ bring forward* | Không |
| e. Collocation có căn cứ | *place an order, meet a deadline* | Chữ tự do |
| f. Câu ví dụ có nguồn | | Một câu, tự viết |
| g. Mức độ, độ liên quan TOEIC | CEFR, tần suất, có trong danh sách TOEIC | Không |
| h. Nghĩa tiếng Việt | | Người gõ |

### 1.2 Nguồn dữ liệu đã rà soát

Ký hiệu: cột a–h theo bảng 1.1. "(V)" = đã tải hoặc đọc tệp thật trong phiên này; "(trích)" = chỉ đọc được đoạn trích vì môi trường tra cứu chặn trang gốc (kaikki.org, datamuse.com, tatoeba.org, các trang Wikimedia…). Thương hiệu từ điển thương mại (Oxford, Cambridge, Collins, Longman, Lạc Việt, Soha, Vdict, TFlat, Laban) **không** có nguồn dùng lại hợp pháp, chỉ để đối chiếu tay; ozdic.com và freecollocation.com chép Oxford Collocations Dictionary không phép, không lấy.

**Nguồn mở dùng được (tải một lần, chạy offline):**

| Nguồn | Cung cấp | Giấy phép | Kích thước, cách lấy | Ghi chú |
| --- | --- | --- | --- | --- |
| **Wiktionary tiếng Anh** dạng máy đọc: [kaikki.org](https://kaikki.org/dictionary/English/index.html) (wiktextract của Tatu Ylonen) | a (mỗi từ loại, mỗi từ nguyên là một mục riêng: *record* n. và v. tách sẵn), b (`forms`: số nhiều, quá khứ, phân từ, so sánh, kể cả bất quy tắc), c thô (`derived`, `related`), d (`synonyms`, `antonyms`, không gian Thesaurus:), e thưa (ví dụ gắn nhãn collocation), f (ví dụ, trích dẫn có nguồn), h một phần (`translations` mã `vi`) | CC BY-SA 4.0 (bản cũ 3.0) + GFDL | JSONL tiếng Anh khoảng 2,7–3,1 GB, 1,39 triệu đầu mục (trích); tệp theo ngôn ngữ đang bị đánh dấu **sẽ bỏ**, bản được hỗ trợ là `raw-wiktextract-data.jsonl.gz` 2,8 GB nén; cập nhật hằng tuần. Bản rút gọn sẵn: [tdulcet/compact-dictionaries](https://github.com/tdulcet/compact-dictionaries) 119 MiB, 1,06 triệu từ (trích) | Nguồn giàu nhất; phải đọc theo dòng, lọc `lang_code = "en"`, bỏ mục chỉ là dạng biến đổi; nghĩa dài, không xếp theo tần suất |
| **Wiktionary API trực tuyến** (`action=parse`, cách `tools/lib/ipa.mjs` đang dùng) | như trên, từng từ | như trên | Cần User-Agent có thông tin liên hệ, nếu không bị xếp hạng thấp (khoảng 500 yêu cầu/giờ); 429 khi vượt ([quy định](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits), trích). REST `page/definition` đang trong đợt gỡ RESTBase, chưa rõ còn đến bao giờ | Hợp với tra từng từ khi thêm; bộ phân tích wikitext đã có một phần |
| **Wiktionary tiếng Việt** ([vi.wiktionary.org](https://vi.wiktionary.org); bản kaikki của ấn bản tiếng Việt) | h (nghĩa Việt theo từng nghĩa, ví dụ có dịch), a một phần | CC BY-SA 4.0 / GFDL | 348 nghìn mục mọi ngôn ngữ (trích); phần tiếng Anh phần lớn nhập từ FVDP (dưới), tác giả đồng ý đổi giấy phép | Bản sạch về giấy phép của FVDP; chất lượng như FVDP |
| **Open English WordNet 2025** ([GitHub](https://github.com/globalwordnet/english-wordnet), [en-word.net](https://en-word.net)) | a (synset, định nghĩa ngắn), **c chính xác** (liên kết phái sinh: *compete ↔ competition ↔ competitive*; 37 nghìn liên kết danh từ, 45 nghìn động từ, 14 nghìn tính từ, V), d (đồng nghĩa = cùng synset; trái nghĩa 8 nghìn), f (khoảng 34 nghìn synset có ví dụ, V), b bất quy tắc qua `noun.exc`, `verb.exc`, `adj.exc` (V), thứ tự nghĩa theo `cntlist` | **CC BY 4.0** | JSON 10 MB, WNDB 9,6 MB (V); phát hành hằng năm | Nguồn tốt nhất cho họ từ Part 5 và đồng nghĩa; không có tần suất, không có tiếng Việt. Princeton WordNet 3.1 cũ hơn, không phát triển nữa |
| **AGID** (Automatically Generated Inflection Database, Kevin Atkinson; [wordlist.aspell.net](https://wordlist.aspell.net/other/), [bản sao](https://github.com/staticshock/wordlist/tree/master/agid)) | **b**: `infl.txt` 112.505 mục, dạng `focus N: focuses, foci 1`, `child N: children`, có mức biến thể và chú giải (V); bản chọn lọc `2of12id.txt` 47.082 mục (V) | Giấy phép tự do, giữ thông báo bản quyền (kèm WordNet 1.6, Moby) | 3,4 MB; bản 2016, không còn phát triển | Đúng việc số nhiều, quá khứ bất quy tắc; không cần npm |
| **UniMorph eng** ([GitHub](https://github.com/unimorph/eng)) | b: 652 nghìn dạng, 400 nghìn lemma (V), nhãn `N;PL`, `V;PST`…; tệp phái sinh | CC BY-SA 3.0 | 18 MB | Nhiễu (`go → countable N;PL`); AGID sạch hơn |
| **hunspell en_US** ([SCOWL](https://github.com/en-wl/wordlist)) | b dạng đều (luật phụ tố) | MIT-like | 0,6 MB | Bộ kiểm tra chính tả Windows đã thay vai này; không nối dạng bất quy tắc với từ gốc |
| **Danh sách từ TOEIC và tần suất** ([newgeneralservicelist.com](https://www.newgeneralservicelist.com)) | **g**: TOEIC Service List 1.2 (1.200 lemma, phủ 98,5–99% đề TOEIC cùng NGSL), NGSL 1.2 (2.809), Business Service List 1.2 (1.700), NAWL 1.2 (963) | TSL, BSL, NAWL **CC BY-SA 4.0**; NGSL CC BY 3.0 (trích) | XLSX, CSV, dưới 1 MB | Trả lời "từ này có đáng học cho TOEIC không" và sắp thứ tự ưu tiên |
| **CEFR-J Wordlist 1.6 + Octanove C1/C2** ([CSV](https://github.com/openlanguageprofiles/olp-en-cefrj)) | g: 7.798 dòng A1–B2 (V) + 2.136 dòng C1–C2 (V), có từ loại | CEFR-J: dùng tự do kèm trích dẫn; Octanove CC BY-SA 4.0 (V) | 280 KB | Mức CEFR cho thẻ; EFLLex, Kelly là CC BY-NC-SA, chỉ dùng riêng |
| **Tatoeba** ([tải](https://tatoeba.org/en/downloads)) | f, h: câu ví dụ tiếng Anh (khoảng 2 triệu) kèm bản dịch; cặp Anh–Việt chọn lọc của [manythings.org](https://www.manythings.org/anki/) 12.628 cặp (trích) | CC BY 2.0 FR (một phần CC0) | Bản Anh–Việt 1–2 MB; bản đầy đủ hàng trăm MB | Câu ngắn, giọng đời thường, không phải văn phong TOEIC; cần lọc |
| **FVDP Anh–Việt** của Hồ Ngọc Đức ([trang gốc](http://www.informatik.uni-leipzig.de/~duc/Dict/), [StarDict trên SourceForge](https://sourceforge.net/projects/ovdp/files/Stardict/English/), [bản sao GitHub](https://github.com/dynamotn/stardict-vi)) | **h**: hơn 109 nghìn mục, nghĩa theo từ loại, ví dụ có dịch | **GPL** | `AnhViet.zip` 13,2 MB (V); định dạng StarDict `.dict.dz` là gzip, Node đọc được bằng `zlib` | Từ điển Anh–Việt mở lớn duy nhất; dữ liệu 1997–2004, thiên Anh-Anh; GPL ràng buộc tệp biên dịch (xem 1.5) |
| **CMUdict**, **ipa-dict** | phát âm Mỹ có trọng âm, cặp danh/động từ (*record*) | BSD-2 / MIT | 3,6 MB / 5 MB | Dự phòng offline cho phiên âm (ADR-004 đã nêu) |
| **Google Books Ngram v3** | e, g: số đếm thật | CC BY 3.0 | 1-gram 13,4 GB, **2-gram 324 GB** (V) | Không khả thi cho một người học; chỉ nhắc để biết |
| ConceptNet 5.7 | d, c, một ít h | CC BY-SA 4.0 | lớn, máy chủ chập chờn | Giá trị thấp so với WordNet + Wiktionary |

**API trực tuyến (không tải, cần mạng mỗi lần):**

| Dịch vụ | Cung cấp | Điều kiện | Ghi chú |
| --- | --- | --- | --- |
| [Datamuse](https://www.datamuse.com/api/) | d (`rel_syn`, `rel_ant`), **e xếp hạng** (`rel_bga`, `rel_bgb` từ sau, từ trước; `rel_jja`, `rel_jjb` tính từ ↔ danh từ, theo Google Books Ngrams), g (`md=f` tần suất), a ngắn (`md=d`), IPA | Miễn phí, không khoá, 100.000 yêu cầu/ngày; **từ 1/1/2027 cần khoá**; phi thương mại (trích) | Collocation sách, không phải văn phong thương mại; không có số đếm thô |
| [Merriam-Webster Learner's + Collegiate Thesaurus](https://dictionaryapi.com/products/api-learners-dictionary) | a (nghĩa cho người học), b (`stems`), d, f (hơn 160 nghìn ví dụ), âm thanh | 1.000 yêu cầu/ngày mỗi khoá, tối đa 2 bộ, phi thương mại, phải hiện logo MW; điều khoản lưu trữ chưa rõ (trích) | Chỉ hiển thị, không ghi vào `session.json` |
| [Wordnik](https://developer.wordnik.com/pricing) | a, d, f, g | Miễn phí 100 yêu cầu/giờ, khoá chờ tới 7 ngày; dữ liệu nhiều giấy phép | Không ưu tiên |
| [dictionaryapi.dev](https://dictionaryapi.dev) | a, d (từ Wiktionary) | Không khoá, không cam kết, do một người duy trì | Chỉ làm dự phòng |
| [Oxford Dictionaries API](https://developer.oxforddictionaries.com) | đầy đủ | Không còn gói miễn phí: API Lite 5.000 lượt/tháng, 600 bảng Anh/năm (trích); Cambridge, Collins thu phí; Longman đã ngừng | Không dùng |

### 1.2b Việc trợ lý AI có thể làm ngay (không cần nguồn mới)

Trợ lý đọc được Wiktionary, WordNet qua lệnh và viết được nghĩa tiếng Việt. Đây là *quy trình*, không phải nguồn: mọi mục trợ lý điền phải mang `"source": "tro-ly"` (cùng tinh thần `answerSource: "tro-ly"`), người học duyệt. Hợp nhất là để trợ lý **chọn** nghĩa đúng ngữ cảnh TOEIC trong các nghĩa Wiktionary, WordNet trả về và dịch nghĩa đó sang tiếng Việt khi FVDP không có hoặc cũ, chứ không tự nghĩ ra dữ kiện.

### 1.3 Mô hình dữ liệu đề xuất

Nguyên tắc: **từ điển là lớp tham khảo, không thay nghĩa của giáo viên.** `meaning`, `example`, `collocations`, `family` hiện có vẫn là của tài liệu hoặc người học. Dữ liệu tra được nằm trong một khối riêng, có nhãn nguồn, để người học hoặc trợ lý *chọn* rồi điền sang.

```jsonc
// session.json → vocab[]: thêm khối tuỳ chọn, nội dung sở hữu (content-sync ghi đè theo hash)
"dict": {
  "retrieved": "2026-10-02",
  "senses": [                                   // a, h
    { "pos": "n", "en": "a written account of something", "vi": "hồ sơ, bản ghi", "source": "oewn" },
    { "pos": "v", "en": "to make a record of", "vi": "ghi lại, thu âm", "source": "oewn" }
  ],
  "forms": { "plural": "records", "past": "recorded", "pastParticiple": "recorded", "ing": "recording", "source": "agid" }, // b
  "family": [{ "word": "recorder", "pos": "n" }, { "word": "recording", "pos": "n" }],                                      // c (ứng viên)
  "synonyms": ["document", "register"], "antonyms": [],                                                                       // d
  "collocations": [{ "text": "keep a record", "source": "datamuse", "score": 0.73 }],                                          // e
  "examples": [{ "en": "Please keep a record of all expenses.", "vi": "Hãy ghi lại mọi khoản chi.", "source": "tatoeba" }],   // f
  "level": { "cefr": "A2", "tsl": 412, "ngsl": 985 }                                                                           // g
}
```

- Nhãn `source` theo từng mục; trang **Nguồn** (đã có cho âm thanh, ảnh, Wiktionary) ghi công thêm các nguồn này.
- `inflections()` ưu tiên `dict.forms` khi có (sửa nhỏ trong `js/domain/vocab.js`, thêm test): thẻ điền từ bắt được *analyses*.
- Thẻ "Dạng từ" dùng `family` của tài liệu, không có thì dùng `dict.family` sau khi người học bấm "Dùng họ từ này" (tránh họ từ sai do máy ghép).
- Nghĩa tiếng Việt máy tra (`vi`) chỉ hiện trong khối tra cứu; muốn thành `meaning` phải bấm chọn. Trợ lý AI điền `vi` khi nguồn mở không có thì ghi `"source": "tro-ly"` (cùng quy tắc với đáp án trợ lý).

### 1.4 Điểm tích hợp

| Nơi | Thay đổi |
| --- | --- |
| `content/schema/session.schema.json`, `tools/lib/content.mjs` (validate), `js/domain/content-sync.js` | thêm `dict` (nội dung sở hữu), kiểm tra nhãn nguồn hợp lệ |
| `tools/lib/dict.mjs` (mới) + lệnh `node tools/content.mjs dict <session-id> [--dry-run] [--online]` | tra và điền `dict` cho từ chưa có; hỏi trước khi gọi mạng, như `ipa` |
| `tools/server.mjs` `GET /api/dict?w=` | tra cho ô nhập từ (chế độ Nhip.cmd) |
| `js/features/shared/forms.js` (panel từ), `js/features/shared/word-tools.js` | nút "Tra từ điển" cạnh "Tìm phiên âm"; danh sách nghĩa theo từ loại để chọn; điền `pos`, `meaning` (nếu trống), `example`, `collocations`; chi tiết từ thêm khối "Từ điển" |
| `js/features/credits.js` | ghi công nguồn mới |
| `tools/mcp-server.mjs` | công cụ `nhip_lookup_word` (chỉ đọc) để trợ lý nào cũng tra cùng một nguồn |

### 1.5 Phương án

| Phương án | Đáp ứng a–h | Mạng | Tải một lần | Công làm | Rủi ro |
| --- | --- | --- | --- | --- | --- |
| **A. Tra trực tuyến khi thêm từ**: mở rộng "Tìm phiên âm" thành "Tra từ điển" dùng Wiktionary (client sẵn có) + Datamuse; nghĩa Việt từ vi.wiktionary; tuỳ chọn MW Learner's chỉ hiển thị | a, b, d, e (xếp hạng), f, h một phần; c thô; g không | Mỗi lần tra, 2–4 yêu cầu một từ | Không | 3–4 ngày | Phụ thuộc mạng và API đổi cấu trúc; Datamuse cần khoá từ 2027; dữ liệu MW không được lưu |
| **B. Gói từ điển offline**: script `tools/dict-build.mjs` tải (có hỏi) kaikki hoặc bản rút gọn, OEWN, AGID, danh sách TOEIC, CEFR, Tatoeba Anh–Việt, vi.wiktionary hoặc FVDP; lọc theo khoảng 6–7 nghìn lemma TOEIC + từ trong `content/` → `data/tu-dien.js` tự sinh | a, b, c, d, f, g, h; e chỉ thưa (Wiktionary) hoặc tự đếm trên Tatoeba | Không khi dùng | Khoảng 3,2 GB (kaikki gốc) hoặc khoảng 0,2 GB (bản rút gọn + các nguồn nhỏ); tệp biên dịch 15–35 MB, 5–10 MB nén | 6–9 ngày | Script biên dịch lớn phải bảo trì; nghĩa Việt cũ; tệp 20 MB nạp qua `<script>` khi mở bằng `index.html` cần nạp lười; giấy phép (dưới) |
| **C. Kết hợp (khuyên)**: lõi offline *nhỏ* ngay từ đầu (OEWN + AGID + danh sách TOEIC, CEFR: tải khoảng 15 MB, biên dịch 3–5 MB) cho họ từ, dạng bất quy tắc, đồng nghĩa, trái nghĩa, mức độ; nghĩa và ví dụ tra Wiktionary trực tuyến **theo từng từ** khi thêm và lưu vào `dict` của từ đó (CC BY-SA, ghi công); collocation từ Datamuse khi tra; nghĩa Việt từ vi.wiktionary, không có thì trợ lý điền có nhãn. Giai đoạn 2 nâng lên gói đầy đủ (B) nếu muốn offline hoàn toàn | Như A + c, g chính xác; dần dần thành từ điển riêng cho đúng các từ đã học | Chỉ lúc thêm từ mới | Khoảng 15 MB | 4–6 ngày (giai đoạn 1) + 4–6 ngày (giai đoạn 2) | Hai đường dữ liệu phải hợp nhất một định dạng `dict`; vẫn cần mạng cho nghĩa từ mới |
| **D. Trợ lý AI tra và điền toàn bộ** qua skill, MCP | Tuỳ phiên; không kiểm chứng được | Qua trợ lý | Không | 0,5 ngày (viết quy trình) | Không có căn cứ dữ liệu; chỉ nên dùng để chọn nghĩa và dịch, không làm nguồn chính |

**Giấy phép khi đóng gói** (chỉ quan trọng nếu đưa tệp từ điển vào kho GitHub hoặc gói Windows; dùng riêng trên một máy thì không phát sinh nghĩa vụ):

- Tệp biên dịch từ Wiktionary, TSL, BSL, NAWL, Octanove, UniMorph là tác phẩm phái sinh **CC BY-SA 4.0**: để riêng một tệp dữ liệu kèm NOTICE (nguồn, liên kết, giấy phép, ghi "đã chỉnh sửa"); mã ứng dụng giữ giấy phép hiện tại. Nguồn CC BY (OEWN, Tatoeba, NGSL) chỉ cần ghi công và trộn được vào tệp đó. Nguồn NC (EFLLex, Kelly, bản COCA miễn phí, dữ liệu rút từ Datamuse) không được trộn vào tệp phân phối.
- **FVDP là GPL**: để nguyên tệp cạnh chương trình là "gộp đơn thuần" (chương trình không phải GPL), nhưng *biên dịch* nghĩa FVDP vào tệp từ điển chung biến tệp đó thành GPL và **không** thể đồng thời là CC BY-SA ([GNU FAQ](https://www.gnu.org/licenses/gpl-faq.html#MereAggregation)). Cách sạch: lấy cùng dữ liệu đó từ vi.wiktionary (CC BY-SA 4.0, tác giả đã đồng ý), hoặc để nghĩa FVDP trong một tệp GPL riêng. Danh sách cho phép của `npm run package` phải loại tệp từ điển chưa có NOTICE.
- WordNet: giữ thông báo; CMUdict: giữ thông báo BSD; AGID, SCOWL: giữ thông báo của Atkinson.

**Khuyến nghị:** C. Nó giải quyết ngay bốn thiếu hụt người học nêu (nghĩa theo từ loại, số nhiều bất quy tắc, đồng nghĩa, collocation có xếp hạng) mà không cần tải 3 GB; dữ liệu tra về được lưu có nhãn nguồn nên lần sau không cần mạng. Nếu người học muốn hoàn toàn offline ngay, chọn B với bản rút gọn 119 MiB thay cho kaikki gốc.

### 1.6 Phiên âm chuẩn xác (yêu cầu bổ sung ngày 2026-10-02)

**Hiện trạng.** `tools/lib/ipa.mjs` lấy IPA từ Wiktionary theo giọng và từ loại rồi chuẩn hoá bằng thay thế ký tự (ɹ→r, ɛ→e, bỏ dấu chấm…). ADR-004 đo 73/74 từ có đủ hai giọng và trọng âm. Người học muốn phiên âm "chuẩn xác": đúng như từ điển học tiếng in ra, nhất quán giữa các từ, và biết được khi nào máy không chắc.

**Các quy ước đang tồn tại** (đọc từ trang hướng dẫn phát âm của từng từ điển, phần lớn qua đoạn trích vì môi trường chặn trang gốc):

| Từ điển | Kiểu | Điểm nhận dạng |
| --- | --- | --- |
| [Oxford Learner's (OALD)](https://www.oxfordlearnersdictionaries.com/about/english/pronunciation_english) | một dạng Anh (RP) và một dạng Mỹ (GA) | Mỹ **giữ dấu dài**, viết *bird* /bɜːrd/, *letter* /ˈletər/; (r) chỉ ở giọng Anh; âm vỗ Mỹ t̬; không dấu chấm âm tiết |
| [Oxford Advanced American](https://www.oxfordlearnersdictionaries.com/about/pronunciation_american_english) | khoá Mỹ riêng | **không** dấu dài, ər, ɛ: hai khoá "Oxford" không tương thích nhau |
| [Cambridge](https://dictionary.cambridge.org/help/phonetics.html) | Anh và Mỹ cạnh nhau | Mỹ ɝː, ɚ; dấu chấm âm tiết; ᵊ cho ə tuỳ chọn; giữ dấu dài |
| [Longman LDOCE](https://www.ldoceonline.com/dictionary/pronunciation-table), [LPD của Wells](https://www.phon.ucl.ac.uk/home/wells/lpd2.htm) | Anh $ Mỹ | chữ nghiêng là âm tuỳ chọn nên đọc, chữ nhỏ là âm chèn nên bỏ; LDOCE có ɒː riêng cho Mỹ |
| [Merriam-Webster Learner's](https://www.britannica.com/dictionary/eb/help/ipa) | chỉ Mỹ, IPA | ɑː, ɛ, ɚ; API trả `hwi.prs[].ipa`; bản Collegiate dùng ký hiệu riêng của MW, không phải IPA |
| [Wikipedia Help:IPA/English](https://en.wikipedia.org/wiki/Help:IPA/English) | một phiên âm cho cả RP và GA | ɛ thay e, ɜːr, luôn viết r sau nguyên âm |
| [Wiktionary Appendix:English pronunciation](https://en.wiktionary.org/wiki/Appendix:English_pronunciation) | cột RP, GA, Canada, Úc… | ɹ, ɛ; GA ɝ ɚ; **không ép từng mục theo một khoá**: người soạn trộn hẹp và rộng, dấu dài có hoặc không, nguyên âm yếu ɨ ɪ̈ ᵻ |

**Nguồn dữ liệu kiểm chéo** (ngoài Wiktionary; số đếm là đã tải tệp và đếm trong phiên này, ký hiệu V):

| Nguồn | Phủ | Từ loại | Giấy phép | Ghi chú |
| --- | --- | --- | --- | --- |
| [CMUdict](https://github.com/cmusphinx/cmudict) | 126.052 từ + 9.114 biến thể, Mỹ, ARPAbet có trọng âm (V) | không (biến thể *record* không ghi loại) | BSD-2 | nhân chứng Mỹ độc lập; không tách âm tiết, trọng âm phụ của từ ghép không nhất quán |
| [Open English WordNet](https://github.com/globalwordnet/english-wordnet) | 43.532 giá trị phiên âm cho 27.938 lemma; GB 13.600, US 12.588; 8.716 lemma có cả hai (V) | **có** | CC BY 4.0 | nhập từ Wiktionary nên cùng lỗi: 10.362 giá trị còn dấu chấm, 294 có hai trọng âm chính, 586 từ nhiều âm tiết không có trọng âm (V); chỉ phủ 52/108 từ TOEIC thử |
| [Britfone](https://github.com/JoseLlarena/Britfone) | 15.212 từ, Anh (V) | không | MIT | gốc một phần từ CMUdict và các từ điển, không hoàn toàn độc lập |
| [ipa-dict](https://github.com/open-dict-data/ipa-dict) | en_US 125.927, en_UK 65.119 (V) | không; en_UK thiếu cặp đồng tự | repo MIT, en_UK gốc GPL-3 | en_US gộp ʌ→ə, ɚ→ɝ nên khớp kém nhất; en_UK giống kết quả eSpeak |
| [WikiPron](https://github.com/CUNY-CL/wikipron) | 106.931 từ Mỹ, 106.688 từ Anh trích từ Wiktionary (V) | không | CC BY-SA 3.0 | bản chụp Wiktionary sẵn dùng offline |
| [Misaki](https://github.com/hexgrad/misaki) (G2P của Kokoro) | us_gold 90.201, gb_gold 87.352, khoảng 790 cặp đồng tự có từ loại (V) | một phần | mã Apache-2.0, **dữ liệu chưa rõ nguồn** | chỉ để đo lúc phát triển |
| [eSpeak NG](https://github.com/espeak-ng/espeak-ng) | luật + 5.565 ngoại lệ (V) | một phần | GPL-3 | đoán được từ lạ; không có số đo WER tiếng Anh công bố; trái quy tắc "không có thì để trống" |
| BEEP, Unisyn, CELEX, dữ liệu Oxford, Longman | lớn | có | chỉ nghiên cứu hoặc trả phí | không dùng được trong ứng dụng |

**Số đo đã chạy trong phiên** (bản thử Python, cùng cách chuẩn hoá về một bảng ký hiệu theo giọng; "lỏng" = bỏ ː, dấu chấm, dấu nối, mở âm tuỳ chọn, ʌ và ɪ không trọng âm ≡ ə):

| Cặp nguồn (cùng giọng) | Số từ chung | Khớp âm + trọng âm (lỏng) | Chỉ biến thể đầu | Vị trí trọng âm khớp |
| --- | --- | --- | --- | --- |
| Misaki US so với CMUdict | 2.465 | 96,0% | 92,1% | 99,0% |
| CMUdict so với OEWN-US (gốc Wiktionary) | 832 | 89,8% | 84,4% | 97,0% |
| Misaki GB so với Britfone | 2.429 | 96,1% | 91,6% | 98,5% |
| Britfone so với OEWN-GB (gốc Wiktionary) | 840 | 87,9% | 79,0% | 94,6% |
| 108 từ TOEIC: Misaki US so với CMUdict | 108 | 94,4% | 82,4% | 97,2% |

Đọc kết quả: trọng âm là thứ kiểm chéo đáng tin nhất (93–99%); nguồn Mỹ biên tập kỹ khớp nhau 90–96% sau chuẩn hoá; Wiktionary chỉ khớp 86–90% và phần lệch chủ yếu do quy ước (ɪ/ə yếu, ʌ/ə, phụ âm âm tiết, lược ə, yod *schedule*), không phải sai thật; **biến thể nào đứng đầu** làm lệch 5–15 điểm nên phải chọn theo từ loại. Số liệu công bố: mô hình đoán phát âm huấn luyện trên CMUdict sai 20–25% từ ([Yolchuyeva và cộng sự, 2019](https://www.isca-archive.org/interspeech_2019/yolchuyeva19_interspeech.pdf), trích), trên dữ liệu Wiktionary sai 42–45% và ban tổ chức SIGMORPHON ghi nhận một phần lỗi nằm ở chính dữ liệu vàng ([SIGMORPHON 2021](https://aclanthology.org/2021.sigmorphon-1.13/), trích); vì vậy không dùng mô hình đoán làm nguồn.

**Phương án**

| Phương án | Chuẩn xác | Offline | Công làm | Ghi chú |
| --- | --- | --- | --- | --- |
| A. Giữ Wiktionary, chỉ sửa bộ chuẩn hoá (tách ký hiệu, một quy ước đích) | nhất quán hơn, nhưng vẫn không biết lúc nào sai | như nay | 2 ngày | thiếu nhân chứng |
| **B. Wiktionary + quy ước OALD + kiểm chéo offline (CMUdict cho Mỹ, Britfone cho Anh, OEWN làm bộ đệm có từ loại) + kiểm tra hợp lệ + bộ vàng 300 mục** | cao: tự chấp nhận 90–96%, phần còn lại có cờ với lý do | kiểm chéo offline cho tập từ TOEIC | 5–7 ngày | **Khuyên.** Chi tiết ở `docs/luu-tru/ke-hoach-v3.md` §A2 |
| C. Thay Wiktionary bằng Merriam-Webster Learner's (API) | tốt cho Mỹ, không có Anh, không được lưu | không | 2 ngày | trái mục tiêu offline và hai giọng |
| D. Thêm bộ đoán phát âm (eSpeak NG) cho từ lạ | kém (không có số đo; GPL) | có | 2 ngày | không hợp quy tắc "không bịa" |
| E. Từ điển thương mại (Oxford, Cambridge, Longman) | chuẩn nhất | — | — | không có giấy phép dữ liệu; chỉ dùng để gõ bộ vàng kiểm thử riêng |

**Khuyến nghị:** B, làm cùng A1 (chung lõi `data/tu-dien-loi.js`). Quy ước đích kiểu OALD (Mỹ giữ dấu dài, ər, ɜːr; Anh ɜː, ə, bỏ (r); không dấu chấm; mở âm tuỳ chọn), vì đó là kiểu sách TOEIC ở Việt Nam in và là kiểu các mẫu trong `content/examples/` đang dùng (/ˈkwɔːrtərli/, /hoʊst/).

---

## 2. Nghe chép chính tả

### 2.1 Sản phẩm và dự án mã nguồn mở đã xem

Lưu ý nguồn: nhiều trang sản phẩm (dailydictation.com, dictationstudio.com, languagereactor.com, study4.com…) không mở được từ môi trường tra cứu; mô tả lấy từ đoạn trích của chính trang đó, bài đánh giá hoặc mã nguồn công khai. Kho GitHub thì đọc được đầy đủ.

**Sản phẩm:**

| Sản phẩm | Nguồn âm thanh | Cách chép và chấm | Điều đáng học |
| --- | --- | --- | --- |
| [DailyDictation](https://dailydictation.com/) | hơn 1.000 bài tự soạn theo chủ đề và nội dung từ YouTube; miễn phí | nghe **từng câu**, gõ, so với lời thoại; mỗi ngày một bài mới | vòng 4 bước *nghe → gõ → so → đọc lại*; bài ngắn hằng ngày |
| [Dictation Studio](https://news.ycombinator.com/item?id=44342247) (giao diện mở: [nasuf/dictation-studio-ui](https://github.com/nasuf/dictation-studio-ui)) | chỉ video YouTube, 14 kênh chọn lọc; phụ đề lấy từ máy chủ riêng (không công khai cách lấy) | chuẩn hoá chữ thường, bỏ dấu câu, "21" = "twenty-one", bỏ sở hữu cách, so **từng từ bằng Levenshtein** (độ giống = 1 − d/độ dài); tự lưu tiến độ mỗi 30 giây | chấm mềm từng từ; tự lưu và khôi phục |
| [Listen and Write](https://www.listen-and-write.com/) | VOA, YouTube; 7 thể loại, có cấp độ | ba chế độ trên cùng bài: **Full** gõ hết, **Quick** chỉ gõ chữ cái đầu mỗi từ, **Blank** điền khuyết | bậc thang độ khó trên cùng một đoạn âm thanh |
| [VoiceTube](https://apps.apple.com/us/app/voicetube-learn-english/id641446200) | YouTube phân cấp, gắn nhãn giọng Mỹ, Anh, Úc; phụ đề song ngữ | lặp một câu; chế độ 聽寫 (chép), điền khuyết khi băng chạy | gắn nhãn giọng; lặp câu |
| [LingoClip](https://fltmag.com/lyricstraining/) (LyricsTraining cũ) | video ca nhạc YouTube | video **dừng ở mỗi chỗ trống đến khi gõ đúng**; `•••` báo số chữ; mức 10/25/50/100% từ bị khuyết; `-` lộ một chữ, Backspace nghe lại dòng, Tab bỏ qua | dừng-đến-khi-đúng; mức khuyết theo %; phím `-`, Backspace, Tab |
| [Language Reactor](https://www.languagereactor.com/) (tiện ích Chrome, YouTube + Netflix) | phụ đề của video | **không có chế độ gõ**; "listening mode" làm mờ phụ đề rồi lộ; phím A/S/D câu trước/nghe lại/câu sau, Q tự dừng | bộ phím A/S/D/Q; mờ rồi lộ |
| [YouGlish](https://fltmag.com/youglish/) | kho phụ đề YouTube | nhảy tới vài giây trước từ cần tìm; lọc giọng | tra từ trong ngữ cảnh thật (hợp với tab từ vựng) |
| [Speechling](https://speechling.com/help/dictation) | người bản ngữ thu riêng | một câu một thẻ; Check báo từ đúng sai; Give Up hiện đáp án; đánh dấu ôn lại; Ctrl Enter nghe, Enter chấm | luồng bỏ cuộc → đưa vào hàng ôn |
| [LingQ](https://www.lingq.com/blog/complete-guide-importing-lingq/) | nhập video YouTube có phụ đề qua tiện ích | chép chính tả là **một trong năm kiểu thẻ ôn** (SRS) | chép chính tả như một kiểu thẻ ôn, hợp với FSRS của Nhịp |
| Ứng dụng TOEIC: [TOEIC Listening, Dictation 990](https://play.google.com/store/apps/details?id=com.iter.dictation), [Go Dictation – Nghe & chép](https://play.google.com/store/apps/details?id=com.duyleo.dictation) | băng ETS 2021–2024 kèm lời thoại, cả 4 Part nghe; dừng mỗi 5–10 từ, nghe lại 1–2 lần, so lời thoại, điền khuyết | gõ từng từ | **chính là tapescript ETS tách câu**: Nhịp làm được từ tài liệu lớp |
| Thị trường Việt Nam: [WELE](https://wele-learn.com/), [STUDY4 Complete TOEIC](https://study4.com/courses/28/complete-toeic/), [FluentDictation](https://fluentdictation.com/vi) | WELE: lộ trình A2–C1; STUDY4: mục chép chính tả từ điền một từ tới cả câu dài, chỉnh tốc độ, băng ETS và New Economy; FluentDictation: dán URL YouTube, tách câu ngắn, phụ đề song ngữ, chấm độ chính xác tức thì | | mức khó tăng dần từ một từ tới cả câu; dán URL YouTube |

Mẫu chung đáng chép: đơn vị là **câu** với phím nghe lại; bậc thang độ khó trên cùng âm thanh (tỉ lệ khuyết, chữ cái đầu); gợi ý tăng dần (chữ cái đầu → nghe chậm → hiện đáp án); tô từng từ đúng sai với chuẩn hoá mềm; bỏ cuộc thì vào hàng ôn; tự lưu; ứng dụng TOEIC chỉ đơn giản dùng lời thoại ETS tách câu.

**Mã nguồn mở** (tìm trên GitHub theo "youtube dictation", "listen and type", "subtitle dictation", "nghe chép chính tả"; không có dự án chép chính tả YouTube nào trên khoảng 30 sao, chủ yếu là dự án cá nhân 2025–2026; công cụ lớn là trình phát học ngôn ngữ, không có chế độ gõ):

| Dự án | Sao, công nghệ, giấy phép | Lấy âm thanh và phụ đề | Tách câu và chấm |
| --- | --- | --- | --- |
| [LinguaClip](https://github.com/Samuelxiaozhuofeng/LinguaClip) | 27★, Tauri + React, AGPL-3.0, còn cập nhật | Whisper chạy máy (mô hình khoảng 580 MB, bản nhẹ 190 MB); YouTube qua yt-dlp (chỉ Mac); tệp `.srt` | so từng từ, gạch lỗi; chế độ mờ; điền khuyết 3 mức; xuất Anki; có SRS |
| [media_dictation](https://github.com/oneminute/media_dictation) | Python, MIT | phát bằng trình phát YouTube; phụ đề qua youtube-transcript-api (ghi chú bị chặn IP đám mây) | gộp mảnh phụ đề thành câu; so dãy từ: thay, thiếu, thừa; Enter chấm (sửa từng lỗi một), Ctrl nghe lại, Tab chuyển câu |
| [LiTy](https://github.com/voidism/LiTy) | 10★, Python, MIT | yt-dlp tải âm thanh và phụ đề | cắt theo số ký tự; khoảng cách Levenshtein có hiển thị khác biệt; ghi độ chính xác và số từ mỗi phút theo từng lần nghe |
| [eartype](https://github.com/gledsonmiranda/eartype) | Next.js, 2026 | phát bằng **YouTube IFrame API**; phụ đề qua yt-dlp ("gọi từ Node thuần bị YouTube chặn"); dán SRT/VTT dự phòng | đoạn 3–8 giây; dừng bằng cách hỏi `getCurrentTime()` mỗi 100 ms; chuẩn hoá co rút ("I'm gonna go" = "I am going to go"); Enter chấm, Ctrl Enter nghe lại, Ctrl → lộ đáp án |
| [lingo-practice](https://github.com/Doomdail/lingo-practice) | tiện ích trình duyệt, MIT | đọc phụ đề từ chính trang YouTube hoặc tệp SRT/VTT | **gợi ý tăng dần: chữ cái đầu → nghe lại 0,75× → hiện**; điểm = số câu tự làm đúng, tách riêng số câu có gợi ý, đã lộ, bỏ qua; xuất CSV/JSON |
| [NihonDictate](https://github.com/DWildShace/NihonDictate) | React + Express, MIT, tác giả Việt (Nhật → Việt) | thư viện `youtube-transcript` (cào timedtext) | tự tách câu với khoảng an toàn 0,22 giây; so từng ký tự; nghiêm hoặc thoáng; Ctrl Space nghe lại, Enter chấm, Alt N câu sau; shadowing ghi âm |
| [english-practice-lab](https://github.com/Shadyupup/english-practice-lab) | Python chuẩn + HTML/JS, MIT | yt-dlp âm thanh và phụ đề, ffmpeg | so **LCS theo từ**; **sổ lỗi tự động**, xoá mục sau một lần làm lại hoàn hảo; đường tiến độ hằng ngày; shadowing |
| [Echoline](https://github.com/Neurocoda/Echoline) | React + máy chủ whisper.cpp, MIT | whisper.cpp `tiny.en` | gộp mảnh Whisper về ranh giới câu, tránh cắt ở số thập phân, viết tắt; Space phát, ←/→, R lặp, H hiện đáp án |
| [Kurzgeschichten](https://github.com/islemzrelli/Kurzgeschichten) | JS thuần + IndexedDB + Web Audio, MIT | người học tải lên chữ và âm thanh | **kéo mốc trên dạng sóng để căn từng câu**; đồng hồ độ chính xác, danh sách từ khó, ôn giãn cách |
| Trình phát không có chế độ gõ: [LLPlayer](https://github.com/umlx5h/LLPlayer) (4.325★, phụ đề kép, whisper.cpp, yt-dlp), [asbplayer](https://github.com/killergerbah/asbplayer) (khoảng 1.500★, tự dừng ở đầu/cuối phụ đề, Anki), [voracious](https://github.com/rsimmons/voracious) (371★) | | | tham khảo cách dừng theo phụ đề |

Điểm chung kỹ thuật: phát bằng IFrame YouTube hoặc tệp đã tải; phụ đề bằng yt-dlp (bền nhất 2025–2026), youtube-transcript-api hoặc cào DOM; Whisper chỉ khi không có phụ đề; chấm bằng Levenshtein hoặc LCS theo từ sau khi hạ chữ thường và bỏ dấu câu.

### 2.2 Các trang lấy video YouTube và làm chức năng này thế nào

Một trang chép chính tả cần ba thứ: âm thanh (hoặc trình phát), lời thoại, và mốc thời gian từng câu. Với YouTube, mỗi thứ có một đường chính thức và một đường "chui".

**1. Phát video: YouTube IFrame Player API (chính thức, hợp điều khoản).** Nhúng `https://www.youtube.com/iframe_api`, tạo `new YT.Player(el, { videoId, playerVars, events })`, iframe phải có `enablejsapi=1` và nên có `origin` là trang nhúng ([tài liệu](https://developers.google.com/youtube/iframe_api_reference)). Có `playVideo`, `pauseVideo`, `seekTo`, `getCurrentTime`, `setPlaybackRate` (chỉ các mức rời rạc YouTube cho, không có 0,6× như Nhịp), `loadVideoById({ startSeconds, endSeconds })`, sự kiện `onStateChange`, `onError` (101/150: chủ video cấm nhúng). **Không có lệnh "phát từ t1 đến t2"**: muốn phát một câu phải `seekTo(start)`, `playVideo()` rồi hỏi `getCurrentTime()` mỗi 100 ms và `pauseVideo()` ở mốc cuối (cách eartype làm, trễ khoảng 60–100 ms, rơi vào khoảng lặng nên không sao). Điều kiện bắt buộc ([Required Minimum Functionality](https://developers.google.com/youtube/terms/required-minimum-functionality), [Developer Policies](https://developers.google.com/youtube/terms/developer-policies)): khung ≥ 200×200 px, **không phủ gì lên trình phát**, không tải, không tách âm thanh khỏi video. Tự phát có tiếng chỉ sau khi người học bấm hoặc gõ phím ([chính sách Chromium](https://www.chromium.org/audio-video/autoplay/)). **Giới hạn quan trọng với Nhịp:** trên trang `file://` API không chạy (tham số `origin` không khớp, sự kiện `postMessage` bị bỏ; từ cuối 2025 YouTube trả **lỗi 153** khi thiếu Referer, [ghi nhận](https://simonwillison.net/2025/Dec/1/youtube-embed-153-error/), [Tauri issue](https://github.com/tauri-apps/tauri/issues/14422)); qua `http://127.0.0.1:5180` (Nhip.cmd) thì chạy bình thường. Vậy chế độ YouTube chỉ có khi mở bằng Nhip.cmd.

**2. Lời thoại.**
- *Chính thức:* YouTube Data API v3 `captions.download` cần OAuth **và quyền chủ video**, video người khác bị 403 ([tài liệu](https://developers.google.com/youtube/v3/docs/captions/download)). Vô dụng cho video học.
- *Không chính thức (các trang và dự án mở đang dùng):* điểm cuối `timedtext` của YouTube. [youtube-transcript-api](https://github.com/jdepoix/youtube-transcript-api) (8.407★, MIT, Python) trả `{text, start, duration}` kể cả phụ đề tự động, nhưng README cảnh báo có thể hỏng bất cứ lúc nào và **YouTube chặn phần lớn IP máy chủ đám mây**, IP nhà vẫn chạy ([issue 593](https://github.com/jdepoix/youtube-transcript-api/issues/593)). [yt-dlp](https://github.com/yt-dlp/yt-dlp) (194 nghìn★, Unlicense): `yt-dlp --skip-download --write-subs --write-auto-subs --sub-langs en --sub-format json3` giữ mốc **từng từ**; từ 7/2025 YouTube giới hạn `timedtext` theo IP, hay bị 429, cần cookie trình duyệt, `--sleep-subtitles`, PO token ([issue 13770](https://github.com/yt-dlp/yt-dlp/issues/13770), [13831](https://github.com/yt-dlp/yt-dlp/issues/13831), [PO Token Guide](https://github.com/yt-dlp/yt-dlp/wiki/PO-Token-Guide)). Cả hai là "truy cập tự động" mà [Điều khoản YouTube](https://www.youtube.com/t/terms) cấm; chưa thấy ghi nhận xử lý cá nhân, nhưng mong manh về kỹ thuật.
- *Thủ công, hợp điều khoản:* trên youtube.com, mô tả video → **"Show transcript"** mở bảng lời thoại có mốc thời gian theo dòng, chọn hết, sao chép, dán vào Nhịp ([hướng dẫn](https://zapier.com/blog/youtube-video-transcript/)). Mốc dòng là mốc bắt đầu (độ phân giải giây), đủ để gieo ranh giới câu rồi chỉnh bằng tay. Tệp `.srt`/`.vtt` người học có sẵn cũng dán được.

**3. Tải âm thanh:** `yt-dlp -x --audio-format mp3` (cần ffmpeg), cùng rào cản chống bot như trên. Điều khoản YouTube cấm tải trừ khi YouTube cung cấp tính năng (Premium); hầu hết trang và dự án mở vẫn làm; dùng riêng trên máy nhà thì rủi ro thực tế thấp nhưng vẫn là vi phạm điều khoản, nên **không** đưa thành đường tự động trong Nhịp.

**4. Tạo lời thoại khi không có (nhận dạng giọng nói trên máy):**

| Công cụ | Ghi chú |
| --- | --- |
| [openai/whisper](https://github.com/openai/whisper) (110 nghìn★, MIT) | Python + PyTorch + ffmpeg; mô hình tiny 39 M tham số (khoảng 10× thời gian thực) tới large 1,55 tỷ; mốc theo đoạn, `--word_timestamps` theo từ |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (54 nghìn★, MIT, C/C++) | chạy CPU; mô hình tiny 75 MiB, base 142 MiB, small 466 MiB; **có zip Windows dựng sẵn** 8–20 MB ([releases](https://github.com/ggml-org/whisper.cpp/releases)); chỉ dòng lệnh; không căn chỉnh theo văn bản cho sẵn |
| [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (25,7 nghìn★, MIT), [WhisperX](https://github.com/m-bain/whisperX) (24,3 nghìn★, BSD-2) | nhanh hơn 4×; WhisperX có mốc từng từ bằng căn chỉnh wav2vec2 và hàm `align()` cho đoạn có sẵn |
| Ứng dụng Windows cho người không lập trình: [Subtitle Edit](https://github.com/SubtitleEdit/subtitleedit) (14,4 nghìn★, MIT; Video → Audio to text (Whisper), tự tải mô hình, xuất SRT), [Buzz](https://github.com/chidiwilliams/buzz) (21,8 nghìn★, MIT), [Faster-Whisper-XXL](https://github.com/Purfview/whisper-standalone-win) (exe, không cần Python) | đường dễ nhất cho người học tự tạo SRT từ tệp dài |
| Trong trình duyệt: [transformers.js](https://github.com/huggingface/transformers.js) + [whisper-web](https://github.com/xenova/whisper-web) (3,3 nghìn★, MIT) | chạy hoàn toàn trên máy; whisper-tiny 41 MB, base 77 MB; đo thực tế khoảng 10× thời gian thực với base ([số đo](https://github.com/huggingface/transformers.js/issues/894)); đủ cho đoạn 1–3 phút, sai ở tên riêng và số |
| [Vosk](https://github.com/alphacep/vosk-api) + [vosk-browser](https://github.com/ccoreilly/vosk-browser) | mô hình nhỏ 40 MB, kém Whisper, không dấu câu; bản WASM 4 năm không cập nhật |
| Web Speech API `SpeechRecognition` | Chrome gửi âm thanh lên Google, chỉ nhận micro, không nhận tệp; chế độ trên máy mới có từ Chrome 139 (tuỳ chọn), Edge mới ở bản thử | không dùng để chép tệp |

**5. Căn chỉnh lời thoại có sẵn với âm thanh (tapescript TOEIC + MP3 → mốc từng câu):** [aeneas](https://github.com/readbeyond/aeneas) (AGPL, Python 2.7/3.5, bản cuối 2017, đúng việc căn câu), WhisperX `align()`, [Montreal Forced Aligner](https://github.com/MontrealCorpusTools/Montreal-Forced-Aligner) (MIT, nặng), [gentle](https://github.com/lowerquality/gentle) (không có bản Windows), torchaudio CTC, [ctc-forced-aligner](https://github.com/MahmoudAshraf97/ctc-forced-aligner); tất cả cần Python. Duy nhất không cần Python: [echogarden](https://github.com/echogarden-project/echogarden) (Node ≥ 18, Windows; `echogarden align speech.mp3 transcript.txt` → SRT/JSON mốc từng từ), nhưng là gói npm có phụ thuộc nên chỉ chạy như công cụ ngoài, không nằm trong Nhịp. Cách không cần cài gì: (a) **bấm đánh dấu khi nghe** như các trình làm lời bài hát LRC ([LRC Maker](https://github.com/magic-akari/lrc-maker), 1.388★, MIT: Space chèn mốc, Backspace lùi, ←/→ ±5 giây), một hội thoại Part 3 mất khoảng 1 phút; (b) **tách khoảng lặng** bằng Web Audio API: `decodeAudioData`, RMS cửa sổ 20–50 ms, đoạn dưới ngưỡng khoảng −40 dBFS dài hơn N ms là ranh giới, cắt ở giữa khoảng lặng ([giải thích](https://dev.to/toolswebs1/how-silence-detection-works-rms-thresholds-and-audio-signal-processing-basics-1bo0)); băng ETS thu sạch nên tốt, ranh giới câu trong hội thoại có khoảng lặng ngắn nên ghép với số câu của lời thoại (chọn N−1 khoảng lặng dài nhất) hoặc chỉnh tay.

**6. Chấm bài gõ:** thư viện phổ biến là [jsdiff](https://github.com/kpdecker/jsdiff) (9,2 nghìn★, BSD-3) và diff-match-patch (đã lưu trữ); với quy tắc 0 thư viện, một hàm Levenshtein hoặc LCS theo từ khoảng 60 dòng có truy vết (thay, thiếu, thừa) là đủ, đúng như LiTy, media_dictation, english-practice-lab, Dictation Studio đang làm. Công thức chuẩn hoá tham khảo [EnglishTextNormalizer của Whisper](https://raw.githubusercontent.com/openai/whisper/main/whisper/normalizers/english.py) và [jiwer](https://github.com/jitsi/jiwer): chữ thường, bỏ từ đệm (uh, um), mở co rút (*won't → will not*, *'s → is*, *'ve → have*), *Mr.*, *Dr.*, số viết chữ ↔ số, 1.741 cặp chính tả Anh ↔ Mỹ (*colour/color*, *organisation/organization*), bỏ dấu câu, gộp khoảng trắng; đo WER từ số thay, thiếu, thừa.

**Cơ sở sư phạm (ngắn).** Chép chính tả luyện giải mã từ dưới lên (tách dòng âm thành từ, nghe dạng yếu, nối âm), kỹ năng mà Field (2008, *Listening in the Language Classroom*) cho là bị bỏ quên. Thực nghiệm: Kiany & Shiramiry (2002, *TESL Canada Journal* 20(1)) 11 buổi chép chính tả cho điểm nghe hiểu cao hơn nhóm đối chứng rõ rệt ([bài](https://teslcanadajournal.ca/index.php/tesl/article/view/938)); Rahimi (2008, *Asian EFL Journal* 10(1)) chép khuyết cho mức tăng 5,3 so với 0,33; Siegel & Siegel (2015, *SSLLT* 5(4)) chương trình luyện giải mã (chép, chuyển lời) cải thiện điểm chép và nghe ([bài](https://pressto.amu.edu.pl/index.php/ssllt/article/view/4322)); tại Việt Nam, Vũ Thị Thu Trinh (2026, *Tạp chí Khoa học ĐH Mở TP.HCM* 16(7)) thấy bằng chứng thuyết phục ở người học tiền trung cấp ([bài](https://journalofscience.ou.edu.vn/index.php/soci-en/article/view/3924)). Nation & Newton (2009) xếp chép chính tả và dictogloss vào mạch "học tập trung vào ngôn ngữ", bổ trợ chứ không thay nghe hiểu nghĩa. Shadowing (Hamada 2016, *Language Teaching Research* 20(1)) cải thiện nhận âm vị cho mọi trình độ nhưng điểm nghe hiểu chỉ tăng ở nhóm thấp ([bài](https://eric.ed.gov/?id=EJ1084744)). Suy ra cho thiết kế: đoạn ngắn; phát tốc độ thường trước, nghe chậm là *gợi ý* không phải mặc định; phản hồi từng từ ngay; lỗi đi vào ôn giãn cách và sổ lỗi sai; shadowing là bước tuỳ chọn sau khi chấm.

### 2.3 Thiết kế đề xuất cho Nhịp

**Nguồn âm thanh, theo thứ tự ưu tiên:**

1. **Âm thanh lớp đã có** trong bài nghe Part 1–4 (`question.audio`, `passage.audio`) kèm `transcript`: đây là tài liệu hợp lệ nhất (dùng cá nhân, offline) và đúng giọng đề thi. Mỗi câu Part 2 là một bài chép ngắn; hội thoại Part 3, bài nói Part 4 chép theo từng lượt nói hoặc từng câu.
2. **Giọng Windows đọc câu** (đã có `TA.speech`): chép chính tả câu ví dụ của từ vựng, câu Part 5, câu trong lời thoại khi không có tệp. Không cần mốc thời gian, chạy offline ngay; đổi lại là giọng máy.
3. **Video hoặc âm thanh người học tải lên kèm phụ đề** (SRT, WebVTT, ASS/SSA, TTML, SBV, json3, LRC, SAMI, MicroDVD, JSON của Whisper…) hoặc lời thoại dán: bộ phân tích tự tách câu và nhóm bài trong vài giây; trợ lý làm giàu khi được nhờ (mục 2.5).
4. **YouTube nhúng** qua IFrame Player API, lời thoại do người học dán hoặc tệp `.srt`/`.vtt`: cần mạng, không tải video (hợp điều khoản).
5. Tải video và nhận dạng giọng nói (yt-dlp + Whisper) như nhiều trang vẫn làm: mạnh nhất nhưng trái điều khoản YouTube và cần cài công cụ ngoài; **không** đưa vào mặc định.

**Dữ liệu (nội dung sở hữu, trong `session.json`):**

```jsonc
"dictations": [{
  "id": "ct-hoi-thoai-1",
  "title": "Hội thoại 1 (Part 3, câu 32–34)",
  "audio": "tai-lieu/2026-10-02-part-3/p3-32-34.mp3",        // hoặc "tts": true (giọng máy đọc từng câu)
  "source": "tai-lieu",                                      // tai-lieu | tts | youtube
  "segments": [
    { "start": 0.0, "end": 3.1, "text": "Hi, Daniel. Did you get a chance to look at the catering quotes for the client dinner?", "speaker": "W" },
    { "start": 3.1, "end": 7.4, "text": "I did. The quote from Harbor Kitchen is the lowest, but they can't deliver before six o'clock.", "speaker": "M" }
  ]
}]
```

- Không có `segments`: ứng dụng tự tách câu từ `transcript` theo dấu câu và lượt nói, mốc thời gian lấy bằng **tách khoảng lặng** (Web Audio API: giải mã tệp, năng lượng RMS từng 20 ms, khoảng lặng dài hơn 300–400 ms là ranh giới; ghép số ranh giới với số câu theo độ dài chữ). Đề ETS đọc sạch, cách này đủ dùng cho Part 2–4; sai thì người học sửa bằng chế độ "Đánh dấu câu" (nghe, bấm Space ở đầu mỗi câu). Mốc người học sửa là dữ liệu người học sở hữu.
- Trợ lý có thể điền `segments` bằng lệnh `node tools/content.mjs dictation <session-id> <bài-tập>` (tách câu, tách khoảng lặng bằng bộ giải mã có sẵn: Media Foundation trên Windows, như lệnh `audio` đã dùng để cắt khoảng lặng). Căn chỉnh bằng mô hình nhận dạng (Whisper) chỉ là tuỳ chọn khi người học cài.

**Dữ liệu người học (state, bản dữ liệu 4):** `dictationLog` theo từng câu: lần thử, tỉ lệ từ đúng, các từ sai, mốc tự sửa. Câu còn sai được xếp lại sau vài câu (successive relearning, như thẻ quên) và quay lại hôm sau (giãn cách nhẹ). Cần: `SCHEMA = 4` kèm migration, bảng trong `tools/lib/db.mjs`, bộ theo dõi trong `js/core/remote.js`, test máy chủ.

**Màn hình `#/dictation/:id` (chế độ tập trung):**

- Trên: tiến độ câu, đồng hồ, nút thoát. Giữa: nút Nghe lại (`Tab`), Nghe chậm 0,8× rồi 0,6× (`Shift Tab`), lùi 2 giây; ô gõ; `Enter` kiểm tra; `Ctrl →` lộ đáp án (bộ phím theo Speechling, eartype, media_dictation).
- Ba mức khó trên cùng một đoạn (theo Listen and Write, STUDY4): **điền khuyết** (10–50% từ bị che, `•••` báo số chữ), **chữ cái đầu** (chỉ gõ chữ đầu mỗi từ), **gõ hết**. Tuỳ chọn "dừng đến khi đúng" như LingoClip.
- Chấm: chuẩn hoá (chữ thường, bỏ dấu câu, mở co rút *it's* = *it is*, số *5* = *five*, chính tả Anh–Mỹ *colour* = *color*, theo công thức của Whisper và jiwer ở 2.2), so khớp từng từ bằng quy hoạch động (khoảng cách Levenshtein trên dãy từ, khoảng 60 dòng, câu ngắn nên tức thì), tô: đúng, thiếu, thừa, sai; từ gần đúng (sai 1–2 chữ cái) tính là lỗi chính tả, hiện riêng.
- Gợi ý tăng dần (theo lingo-practice): số từ và chỗ trống → chữ cái đầu → nghe lại chậm → hiện cả câu. Điểm tách riêng số câu tự làm đúng, có gợi ý, đã lộ.
- Kết thúc: % từ đúng, danh sách từ nghe sai nhiều → "Thêm vào sổ từ" (mở panel từ vựng điền sẵn) và "Ghi vào sổ lỗi sai" (`errorType: "listening"`, gắn bài gốc; mục được gỡ sau một lần làm lại hoàn hảo, như english-practice-lab). Thống kê loại lỗi: âm cuối, nối âm, số, tên riêng. Bước tuỳ chọn sau khi chấm: đọc theo (shadowing) bằng nút ghi âm.
- Vào từ: tab Bài tập của buổi (nút "Chép chính tả" trên bài nghe có âm thanh và lời thoại), chi tiết từ (chép câu ví dụ), trang chủ (gợi ý 5 phút mỗi ngày). Về sau có thể thêm kiểu thẻ thêm "nghe chép" cho từ vựng (như LingQ), xếp lịch bằng FSRS sẵn có.
- Bộ nhập lời thoại: dán văn bản thường, bảng "Show transcript" của YouTube (dòng `m:ss` + chữ), tệp `.srt`/`.vtt`; tất cả quy về `segments`.

### 2.4 Phương án

| Phương án | Nguồn âm thanh, lời thoại | Mạng | Cài thêm | Công làm | Rủi ro |
| --- | --- | --- | --- | --- | --- |
| **A. Âm thanh lớp + giọng máy (khuyên, giai đoạn 1)**: tách câu từ `transcript` sẵn có, mốc bằng tách khoảng lặng và chế độ đánh dấu khi nghe; màn chép, chấm từng từ, gợi ý tăng dần, nhật ký, nối sổ lỗi sai và sổ từ; bộ nhập SRT/VTT cho tệp người học tự có | Băng ETS, băng lớp trong `tai-lieu/`; câu ví dụ, câu đề đọc bằng giọng Windows | Không | Không | 4–6 ngày | Mốc tự tách sai ở hội thoại nói nhanh (có chế độ sửa tay); giọng máy kém tự nhiên |
| **B. A + YouTube nhúng**: IFrame Player API, lời thoại do người học dán từ "Show transcript" hoặc tệp SRT/VTT; phát từng câu bằng `seekTo` + hỏi thời gian; không tải video | Video YouTube bất kỳ cho phép nhúng | Có | Không | +2–3 ngày | Chỉ chạy khi mở bằng Nhip.cmd; tốc độ chỉ theo mức YouTube; video bị gỡ hoặc cấm nhúng; dán lời thoại là bước thủ công |
| **C. Tải video + nhận dạng (như nhiều trang đang làm)**: yt-dlp tải âm thanh và phụ đề, Whisper tạo lời thoại khi thiếu | Mọi video | Có | yt-dlp, ffmpeg, Whisper hoặc Subtitle Edit, Buzz | +1–2 ngày (chỉ bộ nhập SRT) | **Trái điều khoản YouTube**, hay hỏng vì chống bot (429, PO token); công cụ ngoài, ngoài phạm vi 0 thư viện. Nhịp **không tự động hoá**; nếu người học tự tạo MP3 + SRT bằng tay thì bộ nhập của A nhận được |
| **D. Nhận dạng trong trình duyệt** (transformers.js, whisper-tiny/base.en 41–77 MB tải một lần, có hỏi) cho ghi âm riêng không có lời thoại | Ghi âm của người học, tệp không lời thoại | Một lần | Không (mô hình tải vào trình duyệt) | 3–4 ngày | Chậm khoảng 10× thời gian thực, sai tên riêng và số; chỉ nên là tuỳ chọn giai đoạn 3 |

Căn chỉnh bằng công cụ ngoài (aeneas, WhisperX, echogarden) để trợ lý điền `segments` cho tệp dài: tuỳ chọn, ghi trong quy trình agent khi người học đã cài; không phải điều kiện của A.

**Khuyến nghị:** A rồi B. A dùng đúng tài liệu lớp (hợp lệ, offline, đúng giọng đề thi) và không cần công nghệ mới; B thêm kho video vô tận trong khuôn khổ điều khoản YouTube. C chỉ ghi nhận là cách các trang đang làm, không đưa vào Nhịp.

### 2.5 Tải video kèm phụ đề, tự tạo bài chép chính tả, có trợ lý (yêu cầu bổ sung ngày 2026-10-02)

**Yêu cầu.** Người học tải lên một video và tệp phụ đề theo chuẩn phổ biến; hệ thống tự tạo bài chép chính tả, hoặc kết hợp trợ lý AI. Thiết kế chi tiết (bộ phân tích, màn hình, lệnh, kiểm thử) ở `docs/luu-tru/ke-hoach-v3.md` §B2; mục này ghi điều đã tra cứu và phương án.

**Định dạng phụ đề phổ biến và đặc điểm** (đối chiếu đặc tả W3C trên GitHub, mã nguồn FFmpeg, pysubs2, Subtitle Edit, whisper):

| Nhóm | Định dạng | Điểm cần biết |
| --- | --- | --- |
| Văn bản đơn giản | SRT, WebVTT, SBV | SRT không có đặc tả chính thức, chuẩn thực tế là FFmpeg: `,` hay `.`, thẻ `<i><b><font>`, `{\an8}`, không giải mã thực thể HTML; WebVTT có giờ tuỳ chọn, thẻ `<v Người_nói>`, **mốc từng từ** `<00:00:01.500>`, cue được chồng lấn; trình duyệt chỉ hiển thị WebVTT qua `<track>` |
| Dàn chữ | ASS/SSA | phần trăm giây, đọc dòng `Format:` để biết cột, `Name` là người nói, `\k` cho mốc từng âm tiết, mọi `{\…}` phải bỏ, chữ sau dấu phẩy thứ 9 |
| XML | TTML/DFXP/IMSC1/EBU-TT-D | ba kiểu thời gian (đồng hồ, khung hình theo `ttp:frameRate`, tick theo `ttp:tickRate`), `begin` của `<div>` cộng dồn; Netflix giao IMSC1 |
| YouTube | json3, srv1, srv3, VTT tự động | json3 có `tOffsetMs` từng từ và `acAsrConf`; VTT tự động bị **"cuộn"** (dòng 2 của cue trước lặp thành dòng 1 cue sau, chữ phình 2,2 lần; yt-dlp #1734, #3352) cần khử; Nhịp không tải phụ đề YouTube tự động, chỉ nhận tệp người học có |
| Cũ | SAMI, MicroDVD, LRC | SAMI không có mốc cuối; MicroDVD tính theo **khung hình**, cần fps; LRC có `offset` và bản mở rộng mốc từng từ |
| Nhận dạng giọng nói | Whisper JSON, WhisperX, whisper.cpp JSON/SRT/VTT/LRC | có `words[]` với mốc và độ tin cậy; whisper mở khối mới khi nghỉ > 3 giây |
| Không mốc | TXT, DOCX | phải đánh dấu khi nghe, tách khoảng lặng, hoặc dùng giọng máy |

**Ba sự thật kỹ thuật quyết định thiết kế** (đã kiểm trong phiên):

1. **Bảng mã:** Node 22.13 trở đi (và 20.18.3) có lỗi làm `TextDecoder('windows-1252')` **bỏ lặng** các byte 0x80–0x9F (ngoặc kép cong, dấu ba chấm, €) ([nodejs/node#55275](https://github.com/nodejs/node/pull/55275), sửa ở [#60893](https://github.com/nodejs/node/pull/60893), Node 25.4); đã tái hiện trên Node 22.22 của phiên này. Phụ đề tải trên mạng rất hay là cp1252. Nhịp phải tự có bảng giải mã 32 mục, dùng chung cho Node và trình duyệt.
2. **Tách câu không cần thư viện:** `Intl.Segmenter('en', { granularity: 'sentence' })` có trên Chrome 87, Edge 87, Firefox 125, Node 16; thử trên Node 22: tách sai sau "Mr. ", đúng với "U.S.", "5.5", "p.m." → dùng rồi ghép lại sau danh sách viết tắt (quy tắc vàng của pySBD).
3. **Video lớn:** `decodeAudioData` giải mã được rãnh AAC của tệp MP4 nhưng cần cả tệp trong bộ nhớ (PCM 60 phút ≈ 1,4 GB), nên tách khoảng lặng trong trình duyệt chỉ cho tệp ngắn; `fetch` thân luồng không chạy trên `http://127.0.0.1` (cần HTTP/2) nên tải lên dùng `XMLHttpRequest` chia khúc, tiếp tục được; máy chủ hiện đọc tệp cả khối và không có `Range` nên phải viết lại phần phục vụ tệp (kế hoạch §2.1). Chromium phát MKV (H.264 + AAC) nhưng không đăng ký `video/quicktime`, HEVC trên Edge cần tiện ích mở rộng; khuyên MP4 H.264 + AAC và báo sớm bằng `canPlayType`.

**Cách các công cụ biến phụ đề thành câu để luyện:** stable-ts (`split_by_punctuation` → `split_by_gap(0.5)` → `split_by_punctuation(",", min_chars = 50)` → `split_by_length(70)` → `merge_by_gap(0.15, 3)`), subs2srs và subs2cia (gộp dòng chưa kết câu, ngưỡng khoảng cách khoảng 1,3 giây, đệm 250 ms, lọc dòng không phải thoại), media_dictation (gộp mảnh YouTube thành "đơn vị như câu", phát và dừng theo câu, so dãy từ). Phụ đề người làm bị **rút gọn** so với lời nói (Netflix 20 ký tự/giây, BBC trên 160–180 từ/phút thì biên tập) nên bài chép phải ghi nhãn "nguyên văn" hay "đã biên tập", giữ `text` của phụ đề nguyên vẹn, cho người học sửa riêng, và không để trợ lý "sửa hộ" cho khớp ngữ pháp.

**Trợ lý AI đóng góp gì khi không nghe được âm thanh:** tách lại câu, khôi phục dấu câu và viết hoa cho phụ đề tự động (kiểu công cụ `punctuators`, `deepmultilingualpunctuation`; Whisper tự có dấu câu), tóm tắt, chọn từ vựng theo dải NGSL/TSL, câu hỏi hiểu, dịch từng câu, ước độ khó; rủi ro là mô hình "sửa" lời nói cho đúng ngữ pháp làm chữ không còn khớp băng → luôn tách `text` (nguyên văn, bất biến) khỏi `display` hoặc `note` (đã dọn, có nhãn `tro-ly`), chấm theo nguyên văn.

**Phương án**

| Phương án | Tốc độ có bài | Chất lượng bài | Cần | Ghi chú |
| --- | --- | --- | --- | --- |
| A. Chỉ trong ứng dụng, tất định (phân tích phụ đề, tách câu, nhóm, độ khó) | vài giây | đủ để luyện; không có tóm tắt, từ vựng, chú giải | không mạng, không trợ lý; file:// cũng chạy | nền tảng của mọi phương án |
| B. Chỉ qua trợ lý (thả tệp vào inbox, trợ lý soạn) | vài phút, phải mở trợ lý | giàu: tóm tắt, từ vựng có nhãn, câu trọng tâm, cờ | Claude Code, Codex… | người học không có bài ngay |
| **C. A + nút "Nhờ trợ lý làm giàu" (khuyên)** | vài giây, giàu thêm sau | như B khi muốn | như A; trợ lý khi cần | cùng một bộ phân tích chạy ở ứng dụng, lệnh và MCP; bài người học tạo tức thì có thể chuyển thành nội dung lớp |
| D. Dùng Subtitle Edit, Buzz tạo SRT rồi nhập | tuỳ | như A | cài phần mềm ngoài | chỉ là đường vào cho tệp không có phụ đề; không thay A |

**Khuyến nghị:** C. Ước lượng 7–9 ngày (kế hoạch §B2), sau khi có lõi chép chính tả (§B1) và nền tảng tệp lớn (§2.1).

---

## 3. Đề thi TOEIC trên máy

### 3.1 Giao diện thi thật hiện nay

Lưu ý về nguồn: môi trường tra cứu không mở được trực tiếp trang của ETS, IIG, IIBC và các trang luyện thi Việt Nam; các điểm dưới đây lấy từ đoạn trích của chính trang đó trong kết quả tìm kiếm, ghi "(trích)". Ba video hướng dẫn chính thức của IIG là nguồn hình ảnh tốt nhất, người học nên xem trước khi chốt giao diện.

**Ở Việt Nam (IIG):** thi TOEIC Listening & Reading trên máy từ **9/5/2022**, cùng cấu trúc, dạng câu và lệ phí với thi giấy: 200 câu, Listening khoảng 45 phút theo băng, Reading 75 phút ([IIG, trích](https://iigvietnam.com/benefits-of-the-upcoming-computer-based-toeic-listening-and-reading-test-for-candidates/)); nay phần lớn ca thi hằng tháng là thi máy ([Vietop, trích](https://vietop.edu.vn/blog/thi-toeic-tren-may-tinh/)). Đây là định dạng Nhịp nên mô phỏng. Các định dạng khác chỉ để biết: bản thích ứng 90 câu, khoảng 1 giờ của ETS Global (từ 8/2025, [trích](https://www.etsglobal.org/mq/en/blog/news/adaptative-toeic-test)); IIBC Nhật "IP test online" thích ứng hai chặng 45 + 45 câu ([IIBC, trích](https://group.iibc-global.org/knowledge/online/general-05)); TOEIC Link thi từ xa (3/2025, [ETS](https://www.ets.org/news/press-releases/toeic-link-launch.html)). Hàn Quốc vẫn thi giấy cho L&R.

**Luồng và phần tử giao diện đã xác nhận:**

| Phần tử | Nguồn |
| --- | --- |
| Thi trong phần mềm **TOEIC Secure Browser**: điền thông tin → khảo sát → cam kết bảo mật → đọc quy định → **Testing the Volume** (thử tai nghe) → vào bài | [Tiếng Anh Mỗi Ngày (trích)](https://tienganhmoingay.com/thong-tin-toeic/thi-toeic-tren-may-tinh-so-sanh-thi-toeic-tren-giay/), [Zenlish (trích)](https://zenlishtoeic.vn/tat-tan-tat-thi-toeic-tren-may-tinh/), [IIG e-learning](https://elearning.iigvietnam.com/thi-thu-online/danh-cho-thi-sinh-tu-do) |
| Các nút: **Mark for review**, **Next**, **Back**, **Review** (bảng trạng thái câu Reading), **Finish test**, **Exit** | Tiếng Anh Mỗi Ngày (trích) |
| Listening: câu 1–100 chạy **theo băng**, không quay lại câu trước, **không** có Mark for review | [IIG e-learning](https://elearning.iigvietnam.com/thi-thu-online/danh-cho-thi-sinh-tu-do), [ZIM (trích)](https://zim.vn/kinh-nghiem-thi-toeic-tren-may-tinh) |
| Sang Reading thì **không quay lại Listening**; **đồng hồ đếm ngược luôn hiện**; Back/Next, Mark, Review | ZIM (trích) |
| Part 6–7: **màn chia đôi** đoạn văn và câu hỏi, cuộn bằng chuột; bài dài phải cuộn | [Wall Street English (trích)](https://www.wallstreetenglish.edu.vn/blog/bat-mi-kinh-nghiem-thi-toeic-tren-may-tinh-dat-ket-qua-cao/), [Halo (trích)](https://haloenglish.edu.vn/review-chi-tiet-de-thi-toeic-tren-may-tinh-tu-ban-minh-quan-toeic-925/) |
| Hết 75 phút **tự nộp**; màn hình hiện ngay **Listening, Reading, Tổng** (chưa chính thức); phiếu điểm 5–7 ngày làm việc | [luyenthitoeic.edu.vn (trích)](https://luyenthitoeic.edu.vn/tin-tuc/thi-toeic-tren-may-tinh-co-nhung-khac-biet-gi-ma-ban-can-biet.html), [Edusa (trích)](https://edusa.vn/thi-toeic-bao-lau-co-ket-qua/) |
| Ô **"Mark item for review" ở góc dưới trái**, bấm hiện dấu tích xanh lá, bấm lại bỏ; màn Review: dấu tích xanh cột trái = đã trả lời (không phải đúng sai); "The entire Reading test will last 75 minutes… directions are given for each part" | Sổ tay thí sinh thi máy của ETS do IIG đăng ([PDF](https://iigvietnam.com/wp-content/uploads/2022/10/Huong-dan-du-thi-TOEIC-online_-Tieng-Anh-upd-22.7.pdf), trích); bản ETS EU 20/8/2025 ([PDF](https://www.eu.ets.org/content/dam/ets-org/eu/pdfs/toeic/toeic-4-skills-tests-examinee-handbook.pdf)) |
| Bản IIBC: **mỗi màn một câu**, màn tự chuyển theo băng, đồng hồ góc trên phải từ trang Directions của Reading, đoạn văn dài hiện bên trái dạng ảnh, câu hỏi bên phải | [Kyoto Univ. of Foreign Studies (PDF)](https://www.kufs.ac.jp/universitylife/pdf/toeic_exam.pdf), [Univ. of Tokyo (PDF)](https://www.u-tokyo.ac.jp/content/400141381.pdf), [Kirihara (trích)](https://academy.kirihara.co.jp/blog/toeic/taiken-toeic-lr-ip/) |
| Không được dùng giấy nháp (chưa chính thức) | [ZIM (trích)](https://zim.vn/nen-thi-toeic-tren-may-tinh-hay-tren-giay) |

**Video chính thức của IIG (chưa xem được trong phiên này, nên xem để chốt màu sắc và bố cục):** [Quy trình dự thi TOEIC trên máy tính](https://www.youtube.com/watch?v=IFhz9_w7Q1I) · [Giao diện bài thi Listening & Reading](https://www.youtube.com/watch?v=Fl1JKT2cPkg) · [Đề thi thử TOEIC online của IIG](https://www.youtube.com/watch?v=xfVFV6k_DGo). Đề thi thử online của IIG dùng đúng giao diện thi thật ([IIG e-learning](https://elearning.iigvietnam.com/thi-thu-online/danh-cho-thi-sinh-tu-do)).

**Suy đoán theo họ phần mềm thi của ETS (TOEFL iBT), chưa xác nhận cho TOEIC:** thanh trên có tên phần, bộ đếm "Question N of 100", nút **Hide Time**, **Volume**, **Help**; nền trắng, một thanh công cụ xanh đậm, chữ đen, ít trang trí ([TestDEN mô tả màn TOEFL](https://www.testden.com/toeflibt/help_english.htm)). Nhịp làm theo bố cục này, chỉnh lại khi người học đối chiếu với video IIG.

**Nhịp độ băng Listening** (số liệu của trang luyện thi, ETS không công bố): hướng dẫn Part 1 khoảng 1 phút 25 giây; nghỉ khoảng 5 giây sau mỗi câu Part 1 và Part 2, khoảng 8 giây sau mỗi câu hỏi Part 3–4; băng chạy liền một mạch, không lặp ([Estudyme](https://estudyme.com/en/toeic-listening-part-1-overview-and-tips/), [Exam English](https://www.examenglish.com/TOEIC/TOEIC_listening_part2.htm), [Prep](https://prepedu.com/en/blog/toeic-test-format)). Khi đề chỉ có tệp cắt theo câu hoặc đoạn, Nhịp chèn đúng các khoảng nghỉ này.

**Điểm quy đổi.** ETS khẳng định bảng quy đổi của từng đề không được công bố ("the conversion table that is unique to each test form is not released", [Score User Guide, trích](https://www.ets.org/content/dam/ets-india/pdfs/toeic/toeic-listening-reading-score-user-guide.pdf)); không trừ điểm câu sai. Mọi bảng đang lưu hành đều là ước tính và lệch nhau vài chục điểm. Nhịp dùng một bảng, ghi rõ "ước tính" và nguồn; bảng dạng điểm theo từng câu đúng của [pltmax/cte](https://github.com/pltmax/cte/blob/main/frontend/src/lib/toeic-scoring.ts) (nói là rút từ tài liệu luyện thi chính thức) có mốc:

| Số câu đúng | 0 | 10 | 20 | 30 | 40 | 50 | 60 | 70 | 80 | 90 | 95 | 100 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Listening | 5 | 45 | 95 | 150 | 210 | 270 | 325 | 375 | 425 | 470 | 485 | 495 |
| Reading | 5 | 40 | 90 | 145 | 205 | 265 | 320 | 380 | 435 | 470 | 483 | 495 |

Bảng theo dải của Oxford "Tactics for TOEIC" ([PDF](https://www.oxfordenglishtesting.com/oaslms/resources/toeic_score_conversion_chart.pdf)) và bảng hay dùng ở Việt Nam ([ví dụ](https://github.com/cuong28022003/TalkEnglish/blob/master/src/app/data/toeic-scoring.data.ts)) cho số gần tương tự ở giữa dải, khác ở hai đầu. Để người học đổi bảng được: lưu bảng trong `js/domain/toeic.js` kèm tên nguồn, cho phép chọn "chỉ hiện số câu đúng".

### 3.2 Trang luyện thi và mã nguồn mở đã xem

**Trang luyện thi ở Việt Nam, tính năng người dùng quý (trích từ trang trợ giúp và bài đánh giá):**

| Trang | Tính năng đáng học |
| --- | --- |
| [STUDY4](https://study4.com/tests/toeic/) | tô sáng nhiều màu, ghi chú (biểu tượng góc trên phải), bắt từ thành flashcard, lời thoại kèm bản dịch, giải thích chi tiết, quy đổi điểm khi làm full test; tự nhận "tương đối giống thi TOEIC trên máy" ([so sánh thi máy, thi giấy](https://study4.com/posts/2250/so-sanh-toeic-thi-may-va-thi-giay/)) |
| [TOEIC Test Pro (Estudyme)](https://estudyme.com/en/toeic-testpro/) | Full test 120 phút 200 câu, Mini test 60 phút 100 câu, giải thích và lời thoại ngay, thống kê điểm mạnh yếu |
| [PREP](https://prepedu.com/vi/blog/thi-thu-toeic) | "phòng thi ảo" tái tạo áp lực thời gian, giải thích từng câu sau khi thi |
| [Tiếng Anh Mỗi Ngày](https://tienganhmoingay.com/de-thi-toeic/lam-de-thi-thu-toeic/) | hơn 60 đề, chấm tự động, giải thích |
| [IIG e-learning](https://elearning.iigvietnam.com/thi-thu-online/danh-cho-thi-sinh-tu-do) | đề thi thử dùng đúng giao diện thi thật (đăng nhập, mã một lần) |

Than phiền hay gặp: Part 7 phải cuộn nhiều; muốn tua băng khi *luyện* nhưng chấp nhận không tua khi *thi* (Halo, Wall Street English ở 3.1). Nhịp vì thế có hai chế độ Thi thật và Luyện.

**Mã nguồn mở (đã đọc trực tiếp trên GitHub):**

| Dự án | Công nghệ, giấy phép | Điều đáng tham khảo |
| --- | --- | --- |
| [Youssef0356/TOEIC-Exam-Simulator](https://github.com/Youssef0356/TOEIC-Exam-Simulator) | React, localStorage; không ghi giấy phép | băng phát một lần không lặp, Listening chỉ tiến, Reading tự do; đếm ngược 45/75 phút có cảnh báo; làm dở còn giữ sau khi tải lại; xem lại kèm giải thích; nhập, xuất ngân hàng câu JSON |
| [Caubeamap/toeic-green](https://github.com/Caubeamap/toeic-green) | NestJS, Next.js, PostgreSQL | đề 200 câu 120 phút, theo dõi câu đánh dấu, bảng điều hướng câu theo phần, điểm quy đổi, xem lại theo Part |
| [2troll/TOEIC-EXAM](https://github.com/2troll/TOEIC-EXAM) | React, Web Speech API | luyện theo phần hoặc theo nhịp, "giờ thi nghiêm", lời thoại chỉ hiện khi xem lại, một tệp chạy offline |
| [louisclzzzzzzz/TOEIC-app](https://github.com/louisclzzzzzzz/TOEIC-app) | React, tệp MP3 tạo sẵn | tua trên dòng thời gian ghép từ nhiều đoạn, Part 7 nhiều văn bản |
| [SunggaP/toeic-speaking-simulator](https://github.com/SunggaP/toeic-speaking-simulator) | một tệp HTML, MIT | đề soạn bằng **Markdown** (`## Question`, `- type:`, `- image:`), màn Directions trước mỗi phần, tiếng bíp, đồng hồ từng câu |
| [gayathrikakuturi/online-examination-system](https://github.com/gayathrikakuturi/online-examination-system) | HTML, CSS, JS thuần | vỏ thi máy chung: đếm ngược và tự nộp, bảng câu tô màu đã làm / đánh dấu / chưa xem, Mark for review, trước, sau |
| [tecnickcom/tcexam](https://github.com/tecnickcom/tcexam) | PHP, AGPL-3.0, còn phát triển | động cơ thi trưởng thành: đa phương tiện, trộn câu, nhập xuất TSV, XML; quá nặng và trái ràng buộc 0 thư viện, chỉ để đối chiếu tính năng |
| [minhthuy70/TOEIC-AI](https://github.com/minhthuy70/TOEIC-AI) | dữ liệu đề sinh tự động | mô hình âm thanh **một MP3 cho mỗi nhóm câu kèm `audio_start_time`**, giống khối `cues` đề xuất ở 3.3 |
| [dungken/jlpt-game-demo (test-engine.js)](https://github.com/dungken/jlpt-game-demo/blob/master/js/toeic/ets/test-engine.js) | JS thuần | động cơ đề TOEIC mã hoá cùng hằng số nhịp băng (5 giây, 8 giây; 45, 75, 120 phút) |

Danh sách rộng hơn: [github.com/topics/toeic](https://github.com/topics/toeic) (58 kho). Góp ý đáng chú ý từ một kho khác: hộp thoại xác nhận nộp sớm nên gọn, "N câu chưa trả lời · còn mm:ss", thay vì liệt kê nhiều số ([toeic-practice-ui, PR 1](https://github.com/DemNgheTiengMua/toeic-practice-ui/pull/1)).

**Định dạng nhập câu hỏi mà các công cụ thi dùng:**

- **Aiken** (Moodle): mỗi câu một dòng đề, các dòng `A. …` hoặc `A) …`, dòng `ANSWER: D`, cách nhau một dòng trống; chỉ một đáp án đúng, không có ảnh ([tài liệu Moodle](https://docs.moodle.org/502/en/Aiken_format)). Hợp nhất với Part 5–7 soạn tay; ghép với dòng khoá `101 A` mà lệnh `answers` đã nhận.
- **GIFT** (Moodle): `{ =đúng ~sai #phản hồi }`, có tiêu đề, phản hồi chung, cần escape `~ = # { } :` ([ngữ pháp PEG](https://github.com/fuhrmanator/GIFT-grammar-PEG.js), [Moodle](https://docs.moodle.org/311/en/GIFT_format)). Mạnh hơn Aiken nhưng khó gõ tay hơn.
- **QTI** (1EdTech): XML đầy đủ, quá nặng cho một người học ([tổng quan QTI 3.0](https://www.imsglobal.org/spec/qti/v3p0/oview)).
- **Bảng tính**: mẫu Kahoot `Question | Answer 1–4 | Time limit | Correct answer` ([Kahoot](https://support.kahoot.com/hc/en-us/articles/115002812547-How-to-import-questions-from-a-spreadsheet-to-your-kahoot)); Quizizz thêm cột ảnh. Nhịp đã có bộ đọc XLSX, CSV.
- **Markdown**: quizdown-js (`### câu`, `- [x]`, `> giải thích`, [cú pháp](https://github.com/bonartm/quizdown-js/blob/main/docs/syntax.md)); QUICZ (`>` đề, `+` đúng, `-` sai, [kho](https://github.com/MiczFlor/quicz-means-quiz-markdown)).
- **DOCX**: Moodle nhập từ bảng có cấu trúc trong Word ([qformat_wordtable](https://moodle.org/plugins/qformat_wordtable)); mẫu Word theo kiểu đoạn ([MoodleQuestionsWordTemplate](https://github.com/dlnsk/MoodleQuestionsWordTemplate)). Với Nhịp: bộ phân tích khối `101. … (A) … (B) … (C) … (D) …` trên Markdown mà lệnh `read` đã in ra là đủ cho đề ETS dạng chữ.
- **Âm thanh**: (1) một MP3 cho cả phần kèm danh sách mốc, phát bằng media fragment `tệp.mp3#t=12.5,20.0` (mọi trình duyệt hiện đại; phát đến mốc cuối thì dừng, [MDN](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment/Media_fragments)) hoặc đặt `currentTime` và dừng ở mốc cuối (sự kiện `timeupdate` 15–250 ms một lần, sai số khoảng ¼ giây, [HTML spec](https://html.spec.whatwg.org/multipage/media.html)); (2) Web Audio API `decodeAudioData` rồi `start(when, offset, duration)` chính xác tới mẫu, đổi lại giải mã cả tệp vào bộ nhớ ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode/start)), 45 phút MP3 trên Chrome, Edge máy bàn là chấp nhận được; (3) mỗi câu hoặc đoạn một tệp như schema hiện nay, động cơ chèn khoảng nghỉ 5, 8 giây và băng hướng dẫn.

**Khả năng tiếp cận:** nhóm lựa chọn là radio group chuẩn (Tab vào nhóm, mũi tên chuyển, Space chọn, [WAI-ARIA APG](https://w3.org/WAI/ARIA/apg/patterns/radio)); đồng hồ đọc bằng `aria-live="polite"` theo mốc thưa, không mỗi giây; WCAG 2.2.1 cho phép giới hạn giờ cố định khi "giới hạn là bản chất của hoạt động" (bài thi), nên giữ đồng hồ nghiêm ở chế độ Thi thật và có chế độ Luyện không giới hạn, kèm cảnh báo trước khi tự nộp ([WCAG 2.2.1](https://www.w3.org/WAI/WCAG21/Understanding/timing-adjustable.html)).

### 3.3 Thiết kế đề xuất cho Nhịp

**Mô hình dữ liệu: giữ bài tập hiện có, thêm khối `exam`.**

```jsonc
// session.json → exercises[]
{
  "id": "ets-2024-test-01", "title": "ETS 2024 · Test 1", "kind": "mock", "scope": "full",
  "exam": {
    "layout": "cbt",                                      // giao diện thi trên máy
    "listening": { "audio": "tai-lieu/<id>/test-01-listening.mp3",
                   "cues": [{ "no": 1, "start": 62.0 }, { "no": 2, "start": 78.5 }] },   // cues tuỳ chọn
    "timing": { "reading": 75 },                          // Listening theo âm thanh, không có đồng hồ riêng
    "rules": { "listeningBack": false, "readingReview": true, "pauseAudio": false },
    "paper": "tai-lieu/<id>/test-01.pdf"                  // chế độ phiếu trả lời: đề đọc trên PDF hoặc giấy
  },
  "questions": [ { "id": "q1", "no": 1, "part": "1", "choices": 4, "answer": "C", "answerSource": "tai-lieu" }, … ]
}
```

- **Hai mức nội dung** cho cùng một màn thi:
  - *Phiếu trả lời* (answer-sheet): câu chỉ có `no`, `part`, số lựa chọn và đáp án; màn hình trái là PDF đề (hoặc người học cầm sách), phải là lưới trả lời; Listening phát một tệp MP3 liền mạch như phòng thi. Không cần trợ lý gõ lại đề: **đưa đề vào trong 5 phút**.
  - *Đề đầy đủ trên màn hình*: câu có `prompt`, `options`, ảnh Part 1, đoạn văn Part 6–7, như bài tập hiện nay (trợ lý soạn từ PDF, DOCX bằng quy trình `them-bai-hoc`).
  - Có thể nâng cấp dần: đề đã thi bằng phiếu trả lời, sau đó trợ lý bổ sung chữ cho các Part người học hay sai.
- `cues` (mốc câu trong tệp nghe) **không bắt buộc**: không có thì Listening phát liền mạch và tự chuyển sang Reading khi hết tệp, đúng như kỳ thi. Có `cues` thì ứng dụng tô câu đang nghe, và khi xem lại phát lại đúng đoạn. `cues` lấy từ tệp đáp án của bộ đề (nhiều bộ chia sẵn theo Part), từ tách khoảng lặng (mục 2.3), hoặc trợ lý điền.
- Bộ đề cắt sẵn theo câu, đoạn (nhiều bộ đề mua ngoài có): dùng `question.audio`, `passage.audio` như hiện nay; ứng dụng phát nối tiếp với khoảng nghỉ chuẩn giữa câu.
- Validator cần nới một điểm: câu Part 3–7 được dùng `choices` (không có chữ) khi bài có `exam.paper`.

**Màn thi `#/exam/:id` (chế độ tập trung, giao diện riêng, tối giản):**

| Màn | Hành vi |
| --- | --- |
| Giới thiệu | tên đề, số câu, thời gian, chọn chế độ **Thi thật** (theo luật) hoặc **Luyện** (được dừng, nghe lại, xem đáp án sau mỗi Part); dự đoán điểm (giữ tinh thần "tự đánh giá" của ứng dụng) |
| Hướng dẫn từng Part | màn Directions như đề thật, Part 1–4 có âm thanh hướng dẫn trong tệp |
| Listening | thanh trên: tên phần, "Question 12 of 100", âm lượng; không có nút dừng, tua, quay lại khi "Thi thật"; câu hiện theo `cues` hoặc người học tự bấm "Câu tiếp" như trên phiếu; lưới trả lời luôn thấy để không lạc câu |
| Reading | đồng hồ đếm ngược 75:00 luôn hiện (như IIG; nút ẩn đồng hồ kiểu TOEFL là tuỳ chọn), Back / Next, ô "Mark item for review" góc dưới trái với dấu tích xanh, màn Review (đã trả lời, chưa, đánh dấu; bấm để nhảy tới câu), đoạn văn bên trái cuộn riêng, câu hỏi bên phải (như `.quiz.has-passage` hiện có); không quay lại Listening |
| Nộp | nút Finish test; hộp thoại gọn "N câu chưa trả lời · còn mm:ss"; tự nộp khi hết giờ; lưu từng lựa chọn ngay khi bấm (mất điện không mất bài) |
| Kết quả | số câu đúng từng Part, **điểm quy đổi ước tính** (ghi rõ là ước tính), thời gian từng câu, câu sai dù chắc chắn (nếu bật đánh dấu "chắc chắn" trong chế độ Luyện), nút "Xem lại" (dùng lại màn quiz với giải thích, lời thoại), nút tạo lỗi sai hàng loạt vào Sổ lỗi sai theo Part |

- Kết quả ghi vào bài: `correct`, `total`, `listening`, `reading` (quy đổi), `attempts[]` với `answers` như quiz, nên **biểu đồ Tiến độ, thống kê theo Part, sổ lỗi sai đều dùng được ngay**, không sửa thống kê.
- Giao diện: thêm nhóm token `--exam-*` trong `css/tokens.css` (Thi thật: nền trắng, thanh xanh đậm, chữ to; Luyện đổi màu, xem *Đổi ngày 2026-12-26*) và `css/exam.css`; vẫn một tệp token, hợp quy tắc hiện có.
- Phím: `A`–`D` chọn, `N`/`P` câu tiếp/trước, `M` đánh dấu, `R` màn Review, `Enter` xác nhận.

**Đưa đề vào thuận tiện: ba đường, dùng song song.**

| Đường | Dành cho | Việc cần làm |
| --- | --- | --- |
| **A. Trang "Tạo đề thi thử" trong ứng dụng** (chế độ Nhip.cmd) | người học có PDF/sách + MP3 + đáp án | kéo thả MP3 (một tệp Listening hoặc nhiều tệp theo Part), PDF đề (tuỳ chọn), dán khoá đáp án (các dạng `parseAnswerKey` đã nhận: `101 A`, `101-105: ABCDA`…); máy chủ tạo `content/sessions/<ngày>-de-thi-<tên>/session.json` khung 200 câu (Part theo số câu: 1–6, 7–31, 32–70, 71–100, 101–130, 131–146, 147–200), chép tệp vào `tai-lieu/`, chạy build; ứng dụng tự nạp (SSE `content`) |
| **B. Lệnh `node tools/content.mjs mock new`** cho trợ lý | đề PDF, DOCX cần gõ lại đề lên màn hình | dựng khung như A rồi trợ lý điền `prompt`, `options`, đoạn văn, ảnh bằng `read`, `render`, `verify` (quy trình `them-bai-hoc` thêm một mục "đề thi") |
| **C. Nhập bảng tính hoặc văn bản có cấu trúc** | ngân hàng câu tự soạn, mua ngoài | mẫu XLSX/CSV (số câu, Part, đáp án, mốc giây, đề, A–D, giải thích, lời thoại) và định dạng chữ Aiken/GIFT (Moodle); `node tools/content.mjs mock import <tệp>` |

*Đổi ngày 2026-12-25 (đợt sau 2.9.0):*

- Chế độ Luyện có tốc độ băng, Tiến 5 giây, gạch loại đáp án (không vào điểm) và lời thoại mở ra sau khi chọn đáp án. Thi thật không có gì mới. Lặp đoạn A–B vẫn chỉ có ở Xem lại.
- Lời giải người học sửa nằm ở lớp phủ `explainEdits` trong bản ghi bài của người học, không ghi vào nội dung lớp; đọc qua `TA.exam.explainOf`. Đồng bộ nội dung chỉ ghi đè trường nội dung nên lớp phủ còn nguyên (có bài kiểm).
- Lời thoại do máy chép nằm ở lớp phủ `scriptDrafts`, không ghi vào `transcript`; `transcript` của đề luôn thắng. Trình duyệt chỉ gửi mã buổi, mã bài, mã câu; máy chủ tự tra tệp nghe và thời gian, chỉ trong `tai-lieu/`. Không tự tải mô hình.

*Đổi ngày 2026-12-26:*

- Chế độ Luyện giữ đúng bố cục phòng thi nhưng lấy màu của ứng dụng (nền kem, khung trắng, thanh xanh mòng két): `css/tokens.css` ghi đè nhóm `--exam-*` khi `.exam` có `data-exam="luyen"` (khối đặt ở `body` vì nền body cũng đọc `--exam-page`). Thi thật giữ nền trắng, thanh xanh đậm. Cùng lượt đó vòng tiêu điểm trên thanh trên được sửa đủ độ ưu tiên, đáp án đã gạch mờ 0,65 để đạt 4,5:1, và đồng hồ sắp hết giờ ở Luyện có viền sáng. `tools/tests/mau-man-luyen.test.mjs` tính tương phản từ `tokens.css` và canh đủ token.

### 3.4 Phương án

| Phương án | Giống thi thật | Công đưa đề vào | Công làm | Ghi chú |
| --- | --- | --- | --- | --- |
| A. **Thêm "chế độ thi" vào màn quiz hiện có** (tắt phản hồi tức thì, thêm đồng hồ) | Thấp: vẫn từng câu, không Review, không băng liền mạch, không chia đôi màn | Như hiện nay (trợ lý gõ đề) | 2–3 ngày | Rẻ nhất, nhưng không đạt yêu cầu "giống giao diện thi trên máy" |
| **B. Màn thi riêng `#/exam/:id` theo mục 3.3, hai mức nội dung (phiếu trả lời và đề đầy đủ)** | Cao: luồng, nút, luật Listening/Reading theo IIG; bố cục theo họ ETS, chỉnh theo video IIG | Phiếu trả lời: 5 phút (PDF + MP3 + khoá); đề đầy đủ: trợ lý soạn | 5–7 ngày (giai đoạn 1), 4–6 ngày (đưa đề vào, giai đoạn 2) | **Khuyên.** Dùng lại mô hình câu hỏi, chấm, sổ lỗi sai, tiến độ |
| C. Chỉ làm "đề đầy đủ trên màn hình", bỏ phiếu trả lời | Cao | Mọi đề đều phải gõ lại (trợ lý, vài giờ mỗi đề) | 5–7 ngày | Người học bị kẹt khi có đề PDF scan hoặc sách |
| D. Nhúng động cơ thi có sẵn (TCExam, Moodle quiz) | Tuỳ | Theo định dạng của họ | Cài máy chủ riêng | Trái ràng buộc 0 thư viện, dữ liệu rời khỏi Nhịp; không chọn |

**Khuyến nghị:** B. Giai đoạn 1 dựng màn thi và chế độ phiếu trả lời để thi được ngay với bộ đề người học đang có; giai đoạn 2 thêm trang "Tạo đề thi thử", lệnh `mock new`, `mock import` và mục đề thi trong quy trình `them-bai-hoc`; giai đoạn 3 chỉnh bố cục sát video IIG, tô câu đang nghe theo `cues`, thống kê thời gian từng câu. Điểm quy đổi hiện kèm nhãn "ước tính" và tên bảng; người học tắt được.

---

## 4. Lộ trình gợi ý

Ước lượng là ngày làm việc của trợ lý kèm người học thử trên máy thật; ba mảng độc lập về mã nên có thể làm song song hoặc lần lượt theo thứ tự người học chọn.

| Giai đoạn | Việc | Ước lượng | Cần mạng? |
| --- | --- | --- | --- |
| **0. Nền tảng** | Máy chủ phục vụ và nhận tệp lớn theo luồng (`Range`, tải lên chia khúc), bản dữ liệu 4, schema nội dung mở rộng, mẫu, khung quy trình agent (kế hoạch §2) | 4–5 ngày | Không |
| **1. Thắng nhanh, offline** | Chép chính tả từ âm thanh lớp và giọng máy: tách câu, tách khoảng lặng, màn chép, chấm từng từ, nhật ký, nối sổ lỗi sai và sổ từ | 5–7 ngày | Không |
| | Đề thi thử: màn thi `#/exam/:id` (phiếu trả lời + đề đầy đủ), Listening liền mạch, đồng hồ Reading, Review, nộp, chấm, điểm ước tính, nối Tiến độ và Sổ lỗi sai | 5–7 ngày | Không |
| | Từ điển mức 1 (phương án C): khối `dict`; lõi offline nhỏ (OEWN + AGID + danh sách TOEIC, CEFR, tải khoảng 15 MB) cho họ từ, dạng bất quy tắc, đồng nghĩa, mức độ; nút "Tra từ điển" dùng client Wiktionary đã có + Datamuse + vi.wiktionary; ghi công | 5–7 ngày | Khi tra |
| | Phiên âm chuẩn xác (§1.6, phương án B): quy ước OALD, bộ tách ký hiệu, kiểm chéo với CMUdict và Britfone trong lõi, kiểm tra hợp lệ, huy hiệu "đã kiểm chéo", bộ vàng 300 mục | 5–7 ngày | Khi tra |
| **2. Đưa nội dung vào dễ hơn** | Trang "Tạo đề thi thử" trong ứng dụng; lệnh `mock new`, `mock import`; mục "đề thi" trong quy trình `them-bai-hoc` và công cụ MCP | 4–6 ngày | Không |
| | Tải video kèm phụ đề → bài chép chính tả (§2.5): bộ phân tích phụ đề mọi định dạng phổ biến, trang "Tạo bài chép chính tả", lệnh `dictation import`, trợ lý làm giàu | 7–9 ngày | Không |
| | Chép chính tả với YouTube nhúng (IFrame, lời thoại dán hoặc tệp phụ đề) | 2–3 ngày | Có |
| | Từ điển mức 2: gói offline cho tập từ TOEIC (tải một lần, có xác nhận), tra không cần mạng, lệnh `dict` cho trợ lý | 4–6 ngày | Một lần |
| **3. Hoàn thiện** | Giao diện thi sát đề thật hơn (màn Directions, âm lượng, ẩn đồng hồ, tô câu đang nghe theo `cues`), mẫu XLSX và Aiken, thống kê thời gian từng câu; thẻ "Dạng từ" tự động từ họ từ tra được; chép chính tả có giãn cách | 5–8 ngày | Không |

Mỗi giai đoạn kết thúc bằng `npm run check`, cập nhật `huong-dan.html`, `AGENTS.md`, `docs/agent/*` và chạy lại eval cho agent (`tools/evals/README.md`).

## 5. Câu hỏi cần người học quyết

1. **Thứ tự.** Làm ba mảng song song (mỗi mảng một nhánh) hay lần lượt? Nếu lần lượt, mảng nào trước: đề thi thử, chép chính tả hay từ điển?
2. **Từ điển, cách lấy dữ liệu.** Chọn phương án nào ở mục 1.5: tra trực tuyến khi thêm từ, gói offline tải một lần, hay kết hợp? Chấp nhận tải gói dữ liệu một lần (dung lượng nêu ở 1.5) và ghi công theo giấy phép của nguồn không?
3. **Nghĩa tiếng Việt máy không có.** Cho trợ lý AI điền nghĩa kèm nhãn "trợ lý" (như đáp án trợ lý), hay để trống chờ người học gõ?
4. **Chép chính tả, nguồn.** Bắt đầu với âm thanh lớp và giọng máy (khuyên) có đủ không? Có cần YouTube ngay ở giai đoạn 1? Có chấp nhận cách tải video và nhận dạng giọng nói (trái điều khoản YouTube, phải cài công cụ ngoài) hay loại hẳn?
5. **Đề thi, mức giống thật.** Chế độ "Thi thật" cấm dừng, tua và quay lại ở Listening, Reading cho tự do; có cần thêm chế độ "Luyện" được nghe lại và xem đáp án sau mỗi Part không?
6. **Đề thi, đưa đề vào.** Người học đang có bộ đề nào (PDF + một MP3 cho cả Listening, hay cắt theo Part/câu, có tệp đáp án dạng gì)? Ưu tiên trang trong ứng dụng hay lệnh cho trợ lý trước?
7. **Điểm quy đổi.** Hiện điểm ước tính 5–495 theo bảng quy đổi tham khảo (ghi rõ là ước tính), hay chỉ hiện số câu đúng từng phần?
8. **Dữ liệu người học mới** (nhật ký chép chính tả, lần thi) cần nâng bản dữ liệu lên 4 kèm bảng SQLite mới: đồng ý không? Bản sao lưu cũ vẫn khôi phục được.
9. **Phiên âm.** Đồng ý quy ước kiểu Oxford Learner's (Mỹ giữ dấu dài, /ər/, /ɜːr/; Anh /ə/, /ɜː/, bỏ (r); không dấu chấm âm tiết)? Người học đang có từ điển in nào (OALD, Cambridge, ấn bản mấy) để gõ bộ vàng 300 mục dùng kiểm thử riêng? Muốn lưu cả hai giọng cho mỗi từ (trường `ipa2`) hay chỉ giọng đang chọn trong Cài đặt?
10. **Video tải lên.** Video người học tự tạo bài lưu ở kho tệp (`du-lieu/tep/`, không vào git); video trợ lý soạn vào `tai-lieu/<buổi>/video/` kèm quy tắc `.gitignore` cho tệp video: đồng ý? Video người học đang có ở định dạng gì (MP4, MKV, MOV; có HEVC không) để ưu tiên kiểm thử? Có cần đường "không sao chép" cho tệp rất lớn (File System Access, chỉ Chrome, Edge) hay tải chia khúc là đủ?
