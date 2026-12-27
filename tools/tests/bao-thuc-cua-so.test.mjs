// Cửa sổ báo thức (phần C): giao thức với script WPF, khung hình dựng sẵn, quản lý cửa sổ, vòng reo bằng đồng hồ giả, trình mở --trang.
// Máy kiểm thử không phải Windows và không có PowerShell: phần Windows kiểm bằng hàm thuần, kiểm tĩnh các script .ps1 (chỉ ASCII,
// C# 5, XAML đủ thẻ, lệnh và sự kiện khớp hai phía) và bản giả của tiến trình PowerShell. Chạy thật trên Windows: tools/bao-thuc-e2e.mjs.
// Test không phụ thuộc tools/lib/alarm.mjs (người A) hay alarm-task.mjs (người B): nhận bản giả qua tham số; có tệp thật thì chạy thêm
// một lượt với tệp thật (cuối tệp này).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  cmdLine, parseWinLine, isNotifyBusy, hm, windowTitle, lateLine, TEXT, TITLE, NHIP_WINDOW, MASCOT_CODES, TUNE_CODES, POSES,
  loadFrames, playbackRate, poseCmd, songCmd, menuItems, buildShowCmd, PS_BOOT, scriptPath, createPsHost, createWindowManager,
} from '../lib/alarm-window.mjs';
import { acquireLock, ringCycle, makeView, parseArgs, forkChild, launchNhip, makeLogger, CLOSE_MS, HARD_CAP_MS, MUSIC_SEC } from '../alarm.mjs';
import { pageHash, PAGES, parseArgs as launchArgs, openWhenUp } from '../launch.mjs';
import { psArgs } from '../lib/ps.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const MIN = 60_000;

// ---------- Giao thức ----------

test('cmdLine: một dòng JSON toàn ASCII, chữ có dấu thoát \\uXXXX, đọc lại đúng từng chữ', () => {
  const o = { c: 'chu', cau: 'Vài phút thôi cũng được, mình ôn nhé? 😊 "trích" \\ \n xuống dòng', n: 3, ok: false };
  const l = cmdLine(o);
  assert.match(l, /^[\x20-\x7e]+\n$/);
  assert.equal(l.split('\n').length, 2);
  assert.deepEqual(JSON.parse(l), o);
});

test('parseWinLine: mọi sự kiện script phát ra, và bỏ qua dòng rác', () => {
  for (const t of ['san-sang', 'hien-xong', 'nhac-xong', 'tuong-tac', 'nhip-hien', 'dong-xong', 'dong']) assert.deepEqual(parseWinLine(t), { type: t });
  assert.deepEqual(parseWinLine('bam:hoc'), { type: 'nut', nut: 'hoc' });
  assert.deepEqual(parseWinLine('bam:lai'), { type: 'nut', nut: 'bao-lai' });
  assert.deepEqual(parseWinLine('bam:lai15\r'), { type: 'nut', nut: 'bao-lai', phut: 15 });
  assert.deepEqual(parseWinLine('bam:de-mai'), { type: 'nut', nut: 'de-mai' });
  assert.deepEqual(parseWinLine('bam:thoi'), { type: 'nut', nut: 'thoi' });
  assert.deepEqual(parseWinLine('bam:cai-dat'), { type: 'nut', nut: 'cai-dat' });
  assert.deepEqual(parseWinLine('bam:tat-nhac'), { type: 'tat-nhac' });
  assert.deepEqual(parseWinLine('tb:5'), { type: 'tb', state: 5 });
  assert.deepEqual(parseWinLine('tb:-1'), { type: 'tb', state: -1 });
  const msg = 'Không nạp được: lỗi 0xC00D11BA';
  const b = Buffer.from(msg, 'utf8').toString('base64');
  assert.deepEqual(parseWinLine(`nhac-loi:${b}`), { type: 'nhac-loi', message: msg });
  assert.deepEqual(parseWinLine(`loi:nap:${b}`), { type: 'loi', where: 'nap', message: msg });
  for (const junk of ['', '   ', 'bam:', 'bam:../..', 'bam:lai7', 'tb:abc', 'Windows PowerShell', '#< CLIXML', 'loi:nap', '{"ev":"x"}']) assert.equal(parseWinLine(junk), null, junk);
});

test('isNotifyBusy: 1 luôn chờ; 2, 3, 4, 7 chờ trừ khi bật "vẫn reo khi toàn màn hình"; 5, 6 và giá trị lạ là bình thường', () => {
  for (const s of [1, 2, 3, 4, 7]) assert.equal(isNotifyBusy(s, false), true, `trạng thái ${s}`);
  assert.equal(isNotifyBusy(1, true), true);
  for (const s of [2, 3, 4, 7]) assert.equal(isNotifyBusy(s, true), false, `toàn màn hình ${s}`);
  for (const s of [5, 6, 0, 8, -1, NaN, undefined, null]) assert.equal(isNotifyBusy(s, false), false, `bình thường ${s}`);
});

test('giờ và chữ: hm, tiêu đề cửa sổ, dòng muộn, giọng ấm không trách móc', () => {
  const d = new Date(2026, 11, 26, 20, 5);
  assert.equal(hm(d), '20:05');
  assert.equal(windowTitle(d), 'Nhịp TOEIC: báo thức 20:05');
  assert.ok(windowTitle(d).startsWith(TITLE));
  assert.equal(lateLine(new Date(2026, 11, 26, 20, 0), new Date(2026, 11, 26, 20, 14)), 'Hẹn lúc 20:00, giờ là 20:14');
  const all = [TEXT.learn, TEXT.snooze(10), TEXT.tomorrow, TEXT.today, TEXT.mute, TEXT.settings, TEXT.snoozeMenu(5), TEXT.goodbye, TEXT.opening, TEXT.autoSnooze('20:24')].join(' ');
  assert.equal(TEXT.learn, 'Học ngay');
  assert.equal(TEXT.snooze(10), '10 phút nữa');
  assert.equal(TEXT.goodbye, 'Ừ, mai gọi lại');
  assert.doesNotMatch(all.toLowerCase(), /chuỗi|streak|điểm|mất|đừng bỏ|lười|bỏ lỡ|trễ rồi|thưởng/);
});

// ---------- Script .ps1 (kiểm tĩnh) ----------

const PS = { wpf: read('tools', 'lib', 'alarm-window.ps1'), forms: read('tools', 'lib', 'alarm-window-forms.ps1') };
const hereStrings = (src) => [...src.matchAll(/@'\r?\n([\s\S]*?)\r?\n'@/g)].map((m) => m[1]);

test('script PowerShell: chỉ ASCII (chữ có dấu đi qua JSON), không BOM, không Invoke-Expression, không ghép chữ vào mã', () => {
  for (const [k, src] of Object.entries(PS)) {
    assert.doesNotMatch(src, /[^\x00-\x7f]/, `${k}: có ký tự ngoài ASCII`);
    assert.ok(!src.startsWith('\ufeff'), `${k}: BOM`);
    assert.doesNotMatch(src, /Invoke-Expression|\biex\b|Start-Process|Add-Type\s+-Path|DownloadString|Invoke-WebRequest|Net\.WebClient/i, `${k}: lệnh không được phép`);
    assert.ok(src.split('\n').every((l) => l.length < 400), `${k}: dòng quá dài`);
    // câu nhắc và mọi chữ từ Node chỉ gán vào thuộc tính, không đưa vào Invoke / -f / chuỗi lệnh
    assert.doesNotMatch(src, /\[scriptblock\]::Create/i, `${k}: dựng mã từ chữ`);
  }
});

test('script PowerShell: phần C# chỉ dùng cú pháp C# 5 (Add-Type của PowerShell 5.1)', () => {
  for (const [k, src] of Object.entries(PS)) {
    const cs = hereStrings(src).filter((h) => /^\s*using /.test(h));
    assert.ok(cs.length >= 1, `${k}: không thấy khối C#`);
    for (const code of cs) {
      assert.doesNotMatch(code, /\$"/, `${k}: chuỗi nội suy C# 6`);
      assert.doesNotMatch(code, /\?\./, `${k}: toán tử ?. của C# 6`);
      assert.doesNotMatch(code, /\?\[/, `${k}: ?[ của C# 6`);
      assert.doesNotMatch(code, /=>/, `${k}: thân biểu thức / lambda mũi tên (dùng delegate)`);
      assert.doesNotMatch(code, /\bout\s+var\b/, `${k}: out var (C# 7)`);
      for (const line of code.split('\n').filter((l) => !/\bextern\b/.test(l))) assert.doesNotMatch(line, /\bout\s+(int|string|bool|long)\s+\w+\s*\)/, `${k}: khai báo biến ngay trong lời gọi out (C# 7): ${line.trim()}`);
      assert.doesNotMatch(code, /\bnameof\s*\(/, `${k}: nameof (C# 6)`);
      assert.doesNotMatch(code, /\bis\s+\w+\s+\w+\)/, `${k}: so khớp mẫu (C# 7)`);
      assert.doesNotMatch(code, /\bstatic\s+\w+\s+\w+\s*\(.*\)\s*=>/, `${k}: hàm thân biểu thức`);
      assert.doesNotMatch(code, /\{\s*get;\s*(set;)?\s*\}\s*=/, `${k}: khởi tạo thuộc tính tự động (C# 6)`);
      assert.equal((code.match(/\{/g) || []).length, (code.match(/\}/g) || []).length, `${k}: ngoặc nhọn C# lệch`);
    }
  }
});

test('script PowerShell: ngoặc cân, ba chữ ký tối thiểu (STA, nạp lỗi, san-sang) và nhánh thoát khi Node chết', () => {
  for (const [k, src] of Object.entries(PS)) {
    const body = src.replace(/@'\r?\n[\s\S]*?\r?\n'@/g, '').replace(/'[^'\n]*'/g, "''").replace(/#.*$/gm, '');
    for (const [o, c] of [['{', '}'], ['(', ')']]) assert.equal(body.split(o).length, body.split(c).length, `${k}: ${o}${c} lệch`);
    assert.match(src, /ApartmentState/);
    assert.match(src, /Fail 'nap'/);
    assert.match(src, /Say 'san-sang'/);
    assert.match(src, /\[Aw\]::Eof/, `${k}: không tự thoát khi stdin đóng`);
    assert.match(src, /NHIP_AW_NODE_PID/, `${k}: không dò PID của Node`);
    assert.match(src, /ConvertFrom-Json/);
    assert.match(src, /SHQueryUserNotificationState/);
  }
});

test('script WPF: cửa sổ trong suốt, trên cùng, KHÔNG lấy tiêu điểm, không hiện ở thanh tác vụ', () => {
  const xaml = hereStrings(PS.wpf).find((h) => h.trimStart().startsWith('<Window'));
  assert.ok(xaml);
  for (const a of ['WindowStyle="None"', 'AllowsTransparency="True"', 'Background="Transparent"', 'Topmost="True"', 'ShowActivated="False"', 'ShowInTaskbar="False"', 'SizeToContent="WidthAndHeight"', 'FontFamily="Segoe UI"']) assert.ok(xaml.includes(a), a);
  assert.doesNotMatch(xaml, /FontFamily="Be Vietnam/);
  // chữ ≥ 14 px
  const sizes = [...xaml.matchAll(/FontSize"?[=\s]+(?:Value=)?"(\d+(?:\.\d+)?)"/g)].map((m) => Number(m[1]));
  assert.ok(sizes.length >= 4);
  assert.ok(sizes.every((s) => s >= 14), `cỡ chữ ${sizes}`);
  // vùng bấm ≥ 24 px: nút biểu tượng 32, nút chữ cao tối thiểu 40
  assert.match(xaml, /x:Key="Bieu"[\s\S]*?Property="Width" Value="32"/);
  assert.match(xaml, /x:Key="Nut"[\s\S]*?Property="MinHeight" Value="40"/);
  // trình tự Tab: Học ngay, nút phụ, ✕, loa
  const idx = (n) => Number(new RegExp(`x:Name="${n}"[^>]*TabIndex="(\\d)"`).exec(xaml)[1]);
  assert.deepEqual([idx('Hoc'), idx('Lai'), idx('Thoi'), idx('Loa')], [0, 1, 2, 3]);
  // mã không đụng tiêu điểm
  assert.doesNotMatch(PS.wpf, /\.Activate\(\)|(?<!Allow)SetForegroundWindow|\.Focus\(\)/);
  assert.match(PS.wpf, /AllowSetForegroundWindow\(-1\)/);
});

test('script WPF: XAML đủ thẻ, mọi @MÀU@ đều được thay, mọi tên FindName có thật, mọi nút có AutomationProperties.Name', () => {
  const xaml = hereStrings(PS.wpf).find((h) => h.trimStart().startsWith('<Window'));
  // bộ kiểm XML tối thiểu: thẻ đóng mở khớp nhau
  const stack = [];
  for (const m of xaml.matchAll(/<(\/?)([A-Za-z][\w.:]*)([^>]*?)(\/?)>/g)) {
    const [, close, name, , self] = m;
    if (self) continue;
    if (close) assert.equal(stack.pop(), name, `thẻ đóng ${name} không khớp`);
    else stack.push(name);
  }
  assert.deepEqual(stack, []);
  const tokens = [...new Set([...xaml.matchAll(/@([A-Z0-9]+)@/g)].map((m) => m[1]))];
  assert.ok(tokens.length >= 6);
  for (const t of tokens) assert.match(PS.wpf, new RegExp(`\\.Replace\\('@${t}@'`), `chưa thay @${t}@`);
  const names = [...xaml.matchAll(/x:Name="(\w+)"/g)].map((m) => m[1]);
  const find = /foreach \(\$k in ([^)]*)\) \{ \$ui\[\$k\] = \$w\.FindName/.exec(PS.wpf);
  assert.ok(find);
  for (const n of [...find[1].matchAll(/'(\w+)'/g)].map((m) => m[1])) assert.ok(names.includes(n), `FindName ${n} không có trong XAML`);
  for (const b of ['Hoc', 'Lai', 'Thoi', 'Loa', 'Hinh']) assert.match(PS.wpf, new RegExp(`AutomationProperties\\]::SetName\\(\\$ui\\.${b},`), `${b}: thiếu tên cho trình đọc màn hình`);
  assert.match(PS.wpf, /AutomationProperties\]::SetName\(\$w,/);
  // sáng và tối
  assert.match(PS.wpf, /function Pal/);
  assert.match(PS.wpf, /-eq 'dark'/);
});

test('script WPF: nghe đủ lệnh của Node, phát đủ sự kiện Node hiểu', () => {
  const cmds = [...PS.wpf.matchAll(/^\s*'([a-z-]+)' \{/gm)].map((m) => m[1]);
  for (const c of ['hien', 'dang', 'chu', 'nut', 'nhac', 'thu-gon', 'doi-nhip', 'hoi', 'dong', 'thoat']) assert.ok(cmds.includes(c), `WPF thiếu lệnh ${c}`);
  const forms = [...PS.forms.matchAll(/^\s*'([a-z-]+)' \{/gm)].map((m) => m[1]);
  for (const c of ['hien', 'chu', 'doi-nhip', 'hoi', 'dong', 'thoat']) assert.ok(forms.includes(c), `WinForms thiếu lệnh ${c}`);
  for (const ev of ['san-sang', 'hien-xong', 'nhac-xong', 'tuong-tac', 'nhip-hien', 'dong-xong', "'dong'", 'bam:', 'tb:', 'nhac-loi:']) assert.ok(PS.wpf.includes(ev), `WPF không phát ${ev}`);
  for (const ev of ['san-sang', 'hien-xong', 'nhip-hien', 'dong-xong', "'dong'", 'bam:', 'tb:']) assert.ok(PS.forms.includes(ev), `WinForms không phát ${ev}`);
  // mọi nút bấm của menu và nút Node biết
  for (const id of ["'hoc'", "'thoi'", 'phuId']) assert.ok(PS.wpf.includes(id));
  // nhạc hỏng không được làm chết: bắt MediaFailed
  assert.match(PS.wpf, /Add_MediaFailed/);
  assert.match(PS.wpf, /Say \('nhac-loi:'/);
  // giảm chuyển động của Windows
  assert.match(PS.wpf, /ClientAreaAnimation/);
});

test('script mồi ngắn (không vượt giới hạn dòng lệnh 32.767) và trỏ tới đúng tệp', () => {
  assert.ok(PS_BOOT.length < 400);
  assert.ok(['powershell.exe', ...psArgs(PS_BOOT)].join(' ').length < 2000);
  assert.match(PS_BOOT, /\$env:NHIP_AW_FILE/);
  assert.equal(scriptPath('C:/Nhip', 'wpf'), path.join('C:/Nhip', 'tools', 'lib', 'alarm-window.ps1'));
  assert.equal(scriptPath('C:/Nhip', 'forms'), path.join('C:/Nhip', 'tools', 'lib', 'alarm-window-forms.ps1'));
  assert.ok(fs.existsSync(scriptPath(ROOT, 'wpf')) && fs.existsSync(scriptPath(ROOT, 'forms')));
});

// ---------- Khung hình ----------

const FR = loadFrames(ROOT);
const pngSize = (f) => { const b = fs.readFileSync(f); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), depth: b[24], color: b[25] }; };

test('khung hình: đủ 8 con × 4 dáng, tệp có thật, PNG 256 màu đúng cỡ tấm, tổng ≤ 6 MB, vòng lặp khép', () => {
  assert.ok(FR, 'thiếu assets/bao-thuc/khung/khung.json');
  assert.equal(FR.v, 1);
  assert.ok(FR.px >= 160 && FR.cols >= 4);
  let total = 0;
  for (const m of MASCOT_CODES) {
    const c = FR.con[m];
    assert.ok(c, `thiếu con ${m}`);
    assert.ok(c.bpm > 60 && c.b > 0.2 && c.b < 1);
    assert.ok(TUNE_CODES.includes(c.nhac));
    for (const p of POSES) {
      const d = c.dang[p];
      assert.ok(d, `thiếu ${m}-${p}`);
      const f = path.join(ROOT, 'assets', 'bao-thuc', 'khung', d.tep);
      assert.equal(d.tep, `${m}-${p}.png`);
      const z = pngSize(f);
      assert.equal(z.color, 3, `${d.tep}: không phải PNG bảng màu`);
      assert.equal(z.w, FR.cols * FR.px, `${d.tep}: rộng`);
      assert.equal(z.h, Math.ceil(d.n / FR.cols) * FR.px, `${d.tep}: cao`);
      assert.ok(d.n >= 8 && d.tu >= 0 && d.tu < d.n && d.vong > 200, `${d.tep}: số khung`);
      assert.ok(d.khep <= 3, `${d.tep}: vòng lặp không khép (độ lệch ${d.khep})`);
      assert.ok(d.fps >= 6 && d.fps <= 30, `${d.tep}: fps ${d.fps}`);
      total += fs.statSync(f).size;
    }
  }
  assert.ok(total <= 6 * 1024 * 1024, `tổng ${total} byte`);
  // không tệp thừa
  const files = fs.readdirSync(path.join(ROOT, 'assets', 'bao-thuc', 'khung')).filter((f) => f.endsWith('.png'));
  assert.equal(files.length, MASCOT_CODES.length * POSES.length);
});

test('khung hình: bảng nhạc trong khung.json đủ tám bản (bpm, giây) cho tốc độ theo nhịp và vòng lặp nhạc', () => {
  for (const t of TUNE_CODES) {
    assert.ok(FR.nhac && FR.nhac[t], `thiếu nhạc ${t}`);
    assert.ok(FR.nhac[t].bpm > 60 && FR.nhac[t].giay > 5);
  }
});

test('playbackRate / poseCmd / songCmd', () => {
  const fake = { v: 1, px: 240, cols: 8, nhac: { lonton: { bpm: 100, giay: 14.5 }, vuon: { bpm: 150, giay: 13 }, rung: { bpm: 900, giay: 1 } }, con: { ket: { bpm: 100, dang: { ring: { tep: 'ket-ring.png', n: 20, tu: 0, vong: 1000 }, cheer: { tep: 'ket-cheer.png', n: 50, tu: 30, vong: 1000 } } } } };
  assert.equal(playbackRate(fake, 'ket', 'lonton'), 1);
  assert.equal(playbackRate(fake, 'ket', 'vuon'), 1.5);
  assert.equal(playbackRate(fake, 'ket', 'rung'), 1.6, 'chặn trên');
  assert.equal(playbackRate(fake, 'ket', null), 1);
  assert.equal(playbackRate(null, 'ket', 'vuon'), 1);
  const p = poseCmd({ frames: fake, root: '/r', mascot: 'ket', pose: 'ring', tune: 'vuon' });
  assert.deepEqual({ ...p, tep: path.basename(p.tep) }, { c: 'dang', dang: 'ring', tep: 'ket-ring.png', cot: 8, px: 240, n: 20, tu: 0, buoc: 33.33, tinh: false });
  const q = poseCmd({ frames: fake, root: '/r', mascot: 'ket', pose: 'cheer', tune: 'lonton', still: true });
  assert.equal(q.buoc, 50, 'đoạn lặp 20 khung trong 1000 ms');
  assert.equal(q.tinh, true);
  assert.equal(poseCmd({ frames: fake, root: '/r', mascot: 'mun', pose: 'ring' }), null);
  assert.equal(poseCmd({ frames: null, root: '/r', mascot: 'ket', pose: 'ring' }), null);
  const s = songCmd({ root: '/r', tune: 'lonton', gain: 0.3, frames: fake, exists: () => true });
  assert.deepEqual({ ...s, mp3: path.basename(s.mp3) }, { c: 'nhac', mp3: 'lonton.mp3', gain: 0.3, giay: 14.5, tong: 60, vao: 5, ra: 3 });
  assert.equal(songCmd({ root: '/r', tune: 'khong', gain: 0.3, frames: fake, exists: () => true }), null);
  assert.equal(songCmd({ root: '/r', tune: '../x', gain: 0.3, frames: fake, exists: () => true }), null, 'mã nhạc lạ');
  assert.equal(songCmd({ root: '/r', tune: 'lonton', gain: 0.3, frames: fake, exists: () => false }), null);
  assert.equal(songCmd({ root: '/r', tune: 'lonton', gain: 7, frames: fake, exists: () => true }).gain, 1);
});

test('buildShowCmd: câu nhắc chỉ là dữ liệu; nút phụ đổi thành "Để mai" khi hết báo lại; menu đúng', () => {
  const evil = '"; Remove-Item -Recurse C:\\ ; $x = \'</TextBlock><Button/>';
  const base = { title: 'Nhịp TOEIC: báo thức 20:00', line: evil, lateLine: '', silent: false, mascot: 'ket', tune: 'lonton', gain: 0.5, motion: 'full', theme: 'light', snoozeMin: 10, snoozeLeft: 3 };
  const c = buildShowCmd(base, { frames: FR, root: ROOT });
  assert.equal(c.c, 'hien');
  assert.equal(c.cau, evil);
  assert.deepEqual(c.phu, { id: 'lai', chu: '10 phút nữa' });
  assert.equal(c.hoc, 'Học ngay');
  assert.equal(c.tinh, false);
  assert.ok(c.dang && c.dang.tep.endsWith('ket-ring.png'));
  assert.deepEqual(c.menu.map((m) => m.id), ['hoc', 'lai5', 'lai10', 'lai15', 'tat-nhac', 'thoi', 'cai-dat']);
  const last = buildShowCmd({ ...base, snoozeLeft: 0, silent: true, motion: 'off', theme: 'dark', lateLine: 'Hẹn lúc 20:00, giờ là 20:14' }, { frames: FR, root: ROOT });
  assert.deepEqual(last.phu, { id: 'de-mai', chu: 'Để mai' });
  assert.equal(last.tinh, true);
  assert.equal(last.theme, 'dark');
  assert.equal(last.muon, 'Hẹn lúc 20:00, giờ là 20:14');
  assert.deepEqual(last.menu.map((m) => m.id), ['hoc', 'de-mai', 'thoi', 'cai-dat'], 'im tiếng: không có "Tắt nhạc"');
  assert.deepEqual(menuItems({ snoozeLeft: 3, playing: false }).map((m) => m.id), ['hoc', 'lai5', 'lai10', 'lai15', 'thoi', 'cai-dat']);
  // cả lệnh đi qua cmdLine vẫn là một dòng ASCII đọc lại được
  const line = cmdLine(c);
  assert.deepEqual(JSON.parse(line).cau, evil);
  assert.match(line, /^[\x20-\x7e]+\n$/);
});

// ---------- Bản giả tiến trình PowerShell ----------

/** spawnPs giả: mỗi lần gọi tạo một "tiến trình" ghi lại stdin; behave(proc) cho kịch bản trả lời. */
function fakeSpawn(behave) {
  const procs = [];
  const spawnPs = (script, opts) => {
    const proc = new EventEmitter();
    proc.stdout = new EventEmitter(); proc.stdout.setEncoding = () => {};
    proc.stderr = new EventEmitter(); proc.stderr.setEncoding = () => {};
    proc.lines = [];
    proc.stdin = { destroyed: false, write(s) { for (const l of s.split('\n').filter(Boolean)) { const o = JSON.parse(l); proc.lines.push(o); queueMicrotask(() => behave(proc, o)); } return true; }, end() { proc.ended = true; }, on() {} };
    proc.say = (l) => proc.stdout.emit('data', `${l}\r\n`);
    proc.kill = () => { proc.killed = true; proc.exit(null); };
    proc.exit = (code = 0) => { proc.stdin.destroyed = true; proc.emit('exit', code, null); };
    proc.script = script; proc.opts = opts;
    procs.push(proc);
    queueMicrotask(() => behave(proc, { c: '__start' }));
    return proc;
  };
  return { spawnPs, procs };
}
const goodHost = (proc, c) => {
  if (c.c === '__start') proc.say('san-sang');
  else if (c.c === 'hien') proc.say('hien-xong');
  else if (c.c === 'hoi') proc.say('tb:2');
  else if (c.c === 'dong') proc.say('dong-xong');
};
const VIEW = { title: 'Nhịp TOEIC: báo thức 20:00', line: 'Vài phút thôi cũng được, mình ôn nhé?', lateLine: '', silent: false, mascot: 'ket', tune: 'lonton', gain: 0.4, motion: 'full', theme: 'light', snoozeMin: 10, snoozeLeft: 3 };
const mgr = (spawnPs, extra = {}) => createWindowManager({ root: ROOT, platform: 'win32', spawnPs, showTimeoutMs: 80, ackMs: 80, frames: FR, exists: () => true, nodePid: 4242, ...extra });

test('createWindowManager: show chạy script WPF đúng tệp, gửi hien rồi nhac; sự kiện nút → vòng reo', async () => {
  const f = fakeSpawn(goodHost);
  const w = mgr(f.spawnPs);
  const evs = [];
  w.onEvent((e) => evs.push(e));
  await w.prepare();
  assert.equal(f.procs.length, 1);
  assert.equal(f.procs[0].script, PS_BOOT);
  assert.equal(f.procs[0].opts.env.NHIP_AW_FILE, scriptPath(ROOT, 'wpf'));
  assert.equal(f.procs[0].opts.env.NHIP_AW_NODE_PID, '4242');
  const r = await w.show(VIEW);
  assert.deepEqual(r, { ok: true, kind: 'wpf' });
  assert.equal(w.isOpen(), true);
  assert.deepEqual(f.procs[0].lines.map((l) => l.c), ['hien', 'nhac']);
  assert.equal(f.procs[0].lines[0].cau, VIEW.line);
  assert.ok(f.procs[0].lines[1].mp3.endsWith('lonton.mp3'));
  f.procs[0].say('bam:lai10'); f.procs[0].say('tuong-tac'); f.procs[0].say('nhac-xong'); f.procs[0].say('rác của PowerShell'); f.procs[0].say('bam:hoc');
  assert.deepEqual(evs, [{ type: 'nut', nut: 'bao-lai', phut: 10 }, { type: 'tuong-tac' }, { type: 'nhac-xong' }, { type: 'nut', nut: 'hoc' }]);
  // đổi dáng: bổ sung tấm khung theo con đang hiện
  assert.equal(w.send({ c: 'dang', dang: 'cheer' }), true);
  const cheer = f.procs[0].lines.at(-1);
  assert.equal(cheer.dang, 'cheer');
  assert.ok(cheer.tep.endsWith('ket-cheer.png') && cheer.n > 8);
  w.send({ c: 'thu-gon' });
  assert.equal(f.procs[0].lines.at(-1).c, 'thu-gon');
  await w.close();
  assert.equal(f.procs[0].lines.at(-1).c, 'dong');
  assert.equal(w.isOpen(), false);
  evs.length = 0;
  f.procs[0].say('bam:hoc');
  assert.deepEqual(evs, [], 'đã đóng thì bỏ qua nút bấm muộn');
  await w.shutdown();
  assert.equal(f.procs[0].lines.at(-1).c, 'thoat');
  assert.ok(f.procs[0].ended);
});

test('createWindowManager: im tiếng thì không gửi nhac; không có tệp nhạc thì thôi', async () => {
  const f = fakeSpawn(goodHost);
  const w = mgr(f.spawnPs);
  assert.equal((await w.show({ ...VIEW, silent: true })).ok, true);
  assert.deepEqual(f.procs[0].lines.map((l) => l.c), ['hien']);
  const g = fakeSpawn(goodHost);
  const w2 = mgr(g.spawnPs, { exists: () => false });
  await w2.show(VIEW);
  assert.deepEqual(g.procs[0].lines.map((l) => l.c), ['hien']);
});

test('createWindowManager: WPF báo lỗi nạp → chuyển sang hộp WinForms dự phòng, vẫn hiện được', async () => {
  const logs = [];
  const f = fakeSpawn((proc, c) => {
    if (proc.opts.env.NHIP_AW_FILE.endsWith('alarm-window.ps1')) { if (c.c === '__start') proc.say(`loi:nap:${Buffer.from('Không nạp được WPF').toString('base64')}`); return; }
    goodHost(proc, c);
  });
  const w = mgr(f.spawnPs, { log: (m) => logs.push(m) });
  const r = await w.show(VIEW);
  assert.deepEqual(r, { ok: true, kind: 'forms' });
  assert.equal(f.procs.length, 2);
  assert.ok(f.procs[1].opts.env.NHIP_AW_FILE.endsWith('alarm-window-forms.ps1'));
  assert.equal(f.procs[1].lines[0].c, 'hien');
  assert.ok(logs.some((m) => /WPF/.test(m) && /Không nạp được WPF/.test(m)), logs.join('|'));
  assert.equal(f.procs[1].lines.some((l) => l.c === 'nhac'), false, 'hộp dự phòng không phát nhạc (tiếng hệ thống)');
  // lần hiện sau (sau báo lại) đi thẳng hộp dự phòng
  await w.close();
  const r2 = await w.show(VIEW);
  assert.equal(r2.kind, 'forms');
  assert.equal(f.procs.length, 2);
});

test('createWindowManager: WPF im lặng quá hạn không báo san-sang → hộp dự phòng; cả hai hỏng → ok false kèm lý do', async () => {
  const f = fakeSpawn((proc, c) => { if (proc.opts.env.NHIP_AW_FILE.endsWith('alarm-window.ps1')) return; goodHost(proc, c); });
  const r = await mgr(f.spawnPs).show(VIEW);
  assert.equal(r.kind, 'forms');
  assert.equal(r.ok, true);
  const logs = [];
  const g = fakeSpawn(() => {});
  const r2 = await mgr(g.spawnPs, { log: (m) => logs.push(m) }).show(VIEW);
  assert.equal(r2.ok, false);
  assert.match(r2.why, /không báo sẵn sàng/);
  assert.ok(logs.length >= 2);
});

test('createWindowManager: hiện lỗi (loi:hien) → dự phòng; tiến trình chết khi đang mở → sự kiện dong crash', async () => {
  const f = fakeSpawn((proc, c) => {
    if (c.c === '__start') proc.say('san-sang');
    if (c.c === 'hien') { if (proc.opts.env.NHIP_AW_FILE.endsWith('alarm-window.ps1')) proc.say(`loi:hien:${Buffer.from('XamlParseException').toString('base64')}`); else proc.say('hien-xong'); }
  });
  const w = mgr(f.spawnPs);
  const evs = [];
  w.onEvent((e) => evs.push(e));
  const r = await w.show(VIEW);
  assert.equal(r.kind, 'forms');
  f.procs[1].exit(1);
  await new Promise((r2) => setTimeout(r2, 5));
  const gone = evs.find((e) => e.type === 'dong');
  assert.ok(gone && gone.crash === true);
  assert.equal(w.isOpen(), false);
});

test('createWindowManager: notifyState hỏi script (số thật), chết thì -1; không phải Windows thì 5 và show từ chối', async () => {
  const f = fakeSpawn(goodHost);
  const w = mgr(f.spawnPs);
  assert.equal(await w.notifyState(), 2);
  assert.equal(f.procs[0].lines.at(-1).c, 'hoi');
  const g = fakeSpawn((proc, c) => { if (c.c === '__start') proc.say('san-sang'); if (c.c === 'hoi') proc.exit(1); });
  assert.equal(await mgr(g.spawnPs).notifyState(), -1);
  const h = fakeSpawn(goodHost);
  const lin = createWindowManager({ root: ROOT, platform: 'linux', spawnPs: h.spawnPs, frames: FR });
  assert.equal(await lin.notifyState(), 5);
  assert.equal((await lin.show(VIEW)).ok, false);
  assert.equal(h.procs.length, 0, 'không khởi động PowerShell trên máy không phải Windows');
});

test('createPsHost: ghép dòng bị cắt giữa chừng, bỏ dòng rác, spawn ném lỗi thì báo thoát', async () => {
  const f = fakeSpawn(() => {});
  const evs = [];
  const exits = [];
  const h = createPsHost({ file: 'x.ps1', spawnPs: f.spawnPs, onEvent: (e) => evs.push(e), onExit: (i) => exits.push(i) });
  f.procs[0].stdout.emit('data', 'bam:ho');
  f.procs[0].stdout.emit('data', 'c\r\nsan-');
  f.procs[0].stdout.emit('data', 'sang\n');
  assert.deepEqual(evs, [{ type: 'nut', nut: 'hoc' }, { type: 'san-sang' }]);
  assert.equal(h.send({ c: 'hoi' }), true);
  f.procs[0].exit(0);
  assert.equal(exits.length, 1);
  assert.equal(h.send({ c: 'hoi' }), false);
  const exits2 = [];
  createPsHost({ file: 'x.ps1', spawnPs: () => { throw new Error('ENOENT'); }, onExit: (i) => exits2.push(i) });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(exits2[0].error, 'ENOENT');
});

// ---------- Vòng reo bằng đồng hồ giả ----------

/** Bản giả của tools/lib/alarm.mjs đúng hợp đồng (chỉ những hàm vòng reo dùng). */
function fakeLib(over = {}) {
  const st = {
    cfg: { on: true, times: ['20:00'], days: [0, 1, 2, 3, 4, 5, 6], mascot: 'ket', tune: 'lonton', volume: 55, snoozeMin: 10, skipWhenDone: true, ringFullscreen: false, skipDay: null, motion: 'theo-nhip', lines: [] },
    today: { day: '', done: false, busyUntil: 0, activeAt: 0, theme: 'light', motion: 'full' },
    log: [], verdict: { ring: 'co', why: '', late: false }, ...over,
  };
  return {
    st,
    LATE_MS: 3 * MIN, MAX_LATE_MS: 75 * MIN, MAX_SNOOZE: 3, AUTO_REPEAT_MS: 10 * MIN, HOLD_MS: 60 * MIN, LOCK_NAME: '.alarm.lock',
    readConfig: () => ({ ...st.cfg }), readToday: () => ({ ...st.today }),
    lastDue: (cfg, now) => new Date(Math.floor(now / MIN) * MIN - Number(st.dueAgoMin || 0) * MIN),
    decide: (a) => { st.decided = a; return st.verdict; },
    lastRung: () => null, takeTest: () => false,
    messageFor: () => 'Vài phút thôi cũng được, mình ôn nhé?', gainOf: (v) => 10 ** (((v - 100) * 0.36) / 20),
    appendLog: (_d, row) => st.log.push(row),
  };
}
/** Đồng hồ giả: sleep tiến thời gian rồi chạy việc hẹn giờ tới hạn. */
function fakeClock(start = new Date(2026, 11, 26, 20, 0, 0).getTime()) {
  const c = { t: start, timers: [] };
  c.now = () => c.t;
  c.at = (ms, fn) => { c.timers.push({ at: start + ms, fn }); };
  c.after = (ms, fn) => { c.timers.push({ at: c.t + ms, fn }); };
  c.sleep = async (ms) => {
    c.t += ms;
    for (const tm of c.timers.filter((x) => x.at <= c.t)) { c.timers.splice(c.timers.indexOf(tm), 1); tm.fn(); }
    await Promise.resolve();
  };
  return c;
}
function fakeWin(clock, { states = [], showResult = null } = {}) {
  const w = { shows: [], sent: [], closes: [], opened: [], handler: null };
  w.onEvent = (fn) => { w.handler = fn; return () => { w.handler = null; }; };
  w.prepare = async () => {};
  w.show = async (v) => { w.shows.push({ at: clock.t, v }); return showResult || { ok: true, kind: 'wpf' }; };
  w.send = (c) => { w.sent.push({ at: clock.t, ...c }); return true; };
  w.close = async () => { w.closes.push(clock.t); };
  w.notifyState = async () => (states.length ? states.shift() : 5);
  w.emit = (ev) => w.handler && w.handler(ev);
  w.cmds = (c) => w.sent.filter((s) => s.c === c);
  return w;
}
const run = async (lib, win, clock, over = {}) => {
  const opened = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-ring-'));
  const r = await ringCycle({ lib, dataDir: dir, kind: 'lich', win, now: clock.now, sleep: clock.sleep, notifyState: () => win.notifyState(), openApp: (t) => opened.push(t), log: () => {}, ...over });
  fs.rmSync(dir, { recursive: true, force: true });
  return { r, opened };
};

test('ringCycle: Học ngay → mở Nhịp (on-nhanh), linh vật ăn mừng, chữ "Đang mở Nhịp…", chờ cửa sổ Nhịp rồi đóng, ghi "hoc"', async () => {
  const clock = fakeClock(); const lib = fakeLib(); const win = fakeWin(clock);
  clock.after(20_000, () => win.emit({ type: 'nut', nut: 'hoc' }));
  clock.after(23_000, () => win.emit({ type: 'nhip-hien' }));
  const { r, opened } = await run(lib, win, clock);
  assert.equal(r.result, 'hoc');
  assert.deepEqual(opened, ['on-nhanh']);
  assert.ok(win.sent.some((s) => s.c === 'dang' && s.dang === 'cheer'));
  const say = win.cmds('chu').at(-1);
  assert.equal(say.cau, 'Đang mở Nhịp…');
  assert.equal(say.nut, false);
  const watch = win.cmds('doi-nhip')[0];
  assert.equal(watch.khop, NHIP_WINDOW.part);
  assert.equal(watch.tru, NHIP_WINDOW.not);
  assert.ok(clock.t - new Date(2026, 11, 26, 20, 0, 0).getTime() < 30_000, 'đóng ngay khi thấy Nhịp, không chờ đủ 8 giây');
  assert.equal(lib.st.log.at(-1).result, 'hoc');
  assert.equal(win.closes.length, 1);
});

test('ringCycle: Học ngay mà Nhịp không hiện thì đóng sau 8 giây', async () => {
  const clock = fakeClock(); const lib = fakeLib(); const win = fakeWin(clock);
  clock.after(5_000, () => win.emit({ type: 'nut', nut: 'hoc' }));
  const t0 = clock.t;
  const { r } = await run(lib, win, clock);
  assert.equal(r.result, 'hoc');
  assert.ok(clock.t - t0 >= 5_000 + 8_000 && clock.t - t0 < 5_000 + 8_000 + 2_000, `đóng lúc +${clock.t - t0} ms`);
});

test('ringCycle: ✕ / Esc (Hôm nay thôi) hiện "Ừ, mai gọi lại" một giây rồi đóng; Để mai ghi het-bao-lai', async () => {
  let clock = fakeClock(); let lib = fakeLib(); let win = fakeWin(clock);
  clock.after(10_000, () => win.emit({ type: 'nut', nut: 'thoi' }));
  let t0 = clock.t;
  let { r } = await run(lib, win, clock);
  assert.equal(r.result, 'thoi');
  assert.equal(win.cmds('chu').at(-1).cau, 'Ừ, mai gọi lại');
  assert.ok(clock.t - t0 >= 10_000 + CLOSE_MS && clock.t - t0 <= 10_000 + CLOSE_MS + 1500);
  assert.equal(CLOSE_MS, 1000);
  clock = fakeClock(); lib = fakeLib(); win = fakeWin(clock);
  clock.after(10_000, () => win.emit({ type: 'nut', nut: 'de-mai' }));
  ({ r } = await run(lib, win, clock));
  assert.equal(r.result, 'het-bao-lai');
});

test('ringCycle: Báo lại 3 lần giữ nguyên lời kể cả qua mốc 60 phút, lần 4 chỉ còn "Để mai"; cửa sổ đóng trong lúc chờ', async () => {
  const clock = fakeClock(); const lib = fakeLib(); const win = fakeWin(clock);
  lib.st.cfg.snoozeMin = 15;
  // bấm báo lại mỗi lần ngay khi hiện
  let n = 0;
  const orig = win.show;
  win.show = async (v) => { const r = await orig(v); n += 1; clock.after(5_000, () => win.emit({ type: 'nut', nut: 'bao-lai' })); if (n === 4) { clock.timers.length = 0; clock.after(5_000, () => win.emit({ type: 'nut', nut: 'hoc' })); } return r; };
  const { r } = await run(lib, win, clock);
  assert.equal(win.shows.length, 4);
  assert.deepEqual(win.shows.map((s) => s.v.snoozeLeft), [3, 2, 1, 0]);
  assert.equal(r.result, 'hoc');
  assert.equal(r.detail, 'Sau 3 lần báo lại');
  const gaps = win.shows.slice(1).map((s, i) => s.at - win.closes[i]);
  assert.ok(gaps.every((g) => g >= 15 * MIN - 100 && g <= 15 * MIN + 100), `khoảng đóng → hiện lại ${gaps}`);
  assert.ok(win.shows[3].at - new Date(2026, 11, 26, 20, 0, 0).getTime() > 45 * MIN);
});

test('ringCycle: chuột phải "Báo lại 5 phút" dùng đúng 5 phút; "Cài đặt báo thức" mở trang cài đặt', async () => {
  let clock = fakeClock(); let lib = fakeLib(); let win = fakeWin(clock);
  let n = 0;
  const orig = win.show;
  win.show = async (v) => { const r = await orig(v); n += 1; if (n === 1) clock.after(3_000, () => win.emit({ type: 'nut', nut: 'bao-lai', phut: 5 })); else clock.after(3_000, () => win.emit({ type: 'nut', nut: 'thoi' })); return r; };
  await run(lib, win, clock);
  assert.equal(win.shows.length, 2);
  const gap = win.shows[1].at - win.closes[0];
  assert.ok(gap >= 5 * MIN - 100 && gap <= 5 * MIN + 100, `chờ ${gap} ms`);
  clock = fakeClock(); lib = fakeLib(); win = fakeWin(clock);
  clock.after(3_000, () => win.emit({ type: 'nut', nut: 'cai-dat' }));
  clock.after(4_000, () => win.emit({ type: 'nhip-hien' }));
  const t0 = clock.t;
  const { opened } = await run(lib, win, clock);
  assert.deepEqual(opened, ['bao-thuc']);
  const watch = win.cmds('doi-nhip')[0];
  assert.ok(watch, 'bấm Cài đặt báo thức phải gửi lệnh doi-nhip');
  assert.equal(watch.khop, NHIP_WINDOW.part);
  assert.equal(watch.tru, NHIP_WINDOW.not);
  assert.ok(clock.t - t0 < 6_000, 'đóng ngay khi thấy Nhịp, không treo 8 giây');
});

test('ringCycle: hết nhạc → bóng lời thu lại, linh vật ngủ; bấm vào linh vật hay tắt nhạc là có tương tác, 10 phút tính lại', async () => {
  const clock = fakeClock(); const lib = fakeLib(); const win = fakeWin(clock);
  clock.after(MUSIC_SEC * 1000, () => win.emit({ type: 'nhac-xong' }));
  clock.after(MUSIC_SEC * 1000 + 5_000, () => win.emit({ type: 'nut', nut: 'thoi' }));
  await run(lib, win, clock);
  const calmAt = win.cmds('thu-gon')[0].at;
  assert.ok(calmAt - new Date(2026, 11, 26, 20, 0, 0).getTime() <= MUSIC_SEC * 1000 + 2000);
  assert.ok(win.sent.some((s) => s.c === 'dang' && s.dang === 'sleep'));
  // tương tác lúc 9 phút: mốc 10 phút dời tới 19 phút
  const c2 = fakeClock(); const l2 = fakeLib(); const w2 = fakeWin(c2);
  c2.after(9 * MIN, () => w2.emit({ type: 'tuong-tac' }));
  c2.after(18 * MIN, () => w2.emit({ type: 'tat-nhac' }));
  c2.after(40 * MIN, () => w2.emit({ type: 'nut', nut: 'thoi' }));
  await run(l2, w2, c2);
  assert.ok(w2.closes[0] > c2.timers.length * 0 + new Date(2026, 11, 26, 20, 0, 0).getTime() + 27 * MIN - 1000, 'lần báo lại tự động tính từ lần tương tác cuối (18 phút + 10)');
});

test('ringCycle: 10 phút không ai bấm → tự báo lại một lần; vẫn không → linh vật ngủ im tới hết 60 phút kể từ giờ hẹn, ghi khong-bam', async () => {
  const clock = fakeClock(); const lib = fakeLib(); const win = fakeWin(clock);
  const t0 = clock.t;
  const { r } = await run(lib, win, clock);
  assert.equal(r.result, 'khong-bam');
  assert.equal(win.shows.length, 2, 'một lần tự báo lại');
  assert.ok(win.shows[1].at - t0 >= 10 * MIN + 10 * MIN - 5_000, 'hiện lại sau 10 phút nghe + 10 phút báo lại');
  assert.equal(win.cmds('chu').some((c) => /báo lại lúc 20:20/.test(c.cau)), true, win.cmds('chu').map((c) => c.cau).join('|'));
  assert.ok(win.cmds('thu-gon').length >= 1);
  assert.ok(clock.t - t0 >= 60 * MIN - 2_000 && clock.t - t0 <= 61 * MIN, `kết thúc lúc +${(clock.t - t0) / MIN} phút`);
  assert.equal(lib.st.log.at(-1).result, 'khong-bam');
});

test('ringCycle: máy bận (toàn màn hình, khoá) thì chờ 30 giây hỏi một lần, hết bận hiện IM TIẾNG; quá 60 phút thì thôi', async () => {
  let clock = fakeClock(); let lib = fakeLib(); let win = fakeWin(clock, { states: [2, 2, 5] });
  clock.after(2 * MIN, () => win.emit({ type: 'nut', nut: 'thoi' }));
  const t0 = clock.t;
  await run(lib, win, clock);
  assert.equal(win.shows.length, 1);
  assert.equal(win.shows[0].v.silent, true);
  assert.ok(win.shows[0].at - t0 >= 60_000 && win.shows[0].at - t0 <= 61_000, 'hỏi lại mỗi 30 giây: hai lần bận → +60 giây');
  clock = fakeClock(); lib = fakeLib(); win = fakeWin(clock);
  win.notifyState = async () => 1;
  const { r } = await run(lib, win, clock);
  assert.equal(r.result, 'qua-muon');
  assert.equal(win.shows.length, 0);
  // bật "vẫn reo khi toàn màn hình": 2 không chặn, 1 (khoá) vẫn chặn
  clock = fakeClock(); lib = fakeLib(); lib.st.cfg.ringFullscreen = true; win = fakeWin(clock, { states: [2] });
  clock.after(3_000, () => win.emit({ type: 'nut', nut: 'thoi' }));
  await run(lib, win, clock);
  assert.equal(win.shows.length, 1);
  assert.equal(win.shows[0].v.silent, false);
  assert.equal(win.shows[0].at, clock.t - (clock.t - win.shows[0].at));
});

test('ringCycle: lượt thử không chờ máy bận; quyết định "co-im" hiện không nhạc; "khong" thì không hiện gì', async () => {
  let clock = fakeClock(); let lib = fakeLib(); let win = fakeWin(clock, { states: [2] });
  clock.after(3_000, () => win.emit({ type: 'nut', nut: 'thoi' }));
  await run(lib, win, clock, { kind: 'thu' });
  assert.equal(win.shows.length, 1);
  assert.equal(win.shows[0].v.silent, false);
  clock = fakeClock(); lib = fakeLib({ verdict: { ring: 'co-im', why: '', late: true } }); win = fakeWin(clock);
  lib.st.dueAgoMin = 14;
  clock.after(3_000, () => win.emit({ type: 'nut', nut: 'thoi' }));
  await run(lib, win, clock);
  assert.equal(win.shows[0].v.silent, true);
  assert.equal(win.shows[0].v.lateLine, 'Hẹn lúc 19:46, giờ là 20:00');
  clock = fakeClock(); lib = fakeLib({ verdict: { ring: 'khong', why: 'im-hoc-du', late: false } }); win = fakeWin(clock);
  const { r } = await run(lib, win, clock);
  assert.equal(r.rang, false);
  assert.equal(win.shows.length, 0);
  assert.equal(lib.st.log.at(-1).result, 'im-hoc-du');
});

test('ringCycle: cửa sổ không hiện được → loi kèm lý do; cửa sổ chết bất ngờ → loi; người dùng đóng bằng cách khác → thoi; khoá nhường chỗ → thoi', async () => {
  let clock = fakeClock(); let lib = fakeLib(); let win = fakeWin(clock, { showResult: { ok: false, why: 'WPF và WinForms đều hỏng' } });
  let { r } = await run(lib, win, clock);
  assert.equal(r.result, 'loi');
  assert.match(r.detail, /WPF và WinForms đều hỏng/);
  clock = fakeClock(); lib = fakeLib(); win = fakeWin(clock);
  clock.after(5_000, () => win.emit({ type: 'dong', why: 'tiến trình PowerShell đã thoát', crash: true }));
  ({ r } = await run(lib, win, clock));
  assert.equal(r.result, 'loi');
  clock = fakeClock(); lib = fakeLib(); win = fakeWin(clock);
  clock.after(5_000, () => win.emit({ type: 'dong', why: 'x' }));
  ({ r } = await run(lib, win, clock));
  assert.equal(r.result, 'dong-cua-so');
  clock = fakeClock(); lib = fakeLib(); win = fakeWin(clock);
  let yielded = false;
  clock.after(8_000, () => { yielded = true; });
  const lock = { beat() {}, yieldRequested: () => yielded };
  ({ r } = await run(lib, win, clock, { lock, kind: 'thu' }));
  assert.equal(r.result, 'nhuong');
  assert.match(r.detail, /Nhường chỗ/);
});

test('ringCycle: lỗi phát nhạc được ghi vào chi tiết nhưng không dừng báo thức; kẹt quá 2 giờ rưỡi thì dừng', async () => {
  let clock = fakeClock(); let lib = fakeLib(); let win = fakeWin(clock);
  clock.after(2_000, () => win.emit({ type: 'nhac-loi', message: 'MediaFailed 0xC00D11BA' }));
  clock.after(6_000, () => win.emit({ type: 'nut', nut: 'thoi' }));
  let { r } = await run(lib, win, clock);
  assert.equal(r.result, 'thoi');
  assert.match(r.detail, /0xC00D11BA/);
  // một vòng báo lại vô tận không vượt trần
  clock = fakeClock(); lib = fakeLib(); win = fakeWin(clock);
  lib.st.cfg.snoozeMin = 15;
  const orig = win.show;
  win.show = async (v) => { const x = await orig(v); clock.after(1_000, () => win.emit({ type: 'nut', nut: 'bao-lai' })); return x; };
  ({ r } = await run(lib, win, clock));
  assert.ok(clock.t - new Date(2026, 11, 26, 20, 0, 0).getTime() <= HARD_CAP_MS + 2 * MIN);
  assert.ok(['het-bao-lai', 'hoc', 'loi', 'khong-bam'].includes(r.result), r.result);
});

test('makeView: giao diện theo Nhịp (sáng, tối), chuyển động theo-nhip lấy theo trang, muộn có dòng "Hẹn lúc"', () => {
  const lib = fakeLib();
  const due = new Date(2026, 11, 26, 20, 0);
  const cfg = { ...lib.st.cfg, motion: 'theo-nhip' };
  const v = makeView({ cfg, today: { theme: 'dark', motion: 'subtle' }, due, now: due.getTime() + 14 * MIN, silent: false, snoozed: 0, lib, maxSnooze: 3 });
  assert.equal(v.theme, 'dark');
  assert.equal(v.motion, 'subtle');
  assert.equal(v.lateLine, 'Hẹn lúc 20:00, giờ là 20:14');
  assert.equal(v.title, 'Nhịp TOEIC: báo thức 20:00');
  assert.equal(v.snoozeLeft, 3);
  const w = makeView({ cfg: { ...cfg, motion: 'off', mascot: 'rồng', tune: 'lạ' }, today: {}, due, now: due.getTime(), silent: false, snoozed: 2, lib, maxSnooze: 3 });
  assert.equal(w.motion, 'off');
  assert.equal(w.mascot, 'ket');
  assert.equal(w.tune, null);
  assert.equal(w.snoozeLeft, 1);
  assert.equal(w.lateLine, '');
  assert.equal(w.theme, 'light');
});

// ---------- Khoá, tiến trình, trình mở ----------

test('acquireLock: hai lượt không cùng reo; lượt thật giành chỗ lượt thử; khoá cũ hay chủ đã chết thì bỏ', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-lock-'));
  try {
    const a = await acquireLock({ dataDir: dir, kind: 'lich', pid: 100, alive: () => true });
    assert.equal(a.ok, true);
    const b = await acquireLock({ dataDir: dir, kind: 'lich', pid: 101, alive: () => true });
    assert.equal(b.ok, false);
    assert.match(b.reason, /lượt reo khác/);
    a.release();
    // khoá của lượt chết (pid không còn) bị dọn
    fs.writeFileSync(path.join(dir, '.alarm.lock'), JSON.stringify({ pid: 999, kind: 'lich', at: Date.now() }));
    const c = await acquireLock({ dataDir: dir, kind: 'lich', pid: 102, alive: (p) => p !== 999 });
    assert.equal(c.ok, true);
    c.release();
    // lượt thử đang chạy, lượt thật tới: ghi .nhuong, lượt thử thấy thì rời, lượt thật lấy chỗ
    const t = await acquireLock({ dataDir: dir, kind: 'thu', pid: 200, alive: () => true });
    let released = false;
    const real = await acquireLock({ dataDir: dir, kind: 'lich', pid: 201, alive: () => true, yieldWaitMs: 5000, sleep: async () => { if (t.yieldRequested() && !released) { released = true; t.release(); } } });
    assert.equal(real.ok, true);
    assert.equal(released, true);
    real.release();
    // khoá quá cũ (không ghi lại 30 giây) coi như bỏ
    fs.writeFileSync(path.join(dir, '.alarm.lock'), JSON.stringify({ pid: 300, kind: 'lich', at: Date.now() - 60_000 }));
    assert.equal((await acquireLock({ dataDir: dir, kind: 'lich', pid: 301, alive: () => true })).ok, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('tiến trình đầu tách tiến trình con --con (ẩn, tách hẳn, cwd thư mục tạm) rồi thoát mã 0; phân tích tham số', () => {
  assert.deepEqual(parseArgs(['--thu', '--data', 'D:/x']), { thu: true, con: false, data: 'D:/x' });
  assert.deepEqual(parseArgs([]), { thu: false, con: false, data: '' });
  const calls = [];
  const code = forkChild(['--thu', '--data', 'D:/x'], { spawnFn: (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { once() {}, unref() { calls.at(-1).unref = true; } }; } });
  assert.equal(code, 0);
  assert.equal(calls[0].cmd, process.execPath);
  assert.deepEqual(calls[0].args.slice(1), ['--con', '--thu', '--data', 'D:/x']);
  assert.equal(calls[0].opts.detached, true);
  assert.equal(calls[0].opts.windowsHide, true);
  assert.equal(calls[0].opts.stdio, 'ignore');
  assert.equal(calls[0].opts.cwd, os.tmpdir());
  assert.equal(calls[0].unref, true);
  assert.equal(forkChild([], { spawnFn: () => { throw new Error('boom'); } }), 1);
});

test('"Học ngay" chạy trình mở với --trang on-nhanh, tách hẳn khỏi báo thức', () => {
  const calls = [];
  assert.equal(launchNhip('on-nhanh', { root: 'C:/Nhip', spawnFn: (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { once() {}, unref() {} }; } }), true);
  assert.equal(calls[0].cmd, process.execPath);
  assert.deepEqual(calls[0].args, [path.join('C:/Nhip', 'tools', 'launch.mjs'), '--trang', 'on-nhanh']);
  assert.equal(calls[0].opts.detached, true);
  assert.equal(calls[0].opts.windowsHide, true);
  assert.equal(launchNhip('hom-nay', { spawnFn: () => { throw new Error('x'); } }), false);
});

test('nhật ký chữ: ghi dòng có giờ và pid, cắt khi quá lớn, lỗi ghi không ném ra', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-log-'));
  try {
    const log = makeLogger(dir, { maxBytes: 600 });
    for (let i = 0; i < 30; i++) log(`dòng số ${i}\nxuống dòng`);
    const t = fs.readFileSync(path.join(dir, 'nhat-ky', 'bao-thuc.log'), 'utf8');
    assert.ok(t.length < 900);
    assert.match(t, /\[\d+\] dòng số 29 ⏎ xuống dòng/);
    assert.doesNotThrow(() => makeLogger('/không/có/thư/mục/này\0', {})('x'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('launch --trang: chỉ ba tên trong danh sách, đúng dạng địa chỉ router nhận, tên lạ không bao giờ vào địa chỉ', () => {
  assert.deepEqual({ ...PAGES }, { 'on-nhanh': '#/review?quick=1', 'hom-nay': '#/', 'bao-thuc': '#/settings#bao-thuc' });
  assert.equal(pageHash('on-nhanh'), '#/review?quick=1');
  assert.equal(pageHash('bao-thuc'), '#/settings#bao-thuc');
  for (const bad of ['', undefined, null, 'toString', '__proto__', '../x', 'on-nhanh&x=1', 'http://evil', '#/x', 42, 'ON-NHANH']) assert.equal(pageHash(bad), '', String(bad));
  assert.equal(launchArgs(['--trang', 'on-nhanh', '--khong-mo']).trang, 'on-nhanh');
  assert.equal(launchArgs(['--trang', 'on-nhanh', '--khong-mo'])['khong-mo'], true);
  // router: mỗi địa chỉ cho ra trang và neo đúng (js/core/router.js parseHash)
  const router = read('js', 'core', 'router.js');
  assert.match(router, /const \[main, anchor = ''\] = h\.split\('#'\)/);
  assert.match(read('js', 'features', 'review.js'), /ctx\.query\.quick === '1'/);
  assert.match(read('js', 'features', 'settings.js'), /id="nhip-hoc"/);
});

test('launch --trang: lượt đến sau khoá chống bấm đúp chờ máy chủ sẵn sàng rồi vẫn mở đúng trang (không mất lần mở)', async () => {
  const opened = [];
  let t = 0;
  let calls = 0;
  const code = await openWhenUp('#/review?quick=1', {
    ports: [5180, 5181], saved: 5181, token: 'tok', nowFn: () => t, sleepFn: async (ms) => { t += ms; },
    probeFn: async (p) => { calls += 1; return calls < 6 && p === 5181 ? 'khong-co' : (p === 5181 ? 'nhip' : 'khac'); }, openFn: (u) => opened.push(u),
  });
  assert.equal(code, 0);
  assert.deepEqual(opened, ['http://127.0.0.1:5181/#/review?quick=1']);
  const none = [];
  t = 0;
  const code2 = await openWhenUp('#/', { ports: [5180], saved: 0, token: '', nowFn: () => t, sleepFn: async (ms) => { t += ms; }, probeFn: async () => 'khong-co', openFn: (u) => none.push(u), waitMs: 3000 });
  assert.equal(code2, 1);
  assert.deepEqual(none, []);
});

// ---------- Ghép với tệp thật của người A và B (chỉ chạy khi các tệp đó đã có trong cây) ----------

const REAL = fs.existsSync(path.join(ROOT, 'tools', 'lib', 'alarm.mjs'));
test('ghép với tools/lib/alarm.mjs thật: tên hàm và hằng số vòng reo dùng đều có, vòng reo chạy được với thư mục dữ liệu tạm', { skip: !REAL }, async () => {
  const lib = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'alarm.mjs')).href);
  for (const n of ['CONFIG_NAME', 'LOCK_NAME', 'LATE_MS', 'MAX_SNOOZE', 'AUTO_REPEAT_MS', 'HOLD_MS', 'readConfig', 'readToday', 'lastDue', 'decide', 'messageFor', 'appendLog', 'lastRung', 'takeTest', 'gainOf', 'MASCOTS', 'TUNES']) assert.ok(n in lib, `alarm.mjs thiếu ${n}`);
  assert.deepEqual([...lib.MASCOTS], [...MASCOT_CODES]);
  assert.deepEqual([...lib.TUNES], [...TUNE_CODES]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-real-'));
  try {
    const now = new Date(2026, 11, 26, 20, 0, 5).getTime();
    const cfg = lib.mergeConfig(lib.readConfig(dir), { on: true, times: ['20:00'], days: [0, 1, 2, 3, 4, 5, 6] }, now - 3600_000);
    lib.writeConfig(dir, cfg);
    const clock = fakeClock(now);
    const win = fakeWin(clock);
    clock.after(10_000, () => win.emit({ type: 'nut', nut: 'thoi' }));
    const r = await ringCycle({ lib, dataDir: dir, kind: 'lich', win, now: clock.now, sleep: clock.sleep, notifyState: async () => 5, openApp: () => {}, log: () => {} });
    assert.equal(r.rang, true);
    assert.equal(r.result, 'thoi');
    assert.equal(win.shows.length, 1);
    assert.equal(win.shows[0].v.line, lib.messageFor(cfg, new Date(2026, 11, 26, 20, 0)));
    assert.equal(lib.readLog(dir, 5).at(-1).result, 'thoi');
    // cấu hình của người A đủ trường mà cửa sổ đọc
    for (const k of ['mascot', 'tune', 'volume', 'snoozeMin', 'motion', 'ringFullscreen']) assert.ok(k in cfg, k);
    // mọi con và nhạc người A cho phép đều có khung hình và tệp nhạc
    for (const m of lib.MASCOTS) assert.ok(FR.con[m], m);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- Kiểm thử đầu-cuối (tools/bao-thuc-e2e.mjs): hàm thuần và kiểm tĩnh script PowerShell nhúng ----------

const E2E = await import('../bao-thuc-e2e.mjs');

test('e2e: cấu hình giờ hẹn là phút hiện tại, tiêu đề đúng, đếm khung khác nhau, vị trí góc phải dưới', () => {
  const c = E2E.e2eConfig(new Date(2026, 11, 26, 9, 5, 40));
  assert.deepEqual(c.times, ['09:05']);
  assert.equal(c.days.length, 7);
  assert.equal(c.on, true);
  assert.equal(E2E.e2eTitle('09:05'), 'Nhịp TOEIC: báo thức 09:05');
  assert.equal(E2E.distinct([Buffer.from('a'), Buffer.from('b'), Buffer.from('a')]), 2);
  const wa = { l: 0, t: 0, r: 1920, b: 1040 };
  assert.equal(E2E.nearBottomRight({ r: 1914, b: 1034 }, wa), true);
  assert.equal(E2E.nearBottomRight({ r: 1500, b: 1034 }, wa), false);
  assert.equal(E2E.nearBottomRight({ r: 1914, b: 600 }, wa), false);
  assert.equal(E2E.nearBottomRight(null, wa), false);
});

test('e2e: từ chối chạy ngoài CI nếu không có --chap-nhan, và khi thấy dữ liệu học thật', () => {
  assert.match(E2E.refuseReason({ env: {}, argv: [], exists: () => false }), /CI/);
  assert.equal(E2E.refuseReason({ env: { CI: 'true' }, argv: [], exists: () => false }), '');
  assert.equal(E2E.refuseReason({ env: {}, argv: ['--chap-nhan'], exists: () => false }), '');
  assert.match(E2E.refuseReason({ env: { CI: 'true' }, argv: [], exists: (p) => /nhip\.db$/.test(p) }), /dữ liệu học thật/);
});

test('e2e: script điều khiển và ô nhập chỉ ASCII, C# 5, ngoặc cân, vừa dòng lệnh powershell.exe', () => {
  for (const [k, src] of Object.entries({ driver: E2E.DRIVER_PS, target: E2E.TARGET_PS })) {
    assert.doesNotMatch(src, /[^\x00-\x7f]/, `${k}: ASCII`);
    assert.ok(['powershell.exe', ...psArgs(src)].join(' ').length < 30000, `${k}: dòng lệnh quá dài`);
    assert.doesNotMatch(src, /Invoke-Expression|\biex\b/i);
    for (const code of hereStrings(src).filter((h) => /^\s*using /.test(h))) {
      assert.doesNotMatch(code, /\$"|\?\.|=>|\bnameof\s*\(|\bout\s+var\b/, `${k}: cú pháp C# mới`);
    }
    const body = src.replace(/@'\r?\n[\s\S]*?\r?\n'@/g, '').replace(/'[^'\n]*'/g, "''").replace(/#.*$/gm, '');
    for (const [o, c] of [['{', '}'], ['(', ')']]) assert.equal(body.split(o).length, body.split(c).length, `${k}: ${o}${c} lệch`);
  }
  // mọi lệnh mà e2e gọi đều có trong script điều khiển
  const src = read('tools', 'bao-thuc-e2e.mjs');
  const used = new Set([...src.matchAll(/driver\.call\(\{ c: '([a-z-]+)'/g)].map((m) => m[1]).concat([...src.matchAll(/call\(\{ c: '([a-z-]+)'/g)].map((m) => m[1])));
  for (const c of used) assert.match(E2E.DRIVER_PS, new RegExp(`'${c}' \\{`), `driver thiếu lệnh ${c}`);
  // tên nút e2e bấm phải đúng chữ trên cửa sổ
  for (const t of ['Học ngay', '10 phút nữa', 'Hôm nay thôi', 'Tắt nhạc']) assert.ok(src.includes(`'${t}'`), t);
  assert.equal(TEXT.learn, 'Học ngay'); assert.equal(TEXT.snooze(10), '10 phút nữa'); assert.equal(TEXT.today, 'Hôm nay thôi'); assert.equal(TEXT.mute, 'Tắt nhạc');
});

test('e2e: không phải Windows thì thoát mã 2 mà không làm gì', { skip: process.platform === 'win32' }, async () => {
  assert.equal(await E2E.main([]), 2);
});

test('Nhận ra cửa sổ Nhịp theo đúng tiêu đề mà router đặt', () => {
  const router = fs.readFileSync(path.join(ROOT, 'js', 'core', 'router.js'), 'utf8');
  const m = router.match(/document\.title = title \? `\$\{title\}([^`]*)`/);
  assert.ok(m, 'không thấy chỗ router đặt tiêu đề');
  assert.ok(`Ôn tập${m[1]}`.includes(NHIP_WINDOW.part));
  assert.ok(!windowTitle('20:00').includes(NHIP_WINDOW.part));
});
