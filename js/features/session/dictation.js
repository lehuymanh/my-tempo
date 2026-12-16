/**
 * Tab “Chép chính tả” của buổi học (docs/luu-tru/ke-hoach-v3.md §B1): bài chép của buổi kèm tiến độ, và nút “Tạo bài chép” cho bài
 * nghe có âm thanh + lời thoại (câu Part 1–2 có `audio` + `transcript`; đoạn Part 3–4 có `audio`, lời thoại chung của các câu).
 * Nút "Tạo từ video và phụ đề" mở #/dictation/new (js/features/dictation-new.js, B2) với buổi này đã chọn sẵn.
 * Bài tạo ở đây là của người học (source.kind 'file'): câu tách từ lời thoại bằng TA.dictation.segmentsFromTranscript, mốc
 * nội suy theo độ dài chữ trên thời lượng tệp (đọc qua <audio>, chạy cả khi mở bằng index.html); mở qua máy chủ (http, như
 * Nhip.cmd) thì tách thêm theo khoảng lặng (fetch + decodeAudioData, tệp ≤ 10 phút). Lời thoại trùng nhau chỉ lấy một lần.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const V = TA.views;
  const E = TA.dictation;
  const D = TA.dictations;
  const MAX_DECODE = 600;   // giây: tệp dài hơn không giải mã trong trình duyệt (PCM chiếm nhiều bộ nhớ)

  /** Biến toàn cục của trình duyệt (trong kiểm thử vm: window.* hoặc biến của ngữ cảnh). */
  const g = (name) => (typeof window !== 'undefined' && window[name]) || (typeof globalThis !== 'undefined' ? globalThis[name] : undefined);

  /** Tách khoảng lặng được không: trang mở qua http(s) (fetch tệp được) và có OfflineAudioContext. */
  function canDecode() {
    const loc = g('location');
    return !!loc && /^https?:$/.test(loc.protocol || '') && typeof g('fetch') === 'function'
      && (typeof g('OfflineAudioContext') === 'function' || typeof g('webkitOfflineAudioContext') === 'function');
  }

  /** Thời lượng tệp nghe qua siêu dữ liệu của <audio> (không fetch, chạy được với file://); null khi không mở được. */
  function readDuration(src, { timeout = 10000 } = {}) {
    return new Promise((resolve) => {
      let a;
      try { a = document.createElement('audio'); } catch { resolve(null); return; }
      let t = 0;
      const done = (v) => {
        clearTimeout(t);
        try { a.removeAttribute('src'); a.load(); } catch { /* bỏ qua */ }
        resolve(v);
      };
      t = setTimeout(() => done(null), timeout);
      a.preload = 'metadata';
      a.addEventListener('loadedmetadata', () => done(Number.isFinite(a.duration) && a.duration > 0 ? a.duration : null), { once: true });
      a.addEventListener('error', () => done(null), { once: true });
      a.src = src;
    });
  }

  /** PCM mono 16 kHz của tệp (chỉ khi canDecode): fetch → decodeAudioData của OfflineAudioContext (tự lấy mẫu lại). */
  async function decodePcm(path) {
    const res = await g('fetch')(path, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    const Ctx = g('OfflineAudioContext') || g('webkitOfflineAudioContext');
    const ctx = new Ctx(1, 1, 16000);
    const audio = await ctx.decodeAudioData(buf);
    const n = audio.length, ch = audio.numberOfChannels || 1;
    const out = new Float32Array(n);
    for (let c = 0; c < ch; c++) {
      const d = audio.getChannelData(c);
      for (let k = 0; k < n; k++) out[k] += d[k] / ch;
    }
    return { samples: out, sampleRate: audio.sampleRate };
  }

  const segTexts = (src) => E.segmentsFromTranscript(src.transcripts.map((t) => t.text)).map((x) => x.text);
  const audioLabel = (a) => (String(a || '').startsWith('data:') ? 'âm thanh nhúng' : String(a || '').split('/').pop());

  /** Bài nghe của buổi có thể tạo bài chép: [{ ex, src, idx, exists }] (exists: đã có bài cùng tệp, cùng lời thoại). */
  function candidates(state, s) {
    const mine = TA.sessions.dictationsOf(state, s);
    const have = new Set(mine.map((d) => E.signature(d.media && d.media.path, (d.segments || []).map((x) => x.text))));
    const out = [];
    for (const ex of state.exercises.filter((e) => e.sessionId === s.id && (e.questions || []).length)) {
      const srcs = E.sourcesFromExercise(ex);
      srcs.forEach((src, idx) => out.push({ ex, src, idx, exists: have.has(E.signature(src.audio, segTexts(src))) }));
    }
    return out;
  }

  /**
   * Tạo bài chép của người học từ một nguồn: { rec, refined } hoặc { error }. deps (cho kiểm thử): { readDuration, decodePcm, canDecode }.
   */
  async function createFrom(sessionId, exId, key, deps = {}) {
    const state = TA.store.get();
    const ex = TA.exercises.get(state, exId);
    const srcs = ex ? E.sourcesFromExercise(ex) : [];
    const src = String(key || '').startsWith('#') ? (srcs[Number(String(key).slice(1))] || null) : (srcs.find((x) => x.key === key) || null);
    if (!src) return { error: 'Không tìm thấy bài nghe này.' };
    const dur = await (deps.readDuration || readDuration)(src.audio);
    if (!dur) return { error: `Không mở được tệp nghe ${audioLabel(src.audio)} (tệp thiếu hoặc trình duyệt không phát được).` };
    const from = src.range ? src.range[0] : 0;
    const to = src.range && src.range[1] != null ? Math.min(src.range[1], dur) : dur;
    if (!(to > from)) return { error: 'Đoạn nghe của bài này trống.' };
    let segments = E.segmentsFromTranscript(src.transcripts.map((t) => t.text), { start: from, end: to });
    let refined = false;
    const decodable = deps.canDecode ? deps.canDecode() : canDecode();
    if (decodable && dur <= MAX_DECODE) {
      try {
        const pcm = await (deps.decodePcm || decodePcm)(src.audio);
        const a = Math.floor(from * pcm.sampleRate), b = Math.min(pcm.samples.length, Math.ceil(to * pcm.sampleRate));
        const sil = E.silenceBoundaries(pcm.samples.subarray(a, b), pcm.sampleRate);
        if (sil.length) {
          const local = segments.map((x) => ({ ...x, start: x.start - from, end: x.end - from }));
          segments = E.refineSegments(local, sil, { duration: (b - a) / pcm.sampleRate }).map((x) => ({ ...x, start: x.start + from, end: x.end + from }));
          refined = true;
        }
      } catch (err) {
        console.warn('[dictation] không tách được khoảng lặng', err);
      }
    }
    let rec = null;
    TA.store.update((st) => {
      rec = D.add(st, {
        title: src.title, sessionId, source: { kind: 'file' }, media: { kind: 'audio', path: src.audio }, segments,
        tags: src.part ? [`part-${src.part}`] : [],
      });
    });
    return { rec, refined };
  }

  function item(state, d) {
    const p = E.progressOf(d);
    const due = D.dueSegments(state).filter((x) => x.dictation.id === d.id).length;
    const tts = d.media && d.media.kind === 'tts';
    return html`<article class="card card--flat card--pad-sm">
      <div class="row" style="align-items:flex-start">
        <span class="dict-item__icon" aria-hidden="true">${TA.icon(tts ? 'volume' : 'headphones')}</span>
        <div style="flex:1;min-width:0">
          <div style="font-weight:600">${d.title}</div>
          <div class="row-wrap xs muted" style="margin-top:4px">
            ${d.contentOwned ? html`<span class="chip chip--info">${TA.icon('book')}Tài liệu lớp</span>` : html`<span class="chip chip--outline">Bạn tạo</span>`}
            <span>${(d.segments || []).length} câu</span>
            <span>· ${p.done}/${p.total} câu đạt</span>
            ${due ? html`<span class="chip chip--warn">${due} câu đến hạn</span>` : ''}
          </div>
          <div style="margin-top:8px;max-width:280px">${V.meter(p.done, p.total || 1, { thin: true, label: 'Số câu đạt' })}</div>
        </div>
      </div>
      <div class="row-wrap" style="margin-top:12px;justify-content:flex-end">
        <button type="button" class="btn btn--sm btn--ghost" data-delete-dict="${d.id}">${TA.icon('trash')}Xoá</button>
        <a class="btn btn--sm ${p.done < p.total ? 'btn--primary' : ''}" href="#/dictation/${d.id}">${TA.icon('play')}${p.attempted ? (p.done < p.total ? 'Chép tiếp' : 'Chép lại') : 'Chép'}</a>
      </div>
    </article>`;
  }

  TA.registry.sessionSection({
    id: 'dictation', label: 'Chép chính tả', icon: 'headphones', order: 45,
    count: (state, s) => TA.sessions.dictationsOf(state, s).length,
    render({ state, session: s }) {
      const list = TA.sessions.dictationsOf(state, s);
      const cands = candidates(state, s);
      const decode = canDecode();
      return html`<div class="stack" style="gap:16px">
        <p class="small muted" style="max-width:62ch">Nghe từng câu rồi gõ lại, so từng từ: luyện tách dòng âm thành từ, nghe dạng yếu và nối âm. Câu chưa đạt quay lại sau vài câu và vào hàng ôn hôm sau.</p>
        <div class="row-wrap"><a class="btn btn--sm" href="#/dictation/new?session=${s.id}">${TA.icon('plus')}Tạo từ video và phụ đề</a></div>
        ${list.length ? html`<div class="stack-sm">${list.map((d) => item(state, d))}</div>`
          : V.empty({ icon: 'headphones', title: 'Buổi này chưa có bài chép chính tả', text: cands.length ? 'Tạo bài chép từ bài nghe của buổi ở bên dưới.' : 'Bài nghe có tệp âm thanh kèm lời thoại sẽ hiện ở đây để tạo bài chép. Trợ lý cũng soạn được bài chép từ tài liệu lớp.' })}
        ${cands.length ? html`<section class="card card--flat card--pad-sm">
          <h3 class="section-title" style="margin-bottom:10px">Tạo bài chép từ bài nghe</h3>
          <ul class="dict-cands">${cands.map(({ ex, src, idx, exists }) => html`<li class="dict-cand">
            <div style="flex:1;min-width:0">
              <div class="small" style="font-weight:600">${src.title}</div>
              <div class="xs muted truncate">${src.part ? `Part ${src.part} · ` : ''}${audioLabel(src.audio)}${src.transcripts.length > 1 ? ` · ${src.transcripts.length} lời thoại` : ''}</div>
            </div>
            <button type="button" class="btn btn--sm${exists ? '' : ' btn--primary'}" data-create-dict="${ex.id}|${String(src.audio || '').startsWith('data:') ? `#${idx}` : src.key}"${exists ? TA.h.raw(' disabled') : ''}>${exists ? 'Đã tạo' : html`${TA.icon('plus')}Tạo bài chép`}</button>
          </li>`)}</ul>
          <p class="xs muted" style="margin-top:10px">${decode
            ? 'Mốc câu đặt theo khoảng lặng của tệp (tệp dưới 10 phút); lệch thì chỉnh bằng “Đánh dấu câu” trong bài.'
            : 'Mở bằng index.html: mốc câu ước lượng theo độ dài lời thoại. Nghe thử, lệch thì chỉnh bằng “Đánh dấu câu” trong bài (mở bằng biểu tượng Nhịp TOEIC để tự tách theo khoảng lặng).'}</p>
        </section>` : ''}
      </div>`;
    },
    mount(root, ctx, s) {
      ctx.on('click', '[data-create-dict]', async (e, b) => {
        const raw = b.dataset.createDict;
        const cut = raw.indexOf('|');
        b.disabled = true;
        const label = b.innerHTML;
        b.textContent = 'Đang tạo…';
        const r = await createFrom(s.id, raw.slice(0, cut), raw.slice(cut + 1));
        if (r.error) {
          if (b.isConnected) { b.disabled = false; b.innerHTML = label; }
          TA.ui.toast(r.error, { type: 'error', timeout: 6000 });
          return;
        }
        TA.ui.toast(r.refined ? 'Đã tạo bài chép: mốc câu theo khoảng lặng' : 'Đã tạo bài chép: mốc câu ước lượng, lệch thì bấm “Đánh dấu câu”', { type: 'ok', timeout: 5000 });
        ctx.navigate(`/dictation/${r.rec.id}`);
      });
      ctx.on('click', '[data-delete-dict]', async (e, b) => {
        const d = D.get(TA.store.get(), b.dataset.deleteDict);
        if (!d) return;
        const ok = await TA.ui.confirm({
          title: `Xoá bài chép “${d.title}”?`,
          message: d.contentOwned ? 'Tiến độ chép của bài cũng bị xoá. Bài của tài liệu lớp sẽ không được thêm lại khi đồng bộ (khôi phục trong Cài đặt → Nội dung lớp).' : 'Tiến độ chép của bài cũng bị xoá.',
          confirmLabel: 'Xoá', danger: true,
        });
        if (!ok) return;
        // Xoá cả tệp video, âm thanh trong kho tệp khi không còn bài nào dùng (js/features/dictation.js)
        if (TA.dictationPage && TA.dictationPage.removeRecord) TA.dictationPage.removeRecord(d);
        else {
          TA.store.update((st) => {
            if (d.contentKey && TA.content && TA.content.ignore) TA.content.ignore(st, d.contentKey);
            D.remove(st, d.id);
          });
        }
        TA.ui.toast('Đã xoá bài chép');
      });
    },
  });

  TA.dictationSession = { candidates, createFrom, readDuration, decodePcm, canDecode, MAX_DECODE };
})(window.TA);
