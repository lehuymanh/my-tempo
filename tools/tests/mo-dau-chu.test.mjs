/**
 * Nhóm mở đầu, ghi chép, chép chính tả: chữ trên màn hình và các quyết định nhỏ.
 * gy-lan-dau-2: không thuật ngữ "Nếu–Thì", "Nhịp tối thiểu", "Điểm đầu vào" trên màn (principles.js giữ tên khoa học).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('gy-lan-dau-2: chữ khó hiểu không còn trong dashboard, settings, stats', () => {
  for (const f of ['js/features/dashboard.js', 'js/features/settings.js', 'js/domain/stats.js']) {
    const src = read(f);
    // Chú thích trong mã (dòng bắt đầu bằng // hoặc *) được giữ; chỉ kiểm chữ hiển thị.
    const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    for (const bad of ['Nếu–Thì', 'Nhịp tối thiểu', 'Điểm đầu vào']) {
      assert.ok(!code.includes(bad), `${f} còn chữ "${bad}"`);
    }
  }
  assert.match(read('js/features/dashboard.js'), /Lời hẹn với chính mình|lời hẹn/i);
  assert.match(read('js/domain/stats.js'), /Đặt mục tiêu và lời hẹn học/);
  assert.match(read('js/features/settings.js'), /Điểm lúc bắt đầu/);
});

test('gy-lan-dau-1: điện thoại ẩn ba bước giới thiệu; file:// chỉ thêm một dòng nhỏ, không khối thứ hai', () => {
  const css = read('css/pages.css');
  // Ở ≤640 px, .welcome__steps đứng sau nút nên bị ẩn để nút học đầu và liên kết tài liệu nằm trong màn đầu.
  const m = css.match(/@media \(max-width: 640px\)\s*\{[^}]*\.welcome__steps\s*\{\s*display:\s*none/);
  assert.ok(m, 'thiếu quy tắc ẩn .welcome__steps ở ≤640 px');
  const dash = read('js/features/dashboard.js');
  const welcome = dash.slice(dash.indexOf('function welcome('), dash.indexOf('function backupReminder'));
  assert.ok(!/V\.callout/.test(welcome), 'welcome() không dựng khối callout thứ hai cho file://');
  assert.match(welcome, /Sổ này nằm riêng trong trình duyệt/);
  assert.match(welcome, /class="xs muted"[^>]*><strong>Sổ này nằm riêng/);
  assert.match(welcome, /Bắt đầu \(khoảng 5 phút\)/);
});

test('gy-lan-dau-3: không còn cỡ chữ dưới 12 px trong css/ và js/core/charts.js (trừ chữ tự co của Từ điển Hình ảnh)', () => {
  const { readdirSync } = fs;
  const bad = [];
  for (const f of readdirSync(path.join(ROOT, 'css')).filter((x) => x.endsWith('.css'))) {
    read(`css/${f}`).split('\n').forEach((line, i) => {
      for (const m of line.matchAll(/font-size:\s*([\d.]+)(rem|px)\b/g)) {
        const px = m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1]);
        // visual-dict: nhãn nghĩa do fitMeanings (js/features/visual-dict.js) co theo ô ảnh, bằng clamp() nên không vào đây.
        if (px < 12) bad.push(`${f}:${i + 1} ${m[0]}`);
      }
    });
  }
  assert.deepEqual(bad, []);
  assert.ok(!/font-size="1[01](\.5)?"/.test(read('js/core/charts.js')), 'charts.js còn chữ SVG dưới 12');
  assert.ok(!/font-size="1[01](\.5)?"/.test(read('js/domain/mermaid-lite.js')), 'mermaid-lite.js còn chữ SVG dưới 12');
  assert.match(read('css/exam.css'), /\.exam-est\s*\{[^}]*font-size:\s*max\(0\.4em,\s*var\(--fs-xs\)\)/);
  assert.match(read('css/base.css'), /small\s*\{\s*font-size:\s*max\(0\.8em,\s*var\(--fs-xs\)\)/);
});

test('gy-chep-4: trang tạo bài chép không hiện đường dẫn thư mục và lời dẫn ngắn', () => {
  const src = read('js/features/dictation-new.js');
  assert.ok(!/Khi bạn bấm Tạo bài, tệp được chép vào kho tệp[^']*du-lieu/.test(src), 'dòng chế độ máy chủ không còn du-lieu/tep/');
  assert.match(src, /Tệp chỉ nằm trên máy này, không gửi lên mạng\./);
  assert.match(src, /Chọn video hoặc âm thanh, rồi phụ đề\. Nhịp tách câu, bạn chọn đoạn muốn chép\./);
  assert.ok(!/Chọn video \(hoặc âm thanh\) trên máy hoặc một video YouTube/.test(src), 'lời dẫn cũ đã được rút');
});

test('gy-chep-3: trang Chép chính tả trống chỉ có một nút tới #/dictation/new', () => {
  const src = read('js/features/dictation.js');
  assert.match(src, /\$\{list\.length \? html`<div class="row-wrap"><a class="btn btn--primary" href="#\/dictation\/new">/);
});
