/**
 * Phương pháp — giải thích các nguyên tắc học có bằng chứng và chỗ chúng xuất hiện trong ứng dụng.
 * Nội dung lấy từ TA.principles (js/domain/principles.js).
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  const PHASES = [
    { when: 'Trước buổi học', title: 'Lập kế hoạch', items: ['Viết 1 câu mục tiêu cụ thể', 'Ôn thẻ đến hạn (10 phút)', 'Làm lại lỗi “rất chắc mà sai”'] },
    { when: 'Trong buổi học', title: 'Ghi chép chủ động', items: ['Ghi chú Cornell: ý chính bên phải', 'Đặt câu hỏi gợi ý bên trái', 'Đánh dấu từ mới'] },
    { when: 'Ngay sau buổi', title: 'Tự đánh giá & mã hoá', items: ['Tóm tắt 2–3 câu', 'Thêm từ mới + câu ví dụ của bạn', 'Phiếu tự đánh giá cuối buổi'] },
    { when: 'Những ngày sau', title: 'Truy xuất giãn cách', items: ['Ôn thẻ theo lịch FSRS-6', 'Tự kiểm tra ghi chú: 1 → 3 → 7 → 21 ngày', 'Làm bài, ghi lỗi, sửa lỗi'] },
  ];

  TA.registry.page({
    id: 'method', path: '/method', title: 'Phương pháp học',
    nav: { section: 'khac', label: 'Phương pháp học', icon: 'flask', order: 80, keywords: 'khoa hoc nguyen tac' },
    render() {
      const { PRINCIPLES, REFS } = TA.principles;
      const used = [...new Set(PRINCIPLES.flatMap((p) => p.refs))];
      return html`
        <header class="page-head">
          <div class="page-head__text">
            <div class="eyebrow">Vì sao ứng dụng được thiết kế như vậy</div>
            <h1 class="page-title">Phương pháp học có bằng chứng</h1>
            <p class="page-lede">Mỗi tính năng dựa trên một kết quả nghiên cứu đã được kiểm chứng về trí nhớ và cách học. Bên dưới ghi rõ mức độ bằng chứng, kể cả những chỗ bằng chứng còn yếu.</p>
          </div>
        </header>

        <section style="margin-bottom:40px">
          <h2 class="section-title" style="margin-bottom:14px">Chu trình một buổi học</h2>
          <div class="cycle-diagram">${PHASES.map((p) => html`<div class="phase">
            <div class="phase__when">${p.when}</div>
            <div class="phase__title">${p.title}</div>
            <ul>${p.items.map((i) => html`<li>${i}</li>`)}</ul>
          </div>`)}</div>
        </section>

        <section>
          ${PRINCIPLES.map((p, i) => html`<article class="principle" id="p-${p.id}">
            <div class="principle__num">${String(i + 1).padStart(2, '0')}</div>
            <div>
              <h3 class="principle__title">${p.title}</h3>
              <div class="principle__en">${p.en}</div>
              <div class="row-wrap" style="margin-top:8px"><span class="chip ${/Mạnh/.test(p.strength) && !/Yếu/.test(p.strength) ? 'chip--accent' : /Yếu|Không/.test(p.strength) ? 'chip--warn' : ''}">Bằng chứng: ${p.strength}</span></div>
              <p class="principle__finding">${p.finding}</p>
              <details><summary>Nguồn (${p.refs.length})</summary>${p.refs.map((r) => html`<p>${REFS[r]}</p>`)}</details>
            </div>
            <div class="principle__app">
              <h4>${TA.icon(p.icon)}Trong ứng dụng</h4>
              <ul>${p.inApp.map((x) => html`<li>${x}</li>`)}</ul>
            </div>
          </article>`)}
        </section>

        <section class="card card--tint" style="margin-top:32px">
          <h2 class="section-title">Tài liệu tham khảo</h2>
          <p class="small muted" style="margin:6px 0 14px">Đã kiểm tra DOI/nguồn. Kết quả tóm tắt từ phần tóm tắt và siêu dữ liệu; phần lớn mẫu nghiên cứu là sinh viên Mỹ hoặc người học tiếng Anh ở Nhật, nên việc áp dụng cho người học TOEIC Việt Nam là suy rộng.</p>
          <ol class="refs">${[...used, 'ets2022'].filter((v, i, a) => a.indexOf(v) === i).map((k) => html`<li>${REFS[k]}</li>`)}</ol>
        </section>`;
    },
  });
})(window.TA);
