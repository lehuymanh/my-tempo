/** Trang 404 — không đặt `path`, router dùng khi không khớp đường dẫn nào. */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  TA.registry.page({
    id: 'not-found', title: 'Không tìm thấy trang',
    render(ctx) {
      return html`<section class="not-found">
        <div class="not-found__code">404</div>
        <h1 class="page-title" style="margin:12px 0">Trang này không tồn tại</h1>
        <p class="subtle">Đường dẫn <code>#${ctx.path}</code> không khớp với trang nào trong ứng dụng.</p>
        <div class="row-wrap" style="justify-content:center;margin-top:22px">
          <a class="btn btn--primary" href="#/">${TA.icon('home')}Về Hôm nay</a>
          <a class="btn" href="#/calendar">${TA.icon('calendar')}Mở Lịch &amp; buổi học</a>
        </div>
      </section>`;
    },
  });
})(window.TA);
