/** Trang "Nguồn và giấy phép" (#/nguon): ghi công âm thanh, ảnh, từ điển và linh vật. */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const V = TA.views;

  // Nguồn của từ điển, cùng danh sách với data/tu-dien-loi.NOTICE.md (tools/dict-build.mjs) và tools/lib/dict-online.mjs
  const DICT_CORE = [
    { name: 'Open English WordNet 2026', url: 'https://en-word.net/', license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', use: 'nghĩa tiếng Anh, ví dụ, họ từ, đồng nghĩa, trái nghĩa' },
    { name: '2of12id, AGID (Alan Beale, Kevin Atkinson)', url: 'http://wordlist.aspell.net/', license: 'tự do, giữ thông báo bản quyền', use: 'dạng từ: số nhiều, quá khứ, phân từ, so sánh' },
    { name: 'CMU Pronouncing Dictionary', url: 'https://github.com/cmusphinx/cmudict', license: 'BSD 2 điều khoản', use: 'phiên âm giọng Mỹ để kiểm chéo' },
    { name: 'Britfone (Jose Llarena)', url: 'https://github.com/JoseLlarena/Britfone', license: 'MIT', use: 'phiên âm giọng Anh để kiểm chéo' },
    { name: 'WikiPron (người đóng góp Wiktionary)', url: 'https://github.com/CUNY-CL/wikipron', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', use: 'phiên âm giọng Anh, không ghi trọng âm, cho từ Britfone không có' },
    { name: 'CEFR-J Wordlist 1.5 (Tono Laboratory, TUFS)', url: 'https://github.com/openlanguageprofiles/olp-en-cefrj', license: 'dùng tự do, ghi trích dẫn', use: 'mức CEFR A1–B2' },
    { name: 'Octanove Vocabulary Profile C1/C2', url: 'https://github.com/openlanguageprofiles/olp-en-cefrj', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', use: 'mức CEFR C1–C2' },
    { name: 'Google Books Ngram (danh sách 1-gram của orgtre)', url: 'https://github.com/orgtre/google-books-ngram-frequency', license: 'CC BY 3.0', licenseUrl: 'https://creativecommons.org/licenses/by/3.0/', use: 'hạng tần suất trong tiếng Anh viết' },
    { name: 'TSL, NGSL, BSL, NAWL (Browne, Culligan, Phillips)', url: 'https://www.newgeneralservicelist.com/', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', use: 'hạng trong danh sách từ TOEIC, thông dụng, kinh doanh, học thuật (khi lõi được dựng kèm các danh sách này)' },
  ];
  const DICT_ONLINE = [
    { name: 'Wiktionary tiếng Anh và tiếng Việt', url: 'https://en.wiktionary.org/', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', use: 'nghĩa, ví dụ, nghĩa tiếng Việt, phiên âm' },
    { name: 'Wikidata', url: 'https://www.wikidata.org/', license: 'CC0 1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', use: 'nghĩa tiếng Việt của danh từ khi Wiktionary không có' },
    { name: 'GOV.UK (văn bản chính phủ Anh)', url: 'https://www.gov.uk/', license: 'Open Government Licence v3.0', licenseUrl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/', use: 'câu trích. Contains public sector information licensed under the Open Government Licence v3.0.' },
    { name: 'Merriam-Webster', url: 'https://www.merriam-webster.com/', license: 'bản quyền Merriam-Webster, khoá API cá nhân', use: 'chỉ để xem khi bạn chọn MW; Nhịp không lưu nghĩa hay ví dụ' },
    { name: 'Datamuse API', url: 'https://www.datamuse.com/api/', license: 'dịch vụ miễn phí, ghi nguồn', use: 'từ đồng nghĩa, cụm từ đã lưu trên thẻ trước đây; lệnh dòng lệnh có khoá riêng' },
  ];

  // Từ điển Anh–Việt trên máy, cùng nguồn với data/tu-dien-vi.NOTICE.md (tools/dict-vi-build.mjs)
  const DICT_VI = [
    { name: 'Wiktionary tiếng Anh (bản trích của kaikki.org)', url: 'https://kaikki.org/dictionary/', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', use: 'nghĩa tiếng Việt, đã lọc và rút gọn' },
    { name: 'Tatoeba', url: 'https://tatoeba.org/', license: 'CC BY 2.0 FR', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/', use: 'câu ví dụ Anh–Việt; tác giả từng câu ghi trong tệp dữ liệu' },
  ];
  // Câu trích báo và gợi ý dịch, cùng nguồn với tools/lib/news-press.mjs
  const NEWS = [
    { name: 'VOA Learning English', url: 'https://learningenglish.voanews.com/', license: 'Public Domain', use: 'đoạn trích bài báo tiếng Anh dễ đọc' },
    { name: 'Global Voices', url: 'https://globalvoices.org/', license: 'CC BY 3.0', licenseUrl: 'https://creativecommons.org/licenses/by/3.0/', use: 'đoạn trích bài báo' },
    { name: 'Wikinews tiếng Anh', url: 'https://en.wikinews.org/', license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', use: 'đoạn trích bài báo đăng từ 2024-12-16' },
    { name: 'Wikinews tiếng Anh, bài cũ hơn', url: 'https://en.wikinews.org/', license: 'CC BY 2.5', licenseUrl: 'https://creativecommons.org/licenses/by/2.5/', use: 'đoạn trích bài báo đăng trước 2024-12-16' },
    { name: 'The Guardian Open Platform', url: 'https://open-platform.theguardian.com/', license: 'Powered by the Guardian, khoá API cá nhân', use: 'đoạn trích bài báo, chỉ khi bạn đặt khoá vào du-lieu/.guardian-key; chỉ để xem, Nhịp không lưu hay dịch' },
    { name: 'MyMemory', url: 'https://mymemory.translated.net/', license: 'dịch vụ miễn phí có hạn mức, ghi nguồn', use: 'gợi ý dịch máy Anh–Việt; câu cần dịch được gửi tới dịch vụ này' },
  ];

  // Ba nguồn phiên âm tự lấy, mỗi nguồn một giấy phép
  const IPA_FROM = [
    ['wiktionary', 'Wiktionary', 'https://en.wiktionary.org/', 'CC BY-SA 4.0 (người đóng góp Wiktionary)', 'https://creativecommons.org/licenses/by-sa/4.0/'],
    ['cmudict', 'CMU Pronouncing Dictionary', 'https://github.com/cmusphinx/cmudict', 'BSD 2 điều khoản', ''],
    ['britfone', 'Britfone (Jose Llarena)', 'https://github.com/JoseLlarena/Britfone', 'MIT', ''],
  ];

  function ipaSection(state) {
    const by = TA.vocab.ipaCreditsBySource(state);
    const rows = IPA_FROM.filter(([id]) => by[id]);
    if (!rows.length) return '';
    return html`<section class="span-12 card">
      <div class="card__head"><h2 class="card__title">${TA.icon('book')}Phiên âm</h2><span class="card__hint">lấy tự động</span></div>
      <p class="small">Phiên âm có gạch chấm bên dưới được lấy tự động. Phiên âm không có gạch chấm là của tài liệu lớp hoặc do bạn gõ.</p>
      <ul class="credits">${rows.map(([id, name, url, license, licenseUrl]) => html`<li>
        <a class="credits__word" href="${url}" target="_blank" rel="noopener noreferrer">${name}</a>
        <span class="credits__text">${by[id]} từ · ${licenseUrl ? html`<a href="${licenseUrl}" target="_blank" rel="noopener noreferrer">${license}</a>` : license}</span>
      </li>`)}</ul>
    </section>`;
  }

  function sourceList(rows) {
    return html`<ul class="credits">${rows.map((r) => html`<li>
      <a class="credits__word" href="${U.safeUrl(r.url)}" target="_blank" rel="noopener noreferrer">${r.name}</a>
      <span class="credits__text">${r.use} · ${r.licenseUrl ? html`<a href="${U.safeUrl(r.licenseUrl)}" target="_blank" rel="noopener noreferrer">${r.license}</a>` : r.license}</span>
    </li>`)}</ul>`;
  }

  /** Chữ ghi công, liên kết http(s) trong chữ thành <a> (qua safeUrl), phần còn lại escape. */
  function linkify(text) {
    const parts = String(text || '').split(/(https?:\/\/[^\s<>"')]+)/g);
    return html`${parts.map((p, i) => (i % 2 ? html`<a href="${U.safeUrl(p)}" target="_blank" rel="noopener noreferrer">${p}</a>` : p))}`;
  }

  function list(rows, label) {
    if (!rows.length) return html`<p class="small muted">Chưa có ${label} nào từ nguồn mở.</p>`;
    return html`<ul class="credits">${rows.map((r) => html`<li>
      <button type="button" class="link-btn credits__word" data-open-word="${r.id}" lang="en">${r.word}</button>
      <span class="credits__text">${linkify(r.text)}</span>
    </li>`)}</ul>`;
  }

  TA.registry.page({
    id: 'credits', path: '/nguon', title: 'Nguồn và giấy phép',
    render(ctx) {
      const all = TA.vocab.credits(ctx.state);
      const audio = all.filter((r) => r.kind === 'audio');
      const image = all.filter((r) => r.kind === 'image');
      return html`
        <nav class="crumbs" aria-label="Đường dẫn"><a href="#/settings#phat-am">Cài đặt</a>${TA.icon('chevron-right')}<span>Nguồn và giấy phép</span></nav>
        <header class="page-head" style="margin-top:14px">
          <div class="page-head__text">
            <h1 class="page-title">Nguồn và giấy phép</h1>
            <p class="page-lede">Dữ liệu lấy từ nguồn mở và giấy phép của chúng: bản ghi giọng người thật và ảnh minh hoạ (Wikimedia Commons…), phiên âm và từ điển (WordNet, Wiktionary…). Tệp âm thanh và ảnh nằm trong thư mục <code>tai-lieu/</code> trên máy bạn.</p>
          </div>
        </header>
        <div class="grid-12">
          <section class="span-6 card">
            <div class="card__head"><h2 class="card__title">${TA.icon('volume')}Âm thanh</h2><span class="card__hint">${audio.length} từ</span></div>
            ${list(audio, 'bản ghi')}
          </section>
          <section class="span-6 card">
            <div class="card__head"><h2 class="card__title">${TA.icon('image')}Ảnh</h2><span class="card__hint">${image.length} từ</span></div>
            ${list(image, 'ảnh')}
          </section>
          ${ipaSection(ctx.state)}
          <section class="span-12 card" id="tu-dien">
            <div class="card__head"><h2 class="card__title">${TA.icon('book')}Từ điển</h2><span class="card__hint">nút “Tra từ điển”, huy hiệu phiên âm</span></div>
            <p class="small">Từ điển trên máy (tệp <code>data/tu-dien-loi.js</code>, phân phối theo <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>; thông báo bản quyền đầy đủ trong <code>data/tu-dien-loi.NOTICE.md</code>) dựng từ:</p>
            ${sourceList(DICT_CORE)}
            <p class="small" style="margin-top:var(--sp-3)"><strong>Từ điển học tập TOEIC có cấu trúc</strong> (tệp <code>data/tu-dien-hoc-tap.js</code>, thông báo trong <code>data/tu-dien-hoc-tap.NOTICE.md</code>): giải thích dễ hiểu, ví dụ song ngữ chuẩn GDEX, cụm từ và lưu ý sử dụng do dự án Nhịp biên soạn mới nguyên bản dựa trên danh sách từ công khai TSL / BSL / NGSL và kiểm định tự động — không sao chép nội dung từ các từ điển thương mại.</p>
            <p class="small" style="margin-top:var(--sp-3)"><strong>Từ điển Anh–Việt trên máy</strong> (tệp <code>data/tu-dien-vi.js</code>, thông báo bản quyền đầy đủ trong <code>data/tu-dien-vi.NOTICE.md</code>) dựng từ:</p>
            ${sourceList(DICT_VI)}
            <p class="small" style="margin-top:var(--sp-3)">Khi tra trực tuyến (chỉ khi mở bằng biểu tượng <strong>Nhịp TOEIC</strong>, bạn bấm “Tra trực tuyến” hoặc bật trong Cài đặt → Từ điển):</p>
            ${sourceList(DICT_ONLINE)}
            <p class="small" style="margin-top:var(--sp-3)">Trích báo và gợi ý dịch (chỉ khi bạn cho phép ra mạng; mỗi đoạn trích ghi nguồn, tác giả, giấy phép và liên kết bài gốc):</p>
            ${sourceList(NEWS)}
            <p class="small muted">Mỗi mục trong kết quả tra ghi rõ nguồn (WordNet, Wiktionary, Nhịp TOEIC…). Từ điển chỉ để tham khảo: nghĩa, ví dụ của giáo viên giữ nguyên.</p>
          </section>
          <section class="span-12 card" id="chinh-ta">
            <div class="card__head"><h2 class="card__title">${TA.icon('info')}Chính tả Anh–Mỹ</h2><span class="card__hint">chấm ô gõ và chép chính tả</span></div>
            <p class="small">Một phần bảng đổi chính tả Anh sang Mỹ trích từ <code>english.json</code> của <a href="https://github.com/openai/whisper/blob/main/whisper/normalizers/english.json" target="_blank" rel="noopener noreferrer">OpenAI Whisper</a> (đã lọc bớt), giấy phép MIT, <span lang="en">Copyright (c) 2022 OpenAI</span>. Toàn văn giấy phép ở đầu tệp <code>js/domain/brit-am.js</code>.</p>
          </section>
          <section class="span-12 card" id="linh-vat-nguon">
            <div class="card__head"><h2 class="card__title">${TA.icon('info')}Linh vật: hình, tiếng kêu, nhạc</h2><span class="card__hint">các con vật đi dạo và nhạc báo thức</span></div>
            <ul class="credits">
              <li><span class="credits__word">Nhạc cụ</span><span class="credits__text">bộ mẫu <a href="https://github.com/gleitz/midi-js-soundfonts" target="_blank" rel="noopener noreferrer">FluidR3 GM (Frank Wen)</a>, bản chuyển của gleitz/midi-js-soundfonts · <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener noreferrer">CC BY 3.0</a></span></li>
              <li><span class="credits__word">Tiếng kêu</span><span class="credits__text"><a href="https://bigsoundbank.com/" target="_blank" rel="noopener noreferrer">BigSoundBank</a>, giấy phép CC0, số hiệu 0276 (vịt), 1472, 1475, 1477 (mèo), 2954 (chó), 0819 (ếch), 0585 (lục lạc), 3331, 3332, 3335 (đồ chơi chút chít, dùng cho thỏ). Tiếng Bưởi, Mật, tiếng bị nhấc lên, tiếng rơi: dựng bằng mã.</span></li>
              <li><span class="credits__word">Giai điệu, hình vẽ</span><span class="credits__text">làm riêng cho Nhịp. Mã dựng nhạc nằm ở <code>docs/linh-vat/nguon-nhac/</code>.</span></li>
            </ul>
          </section>
          <section class="span-12 card" id="phong-chu">
            <div class="card__head"><h2 class="card__title">${TA.icon('info')}Phông chữ</h2><span class="card__hint">chữ của cả ứng dụng</span></div>
            <p class="small"><a href="https://github.com/bettergui/BeVietnamPro" target="_blank" rel="noopener noreferrer">Be Vietnam Pro</a> (Be Vietnam Pro Project Authors), theo giấy phép <a href="https://openfontlicense.org/" target="_blank" rel="noopener noreferrer">SIL OFL 1.1</a>. Tệp phông và nguyên văn giấy phép nằm trong thư mục <code>assets/fonts/</code> (tệp <code>OFL.txt</code>), ứng dụng không tải phông từ mạng.</p>
          </section>
          <section class="span-12">
            ${V.callout(html`<strong>Giọng đọc máy</strong> là giọng của Windows hoặc trình duyệt, không cần ghi công. <strong>Emoji</strong> là phông chữ của hệ thống. <strong>Ảnh bạn tự thêm</strong> chỉ lưu trong trình duyệt này và chỉ dùng cho việc học của bạn.`, { icon: 'info', tone: 'quiet' })}
          </section>
        </div>`;
    },
    mount(root, ctx) {
      ctx.on('click', '[data-open-word]', (e, b) => {
        const card = TA.store.get().vocab.find((v) => v.id === b.dataset.openWord);
        if (card) TA.forms.vocab({ card });
      });
    },
  });

  TA.registry.command({
    id: 'credits', label: 'Nguồn và giấy phép', icon: 'info', group: 'Đi tới', order: 20,
    keywords: 'ghi cong ban quyen giay phep nguon am thanh anh tu dien credit license wikimedia wordnet wiktionary linh vat nhac tieng keu',
    run: () => TA.router.navigate('/nguon'),
  });
})(window.TA);
