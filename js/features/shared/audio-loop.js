/**
 * Thanh tốc độ (0,75× / 1× / 1,15×) & lặp đoạn âm thanh A–B dùng chung (Chặng P2.4).
 * Chỉ bật ở bài tập (quiz), chép chính tả có tệp cục bộ (dictation) và màn xem lại thi thử (exam?view=review).
 * Tuyệt đối không dùng trong phòng thi Thi thật (Q4).
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;

  const SPEEDS = [0.75, 1, 1.15];
  const MIN_GAP = 0.25;
  const WRAP_EPS = 0.04;
  const WRAP_MIN_SPAN = 0.1;
  const POLL_MS = 80;

  const round3 = (n) => Math.round(n * 1000) / 1000;
  const fmtRate = (r) => `${String(r).replace('.', ',')}×`;

  function normalizeRate(r) {
    if (r == null || r === '' || typeof r === 'boolean') return 1;
    const n = Number(r);
    return Number.isFinite(n) && n >= 0.5 && n <= 2 ? Math.round(n * 100) / 100 : 1;
  }

  function clampAB(a, b, duration, bounds) {
    const bStart = bounds && bounds.start != null && bounds.start !== '' ? Number(bounds.start) : NaN;
    const bEnd = bounds && bounds.end != null && bounds.end !== '' ? Number(bounds.end) : NaN;
    const min = Number.isFinite(bStart) && bStart >= 0 ? bStart : 0;
    const durNum = duration != null && duration !== '' ? Number(duration) : NaN;
    const dur = Number.isFinite(durNum) && durNum > 0 ? durNum : Infinity;
    const endBound = Number.isFinite(bEnd) && bEnd > min ? bEnd : Infinity;
    const max = Math.min(dur, endBound);

    const parsePt = (v) => {
      if (v == null || v === '' || typeof v === 'boolean') return null;
      const n = Number(v);
      if (!Number.isFinite(n)) return null;
      return Math.max(min, Math.min(max, n));
    };

    let A = parsePt(a);
    let B = parsePt(b);

    if (A != null && B != null) {
      if (B < A) { const tmp = A; A = B; B = tmp; }
      if (B - A < MIN_GAP) {
        B = Math.min(max, A + MIN_GAP);
        if (B - A < MIN_GAP) A = Math.max(min, B - MIN_GAP);
      }
      if (B <= A) {
        return { a: round3(A), b: null };
      }
      return { a: round3(A), b: round3(B) };
    }
    return {
      a: A != null ? round3(A) : null,
      b: B != null ? round3(B) : null,
    };
  }

  function shouldWrap(currentTime, loopState) {
    if (!loopState || !loopState.active) return false;
    const t = Number(currentTime);
    const a = loopState.a;
    const b = loopState.b;
    if (!Number.isFinite(t) || a == null || b == null) return false;
    if (!Number.isFinite(Number(a)) || !Number.isFinite(Number(b))) return false;
    return Number(b) > Number(a) + WRAP_MIN_SPAN && t >= Number(b) - WRAP_EPS;
  }

  function fmtTime(sec) {
    if (sec == null || sec === '' || typeof sec === 'boolean') return '–';
    const n = Number(sec);
    if (!Number.isFinite(n)) return '–';
    const totalTenths = Math.round(Math.max(0, n) * 10);
    const tenths = totalTenths % 10;
    const totalSec = Math.floor(totalTenths / 10);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, '0')}.${tenths}`;
  }

  function render({ id = '', speed = 1, compact = false } = {}) {
    const rate = normalizeRate(speed);
    return html`
      <div class="ab-loop${compact ? ' ab-loop--compact' : ''}" data-ab-loop="${id}" role="group" aria-label="Tốc độ và lặp đoạn A–B">
        <div class="ab-loop__speeds" role="group" aria-label="Tốc độ phát">
          ${SPEEDS.map((r) => html`
            <button
              type="button"
              class="ab-loop__btn ab-loop__rate"
              data-ab-rate="${r}"
              aria-pressed="${rate === r}"
            >${fmtRate(r)}</button>`)}
        </div>
        <div class="ab-loop__marks" role="group" aria-label="Đặt mốc lặp A–B">
          <button type="button" class="ab-loop__btn" data-ab-set="a" title="Đặt điểm bắt đầu A tại vị trí đang phát">Đặt A</button>
          <button type="button" class="ab-loop__btn" data-ab-set="b" title="Đặt điểm kết thúc B tại vị trí đang phát">Đặt B</button>
          <button type="button" class="ab-loop__btn ab-loop__toggle" data-ab-toggle aria-pressed="false" disabled title="Bật hoặc tắt lặp đoạn A–B">Lặp A–B</button>
          <button type="button" class="ab-loop__btn ab-loop__clear" data-ab-clear${attr('hidden', true)} aria-label="Xoá mốc A–B" title="Xoá mốc A–B">Xoá</button>
        </div>
        <span class="ab-loop__range xs muted num" data-ab-range aria-live="off">A – → B –</span>
      </div>`;
  }

  function attach(barEl, mediaGetter, { onRateChange, bounds, speed, onLoopChange } = {}) {
    if (!barEl) return () => {};
    const getMedia = typeof mediaGetter === 'function' ? mediaGetter : () => mediaGetter || null;
    const getBounds = typeof bounds === 'function' ? bounds : () => bounds || null;

    const activeRateBtn = barEl.querySelector && barEl.querySelector('[data-ab-rate][aria-pressed="true"]');
    const initialRate = speed != null ? speed : (activeRateBtn ? Number(activeRateBtn.dataset.abRate) : 1);

    const st = {
      rate: normalizeRate(initialRate),
      a: null,
      b: null,
      active: false,
    };

    let boundMedia = null;
    let pollTimer = null;
    let destroyed = false;

    const hasSpan = () => st.a != null && st.b != null && st.b > st.a + WRAP_MIN_SPAN;

    function applyRate(m) {
      if (!m) return;
      try {
        m.preservesPitch = true;
        if ('mozPreservesPitch' in m) m.mozPreservesPitch = true;
        if ('webkitPreservesPitch' in m) m.webkitPreservesPitch = true;
        m.playbackRate = st.rate;
      } catch { /* bỏ qua nếu trình phát chưa sẵn sàng */ }
    }

    function stopPoll() {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    }

    function checkWrap() {
      if (destroyed || !st.active) return;
      const m = boundMedia || getMedia();
      if (!m || m.paused || m.ended) return;
      if (shouldWrap(m.currentTime, st)) {
        try { m.currentTime = st.a; } catch { /* bỏ qua */ }
      }
    }

    function syncPoll() {
      if (destroyed || !st.active || !hasSpan()) {
        stopPoll();
        return;
      }
      if (!pollTimer) pollTimer = setInterval(checkWrap, POLL_MS);
    }

    function onTimeUpdate() {
      checkWrap();
    }

    function onEnded() {
      if (destroyed || !st.active || !hasSpan()) return;
      const m = boundMedia || getMedia();
      if (!m) return;
      try {
        m.currentTime = st.a;
        applyRate(m);
        const p = m.play && m.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* bỏ qua */ }
    }

    function onPlayOrMeta() {
      const m = boundMedia || getMedia();
      if (m) applyRate(m);
    }

    function unbindMedia() {
      if (!boundMedia) return;
      try {
        boundMedia.removeEventListener('timeupdate', onTimeUpdate);
        boundMedia.removeEventListener('ended', onEnded);
        boundMedia.removeEventListener('play', onPlayOrMeta);
        boundMedia.removeEventListener('loadedmetadata', onPlayOrMeta);
      } catch { /* bỏ qua */ }
      boundMedia = null;
    }

    function syncMedia() {
      const m = getMedia();
      if (m === boundMedia) return m;
      unbindMedia();
      if (!m) return null;
      boundMedia = m;
      applyRate(m);
      try {
        m.addEventListener('timeupdate', onTimeUpdate);
        m.addEventListener('ended', onEnded);
        m.addEventListener('play', onPlayOrMeta);
        m.addEventListener('loadedmetadata', onPlayOrMeta);
      } catch { /* bỏ qua */ }
      return m;
    }

    function notifyLoop() {
      if (typeof onLoopChange === 'function') {
        onLoopChange({ a: st.a, b: st.b, active: st.active, rate: st.rate });
      }
    }

    function syncUI() {
      if (!barEl) return;
      if (barEl.querySelectorAll) {
        barEl.querySelectorAll('[data-ab-rate]').forEach((b) => {
          b.setAttribute('aria-pressed', String(Number(b.dataset.abRate) === st.rate));
        });
      }
      const toggleBtn = barEl.querySelector && barEl.querySelector('[data-ab-toggle]');
      const clearBtn = barEl.querySelector && barEl.querySelector('[data-ab-clear]');
      const rangeEl = barEl.querySelector && barEl.querySelector('[data-ab-range]');
      const ready = hasSpan();
      if (toggleBtn) {
        toggleBtn.disabled = !ready;
        toggleBtn.setAttribute('aria-pressed', String(st.active && ready));
        if (toggleBtn.classList) toggleBtn.classList.toggle('is-active', st.active && ready);
      }
      if (clearBtn) clearBtn.hidden = st.a == null && st.b == null;
      if (rangeEl) rangeEl.textContent = `A ${fmtTime(st.a)} → B ${fmtTime(st.b)}`;
      if (barEl.classList) barEl.classList.toggle('is-looping', st.active && ready);
      syncPoll();
    }

    function jumpAndPlay(m) {
      if (!m || !hasSpan()) return;
      try {
        if (m.currentTime < st.a || m.currentTime >= st.b - WRAP_EPS) m.currentTime = st.a;
        applyRate(m);
        if (m.paused && typeof m.play === 'function') {
          const p = m.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      } catch { /* bỏ qua */ }
    }

    function onClick(e) {
      if (destroyed) return;
      const target = e.target;
      if (!target || !target.closest) return;

      const rateBtn = target.closest('[data-ab-rate]');
      if (rateBtn && barEl.contains(rateBtn)) {
        const nextRate = normalizeRate(rateBtn.dataset.abRate);
        st.rate = nextRate;
        const m = syncMedia();
        applyRate(m);
        syncUI();
        if (typeof onRateChange === 'function') onRateChange(nextRate);
        return;
      }

      const setBtn = target.closest('[data-ab-set]');
      if (setBtn && barEl.contains(setBtn)) {
        const which = setBtn.dataset.abSet;
        const m = syncMedia();
        const bnd = getBounds();
        const dur = m && Number.isFinite(m.duration) ? m.duration : Infinity;
        const fallbackT = bnd && Number.isFinite(Number(bnd.start)) ? Number(bnd.start) : 0;
        const t = m && Number.isFinite(m.currentTime) ? m.currentTime : fallbackT;

        if (which === 'a') {
          if (st.b != null && t < st.b - WRAP_MIN_SPAN) {
            const c = clampAB(t, st.b, dur, bnd);
            st.a = c.a;
            st.b = c.b;
            st.active = hasSpan();
          } else {
            const c = clampAB(t, null, dur, bnd);
            st.a = c.a;
            st.b = null;
            st.active = false;
          }
        } else if (which === 'b') {
          const a0 = st.a != null ? st.a : fallbackT;
          const c = clampAB(a0, t, dur, bnd);
          st.a = c.a;
          st.b = c.b;
          st.active = hasSpan();
        }
        syncUI();
        notifyLoop();
        if (st.active) jumpAndPlay(m);
        return;
      }

      const toggleBtn = target.closest('[data-ab-toggle]');
      if (toggleBtn && barEl.contains(toggleBtn)) {
        if (!hasSpan()) return;
        st.active = !st.active;
        const m = syncMedia();
        syncUI();
        notifyLoop();
        if (st.active) jumpAndPlay(m);
        return;
      }

      const clearBtn = target.closest('[data-ab-clear]');
      if (clearBtn && barEl.contains(clearBtn)) {
        st.a = null;
        st.b = null;
        st.active = false;
        syncUI();
        notifyLoop();
      }
    }

    barEl.addEventListener('click', onClick);
    syncMedia();
    syncUI();

    return function destroy() {
      if (destroyed) return;
      destroyed = true;
      stopPoll();
      try { barEl.removeEventListener('click', onClick); } catch { /* bỏ qua */ }
      unbindMedia();
    };
  }

  TA.audioLoop = {
    SPEEDS,
    normalizeRate,
    clampAB,
    shouldWrap,
    fmtTime,
    render,
    attach,
  };
})(window.TA);
