/**
 * linh-vat: linh vật đi dạo (docs/ADR-008-linh-vat.md).
 *  - Domain (js/domain/linh-vat.js): tám con, tám bản nhạc, chuẩn hoá cài đặt (bản domain và bản của store.js khớp nhau),
 *    "Ẩn tới ngày mai" theo ngày của Nhịp, hình học thuần (mép, chỗ đậu, vật lý) chạy không cần DOM; nạp được qua domain-loader.
 *  - Tệp: assets/linh-vat đủ hình, CSS, tiếng kêu, nhạc; index.html chỉ nạp phần chung (hình, CSS từng con nạp khi cần);
 *    settings.js chỉ thêm đúng hai dòng; gói cài có assets/linh-vat; trang Nguồn và giấy phép ghi nguồn.
 *  - Không điểm thưởng, huy hiệu, lời trách: mã linh vật không đọc dữ liệu học, không dùng từ ấy.
 * Trình duyệt thật (kéo thả, nấp trong phòng thi, cuộn, đổi trang, CPU lúc ngồi yên): kịch bản riêng, xem docs/ADR-008-linh-vat.md.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.LINH_VAT_ROOT || path.resolve(HERE, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const { loadDomain, plain } = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'domain-loader.mjs')).href);

const CORE = ['js/core/namespace.js', 'assets/linh-vat/danh-sach.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/store.js', 'js/domain/linh-vat.js'];
const TA = loadDomain(CORE, { root: ROOT });
const LV = TA.linhVat;
// Danh sách con là assets/linh-vat/danh-sach.json (nguồn duy nhất; con sinh bằng tools/linh-vat.mjs cũng nằm ở đó). Tám con vẽ tay là phần đầu.
const DS = JSON.parse(read('assets/linh-vat/danh-sach.json'));
const MA = DS.con.map((c) => c.ma);
const RIENG = ['ket', 'mun', 'corgi', 'tho', 'canhcut', 'capy', 'ech', 'gautruc'];

test('linh-vat: mọi con trong danh-sach.json đủ mã, tên, loài, tả, nhạc; tám bản nhạc có số liệu để phát vòng lặp', () => {
  assert.deepEqual(plain(LV.CON.map((c) => c.ma)), MA);
  assert.deepEqual(MA.slice(0, 8), RIENG, 'tám con vẽ tay đứng đầu danh sách (Két là mặc định)');
  for (const c of LV.CON) {
    assert.ok(c.ten && c.loai && c.ta && c.nhac, c.ma);
    assert.ok(LV.nhacOf(c.nhac), `${c.ma} có nhạc ${c.nhac}`);
  }
  assert.equal(new Set(LV.CON.filter((c) => c.kieu === 'rieng').map((c) => c.nhac)).size, 8, 'mỗi con vẽ tay một bản nhạc riêng');
  assert.equal(LV.NHAC.length, 8);
  for (const n of LV.NHAC) {
    assert.ok(n.ten && n.ta && n.giay > 5 && n.bpm > 60 && n.nhun > 0, n.ma);
  }
  assert.equal(LV.conOf('ket').ten, 'Két');
  assert.equal(LV.nhacOf('lonton').bpm, 132);
  assert.equal(LV.nhacOf('chuongtuyet').nhun, 1.5);
  assert.equal(LV.conOf('khong-co'), null);
});

test('linh-vat: mặc định bật, Két, cỡ Vừa 116, kêu khi chạm, không ẩn', () => {
  assert.deepEqual(plain(LV.macDinh()), { bat: true, con: 'ket', co: 116, keu: true, anToi: '' });
  assert.deepEqual(plain(LV.CO), { nho: 84, vua: 116, lon: 150 });
  assert.deepEqual(plain(TA.store.defaultSettings().linhVat), plain(LV.macDinh()), 'store.defaultSettings khớp macDinh');
});

test('linh-vat: sach() giữ giá trị đúng, đưa giá trị lạ về mặc định, bỏ trường lạ', () => {
  assert.deepEqual(plain(LV.sach(undefined)), plain(LV.macDinh()));
  assert.deepEqual(plain(LV.sach(null)), plain(LV.macDinh()));
  assert.deepEqual(plain(LV.sach([1, 2])), plain(LV.macDinh()));
  assert.deepEqual(plain(LV.sach({ bat: false, con: 'capy', co: 150, keu: false, anToi: '2026-12-27', la: 1 })),
    { bat: false, con: 'capy', co: 150, keu: false, anToi: '2026-12-27' });
  assert.deepEqual(plain(LV.sach({ bat: 'false', con: 'rong', co: 99, keu: 0, anToi: '2026-02-30' })), plain(LV.macDinh()));
  assert.equal(LV.sach({ co: '84' }).co, 84, 'cỡ lưu dạng chữ vẫn nhận');
  assert.equal(LV.sach({ anToi: 20261227 }).anToi, '');
  for (const nam of ['0050-01-01', '0000-01-01', '0099-12-31', '1969-12-31']) assert.equal(LV.sach({ anToi: nam }).anToi, '', `${nam} không hợp lệ`);
  for (const nam of ['1970-01-01', '9999-12-31']) assert.equal(LV.sach({ anToi: nam }).anToi, nam);
});

test('linh-vat: chuẩn hoá ở store.js (migrate/normalize) cho đúng kết quả như TA.linhVat.sach', () => {
  const cases = [
    undefined, null, {}, [], 'x', { bat: false }, { con: 'tho', co: 84 }, { co: 116.5 }, { con: 'gautruc', co: 150, keu: false, anToi: '2027-01-01' },
    { bat: 'true', con: 'Ket', co: '150', anToi: '2026-13-01' }, { anToi: '2028-02-29' }, { anToi: '2027-02-29' }, { keu: null },
    // năm nhỏ: Date.UTC đổi 0..99 thành 1900..1999 nên hai bản từng khác nhau; cùng luật "năm từ 1970"
    { anToi: '0050-01-01' }, { anToi: '0000-01-01' }, { anToi: '0099-12-31' }, { anToi: '1969-12-31' }, { anToi: '1970-01-01' }, { anToi: '9999-12-31' },
  ];
  for (const raw of cases) {
    const out = TA.store.migrate({ version: 4, settings: raw === undefined ? {} : { linhVat: raw } });
    assert.deepEqual(plain(out.settings.linhVat), plain(LV.sach(raw)), JSON.stringify(raw));
  }
  const cu = TA.store.migrate({ version: 4, settings: { name: 'A', motion: 'subtle' } });
  assert.deepEqual(plain(cu.settings.linhVat), plain(LV.macDinh()), 'dữ liệu cũ không có linhVat được điền mặc định (đang bật)');
  assert.equal(cu.settings.motion, 'subtle', 'không đụng cài đặt khác');
});

test('linh-vat: "Ẩn tới ngày mai" tính theo ngày của Nhịp, qua nửa đêm tự hiện lại', () => {
  assert.equal(LV.anToiNgayMai('2026-12-26'), '2026-12-27');
  assert.equal(LV.anToiNgayMai('2026-12-31'), '2027-01-01');
  assert.equal(LV.anToiNgayMai('2028-02-28'), '2028-02-29');
  assert.equal(LV.anToiNgayMai(), TA.util.addDays(TA.util.todayISO(), 1), 'mặc định lấy ngày hôm nay của Nhịp');
  const cai = { bat: true, con: 'ket', co: 116, keu: true, anToi: '2026-12-27' };
  assert.equal(LV.dangAn(cai, '2026-12-26'), true);
  assert.equal(LV.dangAn(cai, '2026-12-27'), false, 'sang ngày mai là hiện lại');
  assert.equal(LV.dangAn(cai, '2026-12-28'), false);
  assert.equal(LV.dangAn({ ...cai, anToi: '' }, '2026-12-26'), false);
  assert.equal(LV.dangHien({ ...cai, bat: false, anToi: '' }, '2026-12-26'), false, 'tắt thì không hiện');
  assert.equal(LV.dangHien(cai, '2026-12-26'), false, 'đang ẩn thì không hiện');
  assert.equal(LV.dangHien(cai, '2026-12-27'), true);
});

test('linh-vat: cỡ thực và cách hoạt động theo mức chuyển động và độ rộng cửa sổ', () => {
  assert.equal(LV.coThuc(150, 1366), 150);
  assert.equal(LV.coThuc(150, 719), 84, 'cửa sổ hẹp: luôn Nhỏ');
  assert.equal(LV.coThuc(150, 720), 150);
  assert.deepEqual(plain(LV.cheDo('full', 1366)), { diLai: true, roi: true, thoDung: true, hep: false });
  assert.deepEqual(plain(LV.cheDo('full', 600)), { diLai: false, roi: true, thoDung: true, hep: true });
  assert.deepEqual(plain(LV.cheDo('subtle', 1366)), { diLai: false, roi: false, thoDung: true, hep: false });
  assert.deepEqual(plain(LV.cheDo('off', 1366)), { diLai: false, roi: false, thoDung: false, hep: false });
});

const SAN = { x1: 6, x2: 1360, y: 760, san: true };
const THE = { x1: 200, x2: 600, y: 300 };
const THE2 = { x1: 700, x2: 1000, y: 420 };

test('linh-vat: mepDuoi chọn mép gần nhất bên dưới, rơi xuống sàn khi không có thẻ', () => {
  const meps = [SAN, THE, THE2];
  assert.equal(LV.mepDuoi(meps, 300, 100), THE);
  assert.equal(LV.mepDuoi(meps, 300, 303), SAN, 'đã qua mặt thẻ thì rơi xuống sàn');
  assert.equal(LV.mepDuoi(meps, 300, 299), THE, 'sai số 2 px: coi như đang đứng trên thẻ');
  assert.equal(LV.mepDuoi(meps, 800, 0), THE2);
  assert.equal(LV.mepDuoi(meps, 650, 0), SAN, 'khe giữa hai thẻ');
  assert.equal(LV.mepDuoi([], 1, 1), null);
  assert.equal(LV.mepDuoi([THE, THE2], 650, 0), THE2, 'không có sàn thì lấy mép thấp nhất');
});

test('linh-vat: chonCho bỏ mép cùng độ cao, chừa lề, tôn trọng bộ lọc (khung đè nút bấm), thử tối đa 6 lần', () => {
  const p = { x: 300, y: 300 };
  const meps = [SAN, THE, THE2];
  const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
  const c = LV.chonCho(meps, p, seq(0.99, 0.5), null);
  assert.ok(c && c.mep !== THE, 'không chọn mép mình đang đứng');
  assert.ok(c.x >= c.mep.x1 + 34 && c.x <= c.mep.x2 - 34);
  assert.equal(c.y, c.mep.y);
  assert.equal(LV.chonCho([THE], p, () => 0.5, null), null, 'chỉ còn mép hiện tại: không có chỗ');
  let hoi = 0;
  assert.equal(LV.chonCho(meps, p, () => 0.5, () => { hoi += 1; return false; }), null);
  assert.equal(hoi, 6);
  let lan = 0;
  const ok = LV.chonCho(meps, p, () => 0.1, () => { lan += 1; return lan === 3; });
  assert.ok(ok && lan === 3, 'thử lại tới khi một chỗ được phép');
  const hep = { x1: 100, x2: 150, y: 500 };
  const h = LV.chonCho([hep], p, () => 0.5, null);
  assert.ok(h.x >= hep.x1 && h.x <= hep.x2 + 40, 'mép hẹp hơn 68 px vẫn cho một điểm');
});

test('linh-vat: chonChoTrong chọn chỗ trống gần nhất, ưu tiên cùng mép, null khi không còn chỗ', () => {
  const p = { x: 500, y: 760 };
  const meps = [SAN, THE];
  // mọi chỗ trống: chỗ gần p.x nhất trên cùng mép (cách không quá nửa bước lấy mẫu 44 px)
  const gan = LV.chonChoTrong(meps, p, () => true);
  assert.equal(gan.mep, SAN);
  assert.ok(Math.abs(gan.x - 500) <= 22 + 1, `x=${gan.x}`);
  // vùng 400..600 bị đè nút: dời ra khỏi vùng, vẫn trên sàn và gần nhất có thể
  const tranh = LV.chonChoTrong(meps, p, (m, x) => !(x > 400 && x < 600));
  assert.equal(tranh.mep, SAN);
  assert.ok(tranh.x <= 400 || tranh.x >= 600);
  assert.ok(Math.abs(tranh.x - 500) <= 100 + 44, `x=${tranh.x}`);
  // cả sàn đều bị đè: sang thẻ (tầng khác chịu thêm chi phí nhưng vẫn là chỗ trống)
  const sang = LV.chonChoTrong(meps, p, (m) => m !== SAN);
  assert.equal(sang.mep, THE);
  assert.equal(sang.y, THE.y);
  assert.equal(LV.chonChoTrong(meps, p, () => false), null);
  assert.equal(LV.chonChoTrong([], p, () => true), null);
  const hep = LV.chonChoTrong([{ x1: 100, x2: 150, y: 500 }], p, () => true);
  assert.ok(hep && hep.y === 500, 'mép hẹp hơn 68 px vẫn cho một điểm');
});

test('linh-vat: lechKhoiNut dạt sang trái khi vùng bắt chuột đè lên nút tra từ, nơi khác thì để yên', () => {
  const nut = { x1: 1314, y1: 708, x2: 1354, y2: 748 };       // .mw-fab ở 1366 × 768
  const c = 116;
  // vùng bắt chuột = 48 % bề ngang, từ 56 % phía trên chân tới 2 % phía dưới
  const dat = LV.lechKhoiNut({ x: 1330, y: 762 }, c, nut);
  assert.ok(dat && dat.x + c * 0.24 < nut.x1, `x mới ${dat && dat.x} nằm bên trái nút`);
  assert.ok(dat.x > nut.x1 - 80, 'chỉ dạt sát mép nút, không nhảy xa');
  assert.ok(LV.lechKhoiNut({ x: 1360, y: 760 }, c, nut), 'thả ở góc dưới phải');
  assert.ok(LV.lechKhoiNut({ x: 1366 - c * 0.3, y: 400 }, c, { x1: 1314, y1: 380, x2: 1354, y2: 420 }), 'nút ngang tầm thân');
  assert.equal(LV.lechKhoiNut({ x: 800, y: 762 }, c, nut), null, 'xa nút');
  assert.equal(LV.lechKhoiNut({ x: 1330, y: 400 }, c, nut), null, 'đứng trên thẻ cao hơn nút');
  const sau = LV.lechKhoiNut({ x: 1330, y: 762 }, c, nut);
  assert.equal(LV.lechKhoiNut({ x: sau.x, y: 762 }, c, nut), null, 'sau khi dạt không còn đè lên nút');
});

test('linh-vat: chonViec theo bảng tỉ lệ; chỉ nhảy khi có mép khác', () => {
  assert.equal(LV.chonViec(0.1, true), 'di');
  assert.equal(LV.chonViec(0.5, true), 'nhay');
  assert.equal(LV.chonViec(0.5, false), 'nghi', 'không có mép khác thì không nhảy');
  assert.equal(LV.chonViec(0.85, true), 'nghi');
  assert.equal(LV.chonViec(0.92, true), 'mung');
  assert.equal(LV.chonViec(0.99, true), 'ngu');
});

test('linh-vat: nhay() cho đường cong rơi đúng chỗ (lên cao, xuống thấp, cùng độ cao)', () => {
  for (const [tu, den] of [[{ x: 100, y: 700 }, { x: 400, y: 300 }], [{ x: 100, y: 300 }, { x: 500, y: 700 }], [{ x: 100, y: 500 }, { x: 160, y: 500 }]]) {
    const { vx, vy, t } = LV.nhay(tu, den);
    assert.ok(vy < 0, 'luôn bật lên trước');
    assert.ok(t > 0.2 && t < 2.5, `t=${t}`);
    const g = LV.GRAVITY;
    assert.ok(Math.abs(tu.x + vx * t - den.x) < 0.01);
    assert.ok(Math.abs(tu.y + vy * t + 0.5 * g * t * t - den.y) < 0.5, 'đáp đúng độ cao đích');
  }
});

test('linh-vat: buocBay mô phỏng rơi: tăng tốc, đáp trên thẻ, đáp mạnh khi rơi cao, bật tường', () => {
  const o = { meps: [SAN, THE], rong: 1366, c: 116 };
  let s = { x: 300, y: 50, vx: 0, vy: 0 };
  let ha = null;
  let n = 0;
  while (!ha && n++ < 400) {
    const r = LV.buocBay(s, 1 / 60, o);
    if (r.ha) { ha = r; break; }
    assert.ok(r.vy > s.vy, 'tăng tốc xuống');
    s = r;
  }
  assert.ok(ha, 'có đáp');
  assert.equal(ha.y, THE.y);
  assert.equal(ha.mep, THE);
  assert.equal(ha.vy, 0);
  // rơi từ thẻ xuống sàn: vận tốc đủ lớn là đáp mạnh; rơi ngắn thì nhẹ
  const dai = LV.buocBay({ x: 800, y: 735, vx: 0, vy: 600 }, 0.05, o);
  assert.ok(dai.ha && dai.manh && dai.mep === SAN);
  const ngan = LV.buocBay({ x: 800, y: 758, vx: 0, vy: 100 }, 0.05, o);
  assert.ok(ngan.ha && !ngan.manh);
  // đi lên thì không đáp (xuyên thẻ từ dưới lên)
  const len = LV.buocBay({ x: 300, y: 305, vx: 0, vy: -900 }, 1 / 60, o);
  assert.equal(len.ha, false);
  // sát mép (trong sai số 2 px) mà đang bay lên mạnh: vẫn không đáp, chỉ rơi xuống mới đáp (điều kiện vy > 0)
  const satMep = LV.buocBay({ x: 300, y: 301.5, vx: 0, vy: -300 }, 0.002, o);
  assert.ok(satMep.vy < 0 && satMep.y >= THE.y, 'tình huống thử: đang lên và y1 chạm mép');
  assert.equal(satMep.ha, false, 'bay lên sát mép không đáp');
  // bật tường
  const tuong = LV.buocBay({ x: 1360, y: 100, vx: 400, vy: 0 }, 0.05, o);
  assert.ok(tuong.lat && tuong.vx < 0 && tuong.x <= o.rong - o.c * 0.3);
  // vận tốc rơi có trần (rơi êm, không xuyên mép)
  assert.ok(LV.buocBay({ x: 300, y: 0, vx: 0, vy: 5000 }, 0.016, { ...o, meps: [SAN] }).vy <= 1400);
});

test('linh-vat: kepToaDo giữ con vật trong khung nhìn khi kéo', () => {
  const k = LV.kepToaDo(-50, -50, 116, 1366, 768);
  assert.ok(k.x >= 116 * 0.3 && k.y >= 116 * 0.7);
  const m = LV.kepToaDo(5000, 5000, 116, 1366, 768);
  assert.equal(m.x, 1366 - 116 * 0.3);
  assert.equal(m.y, 764);
  assert.deepEqual(plain(LV.kepToaDo(500, 400, 116, 1366, 768)), { x: 500, y: 400 });
});

test('linh-vat: chỗ đã thả lưu theo tỉ lệ khung nhìn, hỏng thì bỏ', () => {
  assert.deepEqual(plain(LV.sachViTri({ x: 0.25, y: 0.9, ngoi: true })), { x: 0.25, y: 0.9, ngoi: true });
  assert.deepEqual(plain(LV.sachViTri({ x: 7, y: -1 })), { x: 1, y: 0, ngoi: false });
  assert.equal(LV.sachViTri({ x: 'a', y: 1 }), null);
  assert.equal(LV.sachViTri(null), null);
  assert.equal(LV.sachViTri('x'), null);
});

test('linh-vat: menu chuột phải đủ năm mục, mục đầu đổi theo trạng thái ngồi yên', () => {
  const ngoi = LV.menuMuc(true);
  const di = LV.menuMuc(false);
  assert.deepEqual(plain(ngoi.map((m) => m.id)), ['ngoi', 'ngu', 'doi', 'an', 'tat']);
  assert.equal(ngoi[0].nhan, 'Đi dạo tiếp');
  assert.equal(di[0].nhan, 'Ngồi yên ở đây');
  assert.deepEqual(plain(di.slice(1).map((m) => m.nhan)), ['Ngủ đi', 'Đổi con khác', 'Ẩn tới ngày mai', 'Tắt linh vật']);
});

// ---------- Tệp ----------

test('linh-vat: assets/linh-vat đủ hình, CSS, tiếng kêu, nhạc cho mọi con trong danh sách', () => {
  const has = (rel) => fs.existsSync(path.join(ROOT, rel)) && fs.statSync(path.join(ROOT, rel)).size > 500;
  for (const ma of MA) {
    assert.ok(has(`assets/linh-vat/hinh/${ma}.js`), `${ma}.js`);
    assert.ok(has(`assets/linh-vat/hinh/${ma}.css`), `${ma}.css`);
    assert.ok(has(`assets/linh-vat/keu/${LV.conOf(ma).keu}`), `tiếng kêu ${LV.conOf(ma).keu}`);
    const js = read(`assets/linh-vat/hinh/${ma}.js`);
    assert.match(js, /\(window\.TA = window\.TA \|\| \{\}\)\.hinhLinhVat = window\.TA\.hinhLinhVat \|\| \{\};/, 'script cổ điển gán TA.hinhLinhVat');
    assert.ok(js.includes(`window.TA.hinhLinhVat[${JSON.stringify(ma)}] = "<svg class=\\"thu ${ma}\\"`), `${ma}: hình <svg class="thu ${ma}">`);
    assert.doesNotMatch(js, /^\s*(import|export)\s/m, 'không ES modules');
    const hinh = js.slice(js.indexOf('= "<svg') + 2);
    assert.doesNotMatch(hinh, /<script|\bon[a-z]+=|href=\\"https?:/i, 'hình không chứa mã chạy hay liên kết ngoài');
  }
  for (const f of ['nhac', 'dap']) assert.ok(has(`assets/linh-vat/keu/keu-${f}.mp3`), `keu-${f}.mp3`);
  for (const n of LV.NHAC) assert.ok(has(`assets/linh-vat/nhac/${n.ma}.mp3`), `nhạc ${n.ma}`);
  assert.equal(fs.readdirSync(path.join(ROOT, 'assets/linh-vat/nhac')).filter((f) => f.endsWith('.mp3')).length, 8);
});

test('linh-vat: CSS của từng con chỉ nói về lớp của con đó (không lấn sang Nhịp), dùng biến --b một phách', () => {
  for (const ma of MA) {
    const css = read(`assets/linh-vat/hinh/${ma}.css`);
    assert.match(css, /var\(--b[,)]/, `${ma}: dùng biến --b (giây một phách): thẻ cha phải đặt --b`);
    // bỏ khối @keyframes (có ngoặc lồng) rồi xét từng bộ chọn còn lại
    let phang = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (let i = phang.indexOf('@keyframes'); i >= 0; i = phang.indexOf('@keyframes')) {
      let sau = phang.indexOf('{', i);
      for (let n = 1; n > 0; sau += 1) n += phang[sau + 1] === '{' ? 1 : phang[sau + 1] === '}' ? -1 : 0;
      phang = phang.slice(0, i) + phang.slice(sau + 1);
    }
    for (const rule of phang.split('}')) {
      let sel = rule.split('{')[0].trim();
      if (!sel) continue;
      while (/\([^()]*\)/.test(sel)) sel = sel.replace(/\([^()]*\)/g, '');   // bỏ phần trong ngoặc của :not(a, b)
      for (const one of sel.split(',')) assert.match(one.trim(), new RegExp(`^\\.${ma}\\b`), `${ma}: bộ chọn "${one.trim()}" phải bắt đầu bằng .${ma}`);
    }
  }
});

test('linh-vat: index.html nạp phần chung; hình và CSS từng con chỉ nạp khi cần', () => {
  const html = read('index.html');
  assert.match(html, /<link rel="stylesheet" href="css\/linh-vat\.css">/);
  assert.match(html, /<script src="js\/domain\/linh-vat\.js" defer><\/script>/);
  assert.match(html, /<script src="js\/features\/linh-vat\.js" defer><\/script>/);
  assert.deepEqual(html.match(/assets\/linh-vat[^"']*/g), ['assets/linh-vat/danh-sach.js'], 'chỉ nạp sẵn danh sách; không nạp sẵn hình, nhạc, tiếng của linh vật');
  const srcs = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(srcs.indexOf('js/domain/linh-vat.js') < srcs.indexOf('data/content.js'), 'domain trước data/content.js');
  assert.ok(srcs.indexOf('js/features/linh-vat.js') > srcs.indexOf('data/content.js'));
  assert.ok(srcs.indexOf('js/features/linh-vat.js') < srcs.indexOf('js/app.js'));
});

test('linh-vat: settings.js chỉ thêm một dòng vẽ mục (ngay sau giao-dien) và một dòng gắn sự kiện', () => {
  const src = read('js/features/settings.js');
  const lines = src.split('\n').filter((l) => /linhVatUI/.test(l));
  assert.equal(lines.length, 2, lines.join('\n'));
  assert.ok(lines.some((l) => /TA\.linhVatUI\.settingsSection\(state\)/.test(l)));
  assert.ok(lines.some((l) => /TA\.linhVatUI\.mountSettings\(root, ctx\)/.test(l)));
  const at = src.indexOf('TA.linhVatUI.settingsSection(state)');
  const gd = src.indexOf('id="giao-dien"');
  const nd = src.indexOf('id="noi-dung"');
  assert.ok(gd > 0 && at > gd && at < nd, 'mục Linh vật nằm sau Giao diện, trước Nội dung lớp');
});

test('linh-vat: mã linh vật không có điểm thưởng, huy hiệu, lời trách và không đọc dữ liệu học', () => {
  for (const f of ['js/domain/linh-vat.js', 'js/features/linh-vat.js', 'css/linh-vat.css']) {
    // chú thích được phép nhắc tới lời cam kết "không điểm thưởng"; chỉ soát mã, chuỗi hiển thị
    const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([;{}),]\s)\/\/.*$/gm, '$1');
    assert.doesNotMatch(src, /điểm thưởng|huy hiệu|thành tích|xếp hạng|chuỗi ngày|streak|\bXP\b|\bbadge\b|\breward\b|thưởng/i, `${f}: không điểm thưởng, huy hiệu`);
    assert.doesNotMatch(src, /trách|lười|bỏ bê|nhắc nhở|đã lâu không học|quên học/i, `${f}: không trách móc, không thúc giục`);
    assert.doesNotMatch(src, /reviewLog|TA\.srs|TA\.stats|TA\.vocab|TA\.exercises\.(?!get\b)|state\.(vocab|sessions|daily|notes|dictations)\b/, `${f}: không đọc dữ liệu học`);
  }
  assert.doesNotMatch(read('css/linh-vat.css'), /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|%23/, 'css/linh-vat.css không mã màu');
});

test('linh-vat: ADR-008 và trang Nguồn và giấy phép ghi nguồn nhạc, tiếng kêu, hình', () => {
  const adr = read('docs/ADR-008-linh-vat.md');
  for (const re of [/ADR-005/, /ADR-006/, /ngoại lệ/, /điểm thưởng/, /FluidR3/, /CC BY 3\.0/, /BigSoundBank/, /CC0/, /0276/, /3335/, /isExamLocked/, /file:\/\//]) assert.match(adr, re, String(re));
  const cr = read('js/features/credits.js');
  for (const re of [/FluidR3/, /Frank Wen/, /gleitz\/midi-js-soundfonts/, /CC BY 3\.0/, /BigSoundBank/, /CC0/, /0276/, /riêng cho Nhịp/]) assert.match(cr, re, String(re));
  assert.ok(fs.existsSync(path.join(ROOT, 'docs/linh-vat/nguon-nhac/phoi.py')));
  for (const f of fs.readdirSync(path.join(ROOT, 'docs/linh-vat/nguon-nhac'))) {
    assert.doesNotMatch(read(`docs/linh-vat/nguon-nhac/${f}`), /[A-Za-z]:\\|\/home\/|\/Users\/|\/tmp\//, `${f}: không đường dẫn riêng của máy`);
  }
});

test('linh-vat: gói cài có assets/linh-vat và máy chủ phục vụ được tiếng, hình', async () => {
  const { collect } = await import(pathToFileURL(path.join(ROOT, 'tools', 'package.mjs')).href);
  const { isPublicPath, TYPES } = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'public.mjs')).href);
  const pack = new Set(collect(ROOT).map((f) => String(f).replace(/\\/g, '/')));
  for (const rel of ['assets/linh-vat/hinh/ket.js', 'assets/linh-vat/hinh/gautruc.css', 'assets/linh-vat/keu/keu-dap.mp3', 'assets/linh-vat/nhac/lonton.mp3', 'js/domain/linh-vat.js', 'js/features/linh-vat.js', 'css/linh-vat.css']) {
    assert.ok(pack.has(rel), `${rel} trong gói`);
    assert.ok(isPublicPath(rel), `${rel} được phục vụ`);
  }
  assert.equal(TYPES['.mp3'], 'audio/mpeg');
});

test('js/features/linh-vat.js và alarm.js nạp hình đúng thư mục có thật', () => {
  for (const f of ['js/features/linh-vat.js', 'js/features/alarm.js']) {
    const js = read(f).replace(/\$\{DIR\}/g, 'assets/linh-vat/');
    const duong = [...js.matchAll(/`(assets\/linh-vat\/[^`$]*)\$\{/g)].map((m) => m[1]);
    assert.ok(duong.length >= 2, f);
    for (const d of duong) assert.ok(fs.existsSync(path.join(ROOT, d.replace(/[^/]*$/, ''))), `${f}: ${d}`);
  }
});

// ---------- Luật hành vi chỉ chạy được trên trình duyệt: kiểm bằng nguồn để phá mã ở đây thì test đỏ ----------
// (kịch bản trình duyệt thật vẫn là kiểm chứng chính; phần này giữ các điều kiện then chốt không bị xoá lúc sửa mã)
const bo = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const thanHam = (src, ten) => {
  const i = src.search(new RegExp(`function ${ten}\\(`));
  assert.ok(i >= 0, `có hàm ${ten}`);
  let sau = src.indexOf('{', i);
  let d = 0;
  for (let k = sau; k < src.length; k += 1) {
    if (src[k] === '{') d += 1;
    else if (src[k] === '}') { d -= 1; if (d === 0) return src.slice(sau, k + 1); }
  }
  throw new Error(`hàm ${ten} không đóng`);
};

test('linh-vat: nấp khi thi/ghi âm, huỷ lần nạp hình khi tắt, kiểm chỗ đứng sau khi trang đổi', () => {
  const ui = bo(read('js/features/linh-vat.js'));
  const cap = thanHam(ui, 'capNhat');
  assert.match(cap, /khoaThi\(\)/, 'capNhat nấp khi isExamLocked / đang ghi âm');
  assert.match(cap, /LV\.dangHien\(c\)\s*\|\|\s*khoaThi\(\)/, 'điều kiện nấp gộp cài đặt và phòng thi');
  assert.match(cap, /!LV\.dangHien\(cai\(\)\)\s*\|\|\s*khoaThi\(\)/, 'nạp xong còn kiểm lại cài đặt và phòng thi (đua điều kiện)');
  assert.match(cap, /henKiem\(\)/, 'trang đổi thì kiểm lại chỗ đứng');
  assert.match(thanHam(ui, 'an'), /\+\+ui\.nap/, 'an() huỷ lần nạp đang chờ (trước cả khi thoát sớm vì chưa hiện)');
  assert.match(thanHam(ui, 'libre'), /elementsFromPoint/, 'libre đo phần tử thật dưới thân con vật');
  assert.match(thanHam(ui, 'kiemChoDau'), /libre\(P\.x, P\.y/, 'kiểm cả chỗ đang đứng, không chỉ chỗ tự chọn');
  assert.match(thanHam(ui, 'kiemChoDau'), /P\.ngoi/, 'chỗ người học tự thả được giữ');
  assert.match(thanHam(ui, 'theoDoi'), /theKhuat\(r\)/, 'theoDoi kiểm thẻ còn trong màn hình cả lúc đang đi');
  assert.match(thanHam(ui, 'buoc'), /mepDangDi\(\)/, 'bước đi đo thẻ qua bộ nhớ 100 ms, không đọc bố cục mỗi khung hình');
  assert.match(thanHam(ui, 'mepDangDi'), /theKhuat\(/, 'đang đi trên thẻ mà thẻ trôi khỏi màn hình thì rơi ngay');
  assert.match(thanHam(ui, 'tranhNutTra'), /\.mw-fab/, 'tránh nút tra từ');
  assert.match(thanHam(ui, 'danh'), /tranhNutTra\(\)/, 'đáp xuống (kể cả chỗ người học thả) thì tránh nút tra từ');
  assert.match(thanHam(ui, 'snapXuong'), /tranhNutTra\(\)/, 'khôi phục chỗ đã nhớ cũng tránh nút tra từ');
  assert.match(thanHam(ui, 'henNuaDem'), /setTimeout/, 'hẹn nửa đêm cho "Ẩn tới ngày mai"');
  assert.match(thanHam(ui, 'napCon'), /hong\[ma\]/, 'tệp hình lỗi không thử lại mỗi lần đổi trang');
  const gan = thanHam(ui, 'gan_');
  assert.match(gan, /visibilitychange[\s\S]*cancelAnimationFrame\(raf\)/, 'tab ẩn thì dừng requestAnimationFrame');
  assert.match(gan, /beforeprint/, 'nghe in');
  const menu = thanHam(ui, 'moMenu');
  assert.match(menu, /ngoaiTieuDiem/, 'menu đóng khi bảng lệnh/hộp thoại lấy tiêu điểm');
});

test('linh-vat: menu chuột phải không bị trình xử lý click chung của app ẩn (cảm ứng chạm giữ)', () => {
  const app = bo(read('js/app.js'));
  assert.match(app, /querySelectorAll\('\.menu:not\(\.linh-vat__menu\)'\)/, 'bindMenus bỏ qua menu linh vật');
  assert.match(bo(read('js/features/linh-vat.js')), /'menu linh-vat__menu'/);
});

test('linh-vat: CSS giữ lớp dưới --z-overlay, chỉ thân nhận chuột, ẩn khi in', () => {
  const css = bo(read('css/linh-vat.css'));
  assert.match(css, /\.linh-vat\s*\{[^}]*z-index:\s*calc\(var\(--z-overlay\)\s*-\s*1\)/, 'lớp ngay dưới lớp phủ');
  assert.doesNotMatch(css, /z-index:\s*\d{3,}/, 'không đặt z-index số lớn');
  assert.match(css, /\.linh-vat\s*\{[^}]*pointer-events:\s*none/, 'vùng trong suốt không chặn bấm');
  assert.match(css, /\.linh-vat__bat\s*\{[^}]*pointer-events:\s*auto/, 'chỉ thân nhận chuột');
  assert.match(css, /@media print\s*\{[^}]*\.linh-vat[^}]*display:\s*none\s*!important/, 'ẩn khi in');
});

test('linh-vat: có menu của trang đang mở thì con vật mờ đi và không chặn bấm; menu của chính nó thì không tính', () => {
  const css = read('css/linh-vat.css');
  assert.match(css, /body:has\(\.menu:not\(\[hidden\]\):not\(\.linh-vat__menu\)\) \.linh-vat \{ opacity: 0; \}/);
  assert.match(css, /body:has\(\.menu:not\(\[hidden\]\):not\(\.linh-vat__menu\)\) \.linh-vat__bat \{ pointer-events: none; \}/);
});

test('linh-vat: đủ 5 hành động dùng chung (HANH_DONG, chonHanhDong, hanhDongOf)', () => {
  const ids = ['dao', 'bieu-dien', 'mung', 'dua', 'ngu'];
  assert.equal(LV.HANH_DONG.length, 5);
  assert.deepEqual(plain(LV.HANH_DONG.map((a) => a.id)), ids);
  assert.ok(Object.isFrozen(LV.HANH_DONG));
  for (const a of LV.HANH_DONG) {
    assert.ok(Object.isFrozen(a) && a.ten && a.moTa, a.id);
    assert.equal(LV.hanhDongOf(a.id), a);
  }
  assert.equal(LV.hanhDongOf('khong-co'), null);
  assert.equal(LV.chonHanhDong(0.1, true), 'dao');
  assert.equal(LV.chonHanhDong(0.41, false), 'dao');
  assert.equal(LV.chonHanhDong(0.5, true), 'bieu-dien');
  assert.equal(LV.chonHanhDong(0.65, true), 'mung');
  assert.equal(LV.chonHanhDong(0.8, true), 'dua');
  assert.equal(LV.chonHanhDong(0.95, true), 'ngu');
  const phu = new Set();
  for (let i = 0; i < 100; i += 1) phu.add(LV.chonHanhDong(i / 100, true));
  assert.deepEqual([...phu].sort(), [...ids].sort());
});

test('linh-vat: UI có Web Audio + fallback, chayHanhDong, 5 nút ở menu/Cài đặt, hoạt ảnh mượt và sửa ring/snooze', () => {
  const ui = bo(read('js/features/linh-vat.js'));
  const css = bo(read('css/linh-vat.css'));
  for (const re of [/AudioContext/, /webkitAudioContext/, /createBiquadFilter/, /createDelay/, /0\.055/, /new Audio\(/, /chayHanhDong/, /data-lv-thu-act/, /data-lv-card-act/, /linh-vat__choi/, /v\.dataset\.s === s/]) {
    assert.match(ui, re, String(re));
  }
  assert.match(thanHam(ui, 'moMenu'), /data-lv-thu-act/, 'menu chuột phải có dải 5 hành động');
  assert.match(thanHam(ui, 'settingsSection'), /data-lv-thu-act/, 'Cài đặt có thanh thử 5 hành động');
  assert.match(thanHam(ui, 'settingsSection'), /data-lv-card-act/, 'mỗi thẻ con vật có nút xem trước hành động');
  assert.match(thanHam(ui, 'nghiViec'), /LV\.chonHanhDong/, 'tự đi xen kẽ đủ 5 hành động');
  for (const kf of ['dao', 'bieu-dien', 'mung', 'dua', 'ngu']) assert.match(css, new RegExp(`@keyframes lv-act-${kf}\\b`), kf);
  assert.match(css, /\.linh-vat \.capy\[data-s="snooze"\]\s*\{\s*--Tch:\s*translateY\(18px\)/);
  assert.match(css, /\.linh-vat \.capy\[data-s="ring"\]\s*\{\s*--Tch:\s*translateY\(0px\)/);
  assert.match(css, /\.linh-vat \.gautruc\[data-s="ring"\] \.che/);
  assert.match(css, /\.linh-vat \.ech\[data-s="snooze"\] \.che/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});

test('linh-vat: review fixes — tmAct thu dọn khi tĩnh, kiểm ui.on trước âm thanh, chặn cam/bay/lay-da, ngu thử không khoá P.ngoi, nguGat đặt act ngu', () => {
  const ui = bo(read('js/features/linh-vat.js'));
  const chay = ui.slice(ui.indexOf('function chayHanhDong('), ui.indexOf('function batDauNhay('));
  const idxOn = chay.indexOf('if (!ui.on) return false;');
  const idxAm = chay.indexOf('amThanh.phatHanhDong');
  assert.ok(idxOn >= 0 && idxAm > idxOn, 'kiểm !ui.on trước khi phát âm thanh');
  assert.match(chay, /P\.viec === 'cam' \|\| P\.viec === 'bay' \|\| P\.viec === 'lay-da'/, 'chặn chayHanhDong khi đang kéo/bay/lấy đà');
  assert.doesNotMatch(chay, /P\.ngoi\s*=\s*true/, 'xem thử ngủ trong chayHanhDong không khoá cứng P.ngoi = true');
  assert.match(chay, /clearTimeout\(tmAct\)/, 'chayHanhDong huỷ tmAct cũ');
  assert.match(thanHam(ui, 'an'), /clearTimeout\(tmAct\)/, 'an() huỷ tmAct');
  assert.match(thanHam(ui, 'onDown'), /clearTimeout\(tmAct\)/, 'onDown() huỷ tmAct');
  assert.match(thanHam(ui, 'hanhDong'), /clearTimeout\(tmAct\)/, 'hanhDong() huỷ tmAct');
  const ket = ui.slice(ui.indexOf('function henKetThuc('), ui.indexOf('function chayHanhDong('));
  assert.match(ket, /datAct\(ui\.choi,.*dang\(/s, 'henKetThuc trả act và dáng về nghỉ');
  assert.match(thanHam(ui, 'nguGat'), /datAct\(ui\.choi,\s*'ngu'\)/, 'nguGat đặt act ngu để không vừa ngủ vừa nhún với chấm nhạc');
});
