/** Nội dung lệnh `mo-ta`: lược đồ, mọi lựa chọn, loài chọn sẵn, nhạc, tiếng kêu, và các ví dụ đầy đủ (mỗi ví dụ đều qua kiemMoTa: test canh). */
import { LUOC_DO, kiemMoTa } from './luoc-do.mjs';
import { MAU_SAN } from './mau-san.mjs';
import { TEN_MAU } from './mau.mjs';
import { CANH_TEN } from './canh.mjs';

/** Ba ví dụ từ ngắn tới đầy đủ. */
export const VI_DU = Object.freeze([
  { ten: 'Ngắn nhất: chọn loài sẵn, chỉ viết mã, tên, loài, tả (model yếu cũng ra con dùng được)', mo_ta: {
    ma: 'cao', ten: 'Lửa', loai: 'cáo đỏ', ta: 'Cáo đỏ tinh nghịch, đuôi xù, thích rúc đầu vào khăn.', mau_san: 'cao', phu_kien: ['khan'],
  } },
  { ten: 'Vừa: tự chọn từng bộ phận và màu', mo_ta: {
    ma: 'ruaxanh', ten: 'Gạch', loai: 'rùa xanh', ta: 'Rùa chậm mà chắc, đi đâu cũng mang nhà theo.', nhac: 'suoiquyt', canh: 'ao', kich_co: 1.15,
    than: { dang: 'beo', rong: 1.25, cao: 1.1 }, dau: { dang: 'rong', co: 0.9 }, tai: { dang: 'khong' }, mat: { dang: 'tron' }, mom: { dang: 'khong' },
    duoi: { dang: 'ngan', co: 0.8 }, tay: { dang: 'tay' }, chan: { dang: 'banh' }, hoa_van: ['mai_rua', 'bung_sang'], phu_kien: ['hoa'],
    mau: { chinh: '#8fd16f', phu: '#b07a3e', bung: '#f4eab4', nhan: '#f0687c' },
  } },
  { ten: 'Đầy đủ: mọi khoá, kèm tiếng kêu mới và một bộ phận SVG riêng (đuôi)', mo_ta: {
    ma: 'voicon', ten: 'Bự', loai: 'voi con', ta: 'Voi con hiền, tai to vẫy vẫy, vòi cuộn khi vui.', nhac: 'vuon', canh: 'dong',
    keu: { kieu: 'tu', cao: 420 }, nhan: 'Bự, chú voi con tai to đeo nơ cam', ve: 'bộ dựng tools/linh-vat.mjs', giay_phep: 'MIT', kich_co: 1,
    than: { dang: 'tron', rong: 1.1, cao: 1 }, dau: { dang: 'tron', co: 1, rong: 1 }, tai: { dang: 'cup', co: 1.7, mau: 'chinh', trong: 'ma' },
    mat: { dang: 'hat', co: 1.2, rong: 1, cao: 0 }, mom: { dang: 'voi' }, duoi: { dang: 'dai', co: 1, mau: 'chinh' }, tay: { dang: 'tay', co: 1, mau: 'chinh' },
    chan: { dang: 'banh', co: 1, mau: 'chinh' }, hoa_van: [], phu_kien: ['hoa'],
    mau: { chinh: '#a9bdd8', phu: '#8aa2c4', bung: '#e6eefa', nhan: '#f2a94a', vien: '#2c3a54', ma: '#f5a3b8', mat: '#232a3a', la: '#62b957' },
    bo_phan_rieng: { duoi: '<path d="M0 4C18 0 30 -10 34 -26" fill="none" stroke="vien" stroke-width="12" stroke-linecap="round"/><path d="M0 4C18 0 30 -10 34 -26" fill="none" stroke="chinh" stroke-width="7" stroke-linecap="round"/><circle cx="34" cy="-28" r="8" fill="nhan" stroke="vien" stroke-width="3"/>' },
  } },
]);

const dong = (s, n) => (s.length >= n ? s : s + ' '.repeat(n - s.length));

function kieuChu(spec) {
  if (spec.t === 'v' || spec.t === 'ds') return spec.v.join(' | ');
  if (spec.t === 'so') return `số ${spec.min} … ${spec.max}`;
  if (spec.t === 'mau') return '#rrggbb hoặc tên màu';
  if (spec.t === 'chuoi') return `chữ ${spec.min}–${spec.max} ký tự`;
  if (spec.t === 'nhac') return 'mã bản nhạc có sẵn';
  if (spec.t === 'keu') return 'mã con có sẵn, hoặc { kieu, cao }';
  if (spec.t === 'ma') return 'a–z, 0–9, 2–12 ký tự';
  if (spec.t === 'bpr') return '{ bo_phan: "<svg…/>" }';
  return '';
}

/** Mô tả lược đồ dạng đối tượng (cho --json). */
export function luocDoJson(ds) {
  const rut = (spec) => {
    if (spec.t === 'o') return { kieu: 'doi_tuong', f: Object.fromEntries(Object.entries(spec.f).map(([k, v]) => [k, rut(v)])) };
    const o = { kieu: spec.t, mota: spec.mota };
    if (spec.bat) o.bat_buoc = true;
    if (spec.mac !== undefined) o.mac_dinh = spec.mac;
    if (spec.v) o.chon = spec.v;
    if (spec.min !== undefined) { o.min = spec.min; o.max = spec.max; }
    return o;
  };
  return {
    luoc_do: Object.fromEntries(Object.entries(LUOC_DO).map(([k, v]) => [k, v.t === 'o' ? { ...rut(v) } : rut(v)])),
    mau_san: Object.fromEntries(Object.entries(MAU_SAN).map(([k, v]) => [k, v.ten])),
    nhac: ds.nhac.map((n) => ({ ma: n.ma, ten: n.ten, ta: n.ta })),
    keu_co_san: ds.con.map((c) => ({ con: c.ma, tep: c.keu })),
    ten_mau: TEN_MAU,
    canh: CANH_TEN,
  };
}

export function viDuHopLe(ds) {
  return VI_DU.map((v) => ({ ...v, loi: kiemMoTa(v.mo_ta, { nhac: ds.nhac.map((n) => n.ma), con: [], keuCo: ds.con.map((c) => c.ma), choGhiDe: true }).loi }));
}

/** Văn bản `mo-ta` cho người và agent đọc. */
export function inMoTa(ds, { viDu }) {
  const L = [];
  L.push('LINH VẬT: mô tả JSON → hình SVG + CSS (bộ xương chuẩn 400 × 400, tám dáng idle ring sleep snooze cheer hop held land).');
  L.push('');
  L.push('CÁCH LÀM (3 bước, không cần vẽ):');
  L.push('  1. Ghi mô tả JSON (tối thiểu: ma, ten, loai, ta và "mau_san" HOẶC "mau": {"chinh": "#…"}). Xem ví dụ: node tools/linh-vat.mjs mo-ta --vi-du');
  L.push('  2. node tools/linh-vat.mjs tao <tệp.json>        (hoặc "-" để đọc từ stdin). Lỗi sẽ nói rõ sửa gì.');
  L.push('  3. Mở ảnh đường dẫn in ra (xem.png) và nhìn thật; chưa đẹp thì sửa mô tả rồi chạy lại `tao` (chạy lại cho ra đúng từng byte).');
  L.push('  Thêm cờ: --json (kết quả cho máy), --ra <thư mục> (ghi ra thư mục khác thay vì kho này, dùng để thử).');
  L.push('');
  L.push('KHOÁ CỦA MÔ TẢ (khoá và giá trị chữ thường không dấu, nối bằng gạch dưới; công cụ nhận cả "Mỏ vịt" và đổi thành "mo_vit"):');
  const hang = (khoa, spec, lui) => {
    const pad = ' '.repeat(lui);
    L.push(`${pad}${dong(khoa, 12)} ${spec.bat ? '[bắt buộc] ' : ''}${kieuChu(spec)}${spec.mac !== undefined ? ` (mặc định ${JSON.stringify(spec.mac)})` : ''}`);
    if (spec.mota) L.push(`${pad}${' '.repeat(13)}${spec.mota}`);
  };
  for (const [k, spec] of Object.entries(LUOC_DO)) {
    if (spec.t === 'o') {
      L.push(`  ${k}: { … }`);
      for (const [k2, s2] of Object.entries(spec.f)) hang(k2, s2, 4);
    } else hang(k, spec, 2);
  }
  L.push('');
  L.push(`LOÀI CHỌN SẴN (mau_san): ${Object.entries(MAU_SAN).map(([k, v]) => `${k} (${v.ten})`).join(', ')}.`);
  L.push('  Điền sẵn dáng, màu, bộ phận; các khoá khác trong mô tả ghi đè lên. Cách nhanh nhất để ra con nhận ra ngay loài.');
  L.push('');
  L.push(`NHẠC (khoá "nhac"): ${ds.nhac.map((n) => `${n.ma} (${n.ten}, ${n.bpm} bpm)`).join(', ')}.`);
  L.push(`TIẾNG KÊU CÓ SẴN (khoá "keu" là mã con): ${ds.con.map((c) => c.ma).join(', ')}. Hoặc để công cụ dựng tiếng mới: "keu": {"kieu": "chiu|cuc|meo|tu|gru|boc", "cao": 200–2400}.`);
  L.push(`MÀU THEO VAI: chinh (lông chính, bắt buộc), phu, bung, nhan, vien, ma, mat, la; vai nào bỏ trống thì tự tính đậm nhạt từ "chinh". Tên màu: ${Object.keys(TEN_MAU).join(', ')}.`);
  L.push('');
  L.push('BỘ PHẬN RIÊNG ("bo_phan_rieng"): thay một bộ phận (tai, mat, mom, duoi, tay, chan, than, dau, hoa_van, phu_kien) bằng đoạn SVG tự viết.');
  L.push('  Được dùng: <g> <path> <circle> <ellipse> <rect> <line> <polyline> <polygon>; thuộc tính: d, cx, cy, r, rx, ry, x, y, x1, y1, x2, y2, width, height, points,');
  L.push('  fill, stroke, stroke-width, stroke-linecap, stroke-linejoin, opacity, transform (translate, rotate, scale). Tối đa 40 phần tử, 6000 ký tự, toạ độ -200…600.');
  L.push('  Màu: #rrggbb hoặc tên vai (chinh, phu, bung, nhan, vien, ma, mat, la) kèm -d (đậm) hoặc -l (nhạt), ví dụ fill="chinh-d". Cấm: script, on…=, href, url(), style, thực thể.');
  L.push('  Toạ độ riêng của từng bộ phận: tai, tay, chan, duoi, mom, mat là TOẠ ĐỘ CỤC BỘ (gốc ở gốc bộ phận: tai ở chân tai, chỉ lên trên (y âm); tay ở vai, rủ xuống (y dương);');
  L.push('  chan ở giữa bàn chân; duoi ở gốc đuôi; mat là MỘT mắt đặt ở (0,0); mom đặt ở (0,0) dưới mắt). Bộ phận tai, tay, chan, mat tự lật cho bên còn lại.');
  L.push('  than, dau, hoa_van, phu_kien dùng toạ độ cả khung 400 × 400 (than, dau thay luôn hình thân, đầu).');
  L.push('');
  L.push('KHUNG XƯƠNG: gốc đất G = (200, 344) (bàn chân ở 86 %); thân đứng trên G, đầu chồng lên đỉnh thân; hai bên T (trái) và P (phải).');
  L.push('  Thứ tự lớp, sau ra trước: canh, bong, duoi, (mai, gai), than, hoa văn thân, chan, tay, khan/no, dau (gai, tai, đầu, hoa văn đầu, mat, má, mom, phụ kiện), hiệu ứng (zz, ba, gr, tg, bui), che.');
  L.push('');
  L.push('KIỂM (lệnh kiem): tĩnh (an toàn, tiền tố, dung lượng, đủ dáng, đủ lớp, nhãn, sinh lại từng byte) và dựng thật bằng Chromium (không trống, chân 86 %, không chạm mép, cỡ cân, các dáng khác nhau,');
  L.push('  ngủ nhắm mắt, .canh/.che ẩn khi đi dạo, nhìn rõ nền sáng và tối, không nháy quá 3 lần/giây, giảm chuyển động đứng yên). Không có Chromium thì chỉ kiểm tĩnh và nói rõ.');
  if (viDu) {
    L.push('');
    L.push('VÍ DỤ (mỗi ví dụ chạy được ngay: lưu thành tệp rồi `node tools/linh-vat.mjs tao <tệp>`):');
    VI_DU.forEach((v, i) => {
      L.push('');
      L.push(`--- Ví dụ ${i + 1}: ${v.ten}`);
      L.push(JSON.stringify(v.mo_ta, null, 2));
    });
  } else {
    L.push('');
    L.push('Thêm --vi-du để in ví dụ từ ngắn tới đầy đủ.');
  }
  return L.join('\n');
}
