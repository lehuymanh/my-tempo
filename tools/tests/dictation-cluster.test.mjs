/**
 * Cụm bài chép và gộp bài: TA.dictations (setCluster, moveInCluster, merge, split…), giao diện danh sách, trang cụm,
 * thanh cụm, các phần của bài đã gộp, màn kết quả tự sang bài tiếp.
 */
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { ROOT } from '../lib/content.mjs';
import { plain } from '../lib/domain-loader.mjs';
import { loadPage, text, mount, fakeEl } from './dictation-khung.mjs';

const vid = (T, st, n, { at = 0, count = 3, ...extra } = {}) => T.dictations.add(st, {
  title: `Bài nói · phần ${n}/3`, source: { kind: 'youtube' }, media: { kind: 'video', videoId: 'abcDEF12345' },
  segments: Array.from({ length: count }, (_, i) => ({ i, start: at + i * 2, end: at + i * 2 + 1.5, text: `Part ${n} sentence ${i}.` })), ...extra,
});
function three(opts) {
  const app = loadPage(opts);
  const st = app.st();
  const [a, b, c] = [vid(app.T, st, 1), vid(app.T, st, 2, { at: 10 }), vid(app.T, st, 3, { at: 20 })];
  return { ...app, D: app.T.dictations, state: st, a, b, c, ids: [a.id, b.id, c.id] };
}
const order = (D, st, id) => plain(D.getCluster(st, id).items.map((d) => d.id));
const finish = (rec) => { for (const s of rec.segments) rec.progress[s.i] = { tries: 1, best: 1, last: 1, hints: 0, lastAt: '2027-01-01', wrong: [] }; };

test('cleanCluster: thiếu id là null, tên và vị trí luôn hợp lệ; add nhận cluster, update không làm mất', () => {
  const { D, state } = three();
  assert.equal(D.cleanCluster(null), null);
  assert.equal(D.cleanCluster({ title: 'x' }), null);
  assert.deepEqual(plain(D.cleanCluster({ id: 'c', title: '  A   B ', pos: -2 })), { id: 'c', title: 'A B', pos: 0 });
  assert.equal(D.cleanCluster({ id: 'c' }).title, 'Cụm bài chép');
  const r = D.add(state, { title: 'X', media: { kind: 'tts' }, segments: [{ i: 0, text: 'Hi.' }], cluster: { id: 'c', title: 'C', pos: 4 } });
  D.update(state, r.id, { title: 'Y' });
  assert.deepEqual(plain(r.cluster), { id: 'c', title: 'C', pos: 4 });
});

test('Cụm: tạo, thêm vào cuối, dời, đổi tên, bỏ, xoá bài; vị trí luôn liền nhau', () => {
  const { D, state, a, b, c, ids } = three();
  const cum = D.setCluster(state, ids.slice(0, 2), { title: 'Cụm A' });
  assert.deepEqual([cum.title, cum.items.length], ['Cụm A', 2]);
  D.setCluster(state, c.id, { id: cum.id });
  assert.deepEqual(order(D, state, cum.id), ids);
  assert.equal(c.cluster.title, 'Cụm A', 'bài thêm sau nhận tên cụm');
  assert.equal(D.moveInCluster(state, a.id, -1), false, 'bài đầu không lên được');
  assert.equal(D.moveInCluster(state, c.id, -1), true);
  assert.deepEqual(order(D, state, cum.id), [a.id, c.id, b.id]);
  assert.equal(D.renameCluster(state, cum.id, '   '), false);
  assert.equal(D.renameCluster(state, cum.id, 'Tên mới'), true);
  assert.ok(state.dictations.every((d) => d.cluster.title === 'Tên mới'));
  D.clearCluster(state, c.id);
  assert.deepEqual([c.cluster, a.cluster.pos, b.cluster.pos], [undefined, 0, 1]);
  D.remove(state, a.id);
  assert.equal(b.cluster.pos, 0);
  // Chuyển sang cụm khác: cụm cũ đánh lại số
  D.setCluster(state, [b.id, c.id], { title: 'Cụm B' });
  assert.equal(D.getCluster(state, cum.id), null);
  assert.equal(D.clusters(state).length, 1);
  assert.equal(D.setCluster(state, ['khong-co']), null);
});

test('nextInCluster, clusterProgress: bài kế, bài chưa xong (vòng lại), hết cụm', () => {
  const { D, state, a, b, c, ids } = three();
  assert.equal(D.nextInCluster(state, a.id), null, 'ngoài cụm');
  const id = D.setCluster(state, ids, { title: 'C' }).id;
  assert.equal(D.nextInCluster(state, a.id).id, b.id);
  assert.equal(D.nextInCluster(state, c.id), null);
  finish(b);
  assert.equal(D.nextInCluster(state, a.id, { unfinished: true }).id, c.id);
  assert.equal(D.nextInCluster(state, c.id, { unfinished: true }).id, a.id, 'vòng lại bài đầu còn dở');
  const p = D.clusterProgress(state, id);
  assert.deepEqual([p.lessons, p.lessonsDone, p.total, p.done, p.pct, p.next.id], [3, 1, 9, 3, 33, a.id]);
  finish(a); finish(c);
  assert.equal(D.clusterProgress(state, id).next, null);
  assert.equal(D.nextInCluster(state, a.id, { unfinished: true }), null);
});

test('suggestClusters: cùng buổi, cùng video, chưa vào cụm; xếp theo mốc video; tên bỏ đuôi phần', () => {
  const { D, state, a, b, c } = three();
  state.dictations.reverse();
  D.add(state, { title: 'Giọng máy', media: { kind: 'tts' }, segments: [{ i: 0, text: 'Hi.' }] });
  const g = D.suggestClusters(state);
  assert.equal(g.length, 1);
  assert.deepEqual([g[0].title, plain(g[0].ids)], ['Bài nói', [a.id, b.id, c.id]]);
  D.setCluster(state, [a.id, b.id]);
  assert.equal(D.suggestClusters(state).length, 0, 'chỉ còn một bài rời');
});

test('merge: i liền, giữ sửa, tiến độ, câu trọng tâm; ghi chú, lỗi sai đi theo; split trả lại bài cũ kèm tiến độ mới', () => {
  const { T, D, state, a, b, c, ids } = three();
  const ses = T.sessions.create(state, { date: '2027-01-01', title: 'Buổi' });
  for (const d of [a, b, c]) D.update(state, d.id, { sessionId: ses.id });
  D.update(state, b.id, { focus: [1], tags: ['ted'], summary: 'Tóm tắt 2' });
  D.setOverride(state, b.id, 1, { text: 'Sửa', start: 12.2 });
  D.setProgress(state, a.id, 2, { score: 0.5, wrong: ['x'] });
  D.setProgress(state, b.id, 1, { score: 1 });
  D.setCluster(state, ids, { title: 'Cụm video' });
  T.notes?.upsertByRef?.(state, { kind: 'dictation', targetId: b.id, subId: '1', label: 'Câu 2', href: `#/dictation/${b.id}?i=1` }, 'ghi');
  if (!state.notes.length) state.notes.push({ id: 'n1', body: 'ghi', ref: { kind: 'dictation', targetId: b.id, subId: '1', label: 'Câu 2', href: `#/dictation/${b.id}?i=1` } });
  state.exercises.push({ id: 'e', mistakes: [{ id: 'm', dictation: { id: a.id, i: 2 } }] });
  const before = plain([a, b, c]);

  const m = D.merge(state, [c.id, a.id, b.id], { title: 'Cả video' });
  assert.equal(state.dictations.length, 1);
  assert.deepEqual([m.title, m.sessionId, m.cluster], ['Cả video', ses.id, undefined]);
  assert.deepEqual(plain(m.segments.map((s) => s.i)), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(plain(m.segments.map((s) => s.start)), [0, 2, 4, 10, 12, 14, 20, 22, 24]);
  assert.deepEqual(plain(m.chapters.map((x) => [x.title, x.from, x.count, x.srcId])), [['Bài nói · phần 1/3', 0, 3, a.id], ['Bài nói · phần 2/3', 3, 3, b.id], ['Bài nói · phần 3/3', 6, 3, c.id]]);
  assert.deepEqual(plain(m.overrides), { 4: before[1].overrides[1] });
  assert.deepEqual(plain(m.progress), { 2: before[0].progress[2], 4: before[1].progress[1] });
  assert.deepEqual(plain(m.focus), [4]);
  assert.deepEqual([state.notes[0].ref.targetId, state.notes[0].ref.subId, state.notes[0].ref.href], [m.id, '4', `#/dictation/${m.id}?i=4`]);
  assert.deepEqual(plain(state.exercises[0].mistakes[0].dictation), { id: m.id, i: 2 });
  assert.equal(D.findMerged(state, b.id).chapter.from, 3);

  D.setProgress(state, m.id, 7, { score: 1 });   // chép thêm sau khi gộp
  const back = D.split(state, m.id);
  assert.deepEqual(plain(back.map((d) => d.id)), ids);
  const drop = ({ updatedAt, ...x }) => x;
  assert.deepEqual(drop(plain(back[0])), drop(before[0]));
  assert.deepEqual(drop(plain(back[1])), drop(before[1]));
  assert.equal(back[2].progress[1].best, 1, 'tiến độ sau khi gộp được mang về');
  assert.equal(state.notes[0].ref.href, `#/dictation/${b.id}?i=1`);
  assert.deepEqual(plain(state.exercises[0].mistakes[0].dictation), { id: a.id, i: 2 });
  assert.equal(D.split(state, a.id), null, 'bài thường không tách được');
});

test('merge: bài đã gộp gộp tiếp thì giữ từng phần; gộp một phần cụm thì đứng đúng chỗ', () => {
  const { D, state, a, b, c, ids } = three();
  const cum = D.setCluster(state, ids, { title: 'C' }).id;
  const m = D.merge(state, [a.id, b.id]);
  assert.equal(m.title, 'Bài nói');
  assert.deepEqual(order(D, state, cum), [m.id, c.id]);
  const all = D.merge(state, [m.id, c.id]);
  assert.deepEqual(plain(all.chapters.map((x) => x.srcId)), ids);
  assert.deepEqual(plain(D.split(state, all.id).map((d) => d.id)), ids);
  assert.deepEqual(order(D, state, cum), ids, 'về lại cụm cũ đúng thứ tự');
  const m2 = D.merge(state, [a.id, b.id]);
  D.split(state, m2.id);
  assert.deepEqual(order(D, state, cum), ids, 'tách trong cụm: chen đúng chỗ');
});

test('merge từ chối: bài của lớp, khác video, giọng máy, dưới 2 bài, quá 2000 câu; không đổi gì', () => {
  const { D, state, a, b } = three();
  const own = vid({ dictations: D }, state, 4, { contentOwned: true });
  const other = vid({ dictations: D }, state, 5, { media: { kind: 'video', videoId: 'zzzDEF12345' } });
  const t1 = D.add(state, { title: 'T', media: { kind: 'tts' }, segments: [{ i: 0, text: 'Hi.' }] });
  const t2 = D.add(state, { title: 'T', media: { kind: 'tts' }, segments: [{ i: 0, text: 'Hi.' }] });
  const big = [1, 2].map((n) => vid({ dictations: D }, state, n, { count: 1200 }));
  const was = JSON.stringify(state.dictations);
  for (const [x, re] of [[[a.id, own.id], /tài liệu lớp/], [[a.id, other.id], /cùng một video/], [[t1.id, t2.id], /cùng một video/], [[a.id, a.id], /từ 2 bài/], [[a.id, 'x'], /từ 2 bài/], [big.map((d) => d.id), /2000/]]) {
    assert.match(D.mergeProblem(state, x), re);
    assert.equal(D.merge(state, x), null);
  }
  assert.equal(JSON.stringify(state.dictations), was);
  assert.equal(D.mergeProblem(state, [a.id, b.id]), '');
});

test('merge, split qua kho thật (ghi rồi tải lại trang): cụm, các phần còn nguyên, tách được', async () => {
  const storage = new Map();
  const one = loadPage({ realStore: true, storage });
  await one.T.store.init();
  let ids, m;
  one.T.store.update((s) => { ids = [1, 2, 3].map((n) => vid(one.T, s, n, { at: n * 10 }).id); one.T.dictations.setCluster(s, ids, { title: 'C' }); });
  one.T.store.update((s) => { m = one.T.dictations.merge(s, ids.slice(0, 2)).id; });
  one.T.store.flush?.();
  await new Promise((r) => setTimeout(r, 600));
  const two = loadPage({ realStore: true, storage });
  await two.T.store.init();
  const D = two.T.dictations;
  assert.equal(two.st().dictations.length, 2);
  let back;
  two.T.store.update((s) => { back = D.split(s, m).map((d) => d.id); });
  assert.deepEqual(plain(back), plain(ids.slice(0, 2)));
  assert.deepEqual(order(D, two.st(), D.clusters(two.st())[0].id), plain(ids));
});

test('Danh sách: gợi ý cụm, bấm Tạo cụm, chọn nhiều rồi gộp; trang cụm dời, đổi tên, bỏ', async () => {
  const { T, D, state, a, b, c, ids } = three();
  const page = T.registry.pages().find((p) => p.id === 'dictations');
  const m = mount(T, page, state);
  assert.match(text(m.out()), /Bài nói : 3 bài cùng một video/);
  const key = D.suggestClusters(state)[0].key;
  m.fire('click', '[data-suggest-make]', { suggestMake: key });
  const cum = D.clusters(state)[0];
  assert.deepEqual(plain(cum.items.map((d) => d.id)), ids);
  assert.match(text(m.out()), /Bài nói 0\/3 bài xong · 0\/9 câu đạt/);
  assert.doesNotMatch(text(m.out()), /Bài chưa vào cụm/);

  const p2 = mount(T, page, state, { query: { cum: cum.id } });
  assert.match(p2.out(), new RegExp(`data-cluster-move="${a.id}:-1" aria-label="Đưa lên “Bài nói · phần 1/3”"[^>]*aria-disabled="true"`));
  p2.fire('click', '[data-cluster-move]', { clusterMove: `${a.id}:1` });
  assert.deepEqual(order(D, state, cum.id), [b.id, a.id, c.id]);
  p2.fire('click', '[data-rename-open]', { renameOpen: cum.id });
  assert.match(p2.out(), /data-cluster-rename/);
  p2.fire('submit', '[data-cluster-rename]', { clusterRename: cum.id }, { querySelector: () => ({ value: 'Đổi rồi' }) });
  assert.equal(D.getCluster(state, cum.id).title, 'Đổi rồi');
  p2.fire('click', '[data-cluster-drop]', { clusterDrop: a.id });
  assert.deepEqual(order(D, state, cum.id), [b.id, c.id]);
  await p2.fire('click', '[data-cluster-clear]', { clusterClear: cum.id });
  assert.equal(D.clusters(state).length, 0);
  assert.match(text(mount(T, page, state, { query: { cum: cum.id } }).out()), /Không tìm thấy cụm bài/);

  m.fire('click', '[data-pick-open]', { pickOpen: 'hub' });
  assert.match(m.out(), new RegExp(`type="checkbox" data-pick-id="${a.id}"`));
  for (const id of ids) m.fire('change', '[data-pick-id]', { pickId: id }, { checked: true });
  assert.match(text(m.out()), /Đã chọn 3 bài/);
  await m.fire('click', '[data-pick-merge]', {});
  assert.equal(state.dictations.length, 1);
  assert.equal(m.nav.at(-1), `/dictation/${state.dictations[0].id}`);
});

test('Bài đã gộp: danh sách phần, tách lại; liên kết cũ chỉ sang đúng câu; thanh cụm ở màn giới thiệu', () => {
  const { T, D, state, a, b, c, ids } = three();
  const page = T.registry.pages().find((p) => p.id === 'dictation');
  D.setCluster(state, ids, { title: 'Cụm video' });
  const bar = text(mount(T, page, state, { params: { id: b.id } }).out());
  assert.match(bar, /Cụm video · bài 2\/3/);
  assert.match(bar, /Bài trước .*Bài sau/);
  const rec = D.merge(state, [a.id, b.id]);
  const m = mount(T, page, state, { params: { id: rec.id } });
  assert.match(text(m.out()), /Phần 1 0\/3 câu đạt Phần 2 0\/3 câu đạt Tách lại thành 2 bài/);
  assert.match(m.out(), /data-start-at="3"/);
  const old = mount(T, page, state, { params: { id: b.id }, query: { i: '1' } }).out();
  assert.match(text(old), /Bài này đã được gộp/);
  assert.match(old, new RegExp(`#/dictation/${rec.id}\\?i=4`));
  m.fire('click', '[data-dict-split]', {});
  assert.deepEqual(plain(D.clusters(state)[0].items.map((d) => d.id)), [a.id, b.id, c.id]);
});

test('Màn kết quả: nút bài tiếp; tự sang bài tiếp sau 3 giây chỉ khi bật và chép hết; Esc dừng', () => {
  for (const [on, which, esc, want] of [['1', 'all', false, true], ['1', 'all', true, false], ['0', 'all', false, false], ['1', 'quit', false, false], ['1', 'wrong', false, false]]) {
    const app = three({ storage: new Map([['nhip-toeic:dictation-auto-next', on]]), clock: true });
    const { T, D, state, a, b, ids, clock, doc } = app;
    for (const d of state.dictations) d.media = { kind: 'audio', path: 'tai-lieu/s/a.mp3' };   // YouTube không phát được khi mở index.html
    D.setCluster(state, ids, { title: 'C' });
    const P = T.dictationPage;
    P.begin(a, 'all');
    if (which === 'wrong') P.run.which = 'wrong';
    if (which !== 'quit') for (let k = 0; k < 20 && P.run.phase !== 'done'; k++) { P.setTyped(a.segments[P.run.queue[P.run.pos].i].text); P.check(a); P.advance(); }
    else { P.setTyped(a.segments[0].text); P.check(a); P.run.phase = 'done'; }
    const m = mount(T, T.registry.pages().find((p) => p.id === 'dictation'), state, { params: { id: a.id }, query: { i: '0' } });
    assert.match(text(m.out()), /Bài tiếp: Bài nói · phần 2\/3 .*Tự sang bài tiếp/);
    clock.advance(1000);
    if (esc) doc.key('Escape');
    clock.advance(2500);
    assert.equal(m.nav.includes(`/dictation/${b.id}?i=0`), want, JSON.stringify([on, which, esc]));
    if (!want) { m.fire('click', '[data-next-lesson]', {}); assert.equal(m.nav.at(-1), `/dictation/${b.id}?i=0`); }
  }
});

test('Tab buổi học: cụm, gợi ý và chọn nhiều dùng chung với trang Chép chính tả', () => {
  const { T, D, state, a, b, c } = three();
  const ses = T.sessions.create(state, { date: '2027-01-01', title: 'Buổi' });
  for (const d of [a, b, c]) D.update(state, d.id, { sessionId: ses.id });
  const tab = T.registry.sessionSections().find((x) => x.id === 'dictation');
  const m = mount(T, tab, state, { session: ses });
  assert.match(text(m.out()), /3 bài cùng một video/);
  m.fire('click', '[data-suggest-make]', { suggestMake: D.suggestClusters(state)[0].key });
  assert.match(text(m.out()), /Chọn nhiều bài .*Bài nói · bài 1\/3/);
  m.fire('click', '[data-pick-open]', { pickOpen: `session:${ses.id}` });
  assert.match(m.out(), /data-pick-form/);
});

test('S1: getCluster, clusterIndex đúng thứ tự; vẽ 500 bài chỉ dựng bảng cụm vài lần, không theo từng dòng', () => {
  const { T, st } = loadPage();
  const state = st(), D = T.dictations;
  const all = Array.from({ length: 500 }, (_, n) => vid(T, state, n, { count: 1 }));
  for (let k = 0; k < 500; k += 5) D.setCluster(state, all.slice(k, k + 5).map((d) => d.id).reverse(), { title: `Cụm ${k}` });
  const c = D.getCluster(state, all[7].cluster.id);
  assert.deepEqual([c.title, c.items.map((d) => d.id).join()], ['Cụm 5', all.slice(5, 10).map((d) => d.id).reverse().join()]);
  assert.equal(D.getCluster(state, 'khong-co'), null);
  assert.equal(D.getCluster(state, ''), null);
  assert.deepEqual(plain(D.clusterIndex(state).get(all[7].id)), { id: c.id, title: 'Cụm 5', at: 3, count: 5 });
  // Đếm số lần đọc trường cluster thay vì đo giờ (máy chậm không làm trượt): O(n) mỗi lần vẽ
  let reads = 0;
  for (const d of state.dictations) { const v = d.cluster; Object.defineProperty(d, 'cluster', { enumerable: true, configurable: true, get() { reads += 1; return v; } }); }
  const page = T.registry.pages().find((p) => p.id === 'dictations');
  const m = mount(T, page, state);
  assert.ok(reads <= 500 * 10, `danh sách đọc ${reads} lần`);
  reads = 0;
  m.fire('click', '[data-pick-open]', { pickOpen: 'hub' });
  assert.match(text(m.out()), /cụm Cụm 5/);
  assert.ok(reads <= 500 * 10, `chọn nhiều đọc ${reads} lần`);
});

test('S2, S3: gộp rồi tách thì nhãn ghi chú và câu ngữ cảnh của từ vựng theo bài, số câu mới; tên ghi chú tự đặt giữ nguyên', () => {
  const { D, state, a, b, ids } = three();
  const ref = (i) => ({ kind: 'dictation', targetId: b.id, subId: String(i), label: `${b.title} · Câu ${i + 1}`, href: `#/dictation/${b.id}?i=${i}` });
  state.notes.push({ id: 'n1', title: ref(1).label, body: 'x', ref: ref(1) }, { id: 'n2', title: 'Tên tôi đặt', body: 'y', ref: ref(2) });
  const other = { sentence: 'C.', source: { kind: 'exam', id: b.id, seg: 1 } };
  const noSeg = { sentence: 'D.', source: { kind: 'dictation', id: b.id, title: b.title } };
  state.vocab.push({ id: 'v1', word: 'part', contexts: [{ sentence: 'A.', source: { kind: 'dictation', id: b.id, title: b.title, seg: 1, start: 12, end: 13.5 } }, other, noSeg] }, { id: 'v2', word: 'x' });
  const was = plain([state.notes, state.vocab]);

  const m = D.merge(state, ids, { title: 'Cả video' });
  assert.deepEqual(plain(state.notes.map((n) => [n.title, n.ref.label])), [['Cả video · Câu 5', 'Cả video · Câu 5'], ['Tên tôi đặt', 'Cả video · Câu 6']]);
  const [x, y, z] = plain(state.vocab[0].contexts);
  assert.deepEqual(x.source, { kind: 'dictation', id: m.id, title: 'Cả video', seg: 4, start: 12, end: 13.5 });
  assert.deepEqual([y, z], plain([other, noSeg]), 'nguồn khác, nguồn không ghi số câu: giữ nguyên');

  D.split(state, m.id);
  assert.deepEqual(plain([state.notes, state.vocab]), was, 'tách lại thì như cũ');
  D.merge(state, ids, { title: 'Dài '.repeat(50) });
  assert.match(state.notes[0].ref.label, / · Câu 5$/);
  assert.ok(state.notes[0].ref.label.length <= 140);
});

test('S4: đang đếm ngược mà nhấn phím bất kỳ hoặc chuyển tiêu điểm thì ở lại; Enter vừa kết thúc lượt và giữ phím không dừng nhầm', () => {
  for (const [act, want] of [['Tab', false], ['ArrowDown', false], ['focus', false], ['same-enter', true], ['repeat', true], ['first-focus', true]]) {
    const { T, D, state, a, b, ids, clock, doc } = three({ storage: new Map([['nhip-toeic:dictation-auto-next', '1']]), clock: true });
    for (const d of state.dictations) d.media = { kind: 'audio', path: 'tai-lieu/s/a.mp3' };
    D.setCluster(state, ids, { title: 'C' });
    const P = T.dictationPage;
    P.begin(a, 'all');
    for (let k = 0; k < 20 && P.run.phase !== 'done'; k++) { P.setTyped(a.segments[P.run.queue[P.run.pos].i].text); P.check(a); P.advance(); }
    const m = mount(T, T.registry.pages().find((p) => p.id === 'dictation'), state, { params: { id: a.id }, query: { i: '0' } });
    if (act === 'same-enter') doc.key('Enter');       // cùng sự kiện đã vẽ màn kết quả
    if (act === 'first-focus') m.root.emit('focusin');   // router đặt tiêu điểm đầu trang
    clock.advance(1000);
    if (act === 'repeat') doc.key('Enter', { repeat: true });
    if (act === 'focus') m.root.emit('focusin');
    if (act === 'Tab' || act === 'ArrowDown') doc.key(act);
    clock.advance(2500);
    assert.equal(m.nav.includes(`/dictation/${b.id}?i=0`), want, act);
  }
});

test('Tiêu điểm bàn phím: bỏ bài, mở/đóng chọn nhiều, tạo cụm, ẩn gợi ý xong vẫn ở chỗ có nghĩa', () => {
  const { T, D, state, a, b, c, ids } = three();
  const page = T.registry.pages().find((p) => p.id === 'dictations');
  let at = '';
  // querySelector giả: có trong HTML vừa vẽ thì trả phần tử ghi lại mình được focus
  const watch = (m) => {
    m.root.querySelector = (sel) => {
      const attr = /\[([\w-]+(?:="[^"]*")?)\]$/.exec(sel), cls = /\.([\w-]+)(?: a)?$/.exec(sel);
      const hit = attr ? m.out().includes(attr[1]) : cls ? new RegExp(`class="[^"]*\\b${cls[1]}\\b`).test(m.out()) : false;
      return hit ? fakeEl('button', { focus() { at = sel; } }) : null;
    };
    return m;
  };
  const hub = watch(mount(T, page, state));
  hub.fire('click', '[data-pick-open]', { pickOpen: 'hub' });
  assert.equal(at, '[data-pick-id]');
  hub.fire('click', '[data-pick-close]', {});
  assert.equal(at, '[data-pick-open]');
  const key = D.suggestClusters(state)[0].key;
  hub.fire('click', '[data-suggest-off]', { suggestOff: key });
  assert.equal(at, '.dict-loose__head .section-title', 'hết gợi ý: về tiêu đề danh sách');
  hub.fire('click', '[data-suggest-make]', { suggestMake: key });
  const cum = D.clusters(state)[0].id;
  assert.equal(at, `.dict-cluster__title[href="#/dictation?cum=${cum}"]`);

  const m = watch(mount(T, page, state, { query: { cum } }));
  m.fire('click', '[data-cluster-drop]', { clusterDrop: b.id });
  assert.equal(at, `[data-cluster-drop="${c.id}"]`, 'bài kế');
  m.fire('click', '[data-cluster-drop]', { clusterDrop: c.id });
  assert.equal(at, `[data-cluster-drop="${a.id}"]`, 'bỏ bài cuối: bài trước');
  m.fire('click', '[data-cluster-drop]', { clusterDrop: a.id });
  assert.equal(at, '.empty a', 'hết cụm');
  assert.equal(ids.length, state.dictations.length);
});

test('CSS: viền tiêu điểm của phần rõ và không bị cắt; màn hẹp thì nút của hàng trong cụm xuống dòng riêng', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/dictation.css'), 'utf8');
  assert.match(css, /\.dict-chapter:focus-visible \{ outline: 2px solid var\(--accent\); outline-offset: -2px; \}/);
  assert.match(css, /@media \(max-width: 480px\) \{[^@]*\.dict-cluster-row \{ flex-wrap: wrap;[^@]*\.dict-cluster-row__act \{ flex: 1 1 100%;/);
});
