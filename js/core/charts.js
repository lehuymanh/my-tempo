/**
 * Biểu đồ SVG nhẹ, không thư viện. Mỗi hàm vẽ vào một phần tử theo bề rộng thật
 * và tự vẽ lại khi đổi kích thước. Trả về hàm dọn dẹp.
 *
 *   TA.viz.line(el, { series:[{name, color, values:[…]}], labels:[…], yMin, yMax, target })
 *   TA.viz.columns(el, { items:[{label, value, tip, highlight}] })
 *   TA.viz.heatmap(el, { counts: {iso: n}, weeks: 17, end: iso })
 *   TA.viz.bindTips(root)  — tooltip cho mọi phần tử [data-tip]
 *
 * Quy tắc: nét 2px, điểm r≥4 có viền màu nền 2px, cột ≤ 24px bo 4px ở đầu,
 * lưới mảnh 1px liền, chữ luôn dùng màu mực (không dùng màu dữ liệu).
 */
(function (TA) {
  'use strict';

  const { esc } = TA.h;
  const NS = 'http://www.w3.org/2000/svg';

  function niceTicks(min, max, count = 4) {
    const span = max - min || 1;
    const step0 = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const norm = step0 / mag;
    const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
    const ticks = [];
    for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
    return ticks;
  }

  // ---------- Tooltip ----------
  let tipEl = null;
  /** content là HTML đã escape (biểu đồ đường); `plain` = true thì gán như văn bản thường. */
  function showTip(x, y, content, plain = false) {
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.className = 'viz-tip';
      tipEl.setAttribute('role', 'tooltip');
      document.body.appendChild(tipEl);
    }
    if (plain) tipEl.textContent = content;
    else tipEl.innerHTML = content;
    tipEl.style.display = 'block';
    const w = tipEl.offsetWidth;
    const cx = Math.min(Math.max(x, w / 2 + 8), window.innerWidth - w / 2 - 8);
    tipEl.style.left = `${cx}px`;
    tipEl.style.top = `${Math.max(y, tipEl.offsetHeight + 16)}px`;
  }
  function hideTip() { if (tipEl) tipEl.style.display = 'none'; }

  function bindTips(root) {
    if (root.__tipsBound) return () => {};
    root.__tipsBound = true;
    const move = (e) => {
      const t = e.target.closest('[data-tip]');
      if (!t || !root.contains(t)) return hideTip();
      const r = t.getBoundingClientRect();
      showTip(r.left + r.width / 2, r.top, t.getAttribute('data-tip'), true);   // data-tip là văn bản thường
    };
    root.addEventListener('pointerover', move);
    root.addEventListener('pointerout', (e) => { if (!e.relatedTarget || !e.relatedTarget.closest?.('[data-tip]')) hideTip(); });
    root.addEventListener('focusin', move);
    root.addEventListener('focusout', hideTip);
    return () => { root.removeEventListener('pointerover', move); root.__tipsBound = false; hideTip(); };
  }

  function responsive(el, draw) {
    let last = 0;
    const run = () => {
      const w = Math.floor(el.clientWidth);
      if (!w || w === last) return;
      last = w;
      draw(w);
    };
    run();
    const ro = new ResizeObserver(run);
    ro.observe(el);
    return () => { ro.disconnect(); hideTip(); };
  }

  // ---------- Đường ----------
  function line(el, opts) {
    const { series = [], labels = [], height = 220, fmtY = (v) => v, yMin, yMax, target, tipLabel } = opts;
    return responsive(el, (W) => {
      const n = labels.length;
      if (!n) { el.innerHTML = ''; return; }
      const all = series.flatMap((s) => s.values.filter((v) => v != null));
      if (target) all.push(target.value);
      let lo = yMin ?? (all.length ? Math.min(...all) : 0);
      let hi = yMax ?? (all.length ? Math.max(...all) : lo);
      // Đường phẳng: chỉ nới phía chưa bị chặn (yMin: 0 → trục 0..10, không có số âm)
      if (lo === hi) { if (yMin != null) hi = lo + 10; else if (yMax != null) lo = hi - 10; else { lo -= 10; hi += 10; } }
      const ticks = niceTicks(lo, hi, 4);
      lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks[ticks.length - 1]);

      const endLabels = series.length <= 4;
      let padR = 14;
      if (endLabels) {
        let maxLen = 0;
        for (const ser of series) {
          const lastI = ser.values.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0).pop();
          if (lastI != null && lastI >= 0) {
            const txt = `${ser.name} ${fmtY(ser.values[lastI])}`;
            if (txt.length > maxLen) maxLen = txt.length;
          }
        }
        padR = Math.min(Math.max(74, Math.ceil(maxLen * 7.6) + 16), Math.max(74, Math.floor(W * 0.48)));
      }
      const pad = { l: 40, r: padR, t: 14, b: 28 };
      const iw = W - pad.l - pad.r, ih = height - pad.t - pad.b;
      const x = (i) => pad.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
      const y = (v) => pad.t + ih - ((v - lo) / (hi - lo)) * ih;

      // Nhãn cho trình đọc màn hình: giá trị đầu và cuối của từng chuỗi
      const sum = series.map((ser) => {
        const v = ser.values.filter((val) => val != null);
        return v.length ? `${ser.name} từ ${fmtY(v[0])} đến ${fmtY(v[v.length - 1])}` : '';
      }).filter(Boolean).join('; ');
      let s = `<svg xmlns="${NS}" width="${W}" height="${height}" role="img" aria-label="${esc((opts.aria || 'Biểu đồ đường') + (sum ? `: ${sum}` : ''))}">`;
      for (const t of ticks) {
        s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(t)}" y2="${y(t)}" stroke="var(--viz-grid)" stroke-width="1"/>`;
        s += `<text x="${pad.l - 8}" y="${y(t) + 4}" text-anchor="end" font-size="12" fill="var(--ink-3)" style="font-variant-numeric:tabular-nums">${esc(fmtY(t))}</text>`;
      }
      s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${pad.t + ih}" y2="${pad.t + ih}" stroke="var(--viz-axis)" stroke-width="1"/>`;

      const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 64))));
      labels.forEach((lb, i) => {
        if (i % every !== 0 && i !== n - 1) return;
        s += `<text x="${x(i)}" y="${height - 8}" text-anchor="middle" font-size="12" fill="var(--ink-3)">${esc(lb)}</text>`;
      });

      if (target) {
        const ty = y(target.value);
        s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${ty}" y2="${ty}" stroke="var(--ink-3)" stroke-width="1.25" stroke-opacity=".7"/>`;
        // Nhãn nằm trong vùng vẽ, ngay trên đường (hết chỗ phía trên thì xuống dưới): không phụ thuộc lề phải nên không bao giờ bị cắt
        const above = ty - 6 >= 12;
        s += `<text x="${pad.l + 4}" y="${above ? ty - 6 : ty + 15}" font-size="12" fill="var(--ink-2)">${esc(target.label)}</text>`;
      }

      const ends = [];
      series.forEach((ser) => {
        let d = '';
        let pen = false;
        ser.values.forEach((v, i) => {
          if (v == null) { pen = false; return; }
          d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
          pen = true;
        });
        s += `<path d="${d}" fill="none" stroke="${ser.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
        const lastI = ser.values.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0).pop();
        // Chuỗi dày (> 20 điểm): chỉ vẽ chấm cuối để tránh rối mắt
        ser.values.forEach((v, i) => {
          if (v == null || (n > 20 && i !== lastI)) return;
          s += `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${ser.color}" stroke="var(--surface)" stroke-width="2"/>`;
        });
        if (lastI != null && lastI >= 0) ends.push({ y: y(ser.values[lastI]), x: x(lastI), text: `${ser.name} ${fmtY(ser.values[lastI])}` });
      });
      if (endLabels) {
        ends.sort((a, b) => a.y - b.y);
        const collide = ends.some((e, i) => i > 0 && e.y - ends[i - 1].y < 14);
        if (!collide) {
          for (const e of ends) s += `<text x="${e.x + 9}" y="${e.y + 4}" font-size="12" font-weight="600" fill="var(--ink)">${esc(e.text)}</text>`;
        }
      }
      s += `<line class="xhair" x1="0" x2="0" y1="${pad.t}" y2="${pad.t + ih}" stroke="var(--ink-4)" stroke-width="1" visibility="hidden"/>`;
      s += `<rect class="hit" x="${pad.l - 10}" y="${pad.t}" width="${iw + 20}" height="${ih}" fill="transparent"/>`;
      s += '</svg>';
      el.innerHTML = s;

      const svg = el.firstElementChild;
      const hit = svg.querySelector('.hit');
      const xh = svg.querySelector('.xhair');
      hit.addEventListener('pointermove', (e) => {
        const r = svg.getBoundingClientRect();
        const px = e.clientX - r.left;
        const i = n === 1 ? 0 : Math.round(((px - pad.l) / iw) * (n - 1));
        const idx = Math.max(0, Math.min(n - 1, i));
        xh.setAttribute('x1', x(idx)); xh.setAttribute('x2', x(idx)); xh.setAttribute('visibility', 'visible');
        const rows = series.map((ser) => ser.values[idx] == null ? '' :
          `<div><span class="key" style="background:${ser.color}"></span>${esc(ser.name)}: <b>${esc(fmtY(ser.values[idx]))}</b></div>`).join('');
        const head = tipLabel ? tipLabel(idx) : labels[idx];
        showTip(r.left + x(idx), r.top + pad.t, `<div class="muted" style="margin-bottom:4px">${esc(head)}</div>${rows}`);
      });
      hit.addEventListener('pointerleave', () => { xh.setAttribute('visibility', 'hidden'); hideTip(); });
    });
  }

  // ---------- Cột ----------
  function columns(el, opts) {
    const { items = [], height = 150, fmt = (v) => v, color = 'var(--viz-1)' } = opts;
    return responsive(el, (W) => {
      const n = items.length;
      if (!n) { el.innerHTML = ''; return; }
      const pad = { l: 4, r: 4, t: 18, b: 24 };
      const iw = W - pad.l - pad.r, ih = height - pad.t - pad.b;
      const band = iw / n;
      const bw = Math.min(24, Math.max(4, band * 0.62));
      const max = Math.max(1, ...items.map((d) => d.value));
      // Nhãn cho trình đọc màn hình kèm giá trị từng cột (dữ liệu vốn chỉ có trong tooltip)
      const label = `${opts.aria || 'Biểu đồ cột'}: ${items.map((d) => d.tip || `${d.label}: ${fmt(d.value)}`).join('; ')}`;
      let s = `<svg xmlns="${NS}" width="${W}" height="${height}" role="img" aria-label="${esc(label)}">`;
      s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${pad.t + ih}" y2="${pad.t + ih}" stroke="var(--viz-axis)"/>`;
      const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 34))));
      items.forEach((d, i) => {
        const cx = pad.l + band * i + band / 2;
        const h = d.value ? Math.max(3, (d.value / max) * ih) : 0;
        const x0 = cx - bw / 2, y0 = pad.t + ih - h;
        const r = Math.min(4, h, bw / 2);
        const fill = d.highlight ? color : `color-mix(in srgb, ${color} 55%, var(--surface))`;
        if (h > 0) {
          s += `<path d="M${x0},${pad.t + ih}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + bw - r}Q${x0 + bw},${y0} ${x0 + bw},${y0 + r}V${pad.t + ih}Z" fill="${fill}"/>`;
        }
        if (d.highlight && d.value) s += `<text x="${cx}" y="${y0 - 5}" text-anchor="middle" font-size="12" font-weight="600" fill="var(--ink)">${esc(fmt(d.value))}</text>`;
        if (i % every === 0 || d.highlight) {
          s += `<text x="${cx}" y="${height - 7}" text-anchor="middle" font-size="12" fill="${d.highlight ? 'var(--ink)' : 'var(--ink-3)'}" font-weight="${d.highlight ? 600 : 400}">${esc(d.label)}</text>`;
        }
        s += `<rect x="${pad.l + band * i}" y="${pad.t}" width="${band}" height="${ih}" fill="transparent" data-tip="${esc(d.tip || `${d.label}: ${fmt(d.value)}`)}"/>`;
      });
      s += '</svg>';
      el.innerHTML = s;
      bindTips(el);
    });
  }

  // ---------- Lịch nhiệt ----------
  function heatmap(el, opts) {
    const { counts = {}, weeks = 17, end = TA.util.todayISO(), unit = 'hoạt động' } = opts;
    const U = TA.util;
    return responsive(el, (W) => {
      const labelW = 26, top = 18;
      const raw = Math.floor((W - labelW) / weeks);
      const gap = raw >= 18 ? 4 : raw >= 12 ? 3 : raw >= 9 ? 2 : 1;   // 26 tuần trên điện thoại: khoảng hở 1–2 px để cả tuần cuối còn nằm trong khung (màn 320 px: ô 6 px)
      const cell = Math.max(5, Math.min(22, raw - gap));
      const rx = cell >= 16 ? 4 : cell >= 7 ? 3 : 2;
      const start = U.addDays(U.startOfWeek(end), -(weeks - 1) * 7);
      // Thang màu theo ngày nhiều nhất trong khung đang vẽ: ngày bận nhất luôn đậm nhất
      const max = Math.max(1, ...Object.entries(counts).filter(([d]) => d >= start && d <= end).map(([, v]) => v || 0));
      const level = (v) => (!v ? 0 : Math.min(4, Math.ceil((4 * v) / max)));
      const H = top + 7 * (cell + gap);
      const w = labelW + weeks * (cell + gap);
      let s = '';
      let total = 0, active = 0, lastActive = '';
      ['T2', '', 'T4', '', 'T6', '', ''].forEach((lb, r) => {
        if (lb) s += `<text x="0" y="${top + r * (cell + gap) + Math.round(cell / 2) + 4}" font-size="12" fill="var(--ink-3)">${lb}</text>`;
      });
      let lastMonth = -1, labelEnd = -99;
      for (let c = 0; c < weeks; c++) {
        const wkStart = U.addDays(start, c * 7);
        const m = U.parseISO(wkStart).getMonth();
        if (m !== lastMonth) {
          // Chữ 12 px đo thật: "Th12" 27,5 px, "Th9" 23 px. Bỏ nhãn sát nhãn trước (hai tuần đầu thường thuộc hai tháng) để không chồng chữ
          const tw = m > 8 ? 28 : 24;
          const lx = labelW + c * (cell + gap);
          // Nhãn bị bỏ vì thiếu chỗ thì chưa tính là đã vẽ: cột kế vẫn thuộc tháng đó và vẽ lại, không mất tên tháng
          // Sát mép phải thì canh về mép: để tràn, "Th12" bị cắt còn "Th1", đọc ra tháng 1
          const cut = lx + tw > w;
          const at = cut ? w - tw : lx;
          if (c < weeks - 1 && at >= labelEnd + 4) { labelEnd = at + tw; lastMonth = m; s += `<text x="${cut ? w : lx}" y="12" font-size="12"${cut ? ' text-anchor="end"' : ''} fill="var(--ink-3)">Th${m + 1}</text>`; }
        }
        for (let r = 0; r < 7; r++) {
          const iso = U.addDays(wkStart, r);
          if (U.diffDays(end, iso) > 0) continue;
          const v = counts[iso] || 0;
          total++;
          if (v > 0) { active++; lastActive = iso; }
          const tip = `${U.fmtDate(iso, 'dow-short')}: ${v ? `${v} ${unit}` : 'chưa học'}`;
          // Viền trong suốt dày bằng khoảng hở: vùng rê chuột liền nhau, không chớp tắt khi con trỏ đi giữa hai ô
          s += `<rect x="${labelW + c * (cell + gap)}" y="${top + r * (cell + gap)}" width="${cell}" height="${cell}" rx="${rx}" fill="var(--heat-${level(v)})" data-tip="${esc(tip)}"${iso === end ? ' stroke="var(--ink-2)" stroke-width="1.5"' : ` stroke="transparent" stroke-width="${gap}"`}/>`;
        }
      }
      // Tóm tắt cho trình đọc màn hình (dựng sau vòng lặp vì cần số ngày đã đếm)
      const label = `${opts.aria || 'Lịch hoạt động'}: ${active}/${total} ngày có học${lastActive ? `, gần nhất ${U.fmtDate(lastActive, 'dow-short')}` : ''}`;
      s = `<svg xmlns="${NS}" width="${w}" height="${H}" role="img" aria-label="${esc(label)}">${s}</svg>`;
      el.innerHTML = s;
      bindTips(el);
    });
  }

  TA.viz = { line, columns, heatmap, bindTips, showTip, hideTip, niceTicks };
})(window.TA);
