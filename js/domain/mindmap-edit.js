/**
 * Sửa mindmap theo cây thay vì theo chữ (Studio Sơ đồ, js/features/shared/mindmap-canvas.js). Hàm thuần, không đụng DOM.
 *
 * Mỗi ô có đường dẫn từ gốc: '' là gốc, '0' là nhánh đầu, '0.2' là ý con thứ ba của nhánh đầu; trùng với data-mm-node trên
 * hình vẽ (TA.mermaidLite.render(code, { edit: true })). Các hàm sửa đổi thẳng `tree` và trả đường dẫn của ô nên chọn tiếp,
 * null khi thao tác không hợp lệ (cây giữ nguyên).
 *
 *   TA.mindmapEdit = {
 *     parse(code) → tree | null, build(tree) → code, at(tree, path),
 *     add(tree, path, 'child'|'sibling', label), rename(tree, path, label) → boolean, remove(tree, path),
 *     move(tree, from, toParent, index), shift(tree, path, 'up'|'down'|'in'|'out'),
 *     dropAt(boxes, x, y, from) → { kind: 'child'|'before'|'after', path, parent, index } | null,
 *     count(node),   // số ô trong nhánh, tính cả ô đó
 *   }
 */
(function (TA) {
  'use strict';

  const L = () => TA.mermaidLite;

  const steps = (path) => (path ? path.split('.').map(Number) : []);
  const join = (parent, i) => (parent ? `${parent}.${i}` : String(i));
  const parentOf = (path) => path.split('.').slice(0, -1).join('.');
  const indexOf = (path) => steps(path).at(-1);
  /** `path` là chính `top` hoặc nằm trong nhánh của `top`. */
  const within = (path, top) => path === top || top === '' || path.startsWith(`${top}.`);

  const at = (tree, path) => steps(path).reduce((n, i) => (n && n.children[i]) || null, tree);

  function pathOf(node, target, path = '') {
    if (node === target) return path;
    for (let i = 0; i < node.children.length; i++) {
      const hit = pathOf(node.children[i], target, join(path, i));
      if (hit !== null) return hit;
    }
    return null;
  }

  function parse(code) {
    const ml = L();
    return ml.detectType(code) === 'mindmap' ? ml.mindmapTree(code) : null;
  }

  function build(tree) {
    const lines = ['mindmap'];
    (function write(node, depth) {
      lines.push(`${'  '.repeat(depth + 1)}${node.raw}`);
      node.children.forEach((c) => write(c, depth + 1));
    })(tree, 0);
    return lines.join('\n');
  }

  function rename(tree, path, label) {
    const node = at(tree, path);
    const next = L().sanitizeText(label);
    if (!node || !next) return false;
    node.raw = L().mindmapToken(next, node.raw);
    node.label = next;
    return true;
  }

  function add(tree, path, where, label) {
    const asChild = where === 'child' || !path;   // gốc không có ô ngang hàng
    const parentPath = asChild ? path : parentOf(path);
    const parent = at(tree, parentPath);
    if (!parent) return null;
    const i = asChild ? parent.children.length : indexOf(path) + 1;
    parent.children.splice(i, 0, { label: '', raw: '', children: [] });
    rename(tree, join(parentPath, i), label);
    return join(parentPath, i);
  }

  function remove(tree, path) {
    if (!path || !at(tree, path)) return null;
    const parentPath = parentOf(path);
    const kids = at(tree, parentPath).children;
    const i = indexOf(path);
    kids.splice(i, 1);
    return kids.length ? join(parentPath, Math.min(i, kids.length - 1)) : parentPath;
  }

  /** Chuyển cả nhánh `from` vào `toParent`, đứng trước ý con thứ `index` (đếm trước khi gỡ; lớn hơn số ý con là cuối). */
  function move(tree, from, toParent, index) {
    const node = from ? at(tree, from) : null;
    const target = at(tree, toParent);
    if (!node || !target || within(toParent, from)) return null;
    const source = at(tree, parentOf(from));
    const old = indexOf(from);
    let i = Math.max(0, Math.min(index, target.children.length));
    if (source === target && old < i) i -= 1;
    source.children.splice(old, 1);
    target.children.splice(i, 0, node);
    return pathOf(tree, node);
  }

  function shift(tree, path, dir) {
    if (!path || !at(tree, path)) return null;
    const parentPath = parentOf(path);
    const i = indexOf(path);
    const last = at(tree, parentPath).children.length - 1;
    if (dir === 'up') return i > 0 ? move(tree, path, parentPath, i - 1) : null;
    if (dir === 'down') return i < last ? move(tree, path, parentPath, i + 2) : null;
    if (dir === 'out') return parentPath ? move(tree, path, parentOf(parentPath), indexOf(parentPath) + 1) : null;
    if (dir === 'in') return i > 0 ? move(tree, path, join(parentPath, i - 1), Infinity) : null;
    return null;
  }

  /**
   * Chỗ thả khi kéo ô `from` tới điểm (x, y). `boxes`: [{ path, x, y, w, h }] của mọi ô, cùng hệ toạ độ. Giữa ô: thành ý con.
   * Một phần tư trên, dưới của ô và khoảng trống trong cùng cột: đứng trước hoặc sau ô gần nhất. Mỗi tầng là một cột.
   */
  function dropAt(boxes, x, y, from) {
    const beside = (b, kind) => ({ kind, path: b.path, parent: parentOf(b.path), index: indexOf(b.path) + (kind === 'after' ? 1 : 0) });
    const over = boxes.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
    if (over) {
      if (within(over.path, from)) return null;
      const rel = (y - over.y) / over.h;
      if (over.path && rel < 0.25) return beside(over, 'before');
      if (over.path && rel > 0.75) return beside(over, 'after');
      return { kind: 'child', path: over.path, parent: over.path, index: Infinity };
    }
    const gap = (b) => Math.max(b.y - y, y - (b.y + b.h));
    const near = boxes
      .filter((b) => b.path && !within(b.path, from) && x >= b.x - 22 && x <= b.x + b.w + 22)
      .sort((a, b) => gap(a) - gap(b))[0];
    return near ? beside(near, y < near.y ? 'before' : 'after') : null;
  }

  const count = (node) => 1 + node.children.reduce((sum, c) => sum + count(c), 0);

  TA.mindmapEdit = { parse, build, at, add, rename, remove, move, shift, dropAt, count };
})(window.TA);
