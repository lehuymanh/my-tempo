/**
 * Lời thoại do máy chép cho đề nghe (C3-12, "Nhờ máy chép lời thoại" ở màn Xem lại). Phần dữ liệu, thuần.
 *
 * Lớp phủ: `ex.scriptDrafts = { [id câu]: { text, checked, at } }` nằm TRONG bản ghi bài của người học (như ex.explainEdits ở
 * js/domain/exam.js), không bao giờ ghi vào `q.transcript`: nội dung lớp chỉ do `node tools/content.mjs` và build sinh ra. Không thêm vùng
 * dữ liệu gốc nên không đổi SCHEMA, makeTracker hay tools/lib/db.mjs.
 *   - Lời thoại thật của đề (q.transcript) LUÔN thắng: có nó thì bản nháp bị bỏ qua (không xoá, không hiện).
 *   - checked = false: nhãn "Máy chép, có thể sai tên riêng và số"; true (người học bấm "Đã nghe lại, đúng rồi"): nhãn "Bạn đã kiểm".
 *     Chữ máy chép không bao giờ được coi là lời thoại của tài liệu, kể cả khi đã kiểm.
 *   - Một cụm câu cùng màn (Part 3–4: thường ba câu hỏi về một đoạn hội thoại) dùng chung một bản: ghi, sửa, kiểm, xoá áp cho cả cụm.
 * Giao diện: js/features/exam-transcribe.js; đường máy chủ: POST /api/mock/transcribe (tools/lib/mock-transcribe.mjs).
 */
(function (TA) {
  'use strict';
  const X = TA.exam;
  const MAX = 4000; // như giới hạn `transcript` của nội dung lớp
  const real = (q) => !!(q && String(q.transcript || '').trim());

  /** Các câu nghe cùng màn với câu qid (kể cả chính nó) và chưa có lời thoại thật: chỗ bản nháp được ghi. */
  function groupQids(ex, qid) {
    const its = X.items(ex, null);
    const it = its.find((x) => x.id === qid);
    if (!it || it.section !== 'listening') return [];
    return its.filter((x) => x.section === 'listening' && x.screen === it.screen && !real(x.q)).map((x) => x.id);
  }
  /** Các câu trong cụm của qid đang có bản nháp. */
  const draftQids = (ex, qid) => groupQids(ex, qid).filter((id) => ex.scriptDrafts && ex.scriptDrafts[id]);

  /** Bản nháp của câu q: { text, checked, at } hoặc null (không có, hoặc đề đã có lời thoại thật). */
  function draftOf(ex, q) {
    if (!ex || !q || real(q)) return null;
    const d = ex.scriptDrafts && ex.scriptDrafts[q.id];
    return d && typeof d.text === 'string' && d.text.trim() ? { text: d.text, checked: !!d.checked, at: d.at } : null;
  }
  /** Nguồn của lời thoại hiện ra: 'goc' (của đề), 'kiem' (máy chép, người học đã kiểm), 'may' (máy chép, chưa kiểm), '' (không có). */
  function kindOf(ex, q) {
    if (real(q)) return 'goc';
    const d = draftOf(ex, q);
    return d ? (d.checked ? 'kiem' : 'may') : '';
  }

  const clean = (t) => String(t == null ? '' : t).normalize('NFC').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim().slice(0, MAX).trim();
  const iso = (now) => new Date(now).toISOString();
  const drop = (ex) => { if (ex.scriptDrafts && !Object.keys(ex.scriptDrafts).length) delete ex.scriptDrafts; };

  /** Ghi bản nháp mới (vừa chép) cho cả cụm của qid, chưa kiểm. Trả các id câu đã ghi ([] nếu không ghi được gì). Gọi trong TA.store.update. */
  function setDraft(ex, qid, text, now = Date.now()) {
    const t = clean(text);
    const ids = t ? groupQids(ex, qid) : [];
    if (!ids.length) return [];
    if (!ex.scriptDrafts || typeof ex.scriptDrafts !== 'object') ex.scriptDrafts = {};
    for (const id of ids) ex.scriptDrafts[id] = { text: t, checked: false, at: iso(now) };
    return ids;
  }
  /** Người học sửa chữ: áp cho cả cụm đang có bản nháp, giữ nhãn đã kiểm. Chữ rỗng: xoá. false khi cụm chưa có bản nháp. */
  function editDraft(ex, qid, text, now = Date.now()) {
    const ids = draftQids(ex, qid);
    if (!ids.length) return false;
    const t = clean(text);
    if (!t) return removeDraft(ex, qid);
    for (const id of ids) ex.scriptDrafts[id] = { text: t, checked: !!ex.scriptDrafts[id].checked, at: iso(now) };
    return true;
  }
  /** "Đã nghe lại, đúng rồi" (checked = true) hoặc bỏ dấu kiểm, cho cả cụm. */
  function setChecked(ex, qid, checked = true, now = Date.now()) {
    const ids = draftQids(ex, qid);
    if (!ids.length) return false;
    for (const id of ids) ex.scriptDrafts[id] = { ...ex.scriptDrafts[id], checked: !!checked, at: iso(now) };
    return true;
  }
  /** Xoá bản nháp của cả cụm; hết bản nháp thì gỡ luôn lớp phủ. */
  function removeDraft(ex, qid) {
    const ids = draftQids(ex, qid);
    if (!ids.length) return false;
    for (const id of ids) delete ex.scriptDrafts[id];
    drop(ex);
    return true;
  }

  /**
   * Có mời "Nhờ máy chép lời thoại" cho câu it (một phần tử của TA.exam.items) không: câu nghe, chưa có lời thoại thật, có đoạn băng cắt được
   * (đúng chỗ nút "Nghe lại" có), và đề thuộc nội dung lớp (máy chủ tra tệp theo mã buổi, mã bài).
   */
  function canOffer(ex, it, plan) {
    if (!ex || !it || it.section !== 'listening' || real(it.q) || !X.contentRef(ex)) return false;
    return !!X.replaySegment(ex, it.idx, plan || X.listeningPlan(ex, null), null); // it.idx: chỉ số trong cả đề (X.items(ex, null))
  }

  const FAIL = {
    file: 'Hãy mở Nhịp bằng biểu tượng Nhịp TOEIC (không mở tệp index.html) để nhờ máy chép.',
    offline: 'Mất kết nối với Nhịp. Mở lại Nhịp bằng biểu tượng Nhịp TOEIC rồi thử lại.',
    engine_missing: 'Chưa cài Nói & Viết nên máy chưa chép được. Cài Nói & Viết trong Cài đặt rồi mở lại Nhịp.',
    engine_starting: 'Bộ máy Nói & Viết đang khởi động. Chờ một chút rồi bấm lại.',
    engine_down: 'Bộ máy Nói & Viết chưa chạy. Vào mục Nói & Viết để khởi động lại, rồi bấm lại.',
    engine_outdated: 'Bộ máy Nói & Viết đang chạy là bản cũ. Đóng Nhịp, chờ một phút rồi mở lại.',
    engine_error: 'Máy chép không được lần này. Thử lại sau, hoặc dán lời thoại ở cuối trang.',
    model_missing: 'Máy chưa có mô hình nghe chữ (khoảng 480 MB) và chưa tải gì cả. Vào Nói & Viết để tải một lần, rồi bấm lại.',
    too_long: 'Đoạn này dài hơn 4 phút nên máy không chép. Hãy dán lời thoại ở cuối trang.',
    no_speech: 'Máy không nghe thấy tiếng nói trong đoạn này.',
    queue_full: 'Máy đang chép nhiều đoạn. Chờ xong rồi bấm lại.',
    no_clip: 'Đề chưa ghi chỗ bắt đầu của câu này trong băng nên máy chưa cắt được đoạn nghe.',
    outside: 'Tệp nghe của đề nằm ngoài thư mục tai-lieu nên máy không chép.',
    missing: 'Không thấy tệp nghe của đề trên máy này.',
    has_transcript: 'Câu này đã có lời thoại của đề.',
    busy: 'Nhịp đang bận. Thử lại sau một chút.',
  };
  /** Lời cho người học ứng với mã lỗi của máy chủ; mã lạ thì dùng lời máy chủ gửi (nếu có). */
  const failText = (code, fallback) => FAIL[code] || String(fallback || '').trim() || 'Máy chép không được lần này. Thử lại sau.';

  TA.examScript = { MAX, groupQids, draftOf, kindOf, setDraft, editDraft, setChecked, removeDraft, canOffer, failText };
})(window.TA);
