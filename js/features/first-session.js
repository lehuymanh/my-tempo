/**
 * Trang "Bắt đầu" (#/bat-dau): phiên học đầu, khoảng 5 phút (js/domain/first-session.js).
 *   1. ba câu hỏi, câu nào cũng bỏ qua được → 2. 8 câu Part 5 ở phòng làm bài (#/quiz/:id) → 3. kết quả (js/features/quiz.js)
 *   → 4. 5 từ → 5. "Bạn đã có tài liệu chưa?".
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const F = () => TA.firstSession;
  const DAYS = [[1, 'T2'], [2, 'T3'], [3, 'T4'], [4, 'T5'], [5, 'T6'], [6, 'T7'], [0, 'CN']];
  const TARGETS = [450, 550, 650, 750, 850];
  const WEEKS = 8;

  const later = html`<button type="button" class="btn btn--ghost" data-first-later>Để sau</button>`;
  const head = (step, title, lede) => html`<header class="page-head"><div class="page-head__text">
    <p class="small muted">Bắt đầu · bước ${step}/3</p><h1 class="page-title">${title}</h1><p class="page-lede">${lede}</p></div></header>`;

  function askView(state) {
    const st = state.settings;
    const targets = [...new Set([...TARGETS, st.targetScore])].sort((a, b) => a - b);
    return html`${head(1, 'Ba câu hỏi ngắn', 'Câu nào chưa biết thì bỏ qua. Bạn đổi lại được trong Cài đặt.')}
      <form class="card card--roomy stack" style="max-width:640px" data-first-form novalidate>
        <div class="field"><label class="field__label" for="fs-target">Bạn muốn đạt bao nhiêu điểm?</label>
          <select class="input" id="fs-target" name="target">${targets.map((n) => html`<option value="${n}"${attr('selected', n === st.targetScore)}>${n}</option>`)}</select></div>
        <div class="field"><label class="field__label" for="fs-date">Ngày thi dự kiến (tuỳ chọn)</label>
          <input class="input" type="date" id="fs-date" name="examDate" min="${U.todayISO()}" value="${st.examDate}"></div>
        <fieldset class="field" style="border:0;padding:0;margin:0"><legend class="field__label">Bạn học thế nào?</legend>
          <label class="check"><input type="radio" name="how" value="tu-hoc" checked> Tự học</label>
          <label class="check"><input type="radio" name="how" value="lop"> Đang học lớp</label></fieldset>
        <div class="field" data-first-class hidden><span class="field__label" id="fs-days">Lớp học vào các ngày</span>
          <div class="toggle-set" role="group" aria-labelledby="fs-days">${DAYS.map(([d, lb]) => html`<button type="button" class="toggle" data-first-day="${d}" aria-pressed="false">${lb}</button>`)}</div>
          <p class="xs muted">Nhịp tạo sẵn buổi học trên lịch cho ${WEEKS} tuần tới.</p></div>
        <div class="row-wrap"><button type="submit" class="btn btn--primary btn--lg">Làm thử 8 câu ${TA.icon('arrow-right')}</button>${later}</div>
      </form>`;
  }

  function resumeView(ex) {
    const n = ex.quizRun ? Object.keys(ex.quizRun.answers || {}).length : 0;
    return html`${head(2, n ? 'Bạn đang làm dở' : 'Làm thử 8 câu', n ? `Đã trả lời ${n}/${ex.questions.length} câu.` : 'Trả lời xong câu nào, bạn thấy ngay đáp án và giải thích câu đó.')}
      <div class="row-wrap"><a class="btn btn--primary btn--lg" href="#/quiz/${ex.id}">${TA.icon('play')}${n ? 'Làm tiếp' : 'Bắt đầu'}</a>${later}</div>`;
  }

  function wordsView() {
    return html`${head(3, '5 từ trong bài vừa làm', 'Đọc qua một lượt. Nhịp sẽ hỏi lại từng từ vào lúc bạn sắp quên.')}
      <ul class="stack-sm" style="list-style:none;padding:0;margin:0 0 20px;max-width:720px">${F().WORDS.map((w) => html`<li class="card card--pad-sm">
        <div class="row-wrap"><strong lang="en">${w.word}</strong><span class="ipa">${w.ipa}</span><span class="chip">${w.pos}</span></div>
        <p style="margin-top:4px">${w.meaning}</p><p class="small muted" lang="en">${w.example}</p></li>`)}</ul>
      <div class="row-wrap"><button type="button" class="btn btn--primary btn--lg" data-first-words>${TA.icon('plus')}Đưa vào lịch ôn</button>${later}</div>`;
  }

  function doneView() {
    return html`<header class="page-head"><div class="page-head__text"><h1 class="page-title">Xong phiên đầu tiên</h1>
      <p class="page-lede">Các từ vừa học đã có trong lịch ôn. Mỗi ngày mở Nhịp vài phút để ôn là đủ.</p></div></header>
      <div class="row-wrap" style="margin-bottom:24px"><a class="btn btn--primary btn--lg" href="#/review">${TA.icon('brain')}Ôn từ ngay</a><a class="btn btn--lg btn--ghost" href="#/">Về trang Hôm nay</a></div>
      <section class="card card--roomy" style="max-width:720px"><h2 class="card__title">Bạn đã có tài liệu chưa?</h2>
        <p class="small muted" style="margin:6px 0 14px">Bài học tiếp theo lấy từ tài liệu của bạn, hoặc từ đề AI tìm giúp.</p>
        <div class="row-wrap"><a class="btn" href="#/tai-len">${TA.icon('upload')}Có, nhờ AI soạn bài</a><a class="btn" href="#/tai-len?tim=1">${TA.icon('search')}Chưa, nhờ AI tìm đề</a></div></section>`;
  }

  TA.registry.page({
    id: 'first-session', path: '/bat-dau', title: 'Bắt đầu',
    render(ctx) {
      const stage = F().stage(ctx.state);
      return stage === 'chua' ? askView(ctx.state) : stage === 'lam' ? resumeView(F().find(ctx.state)) : stage === 'tu' ? wordsView() : doneView();
    },
    mount(root, ctx) {
      const form = root.querySelector('[data-first-form]');
      ctx.on('click', '[data-first-later]', () => {
        TA.store.update((s) => { s.settings.onboarded = true; }, { quiet: true });
        ctx.navigate('/');
      });
      ctx.on('click', '[data-first-words]', () => { TA.store.update((s) => { F().addWords(s); }); });
      ctx.on('click', '[data-first-day]', (e, b) => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')));
      ctx.on('change', '[name="how"]', (e, el) => { root.querySelector('[data-first-class]').hidden = el.value !== 'lop'; });
      if (!form) return;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const days = form.how.value === 'lop' ? [...form.querySelectorAll('[data-first-day][aria-pressed="true"]')].map((b) => Number(b.dataset.firstDay)) : [];
        const examDate = U.isISODate(form.examDate.value) ? form.examDate.value : '';
        let ex = null;
        TA.store.update((s) => {
          s.settings.targetScore = Number(form.target.value) || s.settings.targetScore;
          s.settings.examDate = examDate;
          if (days.length) {
            s.settings.classDays = days;
            TA.sessions.generateSchedule(s, { start: U.todayISO(), weeks: WEEKS, days, time: s.settings.classTime });
          }
          ex = F().start(s);
        }, { quiet: true });
        ctx.navigate(`/quiz/${ex.id}`);
      });
    },
  });

  /** Khối trên màn kết quả của phòng làm bài (js/features/quiz.js). */
  TA.firstSessionView = {
    result(ex) {
      const types = F().wrongTypes(ex);
      return html`<section class="span-12">${V.callout(html`8 câu chưa đủ để đoán điểm TOEIC, chỉ để bạn làm quen.
        ${types.length ? html` Bạn sai ở: ${types.map((t) => `${t.label} (${t.n} câu)`).join(', ')}. Các câu này đã vào Sổ lỗi sai để luyện lại.` : ' Bạn không sai câu nào.'}`, { icon: 'info' })}</section>`;
    },
  };
})(window.TA);
