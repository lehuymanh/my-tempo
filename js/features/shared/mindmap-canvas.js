/**
 * Sửa mindmap ngay trên hình vẽ trong Studio Sơ đồ (mermaid-studio.js): bấm để chọn, bấm đúp để sửa chữ, kéo để chuyển chỗ,
 * bàn phím, hoàn tác. Mã Mermaid là dữ liệu duy nhất: mỗi thao tác đọc mã thành cây (TA.mindmapEdit), sửa, viết lại mã.
 *
 *   const canvas = TA.mindmapCanvas.attach({ dlg, stage, scrollers, tools, live, sample, onCode(code) })
 *   sample: mã mẫu mặc định khi mở Studio; từ mẫu chưa ai sửa sang mã người học đưa vào thì không ghi bước hoàn tác
 *   canvas.draw(code) → true nếu là mindmap (đã vẽ bản sửa được), false để nơi gọi tự vẽ
 *   TA.mindmapCanvas.toolsHtml()   hàng nút, đặt vào phần tử `tools`
 */
(function (TA) {
  'use strict';

  const { html, toElement } = TA.h;
  const E = () => TA.mindmapEdit;
  const NEW_LABEL = 'Ý mới';
  const HOLD_MS = 350;      // chạm giữ bao lâu thì thành kéo; vuốt sớm hơn là cuộn
  const SLOP = 5;           // chuột đi quá chừng này px mới tính là kéo
  const EDGE = 36;          // kéo sát mép khung thì sơ đồ tự cuộn
  const MAX_UNDO = 50;
  const SHIFTS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'out', ArrowRight: 'in' };

  function toolsHtml() {
    const b = (act, label, title, text) => html`<button type="button" class="btn btn--sm" data-mm-act="${act}" title="${title}"${label ? html` aria-label="${label}"` : ''} disabled>${text}</button>`;
    const icon = (name) => TA.icon(name, { size: 14 });
    return html`
      ${b('child', '', 'Thêm ý con (Tab)', html`${icon('plus')}Ý con`)}
      ${b('sibling', '', 'Thêm ô ngang hàng (Enter)', html`${icon('plus')}Ngang hàng`)}
      ${b('rename', '', 'Sửa chữ (F2 hoặc bấm đúp)', html`${icon('pen')}Sửa chữ`)}
      <span class="mm-tools__move">
        ${b('up', 'Chuyển lên', 'Chuyển lên (Alt ↑)', '↑')}
        ${b('down', 'Chuyển xuống', 'Chuyển xuống (Alt ↓)', '↓')}
        ${b('out', 'Đưa ra ngoài một tầng', 'Đưa ra ngoài một tầng (Alt ←)', '←')}
        ${b('in', 'Đưa vào trong ô phía trên', 'Đưa vào trong ô phía trên (Alt →)', '→')}
      </span>
      ${b('delete', '', 'Xoá ô và các ý con (Delete)', html`${icon('trash')}Xoá`)}
      ${b('undo', 'Hoàn tác', 'Hoàn tác (Ctrl Z)', icon('undo'))}
      ${b('redo', 'Làm lại', 'Làm lại (Ctrl Y)', icon('undo'))}
      <p class="sr-only" data-mm-keys>Mũi tên để đi giữa các ô. Tab thêm ý con, Enter thêm ô ngang hàng, F2 sửa chữ, Delete xoá, Alt và mũi tên để chuyển chỗ, Ctrl Z hoàn tác, Ctrl Y làm lại. Shift Tab để ra khỏi sơ đồ.</p>`;
  }

  function attach({ dlg, stage, scrollers = [], tools, live, sample = '', onCode }) {
    let last = null;          // mã đang hiện trên hình
    let sel = null;           // đường dẫn ô đang chọn
    let undo = [];            // [{ code, sel }]
    let redo = [];            // bước vừa hoàn tác, xoá khi có thay đổi mới
    let typedAt = 0;          // lần đổi mã gần nhất từ bên ngoài: gõ liền tay chỉ tính một bước hoàn tác
    let edit = null;          // { path, input, fresh }
    let drag = null;          // { id, path, x, y, touch, timer, active, … }
    let acting = false;       // đang thao tác trên sơ đồ: Tab mới thêm ý con (Tab đi ngang qua thì đi tiếp)
    let own = false;          // tiêu điểm do mã đặt hoặc do chuột, không phải người học Tab vào

    const svg = () => stage.querySelector('svg');
    const nodes = () => [...stage.querySelectorAll('.mm-node')];
    const nodeOf = (path) => nodes().find((n) => n.dataset.mmNode === path) || null;
    const tree = () => E().parse(last);
    const say = (msg) => { if (live) live.textContent = msg; };

    // ---------- Chọn ô, trạng thái nút ----------
    function paint() {
      const cur = sel ?? '';
      nodes().forEach((n) => {
        const p = n.dataset.mmNode;
        n.setAttribute('aria-selected', String(p === sel));
        n.setAttribute('tabindex', p === cur ? '0' : '-1');
      });
      const t = sel === null ? null : tree();
      const can = {
        child: !!t, rename: !!t, sibling: !!sel, delete: !!sel, undo: undo.length > 0, redo: redo.length > 0,
      };
      for (const dir of ['up', 'down', 'in', 'out']) can[dir] = !!sel && E().shift(tree(), sel, dir) !== null;
      const focused = document.activeElement;
      tools.querySelectorAll('[data-mm-act]').forEach((b) => { b.disabled = !can[b.dataset.mmAct]; });
      if (focused && focused.disabled && tools.contains(focused)) focusNode();
    }

    function select(path) { sel = path; paint(); }

    function focusNode(path = sel ?? '') {
      const n = nodeOf(path);
      if (!n) return;
      own = true;
      n.focus({ preventScroll: true });
      own = false;
      n.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    // ---------- Mã đổi ----------
    function draw(code) {
      if (last !== null && code !== last) {   // đổi từ ô mã, form Nhánh nhanh, mẫu, tệp nhập
        const now = Date.now();
        // Mẫu mặc định chưa ai sửa không đáng quay lại: hoàn tác dừng ở sơ đồ người học đưa vào
        if (now - typedAt > 800 && !(sample && last === sample)) push();
        typedAt = now;
      }
      last = code;
      dropEdit();
      stopDrag();
      const ok = !!tree();
      // Không phải mindmap thì ẩn các nút sửa ô; còn bước để lùi thì giữ nút Hoàn tác để quay lại mindmap
      tools.hidden = !ok && !undo.length && !redo.length;
      tools.querySelectorAll('[data-mm-act], .mm-tools__move').forEach((el) => {
        el.hidden = !ok && el.dataset.mmAct !== 'undo' && el.dataset.mmAct !== 'redo';
      });
      if (!ok) { sel = null; paint(); return false; }
      stage.innerHTML = TA.mermaidLite.render(code, { edit: true });
      const keys = tools.querySelector('[data-mm-keys]');
      if (keys) {
        if (!keys.id) keys.id = TA.util.uid('mm-keys');
        svg().setAttribute('aria-describedby', keys.id);
      }
      if (sel !== null && !E().at(tree(), sel)) sel = null;
      paint();
      return true;
    }

    function push() {
      undo.push({ code: last, sel });
      if (undo.length > MAX_UNDO) undo.shift();
      redo = [];
    }

    /** Ghi cây đã sửa. `merge`: cùng một bước hoàn tác với thao tác ngay trước (đặt tên cho ô vừa thêm). */
    function commit(t, next, msg, { merge = false } = {}) {
      const code = E().build(t);
      if (code !== last && !merge) push();
      typedAt = 0;
      sel = next;
      last = code;
      onCode(code);
      if (msg) say(msg);
    }

    function undoOnce(msg = 'Đã hoàn tác', { keepRedo = true } = {}) {
      const prev = undo.pop();
      if (!prev) return;
      if (keepRedo) redo.push({ code: last, sel });
      typedAt = 0;
      sel = prev.sel;
      last = prev.code;
      onCode(prev.code);
      if (msg) say(msg);
    }

    function redoOnce() {
      const next = redo.pop();
      if (!next) return;
      undo.push({ code: last, sel });
      typedAt = 0;
      sel = next.sel;
      last = next.code;
      onCode(next.code);
      say('Đã làm lại');
    }

    // ---------- Thao tác ----------
    function act(name) {
      if (name === 'undo') { undoOnce(); return true; }
      if (name === 'redo') { redoOnce(); return true; }
      if (sel === null) return false;
      const t = tree();
      const label = E().at(t, sel).label;
      if (name === 'rename') { startEdit(sel); return true; }
      if (name === 'child' || name === 'sibling') {
        const next = E().add(t, sel, name, NEW_LABEL);
        commit(t, next);
        startEdit(next, true);
        return true;
      }
      if (name === 'delete') {
        const kids = E().count(E().at(t, sel)) - 1;
        const next = E().remove(t, sel);
        if (next === null) return false;
        commit(t, next, `Đã xoá “${label}”${kids ? ` và ${kids} ý bên trong` : ''}. Ctrl Z để hoàn tác.`);
        return true;
      }
      const next = E().shift(t, sel, name);
      if (next === null) return false;
      commit(t, next, `Đã chuyển “${label}”`);
      return true;
    }

    // ---------- Sửa chữ ngay trên ô ----------
    function startEdit(path, fresh = false) {
      const n = nodeOf(path);
      if (!n) return;
      endEdit(true);
      select(path);
      n.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const box = n.getBoundingClientRect();
      const base = stage.getBoundingClientRect();
      const width = Math.max(box.width, 170);
      const input = toElement(html`<input type="text" class="input input--sm mm-rename" maxlength="160" autocomplete="off" aria-label="Chữ trong ô" value="${E().at(tree(), path).label}">`);
      input.style.left = `${Math.max(0, box.left - base.left + (box.width - width) / 2)}px`;
      input.style.top = `${box.top - base.top + box.height / 2}px`;
      input.style.width = `${width}px`;
      stage.append(input);
      edit = { path, input, fresh };
      input.addEventListener('blur', () => { if (edit && edit.input === input) endEdit(true); });
      input.focus();
      input.select();
    }

    function dropEdit() {
      const e = edit;
      edit = null;   // trước khi gỡ ô nhập: gỡ phần tử đang có tiêu điểm làm bắn thêm sự kiện blur
      if (e) e.input.remove();
      return e;
    }

    function endEdit(save) {
      const e = dropEdit();
      if (!e) return;
      const t = tree();
      const before = E().at(t, e.path).label;
      const named = save && E().rename(t, e.path, e.input.value);
      if (e.fresh && !named) undoOnce('Đã bỏ ô mới', { keepRedo: false });
      else if (named && E().at(t, e.path).label !== before) commit(t, e.path, e.fresh ? 'Đã thêm ô' : 'Đã sửa chữ', { merge: e.fresh });
    }

    // ---------- Kéo thả ----------
    const toSvg = (cx, cy) => {
      const r = svg().getBoundingClientRect();
      const vb = svg().viewBox.baseVal;
      return { x: ((cx - r.left) * vb.width) / r.width, y: ((cy - r.top) * vb.height) / r.height };
    };

    function startDrag() {
      const d = drag;
      const n = nodeOf(d.path);
      if (!n) { drag = null; return; }
      d.active = true;
      select(d.path);
      d.from = toSvg(d.x, d.y);
      d.boxes = nodes().map((el) => {
        const r = el.querySelector('rect:not(.mm-node__ring)');
        const v = (k) => Number(r.getAttribute(k));
        return { path: el.dataset.mmNode, x: v('x'), y: v('y'), w: v('width'), h: v('height') };
      });
      nodes().forEach((el) => el.classList.toggle('is-dragging', el.dataset.mmNode === d.path || el.dataset.mmNode.startsWith(`${d.path}.`)));
      d.ghost = n.cloneNode(true);
      d.ghost.setAttribute('class', 'mm-ghost');
      for (const a of ['data-mm-node', 'role', 'tabindex', 'aria-label', 'aria-level', 'aria-selected']) d.ghost.removeAttribute(a);
      d.ghost.setAttribute('aria-hidden', 'true');
      d.line = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      d.line.setAttribute('class', 'mm-drop-line');
      svg().append(d.ghost, d.line);   // vạch chỉ chỗ nằm trên bóng của ô đang kéo
      stage.classList.add('is-moving');
      try { stage.setPointerCapture(d.id); } catch { /* con trỏ đã nhả */ }
      const loop = () => {
        if (drag !== d) return;
        if (autoScroll(d)) moveDrag();
        d.raf = requestAnimationFrame(loop);
      };
      d.raf = requestAnimationFrame(loop);
    }

    /** Cuộn khung chứa khi con trỏ sát mép; trả true nếu có cuộn. */
    function autoScroll(d) {
      const speed = (pos, from, to) => (pos < from + EDGE ? -1 : pos > to - EDGE ? 1 : 0) * 9;
      return scrollers.some((s) => {
        const r = s.getBoundingClientRect();
        const { scrollLeft, scrollTop } = s;
        s.scrollBy(speed(d.cx, r.left, r.right), speed(d.cy, Math.max(r.top, 0), Math.min(r.bottom, window.innerHeight)));
        return s.scrollLeft !== scrollLeft || s.scrollTop !== scrollTop;
      });
    }

    function moveDrag() {
      const d = drag;
      const p = toSvg(d.cx, d.cy);
      d.ghost.setAttribute('transform', `translate(${p.x - d.from.x} ${p.y - d.from.y})`);
      d.drop = E().dropAt(d.boxes, p.x, p.y, d.path);
      nodes().forEach((el) => el.classList.toggle('is-drop', !!d.drop && d.drop.kind === 'child' && el.dataset.mmNode === d.drop.path));
      const beside = d.drop && d.drop.kind !== 'child' ? d.boxes.find((b) => b.path === d.drop.path) : null;
      d.line.classList.toggle('is-on', !!beside);
      if (beside) {
        const at = { x: beside.x - 10, y: (d.drop.kind === 'before' ? beside.y - 8 : beside.y + beside.h + 8) - 2, width: beside.w + 20, height: 4, rx: 2 };
        for (const [k, v] of Object.entries(at)) d.line.setAttribute(k, v);
      }
    }

    function stopDrag() {
      const d = drag;
      drag = null;
      if (!d) return null;
      clearTimeout(d.timer);
      if (!d.active) return d;
      cancelAnimationFrame(d.raf);
      d.ghost.remove();
      d.line.remove();
      nodes().forEach((el) => el.classList.remove('is-dragging', 'is-drop'));
      stage.classList.remove('is-moving');
      return d;
    }

    const hit = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      return el && stage.contains(el) ? el.closest('.mm-node') : null;
    };

    stage.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0 || tools.hidden || (edit && edit.input.contains(e.target))) return;
      endEdit(true);        // có thể vẽ lại hình, nên tìm ô theo toạ độ sau bước này
      own = true;
      const n = hit(e);
      const d = { id: e.pointerId, path: n ? n.dataset.mmNode : null, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, touch: e.pointerType === 'touch' };
      drag = d;
      if (d.touch && d.path) d.timer = setTimeout(() => { if (drag === d) startDrag(); }, HOLD_MS);
    });
    stage.addEventListener('pointermove', (e) => {
      const d = drag;
      if (!d || e.pointerId !== d.id) return;
      d.cx = e.clientX;
      d.cy = e.clientY;
      if (!d.active) {
        if (Math.hypot(d.cx - d.x, d.cy - d.y) <= SLOP) return;
        if (d.touch || !d.path) { d.moved = true; clearTimeout(d.timer); return; }   // vuốt để cuộn, hoặc kéo ở nền
        startDrag();
      }
      if (drag) moveDrag();
    });
    stage.addEventListener('pointerup', (e) => {
      own = false;
      if (!drag || e.pointerId !== drag.id) return;
      const d = stopDrag();
      acting = true;
      if (!d.active) {
        if (d.moved) return;
        select(d.path);
        if (d.path !== null) focusNode();
        return;
      }
      if (!d.drop) return;
      const t = tree();
      const { label } = E().at(t, d.path);
      const next = E().move(t, d.path, d.drop.parent, d.drop.index);
      if (next !== null && E().build(t) !== last) { commit(t, next, `Đã chuyển “${label}”`); focusNode(); }
    });
    stage.addEventListener('pointercancel', () => { own = false; stopDrag(); });
    // Đang kéo bằng tay: không cho trang cuộn và không hiện menu chạm giữ
    stage.addEventListener('touchmove', (e) => { if (drag && drag.active) e.preventDefault(); }, { passive: false });
    stage.addEventListener('contextmenu', (e) => { if (drag && drag.touch) e.preventDefault(); });
    stage.addEventListener('dblclick', (e) => {
      const n = hit(e);
      if (n && !edit) startEdit(n.dataset.mmNode);
    });

    // ---------- Bàn phím ----------
    stage.addEventListener('focusin', (e) => {
      const n = e.target.closest('.mm-node');
      if (!n || own) return;
      acting = false;
      select(n.dataset.mmNode);
    });

    /** Ô kế tiếp theo mũi tên: trái là ô cha, phải là ý con đầu, lên xuống là ô gần nhất cùng tầng. */
    function neighbour(key) {
      const t = tree();
      if (key === 'ArrowLeft') return sel ? sel.split('.').slice(0, -1).join('.') : null;
      if (key === 'ArrowRight') return E().at(t, sel).children.length ? (sel ? `${sel}.0` : '0') : null;
      const depth = (p) => (p ? p.split('.').length : 0);
      const peers = nodes().map((n) => n.dataset.mmNode).filter((p) => depth(p) === depth(sel));   // thứ tự vẽ: từ trên xuống
      return peers[peers.indexOf(sel) + (key === 'ArrowDown' ? 1 : -1)] ?? null;
    }

    dlg.addEventListener('close', () => { dropEdit(); stopDrag(); });   // đóng giữa lúc kéo (đổi trang): dừng vòng tự cuộn
    dlg.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !((drag && drag.active) || edit)) return;
      e.preventDefault();       // Esc chỉ bỏ thao tác đang dở, không đóng Studio
      e.stopPropagation();
      if (edit) endEdit(false); else stopDrag();
      focusNode();
    }, true);

    stage.addEventListener('keydown', (e) => {
      if (edit && e.target === edit.input) {
        if (e.key === 'Enter' && !e.isComposing) {
          endEdit(true);
          acting = true;
          if (!e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); focusNode(); }
        }
        return;
      }
      if (!e.target.closest('.mm-node') || sel === null || (drag && drag.active)) return;
      const mod = e.ctrlKey || e.metaKey;
      let done = true;
      const k = e.key.toLowerCase();
      if (mod && !e.altKey && !e.shiftKey && k === 'z') act('undo');
      else if (mod && !e.altKey && ((e.shiftKey && k === 'z') || (!e.shiftKey && k === 'y'))) act('redo');
      else if (mod) return;
      else if (e.altKey && SHIFTS[e.key]) act(SHIFTS[e.key]);
      else if (e.altKey || (e.shiftKey && e.key === 'Tab')) return;
      else if (SHIFTS[e.key]) { const next = neighbour(e.key); if (next !== null) select(next); }
      else if (e.key === 'Tab' && acting) act('child');
      else if (e.key === 'Enter') act(sel ? 'sibling' : 'child');
      else if (e.key === 'F2') act('rename');
      else if (e.key === 'Delete' || e.key === 'Backspace') act('delete');
      else done = false;
      if (!done) return;
      e.preventDefault();
      e.stopPropagation();
      acting = true;
      if (!edit) focusNode();
    });

    tools.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mm-act]');
      if (!b || b.disabled) return;
      acting = true;
      act(b.dataset.mmAct);
    });

    return { draw };
  }

  TA.mindmapCanvas = { attach, toolsHtml };
})(window.TA);
