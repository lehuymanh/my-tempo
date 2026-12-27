/**
 * Các lệnh của `node tools/linh-vat.mjs`: mo-ta, tao, kiem, xem, bo. Tự giải thích (`help`, `mo-ta`), lỗi nói rõ sửa gì, mọi lệnh có --json.
 * Mã thoát: 0 đạt · 1 mô tả sai hoặc cổng kiểm không đạt · 2 dùng sai lệnh.
 */
import fs from 'node:fs';
import path from 'node:path';
import { GOC, docDs } from '../lib/linh-vat-ds.mjs';
import { inMoTa, luocDoJson, viDuHopLe } from './mo-ta.mjs';
import { tao, xem, bo } from './tao.mjs';
import { kiemTinh } from './kiem-tinh.mjs';
import { kiemDung, kiemKhung } from './kiem-dung.mjs';
import { trinhDuyet } from './trinh.mjs';

const TRO_GIUP = `Dùng: node tools/linh-vat.mjs <lệnh> [tuỳ chọn]

Tạo linh vật tự động từ một mô tả JSON, theo bộ xương chuẩn (400 × 400, tám dáng, bàn chân ở 86 %).

  mo-ta [--vi-du]         in lược đồ, mọi lựa chọn, loài chọn sẵn; --vi-du thêm ví dụ đầy đủ. BẮT ĐẦU Ở ĐÂY.
  tao <tệp.json|->        kiểm mô tả → sinh hình .js/.css → thêm vào danh sách → dựng khung báo thức → kiem → in đường dẫn ảnh xem
  kiem [mã… | --tat-ca]   cổng nghiệm thu (tám con vẽ tay cũng phải qua); --tinh chỉ kiểm tĩnh
  xem <mã>                ảnh ghép 8 dáng × nhiều thời điểm, nền sáng và tối, cỡ thật 84/116/150 px
  bo <mã>                 gỡ con do công cụ tạo (không gỡ con vẽ tay)

Tuỳ chọn chung: --json (kết quả cho máy)  --ra <thư mục> (ghi vào thư mục khác thay vì kho này; để thử, không vào sản phẩm)
Riêng tao: --ghi-de (cho phép trùng mã con xuong)  --khong-khung  --khong-anh  --khong-kiem
Không có Chromium (Python + Playwright + Pillow trong engine/.venv, hoặc NHIP_PYTHON): vẫn sinh hình và kiểm tĩnh,
nói rõ phần chưa kiểm và chưa dựng khung. Công cụ này không vào gói phát hành; assets/linh-vat/danh-sach.js thì có.
`;

function parse(argv) {
  const o = { _: [], bool: new Set() };
  const nhan = new Set(['--ra', '--chromium']);
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '-') o._.push(a);
    else if (a.startsWith('--')) {
      if (nhan.has(a)) { o[a.slice(2)] = argv[i + 1]; i += 1; } else o.bool.add(a.slice(2));
    } else o._.push(a);
  }
  return o;
}

const doc = async () => {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
};

const dau = (ok, canh) => (ok ? '✔' : canh ? '▲' : '✘');

function inKiem(ma, K, w) {
  const hong = K.filter((k) => !k.ok && !k.canh);
  w(`  ${hong.length ? '✘' : '✔'} ${ma}: ${K.filter((k) => k.ok).length}/${K.length} kiểm đạt${hong.length ? `, ${hong.length} hỏng` : ''}`);
  for (const k of K) w(`      ${dau(k.ok, k.canh)} ${k.ten}: ${k.mot}`);
}

/** Chạy kiểm cho một danh sách mã. → { ketQua: {ma: [kt]}, chuaKiem: [chữ], do } */
export function chayKiem(goc, mas, { tinh }) {
  const ds = docDs(goc);
  const ketQua = {};
  for (const ma of mas) {
    const c = ds.con.find((x) => x.ma === ma);
    if (!c) { ketQua[ma] = [{ id: 'co_con', ten: 'có trong danh sách', ok: false, mot: `không có con "${ma}" (hiện có: ${ds.con.map((x) => x.ma).join(', ')})` }]; continue; }
    ketQua[ma] = kiemTinh(goc, c, ds);
  }
  const chuaKiem = [];
  let so = null;
  const hop = mas.filter((m) => ketQua[m].every((k) => k.ok || k.canh) && docDs(goc).con.some((c) => c.ma === m));
  if (tinh) chuaKiem.push('phần dựng thật (không trống, chân 86 %, không chạm mép, cỡ cân, khác dáng, nhắm mắt, .canh/.che, nền sáng tối, nháy, giảm chuyển động, hop, vòng khép) vì dùng --tinh');
  else if (hop.length) {
    const r = kiemDung(goc, ds, hop);
    if (!r.co) chuaKiem.push(`phần dựng thật (cần Chromium): ${r.vi}`);
    else { for (const m of hop) ketQua[m].push(...r.ketQua[m]); so = r.so; }
  }
  for (const m of mas) if (!hop.includes(m) && ketQua[m].some((k) => !k.ok && !k.canh)) chuaKiem.push(`${m}: phần dựng thật bỏ qua vì kiểm tĩnh đã hỏng`);
  if (!tinh && !hop.length === false && !chuaKiem.length) { /* đã kiểm đủ */ }
  if (tinh || chuaKiem.length) for (const m of mas) { const c = ds.con.find((x) => x.ma === m); if (c && !ketQua[m].some((k) => k.id === 'vong_khep')) ketQua[m].push(kiemKhung(goc, m, c.kieu)); }
  return { ketQua, chuaKiem, so };
}

export async function chay(argv) {
  const o = parse(argv);
  const lenh = o._[0];
  const json = o.bool.has('json');
  const goc = path.resolve(o.ra || GOC);
  const lines = [];
  const w = (s = '') => { if (!json) console.log(s); lines.push(s); };
  const xong = (obj, ma) => { if (json) console.log(JSON.stringify(obj, null, 2)); return ma; };
  if (!lenh || lenh === 'help' || lenh === '--help' || lenh === '-h') { console.log(TRO_GIUP); return 0; }

  if (lenh === 'mo-ta') {
    const ds = docDs(fs.existsSync(path.join(goc, 'assets', 'linh-vat', 'danh-sach.json')) ? goc : GOC);
    if (json) { console.log(JSON.stringify({ ...luocDoJson(ds), vi_du: o.bool.has('vi-du') ? viDuHopLe(ds).map(({ ten, mo_ta }) => ({ ten, mo_ta })) : undefined }, null, 2)); return 0; }
    console.log(inMoTa(ds, { viDu: o.bool.has('vi-du') }));
    return 0;
  }

  if (lenh === 'tao') {
    const nguon = o._[1];
    if (!nguon) { console.error('thiếu tệp mô tả: node tools/linh-vat.mjs tao <tệp.json|->  (xem node tools/linh-vat.mjs mo-ta --vi-du)'); return 2; }
    let raw;
    try { raw = JSON.parse(nguon === '-' ? await doc() : fs.readFileSync(nguon, 'utf8')); } catch (e) {
      const obj = { ok: false, loi: [{ duong: '(gốc)', chu: `không đọc được JSON từ ${nguon === '-' ? 'stdin' : nguon}: ${e.message}` }] };
      if (json) console.log(JSON.stringify(obj, null, 2)); else console.error(obj.loi[0].chu);
      return 1;
    }
    let r;
    try { r = tao(raw, { goc, khung: !o.bool.has('khong-khung'), anh: !o.bool.has('khong-anh'), ghiDe: o.bool.has('ghi-de') }); } catch (e) { r = { ok: false, loi: [{ duong: '(công cụ)', chu: e.message }], tep: [] }; }
    if (!r.ok) {
      if (json) console.log(JSON.stringify({ ok: false, lenh: 'tao', loi: r.loi, canh_bao: r.canhBao || [] }, null, 2));
      else {
        console.error(`tao: mô tả chưa hợp lệ (${r.loi.length} lỗi), chưa ghi gì:`);
        for (const e of r.loi) console.error(`  ✘ ${e.chu}`);
        if (r.canhBao && r.canhBao.length) for (const c of r.canhBao) console.error(`  ▲ ${c}`);
        console.error('Sửa các dòng trên rồi chạy lại. Xem mọi lựa chọn: node tools/linh-vat.mjs mo-ta --vi-du');
      }
      return 1;
    }
    const ds = docDs(goc);
    const c = ds.con.find((x) => x.ma === r.ma);
    w(`tao: ${r.ma} (${c.ten}, ${c.loai})${goc === path.resolve(GOC) ? '' : `  [thư mục thử: ${goc}]`}`);
    for (const cb of r.canhBao) w(`  ▲ ${cb}`);
    const thu = goc !== path.resolve(GOC);
    const tien = thu ? `${(path.relative(process.cwd(), goc) || '.')}/` : '';   // --ra: in đường dẫn thật để khỏi tưởng đã ghi vào kho
    if (thu) w('  (chế độ thử --ra: chỉ ghi vào thư mục thử, kho này không đổi)');
    for (const t of r.tep) w(`  ✔ ghi ${tien}${t.tep}${t.byte ? ` (${(t.byte / 1024).toFixed(1)} KB)` : ''}`);
    w(`  ✔ danh sách: ${r.so_con} con`);
    if (r.khung) w(r.khung.dung ? `  ✔ dựng khung báo thức: ${tien}${r.khung.ra}` : `  ▲ ${r.khung.vi}`);
    let kq = null;
    let code = 0;
    if (!o.bool.has('khong-kiem')) {
      kq = chayKiem(goc, [r.ma], { tinh: false });
      if (!json) inKiem(r.ma, kq.ketQua[r.ma], w);
      for (const c2 of kq.chuaKiem) w(`  ▲ chưa kiểm: ${c2}`);
      if (kq.ketQua[r.ma].some((k) => !k.ok && !k.canh)) code = 1;
    }
    if (r.anh) w(r.anh.dung ? `  ảnh xem: ${r.anh.ra}   (mở bằng Read để nhìn thật)` : `  ▲ ${r.anh.vi}`);
    if (code) w('  Chưa đạt: sửa mô tả theo các dòng ✘ rồi chạy lại tao (chạy lại cho ra đúng từng byte); muốn bỏ thì: node tools/linh-vat.mjs bo ' + r.ma);
    return xong({ ok: code === 0, lenh: 'tao', ma: r.ma, canh_bao: r.canhBao, tep: r.tep, khung: r.khung, anh: r.anh, kiem: kq ? { ket_qua: kq.ketQua[r.ma], chua_kiem: kq.chuaKiem } : null }, code);
  }

  if (lenh === 'kiem') {
    if (!fs.existsSync(path.join(goc, 'assets', 'linh-vat', 'danh-sach.json'))) { const m = `${goc} không có assets/linh-vat/danh-sach.json: chưa tạo con nào ở đó (dùng tao --ra trước)`; if (json) console.log(JSON.stringify({ ok: false, loi: m })); else console.error(m); return 1; }
    const g = goc;
    const ds = docDs(g);
    const mas = o.bool.has('tat-ca') || o._.length < 2 ? ds.con.map((c) => c.ma) : o._.slice(1);
    const r = chayKiem(g, mas, { tinh: o.bool.has('tinh') });
    let hong = 0;
    for (const m of mas) { if (!json) inKiem(m, r.ketQua[m], w); if (r.ketQua[m].some((k) => !k.ok && !k.canh)) hong += 1; }
    for (const c of r.chuaKiem) w(`▲ chưa kiểm: ${c}`);
    w(hong ? `kiem: ${hong}/${mas.length} con CHƯA ĐẠT` : `kiem: ${mas.length}/${mas.length} con đạt${r.chuaKiem.length ? ' (phần đã kiểm; xem các dòng "chưa kiểm")' : ''}`);
    return xong({ ok: hong === 0, lenh: 'kiem', con: mas.map((m) => ({ ma: m, dat: !r.ketQua[m].some((k) => !k.ok && !k.canh), kiem: r.ketQua[m] })), chua_kiem: r.chuaKiem }, hong ? 1 : 0);
  }

  if (lenh === 'xem') {
    const ma = o._[1];
    if (!ma) { console.error('thiếu mã: node tools/linh-vat.mjs xem <mã>'); return 2; }
    if (!fs.existsSync(path.join(goc, 'assets', 'linh-vat', 'danh-sach.json'))) { const m = `${goc} không có assets/linh-vat/danh-sach.json: chưa tạo con nào ở đó`; if (json) console.log(JSON.stringify({ ok: false, loi: m })); else console.error(m); return 1; }
    const ds = docDs(goc);
    if (!ds.con.some((c) => c.ma === ma)) { const m = `không có con "${ma}" (hiện có: ${ds.con.map((c) => c.ma).join(', ')})`; if (json) console.log(JSON.stringify({ ok: false, loi: m })); else console.error(m); return 1; }
    const r = xem(ma, { goc });
    if (json) console.log(JSON.stringify({ ok: !!r.dung, lenh: 'xem', ...r }, null, 2));
    else console.log(r.dung ? r.ra : `▲ ${r.vi}`);
    return r.dung ? 0 : 1;
  }

  if (lenh === 'bo') {
    const ma = o._[1];
    if (!ma) { console.error('thiếu mã: node tools/linh-vat.mjs bo <mã>'); return 2; }
    const r = bo(ma, { goc });
    if (json) console.log(JSON.stringify({ lenh: 'bo', ...r }, null, 2));
    else if (!r.ok) console.error(`bo: ${r.loi}`);
    else { console.log(`bo: đã gỡ ${r.ma} (còn ${r.so_con} con)`); for (const x of r.da_xoa) console.log(`  ✔ ${x}`); }
    return r.ok ? 0 : 1;
  }

  console.error(`lệnh lạ "${lenh}". ${TRO_GIUP}`);
  return 2;
}
void trinhDuyet;
