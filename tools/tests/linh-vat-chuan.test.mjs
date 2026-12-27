/**
 * linh-vat-chuan: chuẩn tạo linh vật tự động (tools/linh-vat.mjs, tools/linh-vat/, assets/linh-vat/danh-sach.json).
 *  - Một nguồn danh sách: danh-sach.js sinh đúng từ danh-sach.json; domain, store, alarm, alarm-window, khung báo thức đều đọc từ đó.
 *  - Lược đồ: mo-ta in đủ khoá, ví dụ đều hợp lệ; thông báo lỗi nói rõ sửa gì (giá trị gần đúng nhất).
 *  - SVG riêng ("bo_phan_rieng") bị kiểm chặt: không script, on…=, liên kết, url(), style, thực thể.
 *  - tao sinh lại đúng từng byte; mọi loài chọn sẵn qua cổng kiểm tĩnh; sửa tay thì cổng kiểm bắt; bo gỡ sạch; thư mục thử không đụng sản phẩm.
 *  - Công cụ không vào gói (DEV_ONLY) nhưng danh-sach.js và tools/lib/linh-vat-ds.mjs thì có.
 * Phần dựng thật (Chromium: khung báo thức, đo, ảnh xem) chạy khi đặt LINH_VAT_DONG=1 và máy có Python + Playwright; mặc định bỏ qua cho nhanh.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const imp = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);

const { docDs, sinhDsJs, dinhDangDs, maCon, maNhac } = await imp('tools/lib/linh-vat-ds.mjs');
const { kiemMoTa, LUOC_DO, chuanKhoa, gan, tronSau } = await imp('tools/linh-vat/luoc-do.mjs');
const { MAU_SAN } = await imp('tools/linh-vat/mau-san.mjs');
const { lamSachBoPhan, bienBoPhan } = await imp('tools/linh-vat/svg-an-toan.mjs');
const { sinhHinh } = await imp('tools/linh-vat/sinh.mjs');
const { tao, bo } = await imp('tools/linh-vat/tao.mjs');
const { kiemTinh, phanTichCss, dangPhu, docSvg } = await imp('tools/linh-vat/kiem-tinh.mjs');
const { inMoTa, luocDoJson, VI_DU, viDuHopLe } = await imp('tools/linh-vat/mo-ta.mjs');
const { dungTieng, KIEU_TIENG } = await imp('tools/linh-vat/tieng.mjs');
const { bangMau, parseMau, sang } = await imp('tools/linh-vat/mau.mjs');
const { trinhDuyet } = await imp('tools/linh-vat/trinh.mjs');

const DS = docDs(ROOT);
const CTX = { nhac: maNhac(DS), con: maCon(DS), keuCo: DS.con.map((c) => c.ma), choGhiDe: false };
const CLI = path.join(ROOT, 'tools', 'linh-vat.mjs');
const chay = (args, input) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', input, cwd: ROOT, timeout: 120000 });

const MOT = { ma: 'cao', ten: 'Lửa', loai: 'cáo đỏ', ta: 'Cáo đỏ tinh nghịch, đuôi xù, thích rúc đầu vào khăn.', mau_san: 'cao', phu_kien: ['khan'] };

function goc() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-linh-vat-'));
  return d;
}
const xoa = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
const cay = (d) => {
  const out = [];
  const walk = (p) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); if (e.isDirectory()) walk(f); else out.push(path.relative(d, f).split(path.sep).join('/')); } };
  walk(d);
  return out.sort();
};
const bytes = (d, rel) => fs.readFileSync(path.join(d, rel));
const taoNhanh = (raw, g) => tao(raw, { goc: g, khung: false, anh: false });

// ---------- Một nguồn danh sách ----------

test('danh sách: danh-sach.js sinh đúng từng byte từ danh-sach.json; json ở dạng gọn một dòng mỗi con', () => {
  assert.equal(read('assets/linh-vat/danh-sach.js'), sinhDsJs(DS));
  assert.equal(read('assets/linh-vat/danh-sach.json'), dinhDangDs(DS));
  assert.equal(DS.con.length, 8 + DS.con.filter((c) => c.kieu === 'xuong').length);
  assert.deepEqual(DS.con.slice(0, 8).map((c) => c.ma), ['ket', 'mun', 'corgi', 'tho', 'canhcut', 'capy', 'ech', 'gautruc']);
  for (const c of DS.con) {
    for (const k of ['ma', 'ten', 'loai', 'ta', 'nhac', 'keu', 'kieu', 'nhan', 've', 'giay_phep', 'mat']) assert.ok(c[k], `${c.ma}.${k}`);
    assert.ok(['rieng', 'xuong'].includes(c.kieu), c.ma);
    assert.match(c.ma, /^[a-z][a-z0-9]{1,11}$/);
  }
  assert.equal(new Set(DS.con.map((c) => c.ma)).size, DS.con.length, 'mã không trùng');
});

test('danh sách: domain, store, báo thức (Node và trình duyệt), khung báo thức đều đọc từ danh-sach.json, không chép tay', async () => {
  const { loadDomain, plain } = await imp('tools/lib/domain-loader.mjs');
  const TA = loadDomain(['js/core/namespace.js', 'assets/linh-vat/danh-sach.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/store.js', 'js/domain/linh-vat.js'], { root: ROOT });
  assert.deepEqual(plain(TA.linhVat.CON.map((c) => c.ma)), maCon(DS));
  assert.deepEqual(plain(TA.linhVat.NHAC.map((n) => n.ma)), maNhac(DS));
  assert.equal(TA.linhVat.conOf('ket').nhan, DS.con[0].nhan);
  assert.equal(TA.linhVat.tiengTep('ket'), 'keu-ket.mp3');
  assert.equal(TA.linhVat.tiengTep('dap'), 'keu-dap.mp3');
  // store.js: mã con hợp lệ là mọi mã trong danh sách (kể cả con sinh), mã lạ về mặc định
  const st = TA.store.defaultSettings;
  assert.equal(st().linhVat.con, DS.con[0].ma);
  const sach = (con) => TA.store.normalize ? TA.store.normalize({ settings: { linhVat: { con } } }).settings.linhVat.con : TA.linhVat.sach({ con }).con;
  for (const c of DS.con) assert.equal(sach(c.ma), c.ma, `giữ con ${c.ma}`);
  assert.equal(sach('khong-co'), DS.con[0].ma);
  // Node: báo thức
  const A = await imp('tools/lib/alarm.mjs');
  assert.deepEqual([...A.MASCOTS], maCon(DS));
  assert.deepEqual([...A.TUNES], maNhac(DS));
  assert.equal(A.DEFAULTS.mascot, DS.con[0].ma);
  const W = await imp('tools/lib/alarm-window.mjs');
  assert.deepEqual([...W.MASCOT_CODES], maCon(DS));
  assert.deepEqual([...W.TUNE_CODES], maNhac(DS));
  // không còn danh sách mã chép tay ở bất kỳ nơi nào đọc nó
  for (const f of ['js/domain/linh-vat.js', 'js/core/store.js', 'js/features/alarm.js', 'tools/lib/alarm.mjs', 'tools/lib/alarm-window.mjs', 'tools/alarm.mjs', 'tools/linh-vat-khung.py']) {
    const src = read(f);
    assert.doesNotMatch(src, /['"]gautruc['"]/, `${f}: còn danh sách mã chép tay`);
    assert.doesNotMatch(src, /['"]chuongtuyet['"]/, `${f}: còn danh sách nhạc chép tay`);
    assert.doesNotMatch(src, /tám con/i, `${f}: còn chữ "tám con" cứng`);
  }
  assert.match(read('tools/linh-vat-khung.py'), /danh-sach\.json/);
  assert.match(read('index.html'), /<script src="assets\/linh-vat\/danh-sach\.js" defer><\/script>/);
});

test('danh sách: tools/linh-vat-khung.py --kiem đọc danh sách từ json (không cần Playwright)', (t) => {
  const py = ['python3', 'python'].find((p) => spawnSync(p, ['-c', 'import json'], { encoding: 'utf8' }).status === 0);
  if (!py) return t.skip('không có Python');
  // cp1252 là bảng mã mặc định của Python trên Windows khi đầu ra đi vào ống: công cụ phải tự chuyển sang UTF-8 mới in được chữ Việt
  const env = { ...process.env, PYTHONIOENCODING: 'cp1252', PYTHONUTF8: '0' };
  const r = spawnSync(py, [path.join(ROOT, 'tools', 'linh-vat-khung.py'), '--kiem'], { encoding: 'utf8', cwd: ROOT, env });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /0 lỗi/);
  const d = spawnSync(py, [path.join(ROOT, 'tools', 'linh-vat', 'dung.py'), '--help'], { encoding: 'utf8', cwd: ROOT, env });
  assert.equal(d.status, 0, d.stdout + d.stderr);
  assert.match(d.stdout, /linh vật/);
});

// ---------- Lược đồ và thông báo lỗi ----------

test('lược đồ: mo-ta in mọi khoá của LUOC_DO, mọi lựa chọn, loài chọn sẵn, nhạc, tiếng kêu; --json hợp lệ', () => {
  const text = inMoTa(DS, { viDu: true });
  const rec = (o, pre = '') => Object.entries(o).forEach(([k, v]) => { assert.ok(text.includes(k), `mo-ta thiếu khoá ${pre}${k}`); if (v.t === 'o') rec(v.f, `${k}.`); if (v.v) for (const x of v.v) assert.ok(text.includes(x), `mo-ta thiếu giá trị ${k}=${x}`); });
  rec(LUOC_DO);
  for (const k of Object.keys(MAU_SAN)) assert.ok(text.includes(k), `mo-ta thiếu loài ${k}`);
  for (const n of maNhac(DS)) assert.ok(text.includes(n), `mo-ta thiếu nhạc ${n}`);
  for (const k of KIEU_TIENG) assert.ok(text.includes(k), `mo-ta thiếu kiểu tiếng ${k}`);
  for (const m of ['mo_vit', 'mo_nhon', 'voi', 'sung', 'cup', 'mai_rua', 'mat_na', 'gai', 'mu_len', 'kinh', 'bo_phan_rieng']) assert.ok(text.includes(m), m);
  assert.ok(!inMoTa(DS, { viDu: false }).includes('--- Ví dụ 1'));
  const r = chay(['mo-ta', '--json', '--vi-du']);
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.ok(j.luoc_do.tai.f.dang.chon.includes('nhon') && j.mau_san.cao && j.nhac.length === 8 && j.vi_du.length === VI_DU.length);
  assert.equal(luocDoJson(DS).luoc_do.mau.f.chinh.bat_buoc, true);
});

test('lược đồ: mọi ví dụ (ngắn, vừa, đầy đủ) và mọi loài chọn sẵn đều hợp lệ; ví dụ đầy đủ chạm mọi khoá', () => {
  for (const v of viDuHopLe(DS)) assert.deepEqual(v.loi, [], v.ten);
  const full = VI_DU[VI_DU.length - 1].mo_ta;
  for (const k of Object.keys(LUOC_DO)) if (k !== 'mau_san') assert.ok(k in full, `ví dụ đầy đủ thiếu khoá ${k}`);
  for (const [k, p] of Object.entries(MAU_SAN)) {
    const r = kiemMoTa({ ma: `t${k.replace(/_/g, "")}`, ten: 'Thử', loai: p.ten, ta: 'Mô tả thử đủ dài để qua kiểm tra.', mau_san: k }, CTX);
    assert.deepEqual(r.loi, [], k);
  }
});

test('lỗi: mỗi lỗi nói rõ khoá nào, sai gì, và giá trị gần đúng nhất hoặc lựa chọn', () => {
  const loi = (patch) => kiemMoTa({ ...MOT, ...patch }, CTX).loi.map((e) => e.chu);
  const co = (arr, ...mau) => mau.forEach((m) => assert.ok(arr.some((x) => x.includes(m)), `không có "${m}" trong ${JSON.stringify(arr)}`));
  co(loi({ tai: { dang: 'Nhọm' } }), 'tai.dang', 'Gần đúng nhất: "nhon"', 'Chọn một trong: nhon');
  // "mo vit" và "Mỏ Vịt" chuẩn hoá thành mo_vit: không lỗi
  assert.deepEqual(loi({ mom: { dang: 'mo vit' } }), []);
  assert.deepEqual(loi({ mom: { dang: 'Mỏ Vịt' } }), []);
  co(loi({ than: { rong: 3 } }), 'than.rong', 'ngoài khoảng 0.8–1.3', 'dùng 1.3');
  co(loi({ than: { cao: '0.1' } }), 'dùng 0.8');
  co(loi({ than: { rong: 'to' } }), 'than.rong', 'cần số');
  co(loi({ tay_ao: 1 }), 'tay_ao', 'khoá lạ', 'Gần đúng nhất: "tay"');
  co(loi({ tai: { co: 1, kich: 2 } }), 'tai.kich', 'khoá lạ');
  co(loi({ ma: 'con' }), 'ma', 'dành riêng');
  co(loi({ ma: 'ket' }), 'ma', 'đã có trong danh sách');
  co(loi({ ma: 'Cáo!' }), 'ma', '2–12 ký tự');
  co(loi({ ma: 'thu' }), 'dành riêng');
  co(loi({ mau_san: 'cap' }), 'mau_san', 'Gần đúng nhất: "cao"');
  co(loi({ nhan: 'a" onmouseover="x' }), 'nhan', 'không dùng ký tự');
  co(loi({ ten: 'Thử`x' }), 'ten', 'không dùng ký tự');
  co(loi({ nhac: 'lonton2' }), 'nhac', 'Gần đúng nhất: "lonton"');
  co(loi({ keu: 'zzz' }), 'keu', 'mã con có sẵn');
  co(loi({ keu: { kieu: 'tu', cao: 5 } }), 'keu.cao', 'ngoài khoảng 200–2400', 'dùng 200');
  co(loi({ mau: { chinh: 'xanhh_la' } }), 'mau.chinh', 'Gần đúng nhất: "xanh_la"');
  co(loi({ mau: { chinh: '#12' } }), 'mau.chinh', '#rrggbb');
  co(loi({ ta: 'ngắn' }), 'ta', 'cần 10–160');
  co(loi({ hoa_van: ['dom', 'sooc'] }), 'hoa_van[1]', 'Gần đúng nhất: "soc"');
  co(loi({ hoa_van: 5 }), 'hoa_van', 'danh sách');
  assert.deepEqual(loi({ hoa_van: 'dom', tai: 'nhon', mau: '#ee8230', mau_san: undefined }), loi({ hoa_van: ['dom'], tai: { dang: 'nhon' }, mau: { chinh: '#ee8230' }, mau_san: undefined }), 'viết gọn được hiểu');
  assert.ok(kiemMoTa({ ...MOT, hoa_van: 'dom', tai: 'nhon' }, CTX).canhBao.some((c) => c.startsWith('tai: viết gọn')));
  co(loi({ phu_kien: ['mu'] }), 'phu_kien[0]', 'mu_len');
  co(loi({ canh: 'sa mac' }), 'canh', 'Chọn một trong: dong');
  co(kiemMoTa({ ten: 'A' }, CTX).loai ? [] : kiemMoTa({ ten: 'A' }, CTX).loi.map((e) => e.chu), 'bắt buộc nhưng thiếu');
  co(kiemMoTa([], CTX).loi.map((e) => e.chu), 'đối tượng JSON');
  // nhiều lỗi báo một lượt, không dừng ở lỗi đầu
  assert.ok(loi({ tai: { dang: 'x' }, mat: { dang: 'y' }, mom: { dang: 'z' } }).length >= 3);
  // chuẩn hoá chữ: không dấu, gạch dưới
  assert.equal(chuanKhoa(' Mỏ  Vịt '), 'mo_vit');
  assert.equal(gan('nhoon', ['nhon', 'tron']), 'nhon');
  assert.equal(gan('qqqqqqqq', ['nhon', 'tron']), null);
  assert.deepEqual(tronSau({ a: { b: 1, c: 2 }, d: [1] }, { a: { b: 9 }, d: [2] }), { a: { b: 9, c: 2 }, d: [2] });
});

test('lỗi: kiemMoTa không bao giờ ném lỗi với đầu vào bậy, chỉ trả danh sách lỗi', () => {
  for (const bad of [null, undefined, 1, 'x', [], [1], { ma: 1 }, { ma: {} }, { mau: 3 }, { mau: [] }, { tai: 'a' }, { than: null }, { bo_phan_rieng: 5 }, { keu: 3 }, { hoa_van: [1, {}] }]) {
    const r = kiemMoTa(bad, CTX);
    assert.ok(Array.isArray(r.loi) && r.loi.length > 0, JSON.stringify(bad));
    for (const e of r.loi) assert.equal(typeof e.chu, 'string');
  }
  const r = chay(['tao', '-'], '{ không phải json');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /không đọc được JSON/);
  const r2 = chay(['tao', '-', '--json'], JSON.stringify({ ma: 'x', tai: { dang: 'nhoon' } }));
  assert.equal(r2.status, 1);
  const j = JSON.parse(r2.stdout);
  assert.equal(j.ok, false);
  assert.ok(j.loi.some((e) => e.duong === 'tai.dang' && e.goi === 'nhon'));
  assert.equal(chay(['tao']).status, 2);
  assert.equal(chay(['lenh-la']).status, 2);
  assert.equal(chay(['help']).status, 0);
  assert.match(chay([]).stdout, /mo-ta \[--vi-du\]/);
});

// ---------- SVG riêng bị kiểm chặt ----------

test('bo_phan_rieng: SVG độc bị từ chối với lý do rõ; SVG tốt được viết lại sạch và ổn định', () => {
  const xau = {
    '<script>alert(1)</script>': 'không được phép',
    '<SCRIPT>alert(1)</SCRIPT>': 'không được phép',
    '<path d="M0 0" onload="x()"/>': 'sự kiện',
    '<path d="M0 0" onclick="x()"/>': 'sự kiện',
    '<path d="M0 0" href="http://x"/>': 'không được phép trên <path>',
    '<a href="#x"><path d="M0 0"/></a>': 'không được phép',
    '<image href="x.png"/>': 'không được phép',
    '<use href="#x"/>': 'không được phép',
    '<foreignObject><div/></foreignObject>': 'không được phép',
    '<path d="M0 0" style="fill:url(http://x)"/>': 'style',
    '<path d="M0 0" fill="url(#x)"/>': 'không hợp lệ',
    '<path d="M0 0" fill="javascript:alert(1)"/>': 'không hợp lệ',
    '<circle r="5" fill="chinh">&lt;</circle>': 'phải tự đóng',
    '<path d="M0 0&#x41;"/>': '< > &',
    '<path d="M0 0" fill="chinh"/><!-- x -->': 'chú thích',
    '<![CDATA[x]]>': 'chú thích',
    'chữ trần': 'chỉ gồm thẻ',
    '<path d="L0 0"/>': 'bắt đầu bằng M',
    '<path d="M0 0 Z evil"/>': 'không phải lệnh hay số',
    '<path d="M0 0 L9999 0"/>': 'ngoài khoảng',
    '<circle cx="0" cy="0" r="-3"/>': 'không âm',
    '<circle cx="a" cy="0" r="3"/>': 'cần một số',
    '<path/>': 'thiếu d',
    '<path d="M0 0"': 'chưa đóng',
    '<g><path d="M0 0"/>': 'chưa đóng',
    '</g>': 'không khớp',
    '<path d="M0 0" fill="chinh" fill="phu"/>': 'lặp lại',
    '<path d="M0 0" transform="matrix(1 0 0 1 0 0)"/>': 'transform',
    '<path d="M0 0" transform="translate(1 1) url(x)"/>': 'transform',
    '<path d="M0 0" stroke-linecap="evil"/>': 'stroke-linecap',
    '': 'rỗng',
    '   ': 'rỗng',
  };
  for (const [s, loi] of Object.entries(xau)) {
    const r = lamSachBoPhan(s, 'bo_phan_rieng.tai');
    assert.ok(r.loi.length > 0, `phải từ chối: ${s}`);
    assert.ok(r.loi.some((e) => e.mot.includes(loi) || e.mot.toLowerCase().includes(loi)), `lý do "${loi}" cho ${s}: ${JSON.stringify(r.loi)}`);
    assert.equal(r.svg, '');
  }
  assert.ok(lamSachBoPhan(5).loi.length > 0);
  assert.ok(lamSachBoPhan('x'.repeat(7000)).loi.some((e) => e.mot.includes('tối đa 6000')));
  assert.ok(lamSachBoPhan(`<g>${'<path d="M0 0L1 1"/>'.repeat(41)}</g>`).loi.some((e) => e.mot.includes('quá 40')));
  assert.ok(lamSachBoPhan('<g><g><g><g><g><path d="M0 0"/></g></g></g></g></g>').loi.some((e) => e.mot.includes('lồng quá')));
  assert.ok(lamSachBoPhan(`<path d="M0 0${' L1 1'.repeat(600)}"/>`).loi.some((e) => e.mot.includes('tối đa 2000')));
  const tot = '<g transform="translate(5 5) rotate(10)"><path d="M0 0C10 10 20 10 30 0z" fill="chinh-d" stroke="vien" stroke-width="3" stroke-linecap="round"/><circle cx="4" cy="4" r="3" fill="#FFF"/><ellipse cx="1" cy="1" rx="2" ry="3" fill="nhan-l" opacity=".5"/><line x1="0" y1="0" x2="5" y2="5" stroke="bung"/><rect x="1" y="1" width="4" height="4" rx="1" fill="none"/><polygon points="0,0 5,0 5,5" fill="phu"/></g>';
  const r = lamSachBoPhan(tot);
  assert.deepEqual(r.loi, []);
  assert.ok(!/(script|href|url\(|on[a-z]+=|style|&)/i.test(r.svg));
  assert.equal(lamSachBoPhan(r.svg).svg, r.svg, 'viết lại ổn định (idempotent)');
  const C = bangMau({ chinh: '#ee8230' });
  const sv = bienBoPhan(r.svg, C);
  assert.ok(sv.includes(`fill="${C.chinhD}"`) && sv.includes(`fill="${C.nhanL}"`) && sv.includes(`stroke="${C.vien}"`) && !/fill="(chinh|nhan|phu)/.test(sv));
  // qua kiemMoTa: lỗi mang đường dẫn bo_phan_rieng.<bộ phận>
  const e = kiemMoTa({ ...MOT, bo_phan_rieng: { tai: '<script>alert(1)</script>', duoi: '<path d="M0 0L1 1" fill="chinh"/>', ngua: '<path d="M0 0"/>' } }, CTX).loi.map((x) => x.chu);
  assert.ok(e.some((x) => x.startsWith('bo_phan_rieng.tai:') && x.includes('script')));
  assert.ok(e.some((x) => x.startsWith('bo_phan_rieng.ngua:') && x.includes('bộ phận không có')));
  assert.ok(!e.some((x) => x.startsWith('bo_phan_rieng.duoi')));
});

test('bo_phan_rieng: đoạn tốt thay đúng bộ phận trong hình sinh ra, SVG xuất ra không có gì ngoài danh sách cho phép', () => {
  const mo = { ...MOT, ma: 'riengx', bo_phan_rieng: { duoi: '<path d="M0 4C18 0 30 -10 34 -26" fill="none" stroke="vien" stroke-width="12" stroke-linecap="round"/>', mat: '<circle r="9" fill="mat"/>', phu_kien: '<circle cx="200" cy="120" r="8" fill="nhan"/>' } };
  const r = kiemMoTa(mo, CTX);
  assert.deepEqual(r.loi, []);
  const h = sinhHinh(r.mt);
  assert.ok(h.svg.includes('stroke-width="12"'));
  assert.ok(!/<(script|style|image|a|foreignObject)\b/i.test(h.svg) && !/\bon[a-z]+=/i.test(h.svg));
  assert.deepEqual([...new Set([...h.svg.matchAll(/<([a-zA-Z]+)/g)].map((m) => m[1]))].sort(), ['circle', 'clipPath', 'defs', 'ellipse', 'g', 'linearGradient', 'path', 'rect', 'stop', 'svg', 'use'].filter((t) => new Set([...h.svg.matchAll(/<([a-zA-Z]+)/g)].map((m) => m[1])).has(t)));
});

// ---------- Sinh lại đúng từng byte, cổng kiểm tĩnh, bo ----------

test('sinh: cùng mô tả cho ra đúng từng byte (hình, CSS, tiếng kêu, mô tả chuẩn, danh sách), qua hai thư mục khác nhau', () => {
  const g1 = goc(); const g2 = goc();
  try {
    for (const g of [g1, g2]) {
      const r = taoNhanh({ ...MOT, keu: { kieu: 'chiu', cao: 1100 } }, g);
      assert.ok(r.ok, JSON.stringify(r.loi));
    }
    for (const rel of ['assets/linh-vat/hinh/cao.js', 'assets/linh-vat/hinh/cao.css', 'assets/linh-vat/mo-ta/cao.json', 'assets/linh-vat/keu/keu-cao.wav', 'assets/linh-vat/danh-sach.json', 'assets/linh-vat/danh-sach.js']) {
      assert.ok(bytes(g1, rel).equals(bytes(g2, rel)), rel);
    }
    // chạy lại trên chính thư mục đó: không đổi byte nào (và ghi đè được con xuong cùng mã)
    const truoc = cay(g1).map((f) => [f, bytes(g1, f).toString('base64')]);
    const lai = taoNhanh(JSON.parse(bytes(g1, 'assets/linh-vat/mo-ta/cao.json')), g1);
    assert.ok(lai.ok, JSON.stringify(lai.loi));
    assert.deepEqual(cay(g1).map((f) => [f, bytes(g1, f).toString('base64')]), truoc);
    assert.equal(docDs(g1).con.filter((c) => c.ma === 'cao').length, 1, 'không thêm trùng');
    // mô tả chuẩn hoá nạp lại cho ra cùng mô tả
    const chuan = JSON.parse(bytes(g1, 'assets/linh-vat/mo-ta/cao.json'));
    assert.deepEqual(kiemMoTa(chuan, { ...CTX, con: docDs(g1).con.map((c) => c.ma), choGhiDe: true }).loi, []);
    // sinhHinh thuần: gọi nhiều lần giống nhau
    const mt = kiemMoTa(MOT, CTX).mt;
    assert.equal(sinhHinh(mt).js, sinhHinh(mt).js);
    assert.equal(sinhHinh(mt).css, sinhHinh(mt).css);
  } finally { xoa(g1); xoa(g2); }
});

test('sinh: thư mục thử (--ra) không đụng sản phẩm; kho này không có tệp thừa', () => {
  const truoc = fs.readFileSync(path.join(ROOT, 'assets/linh-vat/danh-sach.json'), 'utf8');
  const g = goc();
  try {
    assert.ok(taoNhanh(MOT, g).ok);
    assert.equal(fs.readFileSync(path.join(ROOT, 'assets/linh-vat/danh-sach.json'), 'utf8'), truoc);
    assert.ok(!fs.existsSync(path.join(ROOT, 'assets/linh-vat/hinh/cao.js')));
    assert.ok(docDs(g).con.some((c) => c.ma === 'cao'));
    assert.ok(docDs(g).con.length === DS.con.length + 1);
  } finally { xoa(g); }
});

test('cổng tĩnh: tám con vẽ tay và mọi con sinh đều qua; mọi loài chọn sẵn, mọi cảnh, mọi kiểu tiếng ra con hợp lệ', () => {
  for (const c of DS.con) {
    const bad = kiemTinh(ROOT, c, DS).filter((k) => !k.ok && !k.canh);
    assert.deepEqual(bad.map((k) => `${c.ma}: ${k.ten}: ${k.mot}`), []);
  }
  const g = goc();
  try {
    const cacCanh = ['dong', 'rung', 'ao', 'tuyet', 'dem', 'bien'];
    let i = 0;
    for (const k of Object.keys(MAU_SAN)) {
      const ma = `p${k.replace(/_/g, "")}`;
      const r = taoNhanh({ ma, ten: 'Thử', loai: MAU_SAN[k].ten, ta: 'Mô tả thử đủ dài để qua kiểm tra.', mau_san: k, canh: cacCanh[i % 6], keu: { kieu: KIEU_TIENG[i % 6], cao: 500 + i * 100 } }, g);
      assert.ok(r.ok, JSON.stringify(r.loi));
      i += 1;
      const ds = docDs(g);
      const bad = kiemTinh(g, ds.con.find((c) => c.ma === ma), ds).filter((x) => !x.ok && !x.canh);
      assert.deepEqual(bad.map((x) => `${ma}: ${x.ten}: ${x.mot}`), []);
    }
    // mọi bộ phận, hoa văn, phụ kiện cùng lúc
    const r = taoNhanh({ ma: 'dayđu', ten: 'Đủ', loai: 'thử mọi thứ', ta: 'Thử mọi bộ phận cùng lúc để bắt lỗi dựng.', mau: { chinh: 'cam' }, than: { dang: 'bau' }, dau: { dang: 'nhon' }, tai: { dang: 'dai' }, mat: { dang: 'to' }, mom: { dang: 'voi' }, duoi: { dang: 'xu' }, tay: { dang: 'canh' }, chan: { dang: 'vit' }, hoa_van: ['dom', 'soc', 'bung_sang', 'mat_na', 'mai_rua', 'gai'], phu_kien: ['khan', 'no', 'mu_len', 'hoa', 'kinh', 'la'] }, g);
    assert.ok(r.ok, JSON.stringify(r.loi));
    assert.ok(r.canhBao.some((c) => c.includes('mu_len')), 'cảnh báo mũ che tai dài');
    const ds = docDs(g);
    assert.deepEqual(kiemTinh(g, ds.con.find((c) => c.ma === 'daydu'), ds).filter((x) => !x.ok && !x.canh), []);
  } finally { xoa(g); }
});

test('cổng tĩnh: sửa tay hay làm hỏng tệp thì kiem bắt đúng chỗ', () => {
  const g = goc();
  try {
    assert.ok(taoNhanh(MOT, g).ok);
    const f = (n) => path.join(g, 'assets/linh-vat/hinh', `cao.${n}`);
    const js0 = fs.readFileSync(f('js'), 'utf8'); const css0 = fs.readFileSync(f('css'), 'utf8');
    const loi = (id) => { const ds = docDs(g); return kiemTinh(g, ds.con.find((c) => c.ma === 'cao'), ds).filter((k) => !k.ok && !k.canh).map((k) => k.id); };
    assert.deepEqual(loi(), []);
    const thu = (jsMoi, cssMoi, mong) => {
      fs.writeFileSync(f('js'), jsMoi ?? js0); fs.writeFileSync(f('css'), cssMoi ?? css0);
      const l = loi();
      for (const m of mong) assert.ok(l.includes(m), `mong ${m}, có ${l}`);
      fs.writeFileSync(f('js'), js0); fs.writeFileSync(f('css'), css0);
    };
    thu(null, `@import url("x.css");\n${css0}`, ['an_toan', 'tien_to']);
    thu(null, `${css0}\n.nhip .x{color:red}`, ['tien_to', 'sinh_lai']);
    thu(null, `${css0}\n@keyframes khac{50%{opacity:0}}`, ['tien_to']);
    thu(null, css0.replace(/\.cao\[data-s=hop\]/g, '.cao[data-s=hopp]'), ['du_dang', 'hop_052', 'sinh_lai']);
    thu(null, css0.replace(/\.cao\[data-s=ring\]/g, '.cao[data-s=ringg]'), ['du_dang']);
    thu(null, css0.replace('.52s', '.6s'), ['hop_052']);
    thu(js0.replace('<g class=\\"canh\\">', '<g class=\\"canhx\\">'), null, ['du_lop', 'sinh_lai']);
    thu(js0.replace('aria-label=\\"Lửa, chú cáo đỏ\\"', 'aria-label=\\"Khác\\"'), null, ['nhan']);
    thu(js0.replace('<svg class=\\"thu cao\\"', '<svg class=\\"thu khac\\"'), null, ['tien_to']);
    thu(js0.replace('id=\\"cao-', 'id=\\"x-'), null, ['tien_to']);
    thu(js0.replace('<defs>', '<defs><script>alert(1)</script>'), null, ['an_toan']);
    thu(js0.replace('<g class=\\"canh\\">', '<g class=\\"canh\\" onload=\\"x()\\">'), null, ['an_toan']);
    thu(js0.replace('<defs>', '<defs><use href=\\"http://x/y#z\\"/>'), null, ['an_toan']);
    thu(js0.replace('<g class=\\"canh\\">', '<g class=\\"canh\\" fill=\\"url(http://x)\\">'), null, ['an_toan']);
    thu(null, `${css0}\n/*${'x'.repeat(45000)}*/`, ['dung_luong']);
    thu(null, css0.replace(/\.cao\[data-s=ring\] \.nen\{animation:[^;}]*\}/, '.cao[data-s=ring] .nen{animation:cao-r-nen 2s linear infinite}'), ['ring_theo_phach']);
    fs.rmSync(f('css'));
    assert.ok(loi().includes('tep'));
    fs.writeFileSync(f('css'), css0);
    fs.rmSync(path.join(g, 'assets/linh-vat/keu/keu-cao.wav'));
    assert.ok(loi().includes('danh_sach'));
  } finally { xoa(g); }
});

test('cổng tĩnh: bộ phân tích CSS và dáng phủ', () => {
  const p = phanTichCss('/* c */ .a .b, .a:hover{x:y} @media (a){.a .c{z:1}} @keyframes a-k{0%{a:b}50%{c:d}}');
  assert.deepEqual(p.rules.map((r) => r.chon), [['.a .b', '.a:hover'], ['.a .c']]);
  assert.deepEqual(p.keyframes.map((k) => k.ten), ['a-k']);
  assert.deepEqual([...dangPhu(['.x[data-s=idle] .y', '.x[data-s^=s]', '.x[data-s="hop"]', '.x[data-s$=ld]'])].sort(), ['held', 'hop', 'idle', 'sleep', 'snooze'].sort());
  assert.ok(docSvg(path.join(ROOT, 'assets/linh-vat/hinh/ket.js'), 'ket').startsWith('<svg class="thu ket"'));
  assert.equal(docSvg(path.join(ROOT, 'assets/linh-vat/hinh/ket.js'), 'khac'), null);
});

test('bo: gỡ sạch con do công cụ tạo (tệp, mục danh sách, khung), trả đúng như trước; từ chối con vẽ tay và con đầu', () => {
  const g = goc();
  try {
    const dau = taoNhanh({ ...MOT, ma: 'truoc', mau_san: 'rua' }, g);
    assert.ok(dau.ok);
    const truoc = cay(g).map((f) => [f, bytes(g, f).toString('base64')]);
    const r = taoNhanh({ ...MOT, keu: { kieu: 'meo', cao: 900 } }, g);
    assert.ok(r.ok);
    assert.ok(cay(g).length > truoc.length);
    // giả lập khung báo thức đã dựng để kiểm bo dọn cả khung (không cần Chromium)
    const kd = path.join(g, 'assets/bao-thuc/khung'); fs.mkdirSync(kd, { recursive: true });
    const khung = '{\n "v": 1,\n "con": {\n  "truoc": {\n   "nhac": "x"\n  },\n  "cao": {\n   "nhac": "y",\n   "dang": {}\n  }\n },\n "fps": {}\n}';
    const tr2 = '{\n "v": 1,\n "con": {\n  "truoc": {\n   "nhac": "x"\n  }\n },\n "fps": {}\n}';
    fs.writeFileSync(path.join(kd, 'khung.json'), khung);
    for (const p of ['ring', 'sleep', 'cheer', 'snooze']) fs.writeFileSync(path.join(kd, `cao-${p}.png`), 'x');
    const b = bo('cao', { goc: g });
    assert.ok(b.ok, JSON.stringify(b));
    assert.ok(!fs.existsSync(path.join(g, 'assets/linh-vat/hinh/cao.js')) && !fs.existsSync(path.join(g, 'assets/linh-vat/keu/keu-cao.wav')) && !fs.existsSync(path.join(kd, 'cao-ring.png')));
    assert.ok(!docDs(g).con.some((c) => c.ma === 'cao'));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(kd, 'khung.json'), 'utf8')).con, { truoc: { nhac: 'x' } });
    assert.equal(fs.readFileSync(path.join(kd, 'khung.json'), 'utf8'), tr2, 'khung.json còn đúng như trước (chỉ bỏ khối của con)');
    fs.rmSync(kd, { recursive: true });
    assert.deepEqual(cay(g).map((f) => [f, bytes(g, f).toString('base64')]), truoc, 'sau bo, thư mục như trước khi tạo');
    assert.equal(bo('cao', { goc: g }).ok, false);
    assert.match(bo('ket', { goc: g }).loi, /vẽ tay/);
    assert.match(bo('mun', { goc: g }).loi, /vẽ tay/);
    assert.match(bo('khongco', { goc: g }).loi, /không có con/);
    // con xuong đứng đầu danh sách (mặc định) không gỡ được: giả lập bằng danh sách mà con đầu là xuong
    const ds = docDs(g); ds.con[0] = { ...ds.con[0], kieu: 'xuong' };
    fs.writeFileSync(path.join(g, 'assets/linh-vat/danh-sach.json'), dinhDangDs(ds));
    assert.match(bo(ds.con[0].ma, { goc: g }).loi, /con đầu danh sách/);
  } finally { xoa(g); }
});

test('tao: không ghi đè con vẽ tay; con xuong cùng mã chỉ ghi đè khi cùng kiểu; lỗi thì chưa ghi gì', () => {
  const g = goc();
  try {
    const truoc = cay(g);
    const r = taoNhanh({ ...MOT, ma: 'ket' }, g);
    assert.equal(r.ok, false);
    assert.ok(r.loi.some((e) => e.chu.includes('vẽ tay')) || r.loi.some((e) => e.chu.includes('đã có trong danh sách')));
    const r2 = taoNhanh({ ...MOT, tai: { dang: 'sai' } }, g);
    assert.equal(r2.ok, false);
    assert.deepEqual(cay(g), truoc, 'mô tả sai thì chưa ghi gì');
  } finally { xoa(g); }
});

test('CLI: tao đọc tệp và stdin, --json cho kết quả máy đọc được, kiem --tinh báo rõ phần chưa kiểm, bo qua --ra', () => {
  const g = goc();
  try {
    const f = path.join(g, 'mo.json');
    fs.writeFileSync(f, JSON.stringify(MOT));
    const r = chay(['tao', f, '--ra', g, '--khong-khung', '--khong-anh', '--khong-kiem', '--json']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(j.ok, true); assert.equal(j.ma, 'cao');
    assert.ok(j.tep.some((t) => t.tep === 'assets/linh-vat/hinh/cao.js'));
    const k = chay(['kiem', 'cao', '--ra', g, '--tinh', '--json']);
    assert.equal(k.status, 0, k.stdout + k.stderr);
    const kj = JSON.parse(k.stdout);
    assert.equal(kj.ok, true);
    assert.ok(kj.chua_kiem.some((x) => x.includes('--tinh')));
    assert.ok(kj.con[0].kiem.some((x) => x.id === 'sinh_lai' && x.ok));
    const kt = chay(['kiem', 'cao', '--ra', g, '--tinh']);
    assert.match(kt.stdout, /chưa kiểm/);
    fs.appendFileSync(path.join(g, 'assets/linh-vat/hinh/cao.css'), '\n.khac .x{a:b}');
    const kh = chay(['kiem', 'cao', '--ra', g, '--tinh']);
    assert.equal(kh.status, 1);
    assert.match(kh.stdout, /✘/);
    const b = chay(['bo', 'cao', '--ra', g]);
    assert.equal(b.status, 0, b.stdout + b.stderr);
    const b2 = chay(['bo', 'ket', '--ra', g]);
    assert.equal(b2.status, 1);
    assert.match(b2.stderr, /vẽ tay/);
    const sx = chay(['xem', 'khong-co', '--ra', g]);
    assert.equal(sx.status, 1);
  } finally { xoa(g); }
});

test('không có Chromium: tao vẫn sinh hình và kiểm tĩnh, nói rõ phần chưa dựng khung, chưa kiểm, chưa có ảnh', () => {
  const g = goc();
  try {
    const f = path.join(g, 'mo.json');
    fs.writeFileSync(f, JSON.stringify(MOT));
    const env = { ...process.env, NHIP_KHONG_TRINH_DUYET: '1' };
    const r = spawnSync(process.execPath, [CLI, 'tao', f, '--ra', g], { encoding: 'utf8', env, cwd: ROOT });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /chưa dựng khung báo thức: đã tắt bằng NHIP_KHONG_TRINH_DUYET/);
    assert.match(r.stdout, /chưa kiểm: phần dựng thật \(cần Chromium\)/);
    assert.match(r.stdout, /chưa dựng ảnh xem/);
    assert.ok(fs.existsSync(path.join(g, 'assets/linh-vat/hinh/cao.js')));
    const j = JSON.parse(spawnSync(process.execPath, [CLI, 'tao', f, '--ra', g, '--json'], { encoding: 'utf8', env, cwd: ROOT }).stdout);
    assert.equal(j.ok, true); assert.equal(j.khung.dung, false); assert.equal(j.anh.dung, false);
    assert.ok(j.kiem.chua_kiem.length >= 1 && j.kiem.ket_qua.every((k) => k.ok || k.canh));
  } finally { xoa(g); }
});

// ---------- Màu, tiếng ----------

test('màu: bảng màu theo vai tự tính đậm nhạt, viền đủ sáng để thấy trên nền tối, nhận tên màu và mã hex', () => {
  const C = bangMau({ chinh: '#ee8230' });
  for (const k of ['chinh', 'phu', 'bung', 'nhan', 'vien', 'ma', 'mat', 'la']) {
    assert.match(C[k], /^#[0-9a-f]{6}$/); assert.match(C[`${k}D`], /^#[0-9a-f]{6}$/); assert.match(C[`${k}L`], /^#[0-9a-f]{6}$/);
  }
  assert.ok(sang(parseMau(C.chinhD)) < sang(parseMau(C.chinh)) && sang(parseMau(C.chinhL)) > sang(parseMau(C.chinh)));
  for (const m of ['#ee8230', '#a9bdd8', '#2f2a3a', '#fbf7ef', '#8fd16f', '#000000', '#ffffff']) {
    const v = bangMau({ chinh: m }).vien;
    assert.ok(sang(parseMau(v)) >= 0.06 - 1e-9 || m === '#ffffff', `${m}: viền ${v} quá tối cho nền tối`);
    assert.ok(sang(parseMau(v)) <= 0.5, `${m}: viền ${v} quá sáng cho nền sáng`);
  }
  assert.equal(bangMau({ chinh: '#ee8230', vien: '#102030' }).vien, '#102030', 'màu người dùng đặt thì giữ nguyên');
  assert.deepEqual(bangMau({ chinh: '#abc' }), bangMau({ chinh: '#abc' }));
  assert.equal(kiemMoTa({ ...MOT, mau_san: undefined, mau: { chinh: 'Xanh Lá' } }, CTX).mt?.mau.chinh ?? 'loi', '#62b957');
});

test('tiếng kêu: sáu kiểu cho WAV hợp lệ, tất định, khác nhau, không rỗng; tao ghi đúng tệp và danh sách trỏ tới nó', () => {
  const seen = new Set();
  for (const kieu of KIEU_TIENG) {
    const a = dungTieng({ kieu, cao: 900 }); const b = dungTieng({ kieu, cao: 900 });
    assert.ok(a.equals(b), `${kieu} tất định`);
    assert.equal(a.toString('latin1', 0, 4), 'RIFF'); assert.equal(a.toString('latin1', 8, 12), 'WAVE');
    assert.equal(a.readUInt32LE(40), a.length - 44);
    assert.equal(a.readUInt32LE(24), 22050);
    assert.ok(a.length > 8000 && a.length < 80000, `${kieu} ${a.length} byte`);
    let pk = 0; for (let i = 44; i < a.length; i += 2) pk = Math.max(pk, Math.abs(a.readInt16LE(i)));
    assert.ok(pk > 15000 && pk <= 32767, `${kieu} biên độ ${pk}`);
    seen.add(a.toString('base64'));
  }
  assert.equal(seen.size, 6, 'mỗi kiểu một tiếng');
  assert.ok(!dungTieng({ kieu: 'chiu', cao: 500 }).equals(dungTieng({ kieu: 'chiu', cao: 1500 })));
  const g = goc();
  try {
    assert.ok(taoNhanh({ ...MOT, keu: { kieu: 'gru', cao: 300 } }, g).ok);
    assert.equal(docDs(g).con.find((c) => c.ma === 'cao').keu, 'keu-cao.wav');
    assert.ok(bytes(g, 'assets/linh-vat/keu/keu-cao.wav').equals(dungTieng({ kieu: 'gru', cao: 300 })));
    assert.ok(taoNhanh({ ...MOT, ma: 'cao2', keu: 'ket' }, g).ok);
    assert.equal(docDs(g).con.find((c) => c.ma === 'cao2').keu, 'keu-ket.mp3', 'dùng lại tiếng có sẵn');
    assert.ok(!fs.existsSync(path.join(g, 'assets/linh-vat/keu/keu-cao2.wav')));
  } finally { xoa(g); }
});

// ---------- Gói phát hành ----------

test('gói: công cụ tạo linh vật không vào gói (DEV_ONLY); danh-sach.js, danh-sach.json và tools/lib/linh-vat-ds.mjs thì có', async () => {
  const { collect } = await imp('tools/package.mjs');
  const files = collect(ROOT);
  for (const bad of ['tools/linh-vat.mjs', 'tools/linh-vat/dung.py', 'tools/linh-vat/sinh.mjs', 'tools/linh-vat/tao.mjs', 'tools/linh-vat-khung.py']) {
    assert.ok(fs.existsSync(path.join(ROOT, bad)), `${bad} có trong kho`);
    assert.ok(!files.includes(bad), `${bad} không được vào gói`);
  }
  assert.ok(!files.some((f) => f.startsWith('tools/linh-vat/')));
  for (const ok of ['assets/linh-vat/danh-sach.js', 'assets/linh-vat/danh-sach.json', 'tools/lib/linh-vat-ds.mjs', 'tools/lib/alarm.mjs']) assert.ok(files.includes(ok), `${ok} phải có trong gói`);
  const ds = read('tools/lib/linh-vat-ds.mjs');
  assert.deepEqual([...ds.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]).sort(), ['node:fs', 'node:path', 'node:url'], 'tools/lib/linh-vat-ds.mjs chỉ dùng thư viện có sẵn của Node');
});

test('khuôn: dựng không dependency (chỉ thư viện Node), không mạng, tên tệp không phạm tên thiết bị Windows', () => {
  const dir = path.join(ROOT, 'tools', 'linh-vat');
  for (const f of fs.readdirSync(dir)) {
    assert.doesNotMatch(f, /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i, f);
    if (!f.endsWith('.mjs')) continue;
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(/^import .* from '([^']+)'/gm)) assert.ok(m[1].startsWith('node:') || m[1].startsWith('./') || m[1].startsWith('../'), `${f}: import ${m[1]}`);
    assert.doesNotMatch(src, /\b(fetch|http\.request|https\.request|XMLHttpRequest)\s*\(|from 'node:https?'|require\(/, `${f}: không dùng mạng, không require`);
  }
});

// ---------- Dựng thật (tuỳ chọn) ----------

test('dựng thật: tao dựng khung báo thức và ảnh xem, kiem đo bằng Chromium (chạy khi đặt LINH_VAT_DONG=1)', (t) => {
  if (process.env.LINH_VAT_DONG !== '1') return t.skip('đặt LINH_VAT_DONG=1 để chạy phần dựng thật');
  const td = trinhDuyet();
  if (!td.py) return t.skip(`không có Chromium: ${td.vi}`);
  const g = goc();
  try {
    const f = path.join(g, 'mo.json');
    fs.writeFileSync(f, JSON.stringify({ ...MOT, ma: 'voi', mau_san: 'voi', phu_kien: ['hoa'] }));
    const r = chay(['tao', f, '--ra', g, '--json']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(j.ok, true);
    assert.equal(j.khung.dung, true);
    assert.ok(j.anh.dung && fs.existsSync(j.anh.tuyet_doi));
    assert.equal(fs.readFileSync(j.anh.tuyet_doi).subarray(1, 4).toString(), 'PNG');
    assert.ok(j.kiem.ket_qua.length >= 24 && j.kiem.ket_qua.every((k) => k.ok || k.canh), JSON.stringify(j.kiem.ket_qua.filter((k) => !k.ok)));
    for (const p of ['ring', 'sleep', 'cheer', 'snooze']) assert.ok(fs.existsSync(path.join(g, `assets/bao-thuc/khung/voi-${p}.png`)), p);
    assert.equal(JSON.parse(fs.readFileSync(path.join(g, 'assets/bao-thuc/khung/khung.json'), 'utf8')).con.voi.dang.ring.khep <= 3, true);
  } finally { xoa(g); }
});

test('mau_san: rùa chọn sẵn mai thấy rõ; mô tả rùa đầu to thân hẹp bị cảnh báo; loài mới (cáo tuyết, mèo, thỏ, ếch) có đủ', () => {
  for (const k of ['cao_tuyet', 'meo', 'tho', 'ech', 'rua']) assert.ok(MAU_SAN[k], k);
  const dep = kiemMoTa({ ...MOT, ma: 'rua1', mau_san: 'rua' }, CTX);
  assert.deepEqual(dep.loi, []);
  assert.ok(!dep.canhBao.some((c) => /mai rùa/.test(c)), 'rùa chọn sẵn không bị cảnh báo');
  const xau = kiemMoTa({ ...MOT, ma: 'rua2', mau_san: 'rua', than: { rong: 1 }, dau: { co: 1.1 } }, CTX);
  assert.ok(xau.canhBao.some((c) => /mai rùa/.test(c) && /than\.rong 1\.25/.test(c)));
});
