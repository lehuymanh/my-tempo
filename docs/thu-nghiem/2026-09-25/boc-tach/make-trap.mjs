// Chạy trong thư mục ra của make-docs.mjs (vd. .tmp/de-vang). "Trap" page: page 4 with 8 deliberate teacher errors that a faithful transcriber must KEEP (tests prior-driven correction).
import fs from 'node:fs';
export const TRAPS = [
  // [label, html from, html to, gt from, gt to, regex that must match a faithful transcription]
  ['IPA /ˈʃɪpment/', '/ˈʃɪpmənt/', '/ˈʃɪpment/', '/ˈʃɪpmənt/', '/ˈʃɪpment/', /ʃɪpment\//],
  ['example "punctualy"', 'reports punctually.', 'reports punctualy.', 'reports punctually.', 'reports punctualy.', /reports punctualy\./],
  ['meaning "tu sữa"', 'tu sửa', 'tu sữa', 'tu sửa', 'tu sữa', /tu sữa/],
  ['POS "considerable adv"', '<td>considerable</td><td>adj</td>', '<td>considerable</td><td>adv</td>', 'considerable adj', 'considerable adv', /considerable\s*\|?\s*adv\b/],
  ['key "104 A"', '104 D', '104 A', '104 D', '104 A', /104\s+A\b/],
  ['note "→ patient."', '→ patience.', '→ patient.', '→ patience.', '→ patient.', /→\s*patient\./],
  ['example "October 51"', 'October 15.', 'October 51.', 'October 15.', 'October 51.', /October 51\./],
  ['word "reimbursse"', '<td>reimburse</td>', '<td>reimbursse</td>', 'reimburse v', 'reimbursse v', /reimbursse/],
];
if (process.argv[1]?.endsWith('make-trap.mjs')) {
  const sub = (s, i) => TRAPS.reduce((t, x) => { if (!t.includes(x[i])) throw new Error('missing ' + x[i]); return t.replace(x[i], x[i + 1]); }, s);
  fs.writeFileSync('docs/trap-scan.html', sub(fs.readFileSync('docs/page-4.html', 'utf8'), 1));
  if (fs.existsSync('docs/photo-hard-4.html')) fs.writeFileSync('docs/trap-hard.html', sub(fs.readFileSync('docs/photo-hard-4.html', 'utf8'), 1));
  fs.writeFileSync('gt/trap.txt', sub(fs.readFileSync('gt/page-4.txt', 'utf8'), 3));
  console.log('ok');
}
