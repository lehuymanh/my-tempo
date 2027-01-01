/** Kiểm thử xem trước linh vật (tấm khung, biến --b) và dáng đi theo loài (bảng DANG_DI, đi tuần, CSS từng con). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const { loadDomain, plain } = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'domain-loader.mjs')).href);
const LV = loadDomain(['js/core/namespace.js', 'assets/linh-vat/danh-sach.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/store.js', 'js/domain/linh-vat.js'], { root: ROOT }).linhVat;
const DS = JSON.parse(read('assets/linh-vat/danh-sach.json'));
const MA = DS.con.map((c) => c.ma);
const boChuThich = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

/** Rộng, cao của PNG (IHDR). */
function coPng(rel) {
  const b = fs.readFileSync(path.join(ROOT, rel));
  return { rong: b.readUInt32BE(16), cao: b.readUInt32BE(20) };
}

// ---------- Xem trước ----------

test('xem trước báo thức: một ô của tấm khung luôn vuông với mọi con, dù tấm có bao nhiêu hàng', () => {
  const css = boChuThich(read('css/bao-thuc.css'));
  const khoi = /\.al-stage__art\s*\{([^}]*)\}/.exec(css)[1];
  assert.match(khoi, /aspect-ratio:\s*1\b/);
  const co = /\/\s*([\d.]+)%\s+(auto|[\d.]+%)/.exec(khoi);
  assert.ok(co, 'background có cỡ');
  const soHang = new Set();
  const { cols, px } = JSON.parse(read('assets/bao-thuc/khung/khung.json'));
  for (const ma of MA) {
    const { rong, cao } = coPng(`assets/bao-thuc/khung/${ma}-ring.png`);
    assert.equal(rong, cols * px, `${ma}: ${cols} cột`);
    soHang.add(cao / px);
    // khung hiển thị cạnh 1: ảnh rộng co[1] %, cao theo tỉ lệ thật (auto) hoặc theo % chép cứng
    const oRong = Number(co[1]) / 100 / cols;
    const oCao = (co[2] === 'auto' ? (Number(co[1]) / 100) * (cao / rong) : parseFloat(co[2]) / 100) / (cao / px);
    assert.ok(Math.abs(oRong - 1) < 1e-9 && Math.abs(oCao - 1) < 1e-9, `${ma}: ô ${oRong} × ${oCao}, phải 1 × 1 (tấm ${cao / px} hàng)`);
  }
  assert.ok(soHang.size > 1, 'các tấm có số hàng khác nhau: không được chép cứng số hàng');
});

test('xem trước trong Cài đặt: nơi nào dựng hình sống cũng đặt --b (Bơ, Bưởi, Mật không có giá trị dự phòng)', () => {
  const css = boChuThich(read('css/linh-vat.css'));
  assert.match(css, /\.lv-gal\s*\{[^}]*--b:\s*0?\.46s/, 'lưới thẻ trong Cài đặt');
  assert.match(css, /\.linh-vat\s*\{[^}]*--b:\s*0?\.46s/, 'con đi dạo');
  assert.match(boChuThich(read('css/bao-thuc.css')), /\.bt-pets\s*\{[^}]*--b:\s*0?\.46s/, 'ô chọn của báo thức');
});

// ---------- Dáng đi ----------

test('dáng đi: mỗi con trong danh sách một dáng riêng, đúng loài', () => {
  const di = Object.fromEntries(MA.map((ma) => [ma, LV.dangDi(ma).id]));
  assert.deepEqual(di, {
    ket: 'lach-bach', mun: 'ron-ren', corgi: 'lon-ton', tho: 'nhay-coc', canhcut: 'lac-lu', capy: 'thong-tha', ech: 'phong', gaunau: 'nang-ne',
  });
  for (const d of LV.DANG_DI) {
    assert.ok(Object.isFrozen(d) && d.ten && d.chuKy > 0.3 && d.chuKy < 2 && d.v > 0, d.id);
    assert.ok(d.tam[0] > 0 && d.tam[0] <= d.tam[1] && d.tam[1] <= 2.5, `${d.id}: khoảng đi nhỏ`);
    assert.ok(d.luot[0] >= 2 && d.luot[0] <= d.luot[1], `${d.id}: ít nhất một vòng đi và về`);
  }
  const v = (ma) => LV.dangDi(ma).v;
  assert.ok(v('capy') < v('canhcut') && v('canhcut') < v('gaunau') && v('gaunau') < v('mun') && v('mun') < v('corgi'), 'capybara chậm nhất, chó chạy lon ton nhanh');
});

test('dáng đi: loài lạ, con do công cụ tạo và mã hỏng về dáng nhảy chung; khớp theo từ, không theo mảnh chữ', () => {
  assert.equal(LV.dangDi('khong-co').id, 'nhay-nhot');
  assert.equal(LV.dangDi(null).id, 'nhay-nhot');
  assert.equal(LV.dangDi({ loai: 'rồng' }).id, 'nhay-nhot');
  assert.equal(LV.dangDi({ loai: 'thỏ trắng', kieu: 'xuong' }).id, 'nhay-nhot', 'con xuong không có CSS dáng riêng');
  assert.equal(LV.dangDi({ loai: 'Chim Cánh Cụt' }).id, 'lac-lu');
  assert.equal(LV.dangDi({ loai: 'ếch'.normalize('NFD') }).id, 'phong');
  assert.equal(LV.dangDi({ loai: 'chóp' }).id, 'nhay-nhot');
});

test('dáng đi: tocDi trung bình một chu kỳ đúng bằng v; con nhảy đứng yên lúc chạm đất, con đi không bao giờ lùi', () => {
  for (const d of LV.DANG_DI) {
    const n = 4000;
    let tong = 0;
    for (let i = 0; i < n; i += 1) { const t = LV.tocDi(d, (i + 0.5) / n); assert.ok(t >= 0, d.id); tong += t; }
    assert.ok(Math.abs(tong / n - d.v) < d.v * 0.01, `${d.id}: ${tong / n} so với ${d.v}`);
    if (d.nhay) {
      assert.equal(LV.tocDi(d, 0), 0, `${d.id}: ngồi lấy đà thì không trượt`);
      assert.ok(LV.tocDi(d, (d.nhay[0] + d.nhay[1]) / 2) > d.v, `${d.id}: dời ngang lúc bay`);
      assert.ok(LV.chamDat(d, 0) && !LV.chamDat(d, (d.nhay[0] + d.nhay[1]) / 2));
    } else {
      assert.ok(LV.tocDi(d, 0) < LV.tocDi(d, 0.25), `${d.id}: chậm lại khi đổi chân`);
      assert.ok(LV.chamDat(d, 0) && LV.chamDat(d, 0.5) && !LV.chamDat(d, 0.25));
    }
  }
  assert.ok(LV.dangDi('ech').nhay && LV.dangDi('tho').nhay, 'ếch, thỏ nhảy');
  for (const ma of ['ket', 'mun', 'corgi', 'canhcut', 'capy', 'gaunau']) assert.equal(LV.dangDi(ma).nhay, null, `${ma} đi bằng chân, không nhảy`);
});

test('đi tuần: khoảng nhỏ quanh chỗ đứng, nằm trong mép, dừng trước nút bấm, hẹp quá thì null', () => {
  const mep = { x1: 0, x2: 1300, y: 700 };
  const c = 116;
  for (const ma of MA) {
    const d = LV.dangDi(ma);
    for (const r of [0, 0.5, 0.999]) {
      const t = LV.chonTuan(mep, 650, c, d, () => r);
      assert.ok(t.trai < 650 && t.phai > 650, `${ma}: đi cả hai phía`);
      assert.ok(650 - t.trai <= d.tam[1] * c + 1e-6 && t.phai - 650 <= d.tam[1] * c + 1e-6, `${ma}: không đi quá xa`);
      assert.ok(Number.isInteger(t.luot) && t.luot >= d.luot[0] && t.luot <= d.luot[1]);
    }
  }
  const d = LV.dangDi('mun');
  const sat = LV.chonTuan(mep, 40, c, d, () => 0.9);
  assert.ok(sat.trai >= 30 && sat.phai <= 1270, 'không bước ra khỏi mép');
  const nut = LV.chonTuan(mep, 650, c, d, () => 0.9, (x) => x < 700);
  assert.ok(nut.phai < 700 && nut.trai < 650, 'dừng trước chỗ bị chặn');
  assert.equal(LV.chonTuan(mep, 650, c, d, () => 0.9, () => false), null);
  const choPhep = (x) => x > 660;
  const che = LV.chonTuan(mep, 650, c, d, () => 0.9, choPhep);
  assert.ok(choPhep(che.trai) && choPhep(che.phai), 'đứng sẵn ở chỗ bị che: cả hai đầu vẫn là chỗ trống để còn quay lại được');
  assert.equal(LV.chonTuan({ x1: 600, x2: 690, y: 1 }, 645, c, d, () => 0.9), null, 'mép quá hẹp');
});

test('đi qua lại trong thẻ xem trước: bắt đầu và kết thúc ở giữa, tới cả hai phía, quay đầu đúng hướng', () => {
  for (const d of LV.DANG_DI) {
    const k = LV.khungTuan(d, 46);
    assert.ok(k.giay >= 2 && k.giay <= 8, `${d.id}: ${k.giay} giây`);
    const a = k.khung;
    assert.equal(a[0].offset, 0);
    assert.equal(a[a.length - 1].offset, 1);
    assert.equal(a[0].x, 0);
    assert.equal(a[a.length - 1].x, 0);
    assert.ok(Math.max(...a.map((f) => f.x)) > 40 && Math.min(...a.map((f) => f.x)) < -40, d.id);
    for (let i = 1; i < a.length; i += 1) {
      assert.ok(a[i].offset >= a[i - 1].offset, 'thời gian không lùi');
      assert.ok(Math.abs(a[i].x) <= 46, 'không ra khỏi khoảng');
      if (a[i].x !== a[i - 1].x) assert.equal(a[i].huong, Math.sign(a[i].x - a[i - 1].x), `${d.id}: mặt quay theo hướng đi`);
    }
  }
});

/** Đi một lượt như buoc() trong giao diện: dời theo quãng của pha, dừng ở khung đầu tiên vừa tới đích vừa chạm đất. */
function diMotLuot(d, x0, dich, c, khungMs) {
  const { chuKy, he } = LV.chiaBuoc(d, Math.abs(dich - x0), c);
  const huong = Math.sign(dich - x0);
  let [x, u, min, max] = [x0, 0, x0, x0];
  for (let t = 0; t < 120; ) {
    t += khungMs() / 1000;
    const moi = t / d.chuKy;
    x += huong * he * (LV.quangDi(d, Math.min(moi, chuKy)) - LV.quangDi(d, Math.min(u, chuKy)));
    u = moi;
    min = Math.min(min, x); max = Math.max(max, x);
    if ((u >= chuKy || (dich - x) * huong <= 0.5) && LV.chamDat(d, u % 1)) return { x, min, max };
  }
  throw new Error(`${d.id}: không tới đích`);
}

test('đi tới đích: mọi dáng dừng đúng đích lúc chân chạm đất, không vọt quá khoảng tuần (Cốm, Bông từng vọt tới 86 px)', () => {
  let hat = 7;
  const rng = () => { hat = (hat * 16807) % 2147483647; return hat / 2147483647; };
  for (const d of LV.DANG_DI) {
    for (const c of [84, 116, 148]) {
      for (const ti of [0.3, 0.5, 0.8, 1, 1.37, 2, 3.9]) {
        for (const huong of [1, -1]) {
          const dich = 500 + huong * ti * c;
          // 60 khung/giây, và máy giật (khung 5–80 ms): chỗ dừng không được phụ thuộc số khung hình
          for (const khung of [() => 1000 / 60, () => 5 + rng() * 75]) {
            const r = diMotLuot(d, 500, dich, c, khung);
            const ten = `${d.id}, cỡ ${c}, ${ti}c, hướng ${huong}`;
            const [trai, phai] = [Math.min(500, dich), Math.max(500, dich)];
            assert.ok(Math.abs(r.x - dich) <= 0.51, `${ten}: dừng lệch ${r.x - dich}`);
            assert.ok(r.min >= trai - 0.01 && r.max <= phai + 0.01, `${ten}: bước cuối vọt khỏi khoảng`);
          }
        }
      }
    }
  }
});

test('chia bước: số bước nguyên, mỗi bước không dài hơn sức của loài quá rưỡi; quangDi là tích phân của tocDi', () => {
  for (const d of LV.DANG_DI) {
    const don = (d.v * d.chuKy) / (d.nhay ? 1 : 2);
    for (const q of [35, 58, 100, 170, 400]) {
      const { buoc, he } = LV.chiaBuoc(d, q, 116);
      assert.ok(Number.isInteger(buoc) && buoc >= 1);
      assert.ok(Math.abs(buoc * don * he - q) < 1e-6, `${d.id}: cộng lại đúng quãng`);
      assert.ok(he <= 1.5 + 1e-9, `${d.id}: ${he}`);
    }
    let tong = 0;
    const n = 20000;
    for (let i = 0; i < n * 2.3; i += 1) tong += (LV.tocDi(d, ((i + 0.5) / n) % 1) * d.chuKy) / n;
    assert.ok(Math.abs(tong - LV.quangDi(d, 2.3)) < 0.1, d.id);
  }
});

// ---------- CSS từng con và ghép vào giao diện ----------

test('CSS dáng đi: mỗi con có phần [data-di] riêng, đủ @keyframes, nhịp lấy từ --di (một nguồn: bảng DANG_DI)', () => {
  for (const ma of MA) {
    const css = boChuThich(read(`assets/linh-vat/hinh/${ma}.css`));
    assert.match(css, new RegExp(`\\.${ma}\\[data-di\\]`), `${ma}: có dáng đi`);
    const dong = css.split('\n').filter((l) => l.includes('[data-di]')).join('\n');
    assert.match(dong, /var\(--di[,)]/, `${ma}: nhịp theo --di`);
    const dung = new Set([...dong.matchAll(new RegExp(`\\b${ma}-di[a-z0-9]*\\b`, 'g'))].map((m) => m[0]));
    assert.ok(dung.size >= 3, `${ma}: thân, chân, đầu cử động riêng (${[...dung]})`);
    for (const k of dung) assert.ok(css.includes(`@keyframes ${k}{`), `${ma}: thiếu @keyframes ${k}`);
    assert.ok(css.indexOf('[data-di]') > css.indexOf(`.${ma}[data-s=hop]{`), `${ma}: nằm sau dáng hop để ghi đè`);
    const phong = new RegExp(`var\\(--di,([.\\d]+)s\\)`).exec(dong);
    assert.equal(Number(phong[1]), LV.dangDi(ma).chuKy, `${ma}: giá trị dự phòng khớp DANG_DI`);
  }
});

test('giao diện: đi tuần dùng bảng dáng đi, dừng khi bị cắt ngang, chỉ qua lại trong thẻ khi chuyển động Đầy đủ', () => {
  const ui = boChuThich(read('js/features/linh-vat.js'));
  const than = (ten) => { const i = ui.indexOf(`function ${ten}(`); assert.ok(i >= 0, ten); return ui.slice(i, ui.indexOf('\n  }', i)); };
  assert.match(than('batDauDi'), /LV\.chiaBuoc\(/);
  assert.match(than('buoc'), /LV\.quangDi\(/);
  assert.match(than('chayHanhDong'), /che\(\)\.diLai[\s\S]*LV\.chonTuan\(/, 'chỉ đi khi được phép đi lại');
  assert.match(than('nghiViec'), /if \(tinh\(\)\)[\s\S]*tiepTuan\(\)/, 'ngồi yên, đang gõ, Nhẹ/Tắt thì không đi tiếp');
  for (const ham of ['an', 'roi', 'onDown', 'batDauNhay', 'hanhDong', 'doiMuc']) assert.match(than(ham), /P\.tuan = null/, `${ham} bỏ lượt đi tuần`);
  assert.match(than('quaLai'), /muc\(\) !== 'full'/, 'Nhẹ, Tắt, prefers-reduced-motion: thẻ xem trước không dời chỗ');
  assert.match(than('capNhat'), /khoaThi\(\)/);
  assert.match(than('capNhat'), /datDi\(ui\.choi, ui\.svg, null\);\s*P\.tuan = null;\s*if \(P\.viec === 'di'\) P\.viec = 'dung'/, 'đổi con giữa lúc đang đi: gỡ dáng đi của loài cũ, con mới đứng lại');
  assert.match(than('an'), /if \(P\.viec === 'di'\) P\.viec = 'dung';\s*datDi\(ui\.choi, ui\.svg, null\)/, 'ẩn giữa lúc đang đi: hiện lại thì đứng, không trượt ở dáng đứng');
  const the = than('mountSettings');
  assert.match(the, /const veLai = \(\) => \{\s*dungDiThe\(\);/, 'vẽ lại thẻ thì dừng cảnh đi');
  assert.match(the, /addEventListener\('change', dungDiThe\)[\s\S]*removeEventListener\('change', dungDiThe\)/, 'hệ điều hành bật giảm chuyển động giữa chừng thì dừng ngay');
});

test('datDi: gỡ dáng đi thì sạch cả data-di lẫn --di trên khung dùng lại cho con khác', () => {
  const ui = read('js/features/linh-vat.js').replace(/\r\n/g, '\n');
  const i = ui.indexOf('const datDi = ');
  const datDi = new Function(`${ui.slice(i, ui.indexOf('\n  };', i) + 5)}\nreturn datDi;`)();
  const phanTu = () => { const m = new Map(); return { dataset: {}, m, style: { setProperty: (k, v) => m.set(k, v), removeProperty: (k) => m.delete(k) } }; };
  const [choi, svg] = [phanTu(), phanTu()];
  datDi(choi, svg, LV.dangDi('ech'));
  assert.equal(choi.dataset.di, 'phong');
  assert.equal(svg.dataset.di, 'phong');
  assert.equal(choi.m.get('--di'), `${LV.dangDi('ech').chuKy}s`);
  datDi(choi, svg, null);
  assert.ok(!('di' in choi.dataset) && !('di' in svg.dataset) && !choi.m.has('--di'));
});

test('tránh nút: nút đang tắt (pointer-events: none nên elementsFromPoint bỏ qua) vẫn không bị con vật đứng đè', () => {
  const ui = read('js/features/linh-vat.js').replace(/\r\n/g, '\n');
  const ham = (ten) => { const i = ui.indexOf(`function ${ten}(`); assert.ok(i >= 0, ten); return ui.slice(i, ui.indexOf('\n  }', i) + 4); };
  const sel = /const NUT_TAT = .*;/.exec(ui)[0];
  const nut = (left, top, width, height) => ({ closest: () => null, getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height, width, height }) });
  let ds = [];
  let hoi = '';
  const document = { elementsFromPoint: () => [], querySelectorAll: (q) => { hoi = q; return ds; } };
  const libre = new Function('document', 'rongKhung', 'caoKhung', 'CLICKABLE', `${sel}\n${ham('deNutTat')}\n${ham('libre')}\nreturn libre;`)(document, () => 375, () => 700, 'button');
  assert.equal(libre(200, 600, 84), true, 'không có nút nào');
  ds = [nut(150, 550, 120, 36)];
  assert.equal(libre(200, 600, 84), false, 'đứng đè lên nút đang tắt');
  assert.match(hoi, /button/);
  assert.match(hoi, /aria-disabled/);
  ds = [nut(300, 550, 60, 36), nut(150, 602, 120, 36), nut(200, 560, 0, 0)];
  assert.equal(libre(200, 600, 84), true, 'nút ở bên cạnh, dưới chân, hoặc đang ẩn (khung 0) thì không tính');
});

test('Cài đặt: nút nào cũng có nhãn ngay từ lần dựng đầu, không chờ mã điền sau', () => {
  const ui = boChuThich(read('js/features/linh-vat.js'));
  assert.doesNotMatch(ui, /<button(?![^>]*aria-label)[^>]*>\s*<\/button>/);
});

test('bảng dáng đi trong bản sao thuần là dữ liệu đơn giản', () => {
  assert.equal(plain(LV.DANG_DI).length, 9);
});
