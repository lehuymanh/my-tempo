/**
 * Loài chọn sẵn (`"mau_san": "cao"`): mô tả điền sẵn dáng, màu, bộ phận để model yếu nhất cũng ra linh vật nhận ra được loài.
 * Mọi khoá khác trong mô tả của người dùng ghi đè lên (trộn sâu). Chỉ có hình dáng và màu; mã, tên, loài, tả vẫn do người dùng viết.
 */
export const MAU_SAN = {
  cao: { ten: 'cáo đỏ', mo_ta: {
    than: { dang: 'bau' }, dau: { dang: 'nhon', co: 1.02 }, tai: { dang: 'nhon', co: 1.05, mau: 'chinh', trong: 'phu' }, mat: { dang: 'tron' },
    mom: { dang: 'cho' }, duoi: { dang: 'xu', co: 1.15 }, tay: { dang: 'tay', mau: 'phu' }, chan: { dang: 'tron', mau: 'phu' },
    hoa_van: ['bung_sang', 'mat_na'], phu_kien: [], canh: 'rung',
    mau: { chinh: '#ee8230', phu: '#5a342a', bung: '#fff2dc', nhan: '#3f8fd8' },
  } },
  rua: { ten: 'rùa', mo_ta: {
    than: { dang: 'beo', rong: 1.25, cao: 1.1 }, dau: { dang: 'rong', co: 0.9 }, tai: { dang: 'khong' }, mat: { dang: 'tron', rong: 1.1 },
    mom: { dang: 'khong' }, duoi: { dang: 'ngan', co: 0.8 }, tay: { dang: 'tay' }, chan: { dang: 'banh' },
    hoa_van: ['mai_rua', 'bung_sang'], phu_kien: [], canh: 'ao', kich_co: 1.15,
    mau: { chinh: '#8fd16f', phu: '#b07a3e', bung: '#f4eab4', nhan: '#f0687c' },
  } },
  cao_tuyet: { ten: 'cáo tuyết (trắng)', mo_ta: {
    than: { dang: 'bau' }, dau: { dang: 'nhon', co: 1.02 }, tai: { dang: 'nhon', co: 0.72, mau: 'chinh', trong: 'ma' }, mat: { dang: 'hat', co: 1.1 },
    mom: { dang: 'cho' }, duoi: { dang: 'xu', co: 1.3, mau: 'chinh' }, tay: { dang: 'tay', mau: 'chinh' }, chan: { dang: 'tron', mau: 'chinh' },
    hoa_van: [], phu_kien: ['khan'], canh: 'tuyet',
    mau: { chinh: '#f1f5f9', phu: '#aebccd', bung: '#ffffff', nhan: '#d9453b', vien: '#36465b' },
  } },
  meo: { ten: 'mèo', mo_ta: {
    than: { dang: 'tron' }, dau: { dang: 'rong', co: 1.05 }, tai: { dang: 'nhon', co: 0.95, mau: 'chinh', trong: 'ma' }, mat: { dang: 'tron' },
    mom: { dang: 'meo' }, duoi: { dang: 'dai', co: 1.1, mau: 'chinh' }, tay: { dang: 'tay', mau: 'chinh' }, chan: { dang: 'tron', mau: 'chinh' },
    hoa_van: ['bung_sang', 'soc'], phu_kien: [], canh: 'dong',
    mau: { chinh: '#e0a25a', phu: '#a86a30', bung: '#fff1da', nhan: '#4f8fd9' },
  } },
  tho: { ten: 'thỏ', mo_ta: {
    than: { dang: 'trung' }, dau: { dang: 'tron', co: 1.02 }, tai: { dang: 'dai', co: 0.9, mau: 'chinh', trong: 'ma' }, mat: { dang: 'tron' },
    mom: { dang: 'meo' }, duoi: { dang: 'tron', co: 0.7, mau: 'bung' }, tay: { dang: 'tay', mau: 'chinh' }, chan: { dang: 'tron', mau: 'chinh' },
    hoa_van: ['bung_sang'], phu_kien: [], canh: 'rung', kich_co: 0.92,
    mau: { chinh: '#f4efe8', phu: '#d8cdbd', bung: '#ffffff', nhan: '#f0687c' },
  } },
  ech: { ten: 'ếch', mo_ta: {
    than: { dang: 'beo' }, dau: { dang: 'rong', co: 1.05 }, tai: { dang: 'khong' }, mat: { dang: 'to', co: 1.2 },
    mom: { dang: 'khong' }, duoi: { dang: 'khong' }, tay: { dang: 'tay', mau: 'chinh' }, chan: { dang: 'banh', mau: 'chinh' },
    hoa_van: ['bung_sang'], phu_kien: [], canh: 'ao',
    mau: { chinh: '#7ccb5c', phu: '#4f9a3c', bung: '#f4f0b4', nhan: '#f0687c' },
  } },
  voi: { ten: 'voi', mo_ta: {
    than: { dang: 'tron', rong: 1.1 }, dau: { dang: 'tron', co: 1.02 }, tai: { dang: 'cup', co: 1.7, mau: 'chinh', trong: 'ma' }, mat: { dang: 'hat', co: 1.2 },
    mom: { dang: 'voi' }, duoi: { dang: 'ngan' }, tay: { dang: 'tay' }, chan: { dang: 'banh' },
    hoa_van: [], phu_kien: [], canh: 'dong',
    mau: { chinh: '#a9bdd8', phu: '#8aa2c4', bung: '#e6eefa', nhan: '#f2a94a' },
  } },
  soc: { ten: 'sóc', mo_ta: {
    than: { dang: 'trung' }, dau: { dang: 'tron', co: 0.98 }, tai: { dang: 'nhon', co: 0.75, trong: 'bung' }, mat: { dang: 'tron' },
    mom: { dang: 'cho' }, duoi: { dang: 'xu', co: 1.5 }, tay: { dang: 'tay' }, chan: { dang: 'tron' },
    hoa_van: ['bung_sang'], phu_kien: [], canh: 'rung',
    mau: { chinh: '#cc7a3a', phu: '#8a4f2a', bung: '#ffeccb', nhan: '#6fb35a' },
  } },
  cu: { ten: 'cú', mo_ta: {
    than: { dang: 'trung' }, dau: { dang: 'rong', co: 1.05 }, tai: { dang: 'nhon', co: 0.6, trong: 'phu' }, mat: { dang: 'to', co: 1.25 },
    mom: { dang: 'mo_nhon' }, duoi: { dang: 'ngan', co: 0.8 }, tay: { dang: 'canh', co: 1.1, mau: 'phu' }, chan: { dang: 'vit', mau: 'nhan' },
    hoa_van: ['bung_sang'], phu_kien: [], canh: 'dem',
    mau: { chinh: '#b0804f', phu: '#7a5230', bung: '#f2dcb3', nhan: '#f2a93a' },
  } },
  heo: { ten: 'heo', mo_ta: {
    than: { dang: 'beo' }, dau: { dang: 'tron', co: 1.02 }, tai: { dang: 'nhon', co: 0.8, mau: 'chinh', trong: 'phu' }, mat: { dang: 'hat', co: 1.25 },
    mom: { dang: 'heo' }, duoi: { dang: 'xoan' }, tay: { dang: 'tay' }, chan: { dang: 'mong', mau: 'phu' },
    hoa_van: [], phu_kien: [], canh: 'dong',
    mau: { chinh: '#f8b1c0', phu: '#e48aa2', bung: '#ffe1e6', nhan: '#8fd4ec' },
  } },
  huou: { ten: 'hươu', mo_ta: {
    than: { dang: 'trung' }, dau: { dang: 'tron', co: 0.98 }, tai: { dang: 'sung', co: 1 }, mat: { dang: 'tron', co: 1.05 },
    mom: { dang: 'meo' }, duoi: { dang: 'ngan', co: 0.8 }, tay: { dang: 'tay', mau: 'chinh' }, chan: { dang: 'mong', mau: 'phu' },
    hoa_van: ['dom', 'bung_sang'], phu_kien: [], canh: 'rung',
    mau: { chinh: '#cf9255', phu: '#8b5a34', bung: '#fbe9c9', nhan: '#e8e0c4' },
  } },
  gau: { ten: 'gấu nâu', mo_ta: {
    than: { dang: 'beo' }, dau: { dang: 'tron', co: 1.02 }, tai: { dang: 'tron', co: 0.9, mau: 'chinh', trong: 'bung' }, mat: { dang: 'hat', co: 1.2 },
    mom: { dang: 'cho' }, duoi: { dang: 'ngan' }, tay: { dang: 'tay' }, chan: { dang: 'banh' },
    hoa_van: ['bung_sang'], phu_kien: [], canh: 'tuyet',
    mau: { chinh: '#a9774d', phu: '#6d4529', bung: '#ecd0a4', nhan: '#e0584e' },
  } },
};
