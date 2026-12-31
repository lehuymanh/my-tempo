/**
 * Nền dữ liệu sạch của lõi từ điển (docs/dac-ta-nang-cap-hoc-tu-vung.md §3.7): mã hoá TSL, mục có dấu, họ từ không lặp,
 * OEWN 2026, WikiPron, tra không dấu; kiểm cả data/tu-dien-loi.js đã commit. Không gọi mạng.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { build, parseWordList, lemmaKey, buildCore, loadWordNet, parseWikipron, parse2of12id, SOURCES } from '../dict-build.mjs';
import { loadCore, lookupCore, entryOf, familyOf, pronOf, CORE_FILE, ROOT } from '../lib/dict-core.mjs';
import { validateIpa } from '../lib/ipa.mjs';

const clone = (o) => JSON.parse(JSON.stringify(o));
const words = (map) => [...map.keys()];

/** TA.dict (js/domain/dict.js) chạy trong vm với lõi cho trước. */
function appDict(core) {
  const window = { addEventListener() {}, TA_DICT_CORE: core };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/dict.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return window.TA.dict;
}

/** Thư mục WNDB tối thiểu trong thư mục tạm; files: { tên tệp: nội dung }. */
function wndb(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-wndb-'));
  const all = { 'data.noun': '', 'data.verb': '', 'data.adj': '', 'data.adv': '', 'index.noun': '', 'index.verb': '', 'index.adj': '', 'index.adv': '', ...files };
  for (const [name, text] of Object.entries(all)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
}

test('parseWordList: tệp Latin-1 (byte 0xE9 như TSL gốc) ra đủ résumé, café, entrée kèm hạng', () => {
  const buf = Buffer.from('Lemma,SFI Rank\nrésumé,26\ncafé,105\nentrée,714\nresume,1004\n', 'latin1');
  assert.ok(buf.includes(0xe9));
  const list = parseWordList(buf, 'TSL_12_stats.csv');
  assert.deepEqual(words(list), ['résumé', 'café', 'entrée', 'resume']);
});

test('parseWordList: tệp UTF-8 (có và không BOM) vẫn đọc đúng chữ có dấu', () => {
  const text = 'Lemma,SFI\nrésumé,1\ncafé,2\nentrée,3\n';
  for (const t of [text, `﻿${text}`]) {
    assert.deepEqual([...parseWordList(Buffer.from(t, 'utf8'), 'x.csv')], [['résumé', 1], ['café', 2], ['entrée', 3]]);
  }
});

test('lemmaKey: nhận chữ Latin có dấu, vẫn loại số và dấu lạ', () => {
  assert.equal(lemmaKey(' Résumé '), 'résumé');
  assert.equal(lemmaKey('cafe\u0301'), 'café', 'NFD quy về NFC');
  assert.equal(lemmaKey("rock'n'roll"), "rock'n'roll");
  for (const bad of ['a1', '-x', 'x-', 'r\uFFFDsum\uFFFD', 'слово', '']) assert.equal(lemmaKey(bad), '', bad);
});

// hire/employ cùng synset; con trỏ + đánh số theo THỨ TỰ TRÊN DÒNG (employ là từ thứ 2) như OEWN 2026
const LINE_ORDER = {
  'data.verb': '00000003 40 v 02 hire 0 employ 0 001 + 00000012 n 0201 | engage or hire for work  \n',
  'data.noun': '00000012 18 n 01 employee 0 001 + 00000003 v 0102 | a worker who is hired to perform a job  \n',
  'index.verb': 'hire v 1 1 + 1 0 00000003  \nemploy v 1 1 + 1 0 00000003  \n',
  'index.noun': 'employee n 1 1 + 1 0 00000012  \n',
  'index.sense': 'employ%2:41:00:: 00000003 1 0\n',
};

test('loadWordNet: con trỏ từ vựng theo thứ tự trên dòng (OEWN 2026) nối đúng employ với employee', () => {
  const dir = wndb(LINE_ORDER);
  try {
    const wn = loadWordNet(dir);
    assert.deepEqual([...wn.links.get('employee').values()], [['employ', 'v']]);
    assert.equal(wn.links.get('hire'), undefined);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('loadWordNet: gói không kèm cntlist thì lấy số lần gắn nghĩa từ tệp cntlist đưa thêm', () => {
  const dir = wndb(LINE_ORDER);
  const extra = path.join(dir, 'cntlist-2024');
  fs.writeFileSync(extra, '9 employ%2:41:00:: 1\n');
  try {
    assert.equal(loadWordNet(dir).count('employ', 'v00000003'), 0);
    assert.equal(loadWordNet(dir, { cntlist: extra }).count('employ', 'v00000003'), 9);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

/** WordNet: "resume" (động từ: tiếp tục; danh từ: bản tóm tắt), "cafe", "entree" không dấu như OEWN. */
function accentWordNet() {
  return wndb({
    'data.verb': '00000001 30 v 01 resume 0 001 + 00000005 n 0101 | take up or begin anew; "resume your work"  \n',
    'data.noun': '00000002 10 n 03 sketch 0 survey 0 resume 0 000 | short descriptive summary of events; "send your resume"  \n'
      + '00000003 06 n 01 cafe 0 000 | a small restaurant  \n'
      + '00000004 13 n 01 entree 0 000 | the principal dish of a meal  \n'
      + '00000005 04 n 01 resumption 0 001 + 00000001 v 0101 | beginning again  \n',
    'index.verb': 'resume v 1 1 + 1 0 00000001  \n',
    'index.noun': 'resume n 1 0 1 0 00000002  \ncafe n 1 0 1 0 00000003  \nentree n 1 0 1 0 00000004  \nsketch n 1 0 1 0 00000002  \nsurvey n 1 0 1 0 00000002  \nresumption n 1 0 1 0 00000005  \n',
  });
}

test('buildCore: résumé, café, entrée là mục giữ dấu, chỉ lấy nghĩa danh từ; resume giữ mục riêng đủ từ loại', () => {
  const dir = accentWordNet();
  try {
    const two = parse2of12id('resume V: resumed  resuming  resumes\nresume N: resumes\nsketch N: sketches\ncafe N: cafes\nentree N: entrees\nresumption N: resumptions\n');
    const tsl = new Map([['résumé', 26], ['café', 105], ['entrée', 714], ['resume', 1004]]);
    const { core } = buildCore({ wn: loadWordNet(dir), two, lists: { tsl } });
    for (const [k, rank] of tsl) assert.equal(core.w[k].l.t, rank, k);
    const r = core.w['résumé'];
    assert.deepEqual(r.p, ['n']);
    assert.deepEqual(Object.keys(r.g), ['n']);
    assert.deepEqual(r.f, { pl: 'résumés' });
    assert.deepEqual(r.sy, ['sketch'], 'không lấy chính dạng bỏ dấu làm đồng nghĩa');
    assert.equal(r.fa, undefined, 'họ từ của "resume" thuộc động từ');
    assert.deepEqual(core.w['café'].g.n, ['a small restaurant']);
    assert.deepEqual(core.w['entrée'].g.n, ['the principal dish of a meal']);
    assert.ok(core.w.resume.p.includes('v') && core.w.resume.p.includes('n'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('build: thư mục nguồn chỉ có OEWN 2024 thì vẫn tải bản 2026; tải lỗi thì dựng bằng 2024 và ghi đúng phiên bản', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-oewn-'));
  try {
    const src = path.join(dir, 'src');
    const from = wndb(LINE_ORDER);
    fs.cpSync(from, path.join(src, 'oewn2024'), { recursive: true });
    fs.rmSync(from, { recursive: true, force: true });
    const asked = [], logs = [];
    const client = { getBinary: async (url) => { asked.push(url); throw new Error('mất mạng'); } };
    const out = path.join(dir, 'tu-dien-loi.js');
    await build({ src, out, root: dir, download: true, client, log: (m) => logs.push(m) });
    assert.ok(asked.some((u) => u.endsWith('/2026-edition/english-wordnet-2026.zip')));
    assert.ok(logs.some((m) => /dựng bằng bản 2024/.test(m)));
    assert.match(fs.readFileSync(out.replace(/\.js$/, '.NOTICE.md'), 'utf8'), /Open English WordNet 2024 \(WNDB\)\*\* 2024/);
    assert.equal(loadCore(out).src.oewn, '2024');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('buildCore: họ từ gộp theo từ, giữ loại từ đứng đầu theo thứ tự đã sắp', () => {
  const dir = wndb({
    'data.verb': '00000001 30 v 01 absorb 0 002 + 00000002 n 0101 + 00000003 a 0101 | take in  \n',
    'data.noun': '00000002 27 n 01 absorbent 0 001 + 00000001 v 0101 | a material that absorbs  \n',
    'data.adj': '00000003 00 a 01 absorbent 0 001 + 00000001 v 0101 | having power to take in  \n',
    'index.verb': 'absorb v 1 1 + 1 0 00000001  \n',
    'index.noun': 'absorbent n 1 1 + 1 0 00000002  \n',
    'index.adj': 'absorbent a 1 1 + 1 0 00000003  \n',
  });
  try {
    const two = parse2of12id('absorb V: absorbed  absorbing  absorbs\nabsorbent A:\n');
    const { core } = buildCore({ wn: loadWordNet(dir), two, lists: { tsl: new Map([['absorb', 1]]) } });
    assert.deepEqual(core.w.absorb.fa, [['absorbent', 'n']]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('WikiPron: chỉ điền khi Britfone không có, để riêng ở pr.ukw (nguồn không ghi trọng âm), bỏ mục lỗi', () => {
  const wiki = parseWikipron('invoice\tɪ n v ɔ ɪ s\nplow\tp l a ʊ\nplow\tp l a ʊ\nrecord\tɹ ɛ k ɔː d\nbad\tʘ a\nPolish\tp ɒ l ɪ ʃ\nrésumé\tɹ ɛ z j ʊ m e ɪ\n');
  assert.equal(wiki.has('polish'), false, 'mục viết hoa là tên riêng: bỏ');
  const lists = { tsl: new Map([['invoice', 1], ['plow', 2], ['record', 3], ['bad', 4], ['résumé', 5]]) };
  const { core } = buildCore({ lists, wiki, brit: new Map([['record', ['ɹ ˈɛ k ɔː d']]]) });
  assert.deepEqual(core.w.invoice.pr, { ukw: ['ɪnvɔɪs'] });
  assert.deepEqual(core.w.plow.pr, { ukw: ['plaʊ'] });
  assert.deepEqual(core.w.record.pr, { uk: ['ˈrekɔːd'] });
  assert.equal(core.w.bad.pr, undefined);
  assert.deepEqual(core.w['résumé'].pr, { ukw: ['rezjʊmeɪ'] });
});

// Lõi nhỏ cho phần tra
const MINI = { v: 1, w: {
  resume: { p: ['v', 'n'], f: { pl: 'resumes', pa: 'resumed' }, g: { v: ['begin again'] } },
  'résumé': { p: ['n'], f: { pl: 'résumés' }, g: { n: ['a summary of your career'] }, pr: { ukw: ['rezjʊmeɪ'] } },
  'entrée': { p: ['n'], g: { n: ['the main dish'] }, l: { t: 714 } },
} };

test('Tra không dấu (Node và ứng dụng): resume trả mục chính kèm gợi ý résumé; entree trả entrée', () => {
  const D = appDict(clone(MINI));
  const impl = {
    node: { look: (w) => lookupCore(MINI, w), entry: (w) => entryOf(MINI, w), pron: (w) => pronOf(MINI, w, 'uk') },
    app: { look: (w) => D.lookupCore(w), entry: (w) => D.entryOf(w), pron: (w) => D.pronOf(w, 'uk') },
  };
  for (const [name, x] of Object.entries(impl)) {
    const a = clone(x.look('resume'));
    assert.deepEqual([a.lemma, a.via, a.also], ['resume', 'lemma', ['résumé']], name);
    assert.deepEqual(clone(x.look('Resumed').also || []), [], name);
    const b = clone(x.look('entree'));
    assert.deepEqual([b.lemma, b.via, b.senses[0].en, b.level.tsl], ['entrée', 'accent', 'the main dish', 714], name);
    assert.equal(x.entry('résumés').key, 'résumé', name);
    assert.equal(x.look('résumé').also, undefined, name);
    assert.equal(x.entry('xyzzy'), null, name);
    // Phiên âm không trọng âm: chỉ để hiển thị, không làm nhân chứng
    assert.deepEqual(clone(x.pron('résumé')), [], name);
    assert.deepEqual(clone(x.look('résumé').pron), { us: [], uk: [], ukw: ['/rezjʊmeɪ/'] }, name);
    assert.equal('ukw' in x.look('resume').pron, false, name);
  }
});

const core = loadCore();
const noCore = core ? false : 'chưa có data/tu-dien-loi.js (node tools/dict-build.mjs)';

test('Lõi thật: đúng 1.250 từ TSL, có résumé/café/entrée, không mục nào lặp họ từ, không quá 5 MB', { skip: noCore }, () => {
  const entries = Object.entries(core.w);
  assert.equal(entries.filter(([, e]) => e.l && e.l.t).length, 1250);
  // Đúng cột "TSL Rank" của tệp gốc (bộ đọc cũ bỏ 3 từ có dấu nên ghi resume là 1004)
  assert.deepEqual(['résumé', 'café', 'entrée', 'resume'].map((w) => core.w[w] && core.w[w].l.t), [26, 105, 714, 1007]);
  for (const w of ['résumé', 'café', 'entrée']) {
    assert.deepEqual(core.w[w].p, ['n'], w);
    assert.ok(core.w[w].g.n.length, w);
  }
  assert.deepEqual(entries.filter(([, e]) => e.fa && new Set(e.fa.map(([x]) => x)).size !== e.fa.length).map(([k]) => k), []);
  assert.ok(fs.statSync(CORE_FILE).size <= 5 * 1048576, `cỡ ${fs.statSync(CORE_FILE).size}`);
});

test('Lõi thật: tra không dấu; OEWN 2026 giữ đúng từ loại chính và họ từ; WikiPron không trùng Britfone', { skip: noCore }, () => {
  assert.deepEqual(lookupCore(core, 'resume').also, ['résumé']);
  assert.equal(lookupCore(core, 'entree').lemma, 'entrée');
  assert.deepEqual(['go', 'run', 'make'].map((w) => core.w[w].p[0]), ['v', 'v', 'v'], 'có số lần gắn nghĩa (cntlist)');
  for (const [w, x] of [['employ', 'employee'], ['compete', 'competition'], ['decide', 'decision']]) assert.ok(familyOf(core, w).some((f) => f.word === x), `${w} → ${x}`);
  const bad = [];
  let ukw = 0;
  for (const [k, e] of Object.entries(core.w)) {
    if (!e.pr || !e.pr.ukw) continue;
    ukw += 1;
    if (e.pr.uk || e.pr.ukw.some((x) => validateIpa(`/${x}/`, 'uk').some((p) => p.level === 'error'))) bad.push(k);
  }
  assert.ok(ukw > 1000, `WikiPron điền ${ukw} mục`);
  assert.deepEqual(bad.slice(0, 5), []);
});

test('NOTICE: ghi OEWN 2026, WikiPron CC BY-SA 4.0, dựng không lấy từ của content/sessions/', { skip: noCore }, () => {
  const notice = fs.readFileSync(CORE_FILE.replace(/\.js$/, '.NOTICE.md'), 'utf8');
  assert.match(notice, /Open English WordNet 2026/);
  assert.match(notice, /WikiPron[^\n]*CC BY-SA 4\.0/);
  assert.match(notice, /chỉ content\/examples\//);
  assert.doesNotMatch(notice, /Không có trong bản dựng này/);
  assert.equal(core.src.oewn, '2026');
  assert.ok(SOURCES.some((s) => s.id === 'wikipron' && s.license === 'CC BY-SA 4.0'));
  const credits = fs.readFileSync(path.join(ROOT, 'js', 'features', 'credits.js'), 'utf8');
  assert.match(credits, /Open English WordNet 2026/);
  assert.match(credits, /WikiPron/);
});
