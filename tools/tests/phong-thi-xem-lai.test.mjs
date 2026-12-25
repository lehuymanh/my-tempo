/**
 * Phòng thi, phần xem lại và thẻ đề (nhóm Phòng thi 1): lời giải thích hai chế độ trên thẻ đề (GY-NDR-2), lưới câu và lọc theo Part ở
 * màn Xem lại (C3-04, C3-08), đoạn văn Part 6–7 in một lần cho cả cụm câu (C3-09), tổng kết câu sai của quiz giữ lời giải thích và lời
 * thoại (C3-10), bản sửa lời giải thích của người học ở lớp phủ riêng (C3-13). Đề là bài mẫu của kho hoặc tự đặt.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadAll, check, compile, PATHS } from '../lib/content.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];
const FEATURES = ['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/practice.js', 'js/features/exam.js', 'js/features/quiz.js'];

function load() {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob, TextDecoder,
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, ...FEATURES]) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}
const EXAMPLES = compile(check(loadAll(PATHS.examples)));
function setup() {
  const T = load();
  const s = T.store.defaults();
  T.content.sync(s, clone(EXAMPLES));
  T.store.get = () => s;
  T.store.update = (fn) => { fn(s); };
  T.viz = { bindTips() {} };
  return { T, s, mock: s.exercises.find((e) => e.exam) };
}
const pageOf = (T, id) => T.registry.pages().find((p) => p.id === id);
const render = (T, s, id, query = {}, params = {}) => String(pageOf(T, id).render({ state: s, query, params }));

test('GY-NDR-2: thẻ đề nói thẳng Thi thật và Luyện khác nhau chỗ nào; hai nút trỏ tới dòng đó; không mâu thuẫn với màn giới thiệu', () => {
  const { T, s, mock } = setup();
  const out = render(T, s, 'practice');
  assert.match(out, /class="xs muted exam-card__hint"/);
  const hint = text(out.match(/<p class="xs muted exam-card__hint"[^>]*>[\s\S]*?<\/p>/)[0]);
  assert.match(hint, /Thi thật: .*một lần.*tự nộp/);
  assert.match(hint, /Luyện: .*dừng.*đáp án/);
  const id = out.match(/class="xs muted exam-card__hint" id="([^"]+)"/)[1];
  assert.equal((out.match(new RegExp(`aria-describedby="${id}"`, 'g')) || []).length, 2, 'cả Thi thật lẫn Luyện theo Part');
  // màn giới thiệu của phòng thi vẫn có lời đầy đủ, cùng ý chính
  const intro = text(render(T, s, 'exam', {}, { id: mock.id }));
  assert.match(intro, /băng nghe phát một lần/);
  assert.match(intro, /hết giờ tự nộp/);
});
