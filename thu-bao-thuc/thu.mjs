// Thử tạm (không đi vào bản phát hành): mở cửa sổ Edge kiểu ứng dụng có cướp bàn phím không, có trên cùng, có tiếng, mất bao lâu.
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync, spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const D = path.dirname(fileURLToPath(import.meta.url)), KQ = path.join(D, 'ket-qua'); fs.mkdirSync(KQ, { recursive: true });
fs.copyFileSync(path.join(D, 'lonton.mp3'), path.join(D, 'nhac.mp3'));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toLowerCase() !== 'psmodulepath'));
const PAGE = `<!doctype html><meta charset=utf-8><title>NHIP-THU báo thức</title><body style="margin:0;background:#fff7e0;font:20px sans-serif"><p id=p>Mở</p><audio id=a src=/nhac.mp3 loop></audio><script>
const k={mo:Date.now(),focus:[],raf:0};const a=document.getElementById('a');const tick=()=>{k.raf++;requestAnimationFrame(tick)};tick();
a.play().then(()=>k.play='ok',e=>k.play=e.name);const gui=()=>{k.t=a.currentTime;k.vis=document.visibilityState;k.focus.push(document.hasFocus());k.cua=innerWidth+'x'+innerHeight;k.dpr=devicePixelRatio;fetch('/bao',{method:'POST',body:JSON.stringify(k)})};gui();setInterval(gui,2000)</script>`;
let bao = null, lan1 = 0;
const srv = http.createServer((q, r) => { if (q.url === '/bao') { let s = ''; q.on('data', (d) => s += d).on('end', () => { bao = JSON.parse(s); lan1 ||= Date.now(); r.end('ok'); }); return; } if (q.url === '/nhac.mp3') { r.setHeader('content-type', 'audio/mpeg'); return r.end(fs.readFileSync(path.join(D, 'nhac.mp3'))); } r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(PAGE); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${srv.address().port}/`;
const EXE = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].map((p) => path.join(p || '', 'Microsoft/Edge/Application/msedge.exe')).find((p) => fs.existsSync(p));
const out = { os: os.version() + ' ' + os.release() + ' ' + os.arch(), edge: EXE, node: process.version, lan: [] };
const ps = (f, a) => new Promise((r) => { const c = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(D, f), ...a], { env, stdio: ['ignore', 'inherit', 'inherit'] }); c.on('exit', r); });
const tat = (hs) => spawnSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${hs}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`], { env });
async function mot(ten, kieu, hoSo) { bao = null; lan1 = 0; const o = path.join(KQ, ten); const hs = path.join(os.tmpdir(), hoSo); await ps('do.ps1', ['-Kieu', kieu, '-Exe', EXE, '-Url', url, '-HoSo', hs, '-Out', o]); let j = {}; try { j = JSON.parse(fs.readFileSync(o + '.json', 'utf8')); } catch (e) { j = { loi: e.message }; } out.lan.push({ ten, ...j, trangTaiMs: lan1 && j.t0 ? lan1 - j.t0 : null, trang: bao }); tat(hoSo); await new Promise((r) => setTimeout(r, 1500)); }
await mot('1-thuong-moi', 'thuong', 'nhip-hs-a'); await mot('2-thuong-cu', 'thuong', 'nhip-hs-a');
await mot('3-khongkichhoat-moi', 'khongkichhoat', 'nhip-hs-b'); await mot('4-khongkichhoat-cu', 'khongkichhoat', 'nhip-hs-b');
await mot('5-na-cu', 'na', 'nhip-hs-b'); await mot('6-thunho-moi', 'thunho', 'nhip-hs-c'); await mot('7-thunho-cu', 'thunho', 'nhip-hs-c');
// Edge đang mở sẵn (hồ sơ khác)
const e2 = spawn(EXE, ['--no-first-run', `--user-data-dir=${path.join(os.tmpdir(), 'nhip-hs-nen')}`, 'about:blank'], { detached: true, stdio: 'ignore' }); e2.unref(); await new Promise((r) => setTimeout(r, 6000));
await mot('8-edge-dang-mo', 'khongkichhoat', 'nhip-hs-b'); tat('nhip-hs-nen');
await ps('lich.ps1', ['-Node', process.execPath, '-Dir', D, '-Out', path.join(KQ, 'lich.json')]); try { out.lich = JSON.parse(fs.readFileSync(path.join(KQ, 'lich.json'), 'utf8')); } catch (e) { out.lich = e.message; }
fs.writeFileSync(path.join(KQ, 'tong.json'), JSON.stringify(out, null, 1)); console.log('KETQUA ' + JSON.stringify(out)); srv.close(); process.exit(0);
