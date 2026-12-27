/**
 * Báo thức học, phần giao diện (js/features/alarm.js, css/bao-thuc.css, mục Cài đặt, trang Hôm nay): hàm thuần chạy trong vm,
 * và các điều kiện tĩnh (không mã màu, nạp đúng chỗ, mục gọn, giọng với người học). Phần chạy thật trong trình duyệt do người viết kiểm bằng Playwright.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function loadAlarm({ storageMode = 'server', extra = {} } = {}) {
  const widgets = [];
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, fetch: async () => { throw new Error('không mạng'); }, ...extra });
  for (const f of ['js/core/namespace.js', 'assets/linh-vat/danh-sach.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/events.js']) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  TA.storage = { mode: storageMode };
  TA.registry = { widget: (d) => widgets.push(d), command() {} };
  TA.icon = (n) => `<i data-i="${n}"></i>`;
  TA.views = { callout: (t, o) => TA.h.html`<div class="callout ${o && o.tone}">${t}</div>` };
  vm.runInContext(read('js/features/alarm.js'), ctx, { filename: 'js/features/alarm.js' });
  return { TA, widgets };
}
const plain = (s) => String(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('whenText: tối nay, mai, thứ ngày', () => {
  const { TA } = loadAlarm();
  const now = new Date(2026, 11, 26, 10, 0).getTime();
  assert.equal(TA.alarm.h.whenText(new Date(2026, 11, 26, 20, 0).toISOString(), now), 'tối nay lúc 20:00');
  assert.equal(TA.alarm.h.whenText(new Date(2026, 11, 26, 15, 5).toISOString(), now), 'hôm nay lúc 15:05');
  assert.equal(TA.alarm.h.whenText(new Date(2026, 11, 27, 7, 30).toISOString(), now), 'mai lúc 07:30');
  assert.equal(TA.alarm.h.whenText(new Date(2026, 11, 28, 20, 0).toISOString(), now), 'T2 28/12 lúc 20:00');
  assert.equal(TA.alarm.h.whenText('rác', now), '');
});

test('logText: đủ kết quả, không đoán nguyên nhân khi lạ', () => {
  const { TA } = loadAlarm();
  const due = new Date(2026, 11, 25, 20, 0).toISOString();
  const text = (result, kind = 'lich') => TA.alarm.h.logText({ due, kind, result });
  assert.deepEqual({ ...text('hoc') }, { when: '25/12 20:00', text: 'Bạn bấm Học ngay' });
  for (const r of ['hoc', 'thoi', 'khong-bam', 'het-bao-lai', 'im-dang-ban', 'im-dang-hoc', 'im-hoc-du', 'im-bo-qua', 'qua-muon', 'loi', 'mo-cai-dat', 'bi-tat', 'nhuong', 'dong-cua-so', 'bo-qua-dang-reo']) {
    assert.ok(text(r).text.length > 8 && !/Có ghi chép nhưng/.test(text(r).text), r);
  }
  assert.equal(text('loi').text, 'Báo thức không hiện được');
  assert.match(text('hoc', 'thu').text, /^Thử: bạn bấm/);
  assert.match(text('lạ').text, /không rõ/);
  for (const r of ['hoc', 'thoi', 'khong-bam', 'het-bao-lai', 'im-dang-ban', 'im-dang-hoc', 'im-hoc-du', 'im-bo-qua', 'qua-muon', 'loi', 'mo-cai-dat', 'bi-tat', 'nhuong', 'dong-cua-so', 'bo-qua-dang-reo']) {
    assert.ok(!/máy tắt|chuỗi|điểm|lỡ|trễ|lười/i.test(text(r).text), `${r}: không đoán là máy tắt, không trách`);
  }
});

test('suggestTime: lấy giờ từ lời hẹn', () => {
  const { TA } = loadAlarm();
  const s = TA.alarm.h.suggestTime;
  assert.equal(s('Sau bữa tối lúc 20:00'), '20:00');
  assert.equal(s('lúc 7h30 sáng'), '07:30');
  assert.equal(s('sau 21h'), '21:00');
  assert.equal(s('Sau bữa tối'), '');
  assert.equal(s(''), '');
  assert.equal(s('ôn 15 thẻ'), '');
});

test('pairTune, beatSeconds, gainOf khớp lõi', async () => {
  const { TA } = loadAlarm();
  const h = TA.alarm.h;
  assert.equal(h.pairTune('ket'), 'lonton');
  assert.equal(h.pairTune('gautruc'), 'rungtre');
  assert.equal(h.pairTune('khác'), '');
  assert.ok(Math.abs(h.beatSeconds('lonton') - 60 / 132) < 0.001);
  assert.ok(Math.abs(h.beatSeconds('chuongtuyet') - (60 / 162) * 1.5) < 0.001);
  assert.equal(h.beatSeconds('x'), 0.46);
  const A = await import('../lib/alarm.mjs');
  for (const v of [10, 55, 100]) assert.ok(Math.abs(h.gainOf(v) - A.gainOf(v)) < 1e-12);
  // cặp con–nhạc khớp với hợp đồng của lõi
  // (con mới có thể dùng lại nhạc của con khác, nên không đòi trùng từng bản: mỗi con có nhạc, và nhạc nằm trong danh sách)
  for (const ma of A.MASCOTS) assert.ok(A.TUNES.includes(h.pairTune(ma)), `${ma} ghép với nhạc lạ`);
  assert.deepEqual(A.MASCOTS.slice(0, 8).map(h.pairTune), [...A.TUNES].slice(0, 8));
});

test('roomBusy: Thi thật bận tới khi nộp; phòng luyện Nói, Viết chỉ bận 10 phút', () => {
  const { TA } = loadAlarm();
  const r = TA.alarm.h.roomBusy;
  const t = 1_000_000_000;
  assert.equal(r('exam', 0, t, true), true);
  assert.equal(r('exam', 0, t, false), false);
  assert.equal(r('sw-speaking-practice', t - 9 * 60_000, t, true), true);
  assert.equal(r('sw-writing-practice', t - 11 * 60_000, t, true), false);
  assert.equal(r('sw-writing-practice', 0, t, true), false);
  assert.equal(r('home', 0, t, false), false);
});

test('todayNote: lỗi thì nói; reo mà không ai bấm thì nhắc nhẹ (chưa học đủ); còn lại im', () => {
  const { TA } = loadAlarm();
  const n = TA.alarm.h.todayNote;
  const now = new Date(2026, 11, 26, 21, 0).getTime();
  const row = (result, off = 0, kind = 'lich') => ({ kind, result, due: new Date(2026, 11, 26 + off, 20, 0).toISOString() });
  const info = (...recent) => ({ supported: true, recent });
  const err = n(info(row('loi')), { now });
  assert.match(err.text, /^Báo thức hôm nay lúc 20:00 không hiện được\.$/);
  assert.equal(err.href, '#/settings#bao-thuc');
  assert.match(n(info(row('loi', -1)), { now }).text, /hôm qua/);
  assert.equal(n(info(row('loi', -3)), { now }), null, 'lỗi cũ hơn hôm qua không nhắc nữa');
  const soft = n(info(row('khong-bam')), { now });
  assert.match(soft.text, /chưa ai bấm/);
  assert.equal(soft.href, '#/review?quick=1');
  assert.equal(n(info(row('khong-bam')), { now, hitMin: true }), null, 'đã học đủ thì không nhắc');
  assert.equal(n(info(row('khong-bam', -1)), { now }), null, 'chỉ nhắc cho lượt hôm nay');
  assert.equal(n(info(row('hoc')), { now }), null);
  assert.equal(n(info(row('loi', 0, 'thu')), { now }), null, 'lượt thử không tính');
  assert.equal(n({ supported: false, recent: [row('loi')] }, { now }), null);
  assert.equal(n(null, { now }), null);
  for (const x of [err, soft]) assert.ok(!/chuỗi|điểm|lười|bỏ lỡ|phạt/i.test(x.text));
});

test('statusModel: không bao giờ báo "Đã đặt" khi Windows chưa nhận lịch', () => {
  const { TA } = loadAlarm();
  const m = (cfg, info = { next: null }) => TA.alarm.h.statusModel(info, cfg);
  const ok = { on: true, task: { state: 'ok' } };
  assert.match(m(ok, { next: new Date(2026, 11, 27, 20, 0).toISOString() }).text, /^Đã đặt với Windows\./);
  assert.equal(m({ on: false, task: { state: 'none' } }).text, 'Báo thức đang tắt.');
  const err = m({ on: false, task: { state: 'error', error: 'Access is denied' } });
  assert.match(err.text, /Chưa đặt được nên báo thức sẽ không reo\. Windows báo: Access is denied/);
  // lỗi đã có dấu chấm cuối thì không thành hai dấu chấm; lỗi tự bắt đầu bằng "Windows" thì không lặp chữ
  const dot = m({ on: false, task: { state: 'error', error: 'Windows chưa nhận lịch (mã 0x80070005).' } }).text;
  assert.ok(!/\.\./.test(dot) && !/Windows báo: Windows/.test(dot), dot);
  assert.ok(dot.endsWith('(mã 0x80070005).'), dot);
  // báo thức đã tắt mà gỡ lịch thất bại: nói đúng chuyện đó, không bảo "chưa đặt được"
  const stuck = m({ on: false, task: { state: 'error', name: 'X', error: 'Chưa gỡ được lịch trong Windows (bị từ chối).' } });
  assert.match(stuck.text, /^Chưa gỡ được lịch trong Windows/);
  assert.ok(!/Chưa đặt được/.test(stuck.text));
  assert.deepEqual([...err.act], ['Thử lại', 'redo']);
  assert.deepEqual([...m({ on: true, task: { state: 'disabled' } }).act], ['Bật lại', 'redo']);
  const copy = m({ on: true, task: { state: 'copy', root: 'C:\\Nhip' } });
  assert.match(copy.text, /bản sao của Nhịp\. Báo thức vẫn thuộc bản ở C:\\Nhip/);
  assert.deepEqual([...copy.act], ['Chuyển về bản này', 'redo']);
  assert.deepEqual([...m({ on: false, task: { state: 'other-machine' } }).act], ['Bật trên máy này', 'adopt']);
  for (const st of ['error', 'disabled', 'copy', 'other-machine', 'none']) assert.ok(!/Đã đặt/.test(m({ on: true, task: { state: st } }).text), st);
});

test('mục Cài đặt: file:// hoặc không phải Windows chỉ có một câu, không có ô nào', () => {
  const file = loadAlarm({ storageMode: 'local' });
  const t = String(file.TA.alarm.section());
  assert.match(t, /id="bao-thuc"/);
  assert.equal(plain(t), 'Báo thức học Chỉ có khi mở bằng biểu tượng Nhịp TOEIC.');
  assert.ok(!/<(input|select|textarea|button)/.test(t));
  const srv = loadAlarm();
  assert.match(plain(srv.TA.alarm.section()), /Báo thức học Đang đọc báo thức/);
});

test('trang Hôm nay có khối alarm-note xếp ngay sau khối hero; ẩn khi không phải máy chủ', () => {
  const { TA, widgets } = loadAlarm({ storageMode: 'local' });
  assert.equal(widgets.length, 1);
  assert.equal(widgets[0].id, 'alarm-note');
  assert.ok(widgets[0].order > 10 && widgets[0].order < 20);
  assert.equal(String(widgets[0].render({ state: {}, today: '2026-12-26' })), '');
  const el = { hidden: false, isConnected: true, innerHTML: '' };
  widgets[0].mount(el, { state: {}, today: '2026-12-26' });
  assert.equal(el.hidden, true);
  void TA;
});

test('tĩnh: css/bao-thuc.css không có mã màu; index.html nạp đúng chỗ; settings.js chỉ hai dòng; huong-dan có mục', () => {
  const css = read('css/bao-thuc.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|%23/.test(css), 'mã màu viết cứng');
  assert.match(css, /svg\.thu \* \{ transform-box: view-box; \}/, 'hình linh vật cần transform-box: view-box');
  assert.match(css, /prefers-reduced-motion/);
  const idx = read('index.html');
  const links = [...idx.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(links.indexOf('css/bao-thuc.css') > links.indexOf('css/components.css'));
  assert.equal(links.at(-1), 'css/dictation.css');
  const scripts = [...idx.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(scripts.filter((s) => s === 'js/features/alarm.js').length, 1);
  assert.ok(scripts.indexOf('js/features/alarm.js') > scripts.indexOf('js/features/settings.js'));
  assert.ok(scripts.indexOf('js/features/alarm.js') < scripts.indexOf('js/app.js'));
  const st = read('js/features/settings.js');
  assert.equal((st.match(/TA\.alarm/g) || []).length, 4, 'settings.js: chỉ hai dòng, một dòng vẽ và một dòng gắn');
  assert.ok(st.indexOf('TA.alarm.section()') > st.indexOf('id="nhip-hoc"') && st.indexOf('TA.alarm.section()') < st.indexOf('id="on-tap"'));
  assert.match(read('huong-dan.html'), /<td>Báo thức học<\/td>/);
});

test('tĩnh: giọng với người học (không doạ, không điểm thưởng), không sendBeacon, mọi tin gửi kèm X-Nhip', () => {
  const js = read('js/features/alarm.js');
  assert.ok(!/sendBeacon/.test(js));
  assert.match(js, /'X-Nhip': '1'/);
  assert.match(js, /keepalive/);
  const strings = [...js.matchAll(/'([^'\n]{12,})'|`([^`\n]{12,})`/g)].map((m) => m[1] || m[2]).join('\n');
  assert.ok(!/mất chuỗi|đừng bỏ lỡ|huy hiệu|điểm thưởng|lười|hối hận|phạt/i.test(strings));
});
