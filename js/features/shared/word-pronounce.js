(function (TA) {
  'use strict';
  const { html } = TA.h;

  /** Chuyển Float32Array PCM sang WAV 16-bit mono 16 kHz. */
  function encodeWav16k(samples, inputRate) {
    const targetRate = 16000;
    let out = samples;
    if (inputRate && inputRate !== targetRate && inputRate > targetRate) {
      const ratio = inputRate / targetRate;
      const len = Math.floor(samples.length / ratio);
      out = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        out[i] = samples[Math.min(samples.length - 1, Math.floor(i * ratio))];
      }
    }
    const buf = new ArrayBuffer(44 + out.length * 2);
    const view = new DataView(buf);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + out.length * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, out.length * 2, true);
    let offset = 44;
    for (let i = 0; i < out.length; i++) {
      const s = Math.max(-1, Math.min(1, out[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
    return new Blob([buf], { type: 'audio/wav' });
  }

  function render(word, opts = {}) {
    const w = String(word || '').trim();
    if (!w || opts.exam) return '';
    const ipa = opts.ipa ? String(opts.ipa).trim() : '';
    const isServer = TA.storage && TA.storage.mode === 'server' && TA.sw && TA.sw.enabled;
    return html`<div class="wp-box" data-wp-box data-wp-word="${w}" data-wp-ipa="${ipa}">
      <div class="wp-box__head">
        <span class="wp-box__title">Tập phát âm <b lang="en">${w}</b>${ipa ? html` <span class="word__ipa" lang="en">${ipa}</span>` : ''}</span>
        <span class="speak-group">
          <button type="button" class="btn btn--ghost btn--sm speak-accent" data-action="speak" data-text="${w}" data-kind="word" data-accent="us" aria-label="Nghe giọng Mỹ (${w})" title="Giọng Mỹ">US</button>
          <button type="button" class="btn btn--ghost btn--sm speak-accent" data-action="speak" data-text="${w}" data-kind="word" data-accent="uk" aria-label="Nghe giọng Anh (${w})" title="Giọng Anh">UK</button>
        </span>
      </div>
      ${isServer ? html`
        <div class="wp-box__controls">
          <button type="button" class="btn btn--sm btn--primary" data-wp-rec>${TA.icon('mic')}Ghi âm đọc thử</button>
          <span class="wp-box__status muted small" data-wp-status></span>
        </div>
        <div class="wp-box__result" data-wp-result hidden></div>
      ` : html`<p class="small muted wp-box__note">Cần mở bằng biểu tượng <b>Nhịp TOEIC</b> để chấm phát âm offline.</p>`}
    </div>`;
  }

  async function check(word, wavBlob, ipa) {
    const fd = new FormData();
    fd.append('audio', wavBlob, 'word.wav');
    fd.append('word', String(word || '').trim());
    if (ipa) fd.append('ipa', String(ipa).trim());
    return TA.sw.api.post('/pronunciation/check-word', fd);
  }

  /** Kết quả của POST /pronunciation/check-word (engine web/routes/pronunciation.py): từng âm có status ok | warn | error và tip. */
  function renderResult(res) {
    if (!res) return '';
    const scored = res.status === 'ok';   // 'phoneme_model_missing': chưa chấm âm nào, chỉ có phiên âm chuẩn và lời nhắn
    const phones = scored && Array.isArray(res.phonemes) ? res.phonemes : [];
    const tips = [...new Set(phones.map((p) => p.tip).filter(Boolean))];
    return String(html`
      <div class="wp-res">
        ${res.expected_ipa ? html`<div class="small">IPA chuẩn: <span class="word__ipa" lang="en">${res.expected_ipa}</span></div>` : ''}
        ${phones.length ? html`<div class="wp-chips">${phones.map((p) => {
          const ok = p.status === 'ok';
          return html`<span class="wp-chip ${ok ? 'wp-chip--ok' : 'wp-chip--warn'}" lang="en" title="${ok ? 'Đúng' : 'Cần luyện thêm'}">${p.ipa || p.phone || ''}</span>`;
        })}</div>` : ''}
        ${tips.map((t) => html`<p class="small wp-res__hint">${t}</p>`)}
        ${res.message ? html`<p class="small wp-res__hint">${res.message}</p>` : ''}
      </div>
    `);
  }

  function mount(root, ctx) {
    if (!root || !ctx) return;
    let activeRec = null;
    let gen = 0;
    let unmounted = false;

    const releaseStream = (stream, ac) => {
      try { if (stream) stream.getTracks().forEach((t) => t.stop()); } catch { /* bỏ qua */ }
      try { if (ac && ac.state !== 'closed') ac.close(); } catch { /* bỏ qua */ }
    };
    const stopRec = () => {
      if (!activeRec) return;
      const r = activeRec;
      activeRec = null;
      try { if (r.timer) clearTimeout(r.timer); } catch { /* bỏ qua */ }
      try { if (r.proc) r.proc.disconnect(); } catch { /* bỏ qua */ }
      try { if (r.src) r.src.disconnect(); } catch { /* bỏ qua */ }
      releaseStream(r.stream, r.ac);
    };
    ctx.cleanup(() => {
      unmounted = true;
      gen += 1;
      stopRec();
    });

    ctx.on('click', '[data-wp-rec]', async (e, btn) => {
      const box = btn.closest('[data-wp-box]');
      if (!box) return;
      const statusEl = box.querySelector('[data-wp-status]');
      const resEl = box.querySelector('[data-wp-result]');
      if (activeRec && activeRec.box === box) {
        const cur = activeRec;
        gen += 1;
        stopRec();
        btn.textContent = 'Đang chấm…';
        btn.disabled = true;
        try {
          const total = cur.chunks.reduce((n, c) => n + c.length, 0);
          const merged = new Float32Array(total);
          let off = 0;
          for (const c of cur.chunks) { merged.set(c, off); off += c.length; }
          const wav = encodeWav16k(merged, cur.rate);
          const data = await check(box.dataset.wpWord || '', wav, box.dataset.wpIpa || '');
          if (unmounted || !root.isConnected) return;
          if (resEl) {
            resEl.innerHTML = renderResult(data);
            resEl.hidden = false;
          }
          if (statusEl) statusEl.textContent = '';
        } catch (err) {
          if (unmounted || !root.isConnected) return;
          if (statusEl) statusEl.textContent = (err && (err.userMessage || err.message)) || 'Chưa chấm được phát âm.';
        } finally {
          if (!unmounted && root.isConnected && btn.isConnected) {
            btn.disabled = false;
            btn.innerHTML = `${TA.icon('mic')}Ghi âm đọc thử`;
          }
        }
        return;
      }

      stopRec();
      const myGen = ++gen;
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        if (statusEl) statusEl.textContent = 'Trình duyệt không hỗ trợ ghi âm.';
        return;
      }
      let stream = null;
      let ac = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (unmounted || myGen !== gen || !root.isConnected) {
          releaseStream(stream, null);
          return;
        }
        const AC = window.AudioContext || window.webkitAudioContext;
        ac = new AC();
        const src = ac.createMediaStreamSource(stream);
        const proc = ac.createScriptProcessor(4096, 1, 1);
        const chunks = [];
        proc.onaudioprocess = (ev) => {
          chunks.push(new Float32Array(ev.inputBuffer.getChannelData(0)));
        };
        src.connect(proc);
        proc.connect(ac.destination);
        const rec = { box, stream, ac, src, proc, chunks, rate: ac.sampleRate || 16000, timer: null };
        activeRec = rec;
        btn.textContent = 'Dừng & chấm';
        if (statusEl) statusEl.textContent = 'Đang nghe… bấm lại để dừng.';
        rec.timer = setTimeout(() => {
          if (!unmounted && activeRec === rec && btn.isConnected) btn.click();
        }, 6000);
      } catch (err) {
        releaseStream(stream, ac);
        if (unmounted || myGen !== gen || !root.isConnected) return;
        stopRec();
        if (statusEl) statusEl.textContent = TA.swRecorder ? TA.swRecorder.micError(err).message : 'Không mở được mic.';
      }
    });
  }

  TA.wordPronounce = { render, mount, check, renderResult, encodeWav16k };
})(window.TA);
