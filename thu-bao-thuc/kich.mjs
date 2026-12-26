import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const D = path.dirname(fileURLToPath(import.meta.url)), [ten, con] = process.argv.slice(2), f = path.join(D, `kich-${ten}.txt`);
if (con) { fs.appendFileSync(f, `con bat dau ${Date.now()} ppid ${process.ppid}\n`); let n = 0; const t = setInterval(() => { fs.appendFileSync(f, `con song ${++n}\n`); if (n >= 6) clearInterval(t); }, 1000); }
else { fs.writeFileSync(f, `dau ${Date.now()}\n`); const c = spawn(process.execPath, [fileURLToPath(import.meta.url), ten, 'con'], { detached: true, windowsHide: true, stdio: 'ignore', cwd: process.env.TEMP }); c.unref(); fs.appendFileSync(f, 'dau thoat\n'); }
