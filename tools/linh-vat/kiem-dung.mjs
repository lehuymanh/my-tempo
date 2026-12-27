/**
 * Cổng nghiệm thu, phần dựng thật: đo bằng Chromium (tools/linh-vat/dung.py) rồi so với ngưỡng. Ngưỡng lấy từ số đo thật của tám con vẽ tay
 * (chân 347–355, cao 259–292 px, phủ 21–31 %, khác dáng ≥ 6,5 %, tương phản viền ≥ 88 % điểm đạt 1,5:1, chuyển 0 lần nháy/giây…),
 * làm tròn về phía chặt hơn một chút chứ không nới tuỳ tiện. Một con đạt khi mọi kiểm đạt.
 */
import fs from 'node:fs';
import path from 'node:path';
import { trinhDuyet, chayPy, DUNG_PY } from './trinh.mjs';

export const NGUONG = Object.freeze({
  trong: [0.15, 0.4],          // tỉ lệ khung được phủ (điểm đặc) ở dáng idle
  chan: [342, 358],            // đáy của phần đặc ở idle (86 % = 344, cộng bóng và nét viền; đo: 347–355)
  cao: [220, 320], rong: [140, 320],
  mep: 1,                      // lề tối thiểu (px) giữa hình và mép khung, cho idle, ring, sleep, snooze, hop, held
  khac_idle: 0.05, khac_cap: 0.04, khac_ngu: 0.05,
  tuong_phan: 0.8,             // tỉ lệ điểm viền có tương phản ≥ 1,5:1 với nền
  nhap_nhay: 3,                // lần mỗi giây
  hop_dat: 6, hop_bay: 12, hop_ms: 520,
  mung_tay: 0.35,   // ăn mừng: tay (cánh) lộ ra ít nhất bằng này so với lúc đứng (đo ba con thử: 0,53–1,1; lúc còn lỗi: 0,006)
  mat_lo: 80,       // điểm ảnh của mắt ở khung 400 px (đo: 194 trở lên; lúc còn lỗi: 0–23)
  khep: 3,                     // độ lệch vòng lặp khung báo thức (0–255), cùng ngưỡng với tools/linh-vat-khung.py
});
// snooze của Bưởi và Măng chìm xuống dưới khung (nước, tre che ở cảnh nền): chỉ con xuong phải trọn khung ở snooze
const POSE_MEP = (kieu) => (kieu === 'xuong' ? ['idle', 'ring', 'sleep', 'snooze', 'hop', 'held'] : ['idle', 'ring', 'sleep', 'hop', 'held']);

const kt = (id, ten, ok, mot, canh = false) => ({ id, ten, ok, mot, canh });
const r2 = (x) => Math.round(x * 1000) / 1000;

/** Kiểm các số đo của một con. kieu: 'rieng' | 'xuong' (con xuong chặt hơn ở vài chỗ). */
export function danhGia(R, kieu) {
  const N = NGUONG; const K = [];
  const idle = R.poses.idle;
  const cov = idle.cov.reduce((a, b) => a + b, 0) / idle.cov.length;
  K.push(kt('khong_trong', 'hình không trống, không tràn khung (phủ 15–40 %)', cov >= N.trong[0] && cov <= N.trong[1], `phủ ${(cov * 100).toFixed(1)} %`));
  K.push(kt('chan_86', 'bàn chân ở 86 % (đáy hình 342–358 px)', R.chan.idle_dao >= N.chan[0] && R.chan.idle_dao <= N.chan[1], `đáy ${R.chan.idle_dao} px (86 % = 344)`));
  const sb = idle.solid[0];
  const cao = sb[3] - sb[1]; const rong = sb[2] - sb[0];
  K.push(kt('co_can', 'cỡ cân với các con khác (cao 220–320, rộng 140–320 px)', cao >= N.cao[0] && cao <= N.cao[1] && rong >= N.rong[0] && rong <= N.rong[1], `cao ${cao}, rộng ${rong} px`));
  const mep = POSE_MEP(kieu).map((p) => [p, R.mep[p]]).filter(([, m]) => m < N.mep);
  K.push(kt('khong_cham_mep', `không chạm mép khung (lề ≥ ${N.mep} px; idle, ring, sleep, hop, held, và snooze với con xuong)`, !mep.length, mep.length ? `chạm mép ở ${mep.map(([p, m]) => `${p} (${m} px)`).join(', ')}` : `lề nhỏ nhất ${Math.min(...POSE_MEP(kieu).map((p) => R.mep[p]))} px`));
  if (kieu === 'xuong') {
    const m2 = ['cheer', 'land'].map((p) => [p, R.mep[p]]).filter(([, m]) => m < 1);
    K.push(kt('khong_cham_mep_ca_hai', 'con xuong: cheer và land cũng không chạm mép', !m2.length, m2.length ? m2.map(([p, m]) => `${p} (${m} px)`).join(', ') : `cheer ${R.mep.cheer}, land ${R.mep.land} px`));
  }
  const thieuAnh = ['ring', 'sleep', 'snooze', 'cheer', 'hop', 'held', 'land'].filter((p) => !R.hoat_anh[p] || R.hoat_anh[p].so < 1);
  K.push(kt('du_dang_chay', 'mọi dáng đều có hoạt ảnh chạy', !thieuAnh.length, thieuAnh.length ? `không có hoạt ảnh: ${thieuAnh.join(', ')}` : '7 dáng chuyển động'));
  const ki = Object.entries(R.khac_idle).filter(([, v]) => v < N.khac_idle);
  const kc = Object.entries(R.khac_cap).filter(([k, v]) => !k.includes('cung_t') && !k.startsWith('sleep|snooze') && v < N.khac_cap);
  const ks = Math.min(R.khac_cap['sleep|snooze'], R.khac_cap['sleep|snooze_cung_t']);
  const ok2 = !ki.length && !kc.length && ks >= N.khac_ngu;
  K.push(kt('khac_dang', 'các dáng khác nhau rõ (≥ 5 % khung so với idle, ≥ 4 % giữa hai dáng, sleep với snooze ≥ 5 %)', ok2,
    ok2 ? `khác idle ít nhất ${r2(Math.min(...Object.values(R.khac_idle)))}; giữa dáng ít nhất ${r2(Math.min(...Object.entries(R.khac_cap).filter(([k]) => !k.includes('sleep|snooze') && !k.includes('cung_t')).map(([, v]) => v)))}; sleep|snooze ${r2(ks)}`
      : [...ki.map(([k, v]) => `${k} giống idle (${r2(v)})`), ...kc.map(([k, v]) => `${k} giống nhau (${r2(v)})`), ks < N.khac_ngu ? `sleep|snooze giống nhau (${r2(ks)})` : ''].filter(Boolean).join('; ')));
  const mi = R.mat.idle; const ms = R.mat.sleep; const mn = R.mat.snooze;
  const matOk = mi.length > 0 && mi.every(Boolean) && ms.length > 0 && ms.every((x) => !x) && R.mat_tinh.sleep.every((x) => !x) && (kieu !== 'xuong' || mn.every((x) => !x));
  K.push(kt('ngu_nham_mat', 'ngủ thì nhắm mắt (mắt mở ẩn ở sleep; idle thì thấy mắt)', matOk, matOk ? 'idle thấy mắt, sleep ẩn mắt mở' + (kieu === 'xuong' ? ', snooze cũng nhắm' : '') : `mắt mở: idle ${JSON.stringify(mi)}, sleep ${JSON.stringify(ms)}, snooze ${JSON.stringify(mn)}`));
  const cc = R.canh_che;
  const ccOk = cc.con && cc['.canh'] === 'none' && (cc['.che'] === null || cc['.che'] === 'none');
  K.push(kt('canh_che_an', '.canh và .che ẩn khi đi dạo (trong .linh-vat)', ccOk, ccOk ? '.canh none' + (cc['.che'] === null ? '' : ', .che none') : `display: .canh ${cc['.canh']}, .che ${cc['.che']}, .con ${cc.con}`));
  const tp = R.tuong_phan;
  const tpOk = tp.sang.p15 >= N.tuong_phan && tp.toi.p15 >= N.tuong_phan;
  K.push(kt('nhin_ro_sang_toi', 'nhìn rõ trên nền sáng và tối (viền tương phản ≥ 1,5:1 ở ≥ 80 % điểm viền)', tpOk, `sáng ${(tp.sang.p15 * 100).toFixed(0)} % (trung vị ${tp.sang.med.toFixed(1)}:1), tối ${(tp.toi.p15 * 100).toFixed(0)} % (trung vị ${tp.toi.med.toFixed(1)}:1)`));
  const nn = Object.entries(R.nhap_nhay).filter(([, v]) => v.lan_moi_giay > N.nhap_nhay);
  K.push(kt('khong_nhap_nhay', `không nhấp nháy quá ${N.nhap_nhay} lần mỗi giây`, !nn.length, nn.length ? nn.map(([p, v]) => `${p}: ${v.lan_moi_giay}/s`).join(', ') : `cao nhất ${Math.max(...Object.values(R.nhap_nhay).map((v) => v.lan_moi_giay))}/s`));
  const od = Object.entries(R.on_dinh).filter(([p, x]) => !(kieu !== 'xuong' && p === 'snooze' && x.bbox && x.bbox[3] >= 400 && x.giong && x.dang_chay === 0 && x.cov >= 0.05) && (!x.giong || x.dang_chay > 0 || !x.bbox || x.bbox[0] <= 0 || x.bbox[1] <= 0 || x.bbox[2] >= 400 || x.bbox[3] >= 400 || x.cov < 0.05));
  K.push(kt('giam_chuyen_dong', 'giảm chuyển động (data-m="off"): đứng yên, không trống, không chạm mép, ở mọi dáng', !od.length,
    od.length ? od.map(([p, x]) => `${p}: ${!x.giong ? 'còn đổi hình' : x.dang_chay ? 'còn hoạt ảnh' : !x.bbox ? 'trống' : x.cov < 0.05 ? 'quá nhỏ' : `chạm mép ${JSON.stringify(x.bbox)}`}`).join('; ') : '8 dáng đứng yên đẹp'));
  const bay = R.bay;
  const dat = bay.filter(([t]) => t <= 0.1 || t >= 0.95).map(([, l]) => l);
  const dinh = Math.max(...bay.map(([, l]) => l));
  const ms520 = R.hop_thoi_luong.some((d) => Math.abs(d - N.hop_ms) <= 2);
  const hopOk = Math.max(...dat) <= N.hop_dat && dinh >= N.hop_bay && ms520;
  K.push(kt('hop_052', 'hop: chu kỳ 0,52 giây, chạm đất ở đầu và cuối, bay lên ≥ 12 px', hopOk, `đỉnh ${dinh} px, đất ${Math.max(...dat)} px, chu kỳ ${R.hop_thoi_luong.filter((d) => d < 1000).join('/')} ms`));
  if (kieu === 'xuong') {
    const ngoai = bay.filter(([t, l]) => (t <= 0.2 || t >= 0.86) && l > 4).map(([t]) => t);
    const trong = bay.filter(([t, l]) => t >= 0.3 && t <= 0.72 && l < 4).map(([t]) => t);
    K.push(kt('hop_bay_22_80', 'con xuong: phần bay 22–80 % (chạm đất ngoài khoảng đó)', !ngoai.length && !trong.length, ngoai.length || trong.length ? `lệch pha: ở đất sai ${ngoai.join(',')}; không bay ${trong.join(',')}` : 'đúng pha'));
    const lr = R.lo_ra;
    if (lr) {
      const coTay = lr.tay_dung > 0; const it = Math.min(...lr.tay_mung);
      K.push(kt('mung_thay_tay', 'con xuong: ăn mừng thì thấy tay (cánh) giơ lên, không bị đầu che', !coTay || it >= lr.tay_dung * N.mung_tay, coTay ? `lúc khuất nhất còn ${Math.round((it / lr.tay_dung) * 100)} % so với lúc đứng` : 'con không có tay'));
      const mt = Object.entries(lr.mat).filter(([, v]) => v < N.mat_lo);
      K.push(kt('mat_khong_mat', 'con xuong: mắt (mở hoặc nhắm) luôn thấy được khi reo, nhảy, bị nhấc, đáp đất', !mt.length, mt.length ? `mắt biến mất ở ${mt.map(([d, v]) => `${d} (${v} điểm ảnh)`).join(', ')}` : `ít nhất ${Math.min(...Object.values(lr.mat))} điểm ảnh`));
    }
  }
  return K;
}

/** Độ khép vòng lặp của khung báo thức đã dựng (khung.json). */
export function kiemKhung(goc, ma, kieu) {
  const f = path.join(goc, 'assets', 'bao-thuc', 'khung', 'khung.json');
  if (!fs.existsSync(f)) return kt('vong_khep', 'vòng lặp khung báo thức khép', false, 'chưa có khung báo thức (assets/bao-thuc/khung/khung.json): chạy lại `tao` khi có Chromium', kieu === 'xuong');
  let j; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return kt('vong_khep', 'vòng lặp khung báo thức khép', false, `khung.json hỏng: ${e.message}`); }
  const c = j.con && j.con[ma];
  if (!c) return kt('vong_khep', 'vòng lặp khung báo thức khép', false, `chưa dựng khung cho "${ma}"`, kieu === 'xuong');
  const thieu = []; const xau = [];
  for (const p of ['ring', 'sleep', 'cheer', 'snooze']) {
    const d = c.dang && c.dang[p];
    if (!d || !fs.existsSync(path.join(goc, 'assets', 'bao-thuc', 'khung', d.tep))) { thieu.push(p); continue; }
    if (d.khep > NGUONG.khep) xau.push(`${p} khép ${d.khep}`);
  }
  const ok = !thieu.length && !xau.length;
  return kt('vong_khep', `vòng lặp khung báo thức khép (độ lệch ≤ ${NGUONG.khep})`, ok, ok ? ['ring', 'sleep', 'cheer', 'snooze'].map((p) => `${p} ${c.dang[p].khep}`).join(', ') : [thieu.length ? `thiếu ${thieu.join(', ')}` : '', ...xau].filter(Boolean).join('; '));
}

/** Đo và đánh giá các con trong `mas`. → { co: bool, vi?, ketQua: { ma: [kt…] } } */
export function kiemDung(goc, ds, mas) {
  const td = trinhDuyet();
  if (!td.py) return { co: false, vi: td.vi, ketQua: {} };
  const r = chayPy(td.py, [DUNG_PY, 'do', '--goc', goc, '--con', mas.join(',')], { timeout: 1200000 });
  if (!r.ok) return { co: false, vi: `đo lỗi: ${(r.err || r.out).split('\n').filter(Boolean).slice(-2).join(' ')}`, ketQua: {} };
  const j = JSON.parse(r.out);
  const ketQua = {}; const so = {};
  for (const R of j.con) { const c = ds.con.find((x) => x.ma === R.ma); ketQua[R.ma] = [...danhGia(R, c.kieu), kiemKhung(goc, R.ma, c.kieu)]; so[R.ma] = R; }
  return { co: true, ketQua, so };
}
