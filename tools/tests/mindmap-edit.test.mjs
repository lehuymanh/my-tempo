/**
 * Sửa mindmap ngay trên sơ đồ: phần cây và mã (js/domain/mindmap-edit.js) và hình vẽ có vị trí từng ô.
 * Thiết kế: docs/superpowers/specs/2026-12-24-sua-mindmap-tren-so-do-design.md. Thao tác chuột, chạm, phím: tools/features-e2e.py.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const window = {};
const ctx = vm.createContext({ window, console });
for (const f of ['js/core/namespace.js', 'js/domain/mermaid-lite.js', 'js/domain/mindmap-edit.js']) vm.runInContext(read(f), ctx, { filename: f });
const { mermaidLite: L, mindmapEdit: E } = window.TA;

const CODE = ['mindmap', '  root((Part 5))', '    Từ loại', '      Danh từ', '      Tính từ', '    Chia thì', '      Bị động', '        by + tác nhân'].join('\n');
/** Cây viết gọn: "Part 5(Từ loại(Danh từ,Tính từ),Chia thì(Bị động(by + tác nhân)))". */
const show = (n) => n.label + (n.children.length ? `(${n.children.map(show).join(',')})` : '');
const after = (code) => show(E.parse(code));

test('Đọc mã thành cây rồi viết lại: không giới hạn số tầng, mã chuẩn giữ nguyên từng chữ', () => {
  assert.equal(after(CODE), 'Part 5(Từ loại(Danh từ,Tính từ),Chia thì(Bị động(by + tác nhân)))');
  assert.equal(E.build(E.parse(CODE)), CODE);
  assert.equal(E.parse('flowchart TD\n A-->B'), null);
  assert.equal(E.parse('mindmap'), null, 'chưa có ô nào thì không sửa trên sơ đồ được');
});

test('Thụt dòng lệch, tab, nhiều gốc: cây khớp với hình đang vẽ và ổn định sau khi viết lại', () => {
  const messy = 'mindmap\n\troot((Gốc))\n\t\t\tA\n\t\t\t   A1\n\t\tB\nC';
  const once = E.build(E.parse(messy));
  assert.equal(after(messy), 'Gốc(A(A1),B,C)');
  assert.equal(after(once), after(messy));
  assert.equal(E.build(E.parse(once)), once);
});

test('Ô có hình giữ hình khi sửa ô khác và khi đổi tên; chữ có ngoặc không bị cắt', () => {
  const code = 'mindmap\n  root((Gốc))\n    a[Ô vuông]\n    b(Bo tròn)\n    Thường';
  const t = E.parse(code);
  E.rename(t, '0', 'Vuông mới');
  E.rename(t, '2', 'noun (danh từ)');
  const out = E.build(t);
  assert.match(out, /^ {4}a\[Vuông mới\]$/m);
  assert.match(out, /^ {4}b\(Bo tròn\)$/m);
  assert.equal(after(out), 'Gốc(Vuông mới,Bo tròn,noun (danh từ))');
  for (const label of ['[x]', '(a) b', 'a [b] c', '"trích"', '%% ghi chú', '{{x}}', 'x((y))', ')x(', 'mindmap']) {
    const u = E.parse(CODE);
    E.rename(u, '0', label);
    assert.equal(E.parse(E.build(u)).children[0].label, label, `tên "${label}" phải còn nguyên`);
    E.rename(u, '', label);
    assert.equal(E.parse(E.build(u)).label, label, `tên gốc "${label}" phải còn nguyên`);
  }
});

test('Thêm, đổi tên, xoá: trả về ô cần chọn tiếp', () => {
  const t = E.parse(CODE);
  assert.equal(E.add(t, '0', 'child', 'Trạng từ'), '0.2');
  assert.equal(E.add(t, '0', 'sibling', 'Giới từ'), '1', 'ngang hàng nằm ngay dưới');
  assert.equal(E.add(t, '', 'sibling', 'Cuối'), '3', 'gốc không có ngang hàng: thêm ý con');
  assert.equal(show(t), 'Part 5(Từ loại(Danh từ,Tính từ,Trạng từ),Giới từ,Chia thì(Bị động(by + tác nhân)),Cuối)');
  assert.equal(E.rename(t, '1', '  Giới   từ mới '), true);
  assert.equal(E.at(t, '1').label, 'Giới từ mới');
  assert.equal(E.rename(t, '1', '   '), false, 'tên trống: giữ tên cũ');
  assert.equal(E.at(t, '1').label, 'Giới từ mới');
  assert.equal(E.remove(t, '0.2'), '0.1', 'xoá ô cuối: chọn ô trên');
  assert.equal(E.remove(t, '0.0'), '0.0', 'còn ô dưới: chọn ô thế chỗ');
  assert.equal(E.remove(t, '0.0'), '0', 'hết ý con: chọn ô cha');
  assert.equal(E.remove(t, ''), null, 'không xoá được gốc');
  assert.equal(show(t), 'Part 5(Từ loại,Giới từ mới,Chia thì(Bị động(by + tác nhân)),Cuối)');
});

test('Chuyển chỗ: cả nhánh đi theo, đúng vị trí khi cùng cha, chặn thả vào nhánh của chính nó', () => {
  let t = E.parse(CODE);
  assert.equal(E.move(t, '1', '0', 1), '0.1');
  assert.equal(show(t), 'Part 5(Từ loại(Danh từ,Chia thì(Bị động(by + tác nhân)),Tính từ))');
  t = E.parse(CODE);
  assert.equal(E.move(t, '0', '', 2), '1', 'chuyển xuống cuối trong cùng một cha');
  assert.equal(show(t), 'Part 5(Chia thì(Bị động(by + tác nhân)),Từ loại(Danh từ,Tính từ))');
  t = E.parse(CODE);
  assert.equal(E.move(t, '0', '1.0', 9), '0.0.1', 'cha đứng sau ô đang chuyển: đường dẫn mới phải lùi theo');
  assert.equal(show(t), 'Part 5(Chia thì(Bị động(by + tác nhân,Từ loại(Danh từ,Tính từ))))');
  t = E.parse(CODE);
  for (const [from, to] of [['1', '1'], ['1', '1.0'], ['1', '1.0.0'], ['', '0']]) assert.equal(E.move(t, from, to, 0), null, `${from || 'gốc'} → ${to}`);
  assert.equal(E.build(t), CODE, 'bị chặn thì không đổi gì');
});

test('Lên, xuống, ra ngoài, vào trong: đi được tới mọi chỗ mà không cần kéo thả', () => {
  const t = E.parse(CODE);
  assert.equal(E.shift(t, '0.1', 'up'), '0.0');
  assert.equal(E.shift(t, '0.0', 'up'), null, 'đã ở đầu');
  assert.equal(E.shift(t, '0.0', 'down'), '0.1');
  assert.equal(E.shift(t, '0.1', 'out'), '1', 'ra ngoài: đứng ngay dưới cha cũ');
  assert.equal(show(t), 'Part 5(Từ loại(Danh từ),Tính từ,Chia thì(Bị động(by + tác nhân)))');
  assert.equal(E.shift(t, '1', 'out'), null, 'đã sát gốc');
  assert.equal(E.shift(t, '1', 'in'), '0.1', 'vào trong: thành con của ô ngay trên');
  assert.equal(E.shift(t, '0', 'in'), null, 'không có ô ngay trên');
  assert.equal(E.build(t), CODE);
});

test('Chỗ thả: giữa ô là ý con, mép và khe là đổi thứ tự, ô gốc chỉ nhận ý con', () => {
  const boxes = [
    { path: '', x: 20, y: 60, w: 100, h: 36 },
    { path: '0', x: 164, y: 20, w: 90, h: 36 }, { path: '1', x: 164, y: 72, w: 90, h: 36 }, { path: '2', x: 164, y: 124, w: 90, h: 36 },
    { path: '0.0', x: 298, y: 20, w: 80, h: 36 },
  ];
  const at = (x, y, from = '2') => { const d = E.dropAt(boxes, x, y, from); return d && `${d.kind} ${d.path || 'gốc'} → ${d.parent || 'gốc'}#${d.index}`; };
  assert.equal(at(200, 38), 'child 0 → 0#Infinity');
  assert.equal(at(200, 23), 'before 0 → gốc#0');
  assert.equal(at(200, 53), 'after 0 → gốc#1');
  assert.equal(at(200, 64), 'after 0 → gốc#1', 'khe giữa hai ô');
  assert.equal(at(70, 62), 'child gốc → gốc#Infinity');
  assert.equal(at(340, 70), 'after 0.0 → 0#1', 'dưới ô cuối của một cột');
  assert.equal(at(200, 140), null, 'thả lại lên chính nó');
  assert.equal(at(200, 38, '0'), null);
  assert.equal(at(340, 38, '0'), null, 'con của nhánh đang kéo');
  assert.equal(at(600, 400), null, 'ngoài sơ đồ');
});

test('Hình vẽ ở chế độ sửa: mỗi ô có vị trí, nhãn đã thoát ký tự; ở chế độ thường không đổi', () => {
  const svg = L.render(CODE, { edit: true });
  const paths = [...svg.matchAll(/data-mm-node="([\d.]*)"/g)].map((m) => m[1]);
  assert.deepEqual(paths.sort(), ['', '0', '0.0', '0.1', '1', '1.0', '1.0.0']);
  assert.match(svg, /role="tree"/);
  assert.match(svg, /role="treeitem"[^>]*aria-level="3"[^>]*aria-label="Danh từ"/);
  for (const p of paths) assert.ok(E.at(E.parse(CODE), p), `ô ${p} trên hình phải có trong cây`);
  assert.doesNotMatch(L.render(CODE), /data-mm-node|treeitem/);
  const xss = L.render('mindmap\n  root((A))\n    <img src=x onerror=alert(1)>"q\' & b', { edit: true });
  assert.doesNotMatch(xss, /<img|onerror/);
  assert.doesNotMatch(svg, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/i, 'không dùng màu cứng');
  assert.equal(L.render('flowchart TD\n A-->B', { edit: true }).includes('data-mm-node'), false);
});

test('Form Nhánh nhanh không làm hỏng chữ có ngoặc đã sửa trên sơ đồ', () => {
  const t = E.parse(CODE);
  E.rename(t, '0', 'noun (danh từ)');
  E.rename(t, '0.0', 'a [b] c');
  const q = L.getQuickModel(E.build(t));
  assert.equal(after(L.buildCodeFromQuickModel(q)), 'Part 5(noun (danh từ)(a [b] c,Tính từ),Chia thì(Bị động(by + tác nhân)))');
});

test('Tệp được nạp đúng tầng trong index.html', () => {
  const html = read('index.html');
  const pos = (f) => { const i = html.indexOf(`src="${f}"`); assert.ok(i > 0, `index.html thiếu ${f}`); return i; };
  assert.ok(pos('js/domain/mermaid-lite.js') < pos('js/domain/mindmap-edit.js'));
  assert.ok(pos('js/features/shared/mindmap-canvas.js') < pos('js/features/shared/mermaid-studio.js'));
});
