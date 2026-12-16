/**
 * Từ điển trong ứng dụng (docs/luu-tru/ke-hoach-v3.md §A1, §A2): js/domain/dict.js (TA.dict: nạp lười lõi bằng thẻ <script>, tra lõi,
 * khối dict từ lõi, kiểm chéo phiên âm), TA.vocab (inflections dùng lõi đã nạp, add giữ ipa2/dict, familyFor), giao diện
 * (js/features/shared/dict-view.js, nhãn mức độ trong views.js, TA.wordTools.dict), Cài đặt → Từ điển, trang Nguồn.
 * Hàm nào chép từ phía Node thì so với bản Node (tools/lib/dict-core.mjs, dict.mjs, ipa.mjs) trên lõi thật
 * data/tu-dien-loi.js. Nạp js/ vào ngữ cảnh vm như tools/test.mjs; không cần trình duyệt, không gọi mạng.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';
import { loadCore, lookupCore, formsOf } from '../lib/dict-core.mjs';
import { mergeDict } from '../lib/dict.mjs';
import { normalizeIpa, compareIpa, validateIpa, crossCheck, inflectIpa, tokenizeIpa } from '../lib/ipa.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const J = (o) => JSON.stringify(o);
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// Cùng thứ tự với index.html (core + domain, như FILES của tools/test.mjs, thêm js/domain/dict.js)
const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js', 'js/domain/dict.js',
];
const UI = ['js/features/shared/views.js', 'js/features/shared/word-tools.js', 'js/features/shared/dict-view.js'];

function loadApp({ files = FILES, globals = {} } = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, ...globals,
  });
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return { TA: window.TA, window };
}

/** Ứng dụng kèm phần giao diện từ điển; kho giả (TA.store.get), không phát âm. */
function loadUi(opts = {}) {
  const app = loadApp({ files: [...FILES, ...UI], ...opts });
  const st = app.TA.store.defaults();
  app.TA.store.get = () => st;
  app.TA.ui = { canSpeak: () => false };
  return { ...app, st };
}

// Lõi nhỏ viết tay (phiên âm nhân chứng theo quy ước đích, không có dấu / /)
const MINI = { v: 1, w: {
  record: { p: ['n', 'v'], f: { pl: 'records', s: 'records', pa: 'recorded', ing: 'recording' }, fa: [['recording', 'n'], ['recorder', 'n']],
    sy: ['document'], g: { n: ['anything providing permanent evidence about past events'], v: ['make a record of'] }, l: { c: 'A2', gb: 1089 },
    pr: { us: ['ˈrekərd', 'rɪˈkɔːrd'], uk: ['ˈrekɔːd', 'rɪˈkɔːd'] } },
  schedule: { p: ['n', 'v'], pr: { us: ['ˈskedʒuːl'], uk: ['ˈʃedjuːl'] }, l: { c: 'A2', t: 412 } },
  quarterly: { p: ['adj', 'adv'], pr: { us: ['ˈkwɔːrtərli'] } },
  hotel: { p: ['n'], f: { pl: 'hotels' }, pr: { us: ['hoʊˈtel'], uk: ['həʊˈtel'] } },
  host: { p: ['n', 'v'], f: { pl: 'hosts', s: 'hosts', pa: 'hosted', ing: 'hosting' }, pr: { us: ['hoʊst'], uk: ['həʊst'] } },
  analysis: { p: ['n'], f: { pl: 'analyses' }, l: { c: 'B1', gb: 332 } },
} };

const core = loadCore();
const noCore = core ? false : 'chưa có data/tu-dien-loi.js (node tools/dict-build.mjs)';

test('TA.dict: lõi chưa nạp thì mọi hàm tra trả rỗng ngay; inflections(), cloze() suy theo quy tắc như cũ', () => {
  const { TA } = loadApp();
  assert.equal(TA.dict.isLoaded(), false);
  assert.equal(TA.dict.lookupCore('record'), null);
  assert.equal(TA.dict.formsOf('analysis'), null);
  assert.deepEqual(clone(TA.dict.familyOf('record')), []);
  assert.equal(TA.dict.levelOf('record'), null);
  assert.deepEqual(clone(TA.dict.pronOf('record')), []);
  assert.equal(TA.dict.fromCore('record'), null);
  assert.equal(TA.dict.checkIpa('/ˈrekərd/', { word: 'record' }), null, 'chưa có lõi: không có huy hiệu');
  assert.ok(!TA.vocab.inflections('analysis').includes('analyses'));
  assert.ok(TA.vocab.inflections('postpone').includes('postponed'));
  assert.equal(TA.vocab.cloze('Two analyses were done.', 'analysis'), null);
  // Lõi không bao giờ là thẻ <script> tĩnh, không nạp bằng fetch (chạy được khi mở bằng file://)
  assert.ok(!/tu-dien-loi/.test(read('index.html')), 'index.html không nạp lõi ngay');
  assert.ok(!/\bfetch\(|XMLHttpRequest/.test(read('js/domain/dict.js')));
});

test('TA.dict.ensureCore: chèn đúng một <script src="data/tu-dien-loi.js" async>; lỗi thì gỡ thẻ, lần sau thử lại; xong báo dict:core', async () => {
  const { TA, window } = loadApp();
  const added = [];
  const head = {
    appendChild(el) { el.parentNode = head; added.push(el); },
    removeChild(el) { el.parentNode = null; added.splice(added.indexOf(el), 1); },
  };
  const doc = { head, createElement: (tag) => ({ tag, attrs: {}, parentNode: null, setAttribute(k, v) { this.attrs[k] = v; } }) };
  const p1 = TA.dict.ensureCore({ doc });
  assert.equal(TA.dict.ensureCore({ doc }), p1, 'đang nạp: cùng một Promise, không chèn thêm thẻ');
  assert.equal(added.length, 1);
  assert.deepEqual([added[0].tag, added[0].src, added[0].async, added[0].attrs['data-dict-core']], ['script', 'data/tu-dien-loi.js', true, '1']);
  added[0].onerror();
  await assert.rejects(p1, /không tải được data\/tu-dien-loi\.js/);
  assert.equal(added.length, 0, 'thẻ hỏng được gỡ');
  // Tệp tải được nhưng không đặt window.TA_DICT_CORE đúng dạng
  const p2 = TA.dict.ensureCore({ doc });
  window.TA_DICT_CORE = { v: 1 };
  added[0].onload();
  await assert.rejects(p2, /không đúng dạng/);
  // Lần sau: nạp được
  let events = 0;
  TA.bus.on('dict:core', () => { events += 1; });
  const p3 = TA.dict.ensureCore({ doc });
  assert.equal(added.length, 1);
  window.TA_DICT_CORE = MINI;
  added[0].onload();
  assert.equal(await p3, MINI);
  assert.equal(events, 1);
  assert.equal(TA.dict.isLoaded(), true);
  assert.equal(await TA.dict.ensureCore({ doc }), MINI);
  assert.equal(added.length, 1, 'đã nạp: không chèn lại');
  // Không có trang (Node): từ chối ngay, không treo
  const other = loadApp().TA;
  await assert.rejects(other.dict.ensureCore({ doc: null }), /không có trang/);
});

test('TA.dict tra lõi giống tools/lib/dict-core.mjs; fromCore giống mergeDict({ core }) của tools/lib/dict.mjs (lõi thật)', { skip: noCore }, () => {
  const { TA, window } = loadApp();
  window.TA_DICT_CORE = core;
  const words = [...Object.keys(core.w).filter((_, i) => i % 6 === 0), 'analyses', 'went', 'criteria', 'staves', 'people', 'Data', ' Record ', 'take over', 'xyzzy', ''];
  const diff = [];
  for (const w of words) {
    for (const pos of ['', 'n', 'v', 'adj']) {
      if (J(TA.dict.lookupCore(w, pos)) !== J(lookupCore(core, w, pos))) diff.push(`lookupCore ${w} ${pos}`);
      if (J(TA.dict.fromCore(w, pos, { today: '2026-10-02' })) !== J(mergeDict({ core: lookupCore(core, w, pos), pos, retrieved: '2026-10-02' }))) diff.push(`fromCore ${w} ${pos}`);
    }
    if (J(TA.dict.formsOf(w)) !== J(formsOf(core, w))) diff.push(`formsOf ${w}`);
  }
  assert.deepEqual(diff.slice(0, 5), []);
  const d = TA.dict.fromCore('record', 'v', { today: '2026-10-02' });
  assert.deepEqual(clone(TA.vocab.dictOf({ dict: d })), clone(d), 'khối dict từ lõi qua TA.vocab.dictOf giữ nguyên');
  assert.deepEqual([d.retrieved, d.senses[0].pos, d.forms.source, d.level.cefr], ['2026-10-02', 'v', 'agid', 'A2']);
  assert.ok(d.senses.every((s) => s.source === 'oewn' && s.en));
  assert.equal(TA.dict.formsOf('criteria').lemma, 'criterion', 'mục riêng không có dạng: lấy dạng của lemma');
});

test('TA.dict phiên âm giống tools/lib/ipa.mjs: normalizeIpa, tokenizeIpa, compareIpa, validateIpa, inflectIpa, crossCheck', { skip: noCore }, () => {
  const { TA, window } = loadApp();
  window.TA_DICT_CORE = core;
  // Mẫu kiểu Wiktionary (rộng, hẹp, RP cũ, âm tuỳ chọn, phụ âm âm tiết, dấu nối, ký tự lạ)
  const samples = ['/ˈɹɛk.ɚd/', '[ˈɹɛkɚd]', '/ɹɪˈkɔːd/', '/ˈpɹɪv.ə.sɪ/', '/ˈpɹaɪ.və.si/', '/ˈkʌm(p)f.tə.bəl/', '/ˈvɛdʒ.tə.bəl/', '/ˈsɜː.tn̩/',
    '/ˈsɝ.tn̩/', '/ˈɪn.t(ə)ɹɪst/', '/ˈdeɪ.tə/', '/ˈdɑː.tə/', '/ˈʃɛd.juːl/', '/ˈskɛ.dʒʊl/', "/ri'kɔ:d/", '/ˈnʌt.ʃɛl/', '/t͡ʃeɪnd͡ʒ/', '/ˈwɔː.tɚ/',
    '/ˈbʌ.ɾɚ/', '/fəˈnɛtɪk(ə)l/', '/ˈhɛɹ.ɪŋ/', '/ˈkʌmftəbl̩/', '/ɪɡˈzæmpəl/', '/ˈmɪsaɪl/', '/ˈmɪsəl/', 'teɪk ˈoʊvər'];
  const diff = [];
  for (const s of samples) {
    if (J(TA.dict.tokenizeIpa(s)) !== J(tokenizeIpa(s))) diff.push(`tokenize ${s}`);
    for (const acc of ['', 'us', 'uk']) {
      if (TA.dict.normalizeIpa(s, { accent: acc }) !== normalizeIpa(s, { accent: acc })) diff.push(`normalize ${s} ${acc}`);
      if (J(TA.dict.validateIpa(s, acc, { word: 'x' })) !== J(validateIpa(s, acc, { word: 'x' }))) diff.push(`validate ${s} ${acc}`);
      for (const t of samples.slice(0, 12)) if (J(TA.dict.compareIpa(s, t, { accent: acc })) !== J(compareIpa(s, t, { accent: acc }))) diff.push(`compare ${s} ${t} ${acc}`);
    }
    for (const sfx of ['s', 'ed', 'ing']) for (const acc of ['us', 'uk']) if (TA.dict.inflectIpa(s, sfx, { accent: acc, word: 'offer' }) !== inflectIpa(s, sfx, { accent: acc, word: 'offer' })) diff.push(`inflect ${s} ${sfx}`);
  }
  // Nhân chứng thật của lõi (mỗi lemma thứ 9) và dạng biến đổi suy ra (records, hosted)
  let n = 0;
  for (const w of [...Object.keys(core.w).filter((_, i) => i % 9 === 0), 'records', 'hosted', 'analyses', 'went']) {
    for (const acc of ['us', 'uk']) {
      const list = (core.w[w] && core.w[w].pr && core.w[w].pr[acc]) || ['ˈrekərdz'];
      for (const p of list.map((x) => `/${x}/`)) {
        n += 1;
        if (J(TA.dict.crossCheck(w, '', acc, { chosen: { ipa: p } })) !== J(crossCheck(w, '', acc, { chosen: { ipa: p }, core }))) diff.push(`crossCheck ${w} ${acc} ${p}`);
        if (TA.dict.normalizeIpa(p, { accent: acc }) !== normalizeIpa(p, { accent: acc })) diff.push(`normalize ${p}`);
      }
    }
  }
  assert.ok(n > 1000, `đã so ${n} cách đọc`);
  assert.deepEqual(diff.slice(0, 5), []);
  // Cách đọc chưa chắc (exact = false) mà khớp nhân chứng: "inexact" như bản Node
  const chosen = { ipa: '/ˈkwɔːrtərli/', exact: false, rule: 'từ gốc "quarter" + hậu tố' };
  assert.deepEqual(clone(TA.dict.crossCheck('quarterly', '', 'us', { chosen })), clone(crossCheck('quarterly', '', 'us', { chosen, core })));
});

test('inflections() dùng lõi đã nạp: analysis → analyses, criterion → criteria, staff → staves, go → went; thẻ điền từ tìm được dạng bất quy tắc', { skip: noCore }, () => {
  const { TA, window } = loadApp();
  window.TA_DICT_CORE = core;
  assert.ok(TA.vocab.inflections('analysis').includes('analyses'));
  assert.ok(TA.vocab.inflections('criterion').includes('criteria'));
  assert.ok(TA.vocab.inflections('staff').includes('staves'));
  assert.ok(TA.vocab.inflections('criteria').includes('criterion'), 'mục riêng không có dạng: lấy dạng của lemma');
  assert.ok(TA.vocab.inflections('go').includes('went'));
  assert.ok(TA.vocab.inflections('postpone').includes('postponed'), 'vẫn suy theo quy tắc');
  const list = TA.vocab.inflections('analysis');
  assert.deepEqual(clone(list), clone([...list].sort((a, b) => b.length - a.length)), 'dài trước để khớp trọn từ');
  assert.deepEqual(clone(TA.vocab.cloze('Two analyses were done.', 'analysis')), { before: 'Two ', answer: 'analyses', after: ' were done.' });
  assert.equal(TA.vocab.cloze('We went home early.', 'go home').answer, 'went home');
  assert.ok(TA.vocab.extraOk({ word: 'criterion', meaning: 'tiêu chí', example: 'All criteria were met.' }, 'cloze'));
});

test('checkIpa (huy hiệu cạnh ô Phiên âm): đã kiểm chéo, một nguồn, xem lại (trọng âm, ký tự lạ), khớp giọng kia', () => {
  const { TA, window } = loadApp();
  window.TA_DICT_CORE = MINI;
  const ck = (ipa, word, accent = 'us', pos = '') => clone(TA.dict.checkIpa(ipa, { word, accent, pos }));
  let r = ck('/ˈkwɔːrtərli/', 'quarterly');
  assert.deepEqual([r.status, r.code, r.accent, r.notes], ['kiem-cheo', 'ok', 'us', []]);
  assert.deepEqual(r.witnesses, [{ source: 'cmudict', ipa: '/ˈkwɔːrtərli/', agree: true, stressOk: true }]);
  r = ck('/kwɔːrˈtərli/', 'quarterly');
  assert.deepEqual([r.status, r.code], ['xem-lai', 'stress']);
  assert.match(r.notes[0], /^lệch trọng âm: phiên âm đang có \/kwɔːrˈtərli\/, CMUdict \/ˈkwɔːrtərli\//);
  r = ck('/ˈʃedjuːl/', 'schedule', 'us');
  assert.deepEqual([r.status, r.accent, r.witnesses[0].source], ['kiem-cheo', 'uk', 'britfone'], 'sách in giọng Anh: khớp Britfone vẫn là đã kiểm chéo');
  r = ck('/rɪˈkɔːd/', 'record', 'us', 'v');
  assert.deepEqual([r.status, r.code, r.accent, r.notes], ['kiem-cheo', 'ok', 'uk', []], 'động từ nhấn âm sau: khớp cách đọc động từ của Britfone (cặp đồng tự không còn báo xem lại)');
  r = ck("/hoʊ'tel/", 'hotel');
  assert.deepEqual([r.status, r.code], ['xem-lai', 'invalid']);
  assert.match(r.notes[0], /ký tự không dùng trong phiên âm: '/);
  r = ck('/ˈhoʊstɪd/', 'hosted');
  assert.deepEqual([r.status, r.witnesses[0].derived], ['kiem-cheo', 'host'], 'dạng biến đổi đều suy từ nhân chứng của lemma');
  r = ck('/ˈwɪdʒɪt/', 'widget');
  assert.deepEqual([r.status, r.code, r.notes], ['mot-nguon', 'no-witness', ['CMUdict không có từ này: chưa kiểm chéo được']]);
  r = ck('/ˈwɪdʒɪt', 'widget');
  assert.deepEqual([r.status, r.code], ['mot-nguon', 'no-witness'], 'thiếu dấu / cuối vẫn đọc được');
  assert.equal(TA.dict.checkIpa('', { word: 'hotel' }), null);
  assert.equal(TA.dict.checkIpa('/hoʊˈtel/', { word: '' }), null);
  // Lời nhắn mặc định của crossCheck như bản Node ("Wiktionary")
  assert.match(TA.dict.crossCheck('quarterly', '', 'us', { chosen: { ipa: '/kwɔːrˈtərli/' } }).notes[0], /^lệch trọng âm: Wiktionary /);
  assert.equal(TA.dict.crossCheck('quarterly', '', 'us', {}).code, 'none');
});

// Cặp đồng tự: nhân chứng (CMUdict, Britfone) không ghi từ loại nên một từ có hai kiểu nhấn (danh từ âm đầu, động từ âm sau)
const PAIRS = { v: 1, w: {
  record: { p: ['n', 'v'], f: { pl: 'records' }, pr: { us: ['ˈrekərd', 'rɪˈkɔːrd'], uk: ['ˈrekɔːd', 'rɪˈkɔːd'] } },
  present: { p: ['v', 'adj', 'n'], pr: { us: ['ˈprezənt', 'prɪˈzent', 'pərˈzent'], uk: ['prɪˈzent', 'ˈprezənt'] } },
  increase: { p: ['v', 'n'], pr: { us: ['ɪnˈkriːs', 'ˈɪnkriːs'], uk: ['ˈɪnkriːs', 'ɪnˈkriːs'] } },
  content: { p: ['n', 'adj', 'v'], pr: { us: ['ˈkɑːntent', 'kənˈtent'] } },
  export: { p: ['v', 'n'], pr: { us: ['ˈekspɔːrt'] } },
  schedule: { p: ['n', 'v'], pr: { us: ['ˈskedʒʊl', 'ˈskedʒuːl'] } },
  decade: { p: ['n'], pr: { us: ['ˈdekeɪd', 'dɪˈkeɪd'] } },                // hai cách đọc của cùng một danh từ, không phải cặp danh/động từ
  permit: { pr: { us: ['pərˈmɪt', 'ˈpɜːrmɪt'] } },                        // lõi không ghi từ loại: coi như có thể là cặp
} };

test('checkIpa, cặp đồng tự (record, present, increase): pos rỗng thì khớp kiểu nhấn nào cũng tính; pos n, v thì so theo kiểu nhấn của từ loại; kể cả phiên âm của giáo viên', () => {
  const { TA, window } = loadApp();
  window.TA_DICT_CORE = PAIRS;
  const ck = (ipa, word, pos = '', accent = 'us') => clone(TA.dict.checkIpa(ipa, { word, pos, accent }));
  const brief = (r) => [r.status, r.code, r.accent];
  // 1. Từ loại không rõ: cả hai kiểu nhấn của nhân chứng đều là khớp (trước đây báo "xem lại", kể cả phiên âm của giáo viên)
  for (const [word, ipas] of [['record', ['/ˈrekərd/', '/rɪˈkɔːrd/']], ['present', ['/ˈprezənt/', '/prɪˈzent/', '/pərˈzent/']], ['increase', ['/ɪnˈkriːs/', '/ˈɪnkriːs/']]]) {
    for (const ipa of ipas) {
      const r = ck(ipa, word);
      assert.deepEqual([brief(r), r.notes], [['kiem-cheo', 'ok', 'us'], []], `${word} ${ipa}: pos rỗng, khớp kiểu nhấn nào của nhân chứng cũng được`);
    }
  }
  // 2. Danh từ nhấn âm đầu: khớp kiểu đó; phiên âm nhấn âm sau (kiểu động từ) thì xem lại, nói rõ vì sao
  assert.deepEqual(brief(ck('/ˈrekərd/', 'record', 'n')), ['kiem-cheo', 'ok', 'us']);
  let r = ck('/rɪˈkɔːrd/', 'record', 'n');
  assert.deepEqual(brief(r), ['xem-lai', 'homograph', 'us']);
  assert.equal(r.notes[0], 'CMUdict có hai cách nhấn (/ˈrekərd/, /rɪˈkɔːrd/); danh từ thường nhấn âm đầu, mà phiên âm đang có /rɪˈkɔːrd/ nhấn âm sau: kiểm tra trọng âm theo từ loại đang học');
  assert.ok(r.witnesses.every((w) => w.source === 'cmudict') && r.witnesses[1].agree, 'khớp nhân chứng kiểu động từ, không phải kiểu danh từ');
  // 3. Động từ nhấn âm sau (present có hai cách đọc âm sau: đều là mẫu của động từ)
  assert.deepEqual(brief(ck('/rɪˈkɔːrd/', 'record', 'v')), ['kiem-cheo', 'ok', 'us']);
  assert.deepEqual(brief(ck('/prɪˈzent/', 'present', 'v')), ['kiem-cheo', 'ok', 'us']);
  assert.deepEqual(brief(ck('/pərˈzent/', 'present', 'v')), ['kiem-cheo', 'ok', 'us']);
  assert.deepEqual(brief(ck('/ˈprezənt/', 'present', 'n')), ['kiem-cheo', 'ok', 'us']);
  r = ck('/ˈrekərd/', 'record', 'v');
  assert.deepEqual(brief(r), ['xem-lai', 'homograph', 'us']);
  assert.match(r.notes[0], /; động từ thường nhấn âm sau, mà phiên âm đang có \/ˈrekərd\/ nhấn âm đầu: kiểm tra trọng âm theo từ loại đang học$/);
  assert.deepEqual(brief(ck('/prɪˈzent/', 'present', 'n')), ['xem-lai', 'homograph', 'us']);
  // 4. Tính từ, loại từ khác: không có mẫu theo từ loại (content nhấn âm sau, present nhấn âm đầu): khớp kiểu nào cũng được
  for (const ipa of ['/ˈkɑːntent/', '/kənˈtent/']) assert.deepEqual(brief(ck(ipa, 'content', 'adj')), ['kiem-cheo', 'ok', 'us'], ipa);
  assert.deepEqual(brief(ck('/prɪˈzent/', 'present', 'adj')), ['kiem-cheo', 'ok', 'us']);
  assert.deepEqual(brief(ck('/ˈrekərd/', 'record', 'phr')), ['kiem-cheo', 'ok', 'us']);
  // 5. Từ chỉ là danh từ trong lõi (decade, emergency): hai kiểu nhấn là hai cách đọc của cùng nghĩa, không phải cặp danh/động từ:
  //    khớp cách nào cũng được, kể cả khi pos là n. Lõi không ghi từ loại thì vẫn so theo từ loại
  for (const ipa of ['/ˈdekeɪd/', '/dɪˈkeɪd/']) assert.deepEqual(brief(ck(ipa, 'decade', 'n')), ['kiem-cheo', 'ok', 'us'], ipa);
  assert.deepEqual(brief(ck('/pərˈmɪt/', 'permit', 'n')), ['xem-lai', 'homograph', 'us']);
  assert.deepEqual(brief(ck('/pərˈmɪt/', 'permit', 'v')), ['kiem-cheo', 'ok', 'us']);
  // 6. Nhân chứng chỉ có một kiểu nhấn (không phải cặp): như trước, mọi từ loại khớp; lệch trọng âm vẫn bị bắt
  assert.deepEqual(brief(ck('/ˈekspɔːrt/', 'export', 'v')), ['kiem-cheo', 'ok', 'us']);
  assert.deepEqual(brief(ck('/ˈskedʒuːl/', 'schedule', 'n')), ['kiem-cheo', 'ok', 'us']);
  r = ck('/skeˈdʒuːl/', 'schedule', 'v');
  assert.ok(r.status === 'xem-lai' && r.code !== 'homograph' && r.code !== 'ok', `trọng âm sai vẫn bị bắt (${r.code}), không phải cặp đồng tự`);
  // 7. Dạng biến đổi suy từ lemma (records ← record): nhân chứng suy ra cũng có hai kiểu nhấn
  assert.deepEqual(brief(ck('/rɪˈkɔːrdz/', 'records', 'v')), ['kiem-cheo', 'ok', 'us']);
  assert.deepEqual(brief(ck('/rɪˈkɔːrdz/', 'records', 'n')), ['xem-lai', 'homograph', 'us']);
  assert.deepEqual(brief(ck('/ˈrekərdz/', 'records', '')), ['kiem-cheo', 'ok', 'us']);
  // 8. Giọng Anh: Britfone cũng có hai kiểu nhấn; sách in giọng Anh (khớp giọng kia) vẫn so theo từ loại
  assert.deepEqual(brief(ck('/rɪˈkɔːd/', 'record', 'v')), ['kiem-cheo', 'ok', 'uk']);
  r = ck('/rɪˈkɔːd/', 'record', 'n', 'uk');
  assert.deepEqual(brief(r), ['xem-lai', 'homograph', 'uk']);
  assert.match(r.notes[0], /^Britfone có hai cách nhấn \(\/ˈrekɔːd\/, \/rɪˈkɔːd\/\); danh từ thường nhấn âm đầu, mà phiên âm đang có \/rɪˈkɔːd\/ nhấn âm sau/);
  // 9. crossCheck gọi thẳng (nhãn nguồn mặc định "Wiktionary"), cùng quy tắc
  r = clone(TA.dict.crossCheck('record', 'n', 'us', { chosen: { ipa: '/rɪˈkɔːrd/', exact: true, rule: 'nhãn loại từ' } }));
  assert.deepEqual([r.status, r.code], ['xem-lai', 'homograph']);
  assert.match(r.notes[0], /mà Wiktionary \/rɪˈkɔːrd\/ nhấn âm sau/);
  assert.deepEqual(clone(TA.dict.crossCheck('record', '', 'us', { chosen: { ipa: '/rɪˈkɔːrd/', exact: true, rule: 'x' } })).code, 'ok');
  // Kiểm tra ký tự lạ vẫn đứng trước: lỗi ký hiệu thì xem lại 'invalid' dù khớp nhân chứng
  assert.equal(ck("/rɪ'kɔːrd/", 'record', 'v').code, 'invalid');
});

test('TA.dict.crossCheck giống bản Node với pos rỗng, n, v, adj trên cặp đồng tự thật của lõi (hai kiểu nhấn trở lên)', { skip: noCore }, () => {
  const { TA, window } = loadApp();
  window.TA_DICT_CORE = core;
  const pairs = Object.keys(core.w).filter((w) => ['us', 'uk'].some((a) => (core.w[w].pr && core.w[w].pr[a] || []).length > 1)).slice(0, 400);
  assert.ok(pairs.length > 100, `${pairs.length} từ có nhiều cách đọc`);
  let n = 0;
  const diff = [];
  for (const w of pairs) {
    for (const acc of ['us', 'uk']) {
      for (const p of ((core.w[w].pr && core.w[w].pr[acc]) || []).map((x) => `/${x}/`)) {
        for (const pos of ['', 'n', 'v', 'adj']) {
          n += 1;
          if (J(TA.dict.crossCheck(w, pos, acc, { chosen: { ipa: p } })) !== J(crossCheck(w, pos, acc, { chosen: { ipa: p }, core }))) diff.push(`${w} ${pos} ${acc} ${p}`);
        }
      }
    }
  }
  assert.ok(n > 1000, `đã so ${n} trường hợp`);
  assert.deepEqual(diff.slice(0, 5), []);
  // Cặp đồng tự thật của lõi: từ loại rõ thì mỗi cách đọc đúng một kiểu, từ loại rỗng thì cả hai đều khớp
  for (const [pos, ipa] of [['n', '/ˈrekərd/'], ['v', '/rɪˈkɔːrd/'], ['', '/ˈrekərd/'], ['', '/rɪˈkɔːrd/']]) {
    assert.equal(TA.dict.checkIpa(ipa, { word: 'record', pos, accent: 'us' }).status, 'kiem-cheo', `record ${pos} ${ipa}`);
  }
  assert.equal(TA.dict.checkIpa('/rɪˈkɔːrd/', { word: 'record', pos: 'n', accent: 'us' }).code, 'homograph');
  assert.equal(TA.dict.checkIpa('/ˈrekərd/', { word: 'record', pos: 'v', accent: 'us' }).code, 'homograph');
});

test('TA.vocab: add() giữ ipa2, ipa2Source, dict (qua dictOf); familyFor dùng dict.family khi tài liệu không có; thẻ Dạng từ mở được', () => {
  const { TA } = loadApp();
  const s = TA.store.defaults();
  const d = { retrieved: '2026-10-02', senses: [{ pos: 'n', en: 'a document', source: 'oewn' }, { pos: 'n', en: 'bad', source: 'nope' }],
    family: [{ word: 'recording', pos: 'n' }, { word: 'recorder', pos: 'n' }], level: { cefr: 'A2', gb: 1089 } };
  const c = TA.vocab.add(s, { word: 'record', meaning: 'hồ sơ', pos: 'n', ipa: '/ˈrekərd/', ipaSource: 'wiktionary', ipa2: '/ˈrekɔːd/', ipa2Source: 'wiktionary', dict: d });
  assert.deepEqual([c.ipa2, c.ipa2Source], ['/ˈrekɔːd/', 'wiktionary']);
  assert.deepEqual(clone(c.dict.senses), [{ pos: 'n', en: 'a document', source: 'oewn' }], 'mục không có nguồn hợp lệ bị bỏ');
  assert.deepEqual(clone(c.dict.level), { cefr: 'A2', gb: 1089 });
  const plain = TA.vocab.add(s, { word: 'agenda', meaning: 'x', ipa2: '  ', ipa2Source: 'wiktionary', dict: { senses: [] } });
  assert.ok(!('ipa2' in plain) && !('ipa2Source' in plain) && !('dict' in plain), 'trường rỗng không ghi');
  const odd = TA.vocab.add(s, { word: 'venue', meaning: 'x', ipa2: '/ˈvenjuː/', ipa2Source: 'tai-lieu' });
  assert.deepEqual([odd.ipa2, 'ipa2Source' in odd], ['/ˈvenjuː/', false], 'nguồn ipa2 chỉ nhận "wiktionary"');
  // Họ từ: của tài liệu trước; không có thì của khối tra từ điển, chính từ đó ở đầu
  assert.deepEqual(clone(TA.vocab.familyFor(c)), [{ word: 'record', pos: 'n' }, { word: 'recording', pos: 'n' }, { word: 'recorder', pos: 'n' }]);
  assert.ok(TA.vocab.extraOk(c, 'forms'), 'thẻ Dạng từ dùng họ từ của từ điển');
  assert.equal(TA.vocab.contentMedia({ word: 'record', dict: d }).family, undefined, 'đồng bộ nội dung không chép dict.family sang family');
  const own = { ...c, family: [{ word: 'record', pos: 'v' }, { word: 'recordable', pos: 'adj' }] };
  assert.deepEqual(clone(TA.vocab.familyFor(own)), clone(own.family));
  assert.deepEqual(clone(TA.vocab.familyFor({ word: 'x' })), []);
  assert.deepEqual(clone(TA.vocab.familyFor(null)), []);
  assert.ok(!TA.vocab.extraOk({ word: 'agenda', meaning: 'x' }, 'forms'));
});

const SAMPLE = {
  retrieved: '2026-10-02',
  senses: [{ pos: 'n', en: 'a written account of events', source: 'wiktionary' }, { pos: 'n', vi: 'hồ sơ, bản ghi', source: 'vi-wiktionary' },
    { pos: 'v', en: 'make a record of <img src=x onerror=alert(1)>', source: 'oewn' }],
  forms: { plural: 'records', past: 'recorded', pastParticiple: 'recorded', ing: 'recording', source: 'agid' },
  family: [{ word: 'recording', pos: 'n' }, { word: 'recorder', pos: 'n' }],
  synonyms: ['document', 'register'], antonyms: ['erase'],
  collocations: [{ text: 'criminal record', source: 'datamuse', score: 0.8 }, { text: 'keep a record', source: 'wiktionary' }],
  examples: [{ en: 'Keep a record of your expenses.', source: 'wiktionary' }],
  level: { cefr: 'A2', gb: 1089 },
};

test('Giao diện từ điển: thẻ kết quả (nghĩa chọn được, dạng từ, họ từ, đi với có thanh điểm, ví dụ, nguồn), khối chi tiết, huy hiệu, nhãn mức độ', () => {
  const { TA, window } = loadUi();
  const D = TA.dictView;
  const merged = TA.vocab.dictOf({ dict: SAMPLE });
  const r = { word: 'record', core: { via: 'lemma', lemma: 'record', pron: { us: ['/ˈrekərd/'], uk: ['/ˈrekɔːd/'] } }, merged, online: false };
  const out = String(D.results(r, { canOnline: true }));
  const radios = out.match(/<input type="radio"[^>]*>/g) || [];
  assert.equal(radios.length, 3, 'mỗi nghĩa một ô chọn');
  assert.ok(radios.every((x) => x.includes(`form="${D.NO_FORM}"`) && /data-dict-sense="\d"/.test(x)), 'ô chọn nghĩa không thuộc form của panel (không lọt vào formValues)');
  assert.ok(!out.includes('<img'), 'chữ của từ điển được escape');
  assert.ok(out.includes('&lt;img'));
  const t = text(out);
  for (const s of ['Từ điển: record', 'n. tiếng Anh a written account of events Wiktionary', 'n. hồ sơ, bản ghi vi.wiktionary', 'records (số nhiều)', 'recorded (quá khứ)',
    'recording n. · recorder n. WordNet', 'Đồng nghĩa document , register', 'Trái nghĩa erase', 'criminal record', 'Dùng ví dụ này', 'Thêm vào ghi chú',
    'Mức CEFR A2', 'Phiên âm đối chiếu: Mỹ /ˈrekərd/ CMUdict · Anh /ˈrekɔːd/ Britfone', 'Tra trực tuyến', 'Nguồn và giấy phép']) assert.ok(t.includes(s), `thiếu "${s}" trong: ${t}`);
  // Nghĩa chỉ có tiếng Anh mang nhãn "tiếng Anh" (2 trong 3 nghĩa của mẫu); nghĩa tiếng Việt không có nhãn
  assert.equal((out.match(/<span class="dict-lang">tiếng Anh<\/span>/g) || []).length, 2);
  assert.ok(!t.includes('tiếng Anh hồ sơ'), 'nghĩa tiếng Việt không mang nhãn "tiếng Anh"');
  assert.match(out, /<span lang="vi">hồ sơ, bản ghi<\/span>/);
  assert.match(out, /<span lang="en">a written account of events<\/span>/);
  assert.match(t, /nghĩa tiếng Anh chỉ điền khi ô Nghĩa còn trống/, 'lời chú của danh sách nghĩa nói rõ nghĩa tiếng Anh chỉ điền vào ô trống');
  assert.match(out, /role="progressbar"[^>]*aria-valuenow="80"/, 'collocation có điểm: thanh điểm');
  assert.equal((out.match(/data-dict-colloc="\d"/g) || []).length, 2);
  assert.ok(!String(D.results({ ...r, online: true }, { canOnline: true })).includes('data-dict-online'), 'đã tra trực tuyến: không còn nút');
  assert.ok(!String(D.results(r, { canOnline: false })).includes('data-dict-online'), 'mở bằng index.html: không có nút tra trực tuyến');
  assert.match(text(D.results({ word: 'xyzzy', core: null, merged: null }, { canOnline: true })), /Từ điển trên máy chưa có “ xyzzy ”\. Bấm “Tra trực tuyến”/);
  assert.equal(D.noteLine(merged, 'forms'), 'Dạng từ: records, recorded, recorded, recording');
  assert.equal(D.noteLine(merged, 'family'), 'Họ từ: recording (n.), recorder (n.)');
  assert.equal(D.noteLine(merged, 'synonyms'), 'Đồng nghĩa: document, register');
  assert.equal(D.noteLine({}, 'forms'), '');
  // Khối "Từ điển" ở chi tiết từ: gấp sẵn, nghĩa theo từ loại, không lặp họ từ (đã có bảng họ từ)
  const card = { id: 'w1', word: 'record', meaning: 'hồ sơ', dict: merged, srs: TA.srs.newSrs('2026-10-02') };
  const b = text(D.block(card));
  assert.match(String(D.block(card)), /^<details class="dict-block">/);
  for (const s of ['Từ điển', 'tra ngày 02/10/2026', 'danh từ', 'động từ', 'tiếng Anh a written account of events Wiktionary', 'hồ sơ, bản ghi vi.wiktionary', 'criminal record', 'Keep a record of your expenses.']) assert.ok(b.includes(s), `thiếu "${s}" trong: ${b}`);
  assert.ok(!b.includes('tiếng Anh hồ sơ'), 'khối chi tiết cũng chỉ gắn nhãn cho nghĩa tiếng Anh');
  assert.ok(!b.includes('Họ từ'));
  assert.equal(String(D.block({ word: 'x' })), '');
  // Huy hiệu phiên âm
  assert.equal(text(D.ipaBadge({ status: 'kiem-cheo', witnesses: [{ source: 'cmudict', ipa: '/x/', agree: true }], notes: [] })), 'đã kiểm chéo khớp CMUdict (giọng Mỹ)');
  assert.match(String(D.ipaBadge({ status: 'kiem-cheo', witnesses: [], notes: [] })), /chip--accent/);
  assert.equal(text(D.ipaBadge({ status: 'mot-nguon', witnesses: [], notes: ['CMUdict không có từ này: chưa kiểm chéo được'] })), 'một nguồn CMUdict không có từ này: chưa kiểm chéo được');
  assert.match(String(D.ipaBadge({ status: 'xem-lai', witnesses: [], notes: ['lệch trọng âm'] })), /chip--warn/);
  assert.equal(String(D.ipaBadge(null)), '');
  // Nhãn mức độ trên thẻ từ: dict.level; không có thì lõi (chỉ khi đã nạp)
  const V = TA.views;
  assert.equal(V.levelText({ cefr: 'B1', tsl: 412, gb: 900 }), 'B1 · TSL #412');
  assert.equal(V.levelText({ gb: 1090 }), '#1090');
  assert.equal(V.levelText(null), '');
  assert.match(V.levelTitle({ cefr: 'B1', gb: 900 }), /^Mức CEFR B1 \(CEFR-J, Octanove\) · hạng tần suất 900/);
  assert.equal(text(V.levelChip(card)), 'Mức độ: A2');
  assert.ok(text(V.wordCard(card, { actions: false, today: '2026-10-02' })).includes('Mức độ: A2'));
  const bare = { id: 'w2', word: 'schedule', meaning: 'lịch', srs: TA.srs.newSrs('2026-10-02') };
  assert.equal(String(V.levelChip(bare)), '', 'lõi chưa nạp: không nạp chỉ để vẽ nhãn');
  window.TA_DICT_CORE = MINI;
  assert.equal(text(V.levelChip(bare)), 'Mức độ: A2 · TSL #412');
});

test('Chọn nghĩa (planSense): nghĩa chỉ có tiếng Anh chỉ điền vào ô Nghĩa trống và không bao giờ thay chữ đã có; nghĩa tiếng Việt thay chữ người học gõ thì hỏi', () => {
  const { TA } = loadUi();
  const D = TA.dictView;
  const en = { pos: 'v', en: 'make a record of', source: 'oewn' };
  const vi = { pos: 'n', vi: 'hồ sơ, bản ghi', source: 'vi-wiktionary' };
  const both = { pos: 'n', en: 'a record', vi: 'bản ghi', source: 'wiktionary' };
  const plan = (s, cur, auto) => clone(D.planSense(s, cur, auto));
  const off = { fillMeaning: false, askMeaning: false, keepMeaning: false, fillPos: false, askPos: false };
  // senseOf: ưu tiên tiếng Việt; chỉ có en thì đánh dấu en
  assert.deepEqual(clone(D.senseOf(en)), { text: 'make a record of', en: true });
  assert.deepEqual(clone(D.senseOf(vi)), { text: 'hồ sơ, bản ghi', en: false });
  assert.deepEqual(clone(D.senseOf(both)), { text: 'bản ghi', en: false });
  assert.deepEqual(clone(D.senseOf(null)), { text: '', en: false });
  // Ô Nghĩa trống: điền cả nghĩa tiếng Anh (có đánh dấu en để hiện gợi ý) lẫn nghĩa tiếng Việt
  assert.deepEqual(plan(en, { meaning: '', pos: '' }, {}), { ...off, value: 'make a record of', en: true, fillMeaning: true, fillPos: true });
  assert.deepEqual(plan(vi, { meaning: '  ', pos: '' }, {}), { ...off, value: 'hồ sơ, bản ghi', en: false, fillMeaning: true, fillPos: true });
  // Chữ người học đã gõ: nghĩa tiếng Anh không bao giờ thay (không hỏi, giữ nguyên); nghĩa tiếng Việt thì hỏi
  assert.deepEqual(plan(en, { meaning: 'ghi lại', pos: 'v' }, {}), { ...off, value: 'make a record of', en: true, keepMeaning: true });
  assert.deepEqual(plan(vi, { meaning: 'ghi lại', pos: 'n' }, {}), { ...off, value: 'hồ sơ, bản ghi', en: false, askMeaning: true });
  assert.deepEqual(plan(en, { meaning: 'make a record of', pos: 'v' }, {}), { ...off, value: 'make a record of', en: true }, 'đã đúng chữ đó: không có gì để thay hay báo');
  // Chữ vừa điền từ từ điển (người học chưa sửa): nghĩa tiếng Anh thay được nghĩa tiếng Anh tự điền, nhưng không thay nghĩa tiếng Việt tự điền
  assert.equal(plan(en, { meaning: 'x', pos: '' }, { meaning: 'x', en: true }).fillMeaning, true);
  assert.deepEqual([plan(en, { meaning: 'x', pos: '' }, { meaning: 'x', en: false }).fillMeaning, plan(en, { meaning: 'x', pos: '' }, { meaning: 'x', en: false }).keepMeaning], [false, true]);
  assert.deepEqual([plan(vi, { meaning: 'x', pos: '' }, { meaning: 'x', en: true }).fillMeaning, plan(vi, { meaning: 'x', pos: '' }, { meaning: 'x', en: true }).askMeaning], [true, false], 'nghĩa tiếng Việt thay nghĩa tiếng Anh tự điền không cần hỏi');
  assert.equal(plan(vi, { meaning: 'x đã sửa', pos: '' }, { meaning: 'x', en: true }).askMeaning, true, 'người học đã sửa chữ tự điền: là chữ của họ');
  // Từ loại: trống hoặc vừa tự điền thì điền; người học đã chọn loại khác thì hỏi; trùng thì thôi
  assert.deepEqual([plan(en, { meaning: '', pos: 'n' }, {}).fillPos, plan(en, { meaning: '', pos: 'n' }, {}).askPos], [false, true]);
  assert.deepEqual([plan(en, { meaning: '', pos: 'n' }, { pos: 'n' }).fillPos, plan(en, { meaning: '', pos: 'n' }, { pos: 'n' }).askPos], [true, false]);
  assert.deepEqual([plan(en, { meaning: '', pos: 'v' }, {}).fillPos, plan(en, { meaning: '', pos: 'v' }, {}).askPos], [false, false]);
  // Nghĩa không có chữ, không có nghĩa: không điền gì
  assert.deepEqual(plan({ pos: 'n', source: 'oewn' }, { meaning: '', pos: '' }, {}).fillMeaning, false);
  assert.equal(plan(null, {}, {}).value, '');
});

/** Phần tử giả đủ cho onMount của panel từ: giá trị, sự kiện, hidden, textContent; querySelector trả phần tử giả theo từng bộ chọn. */
class FakeEl {
  constructor() { this.value = ''; this.hidden = false; this.textContent = ''; this.innerHTML = ''; this.isConnected = true; this.on = {}; this.kids = {}; this.dataset = {}; }
  addEventListener(ev, fn) { (this.on[ev] ||= []).push(fn); }
  removeEventListener() {}
  async fire(ev, e = {}) { for (const fn of this.on[ev] || []) await fn({ target: this, preventDefault() {}, ...e }); }
  querySelector(sel) { return sel === '[data-detail-box]' || sel === '[data-find-ipa]' ? null : (this.kids[sel] ||= new FakeEl()); }
  querySelectorAll() { return []; }
  focus() {}
  closest() { return null; }
}
const settle = () => new Promise((r) => setImmediate(r));

test('Panel từ: chọn nghĩa tiếng Anh chỉ điền khi ô Nghĩa trống (kèm gợi ý, mất khi người học sửa ô), không bao giờ thay nghĩa đã có; nghĩa tiếng Việt thay chữ người học gõ thì hỏi', async () => {
  const { TA } = loadUi({ files: [...FILES, ...UI, 'js/features/shared/forms.js'] });
  const panels = [], toasts = [], asked = [];
  let answer = true;
  TA.ui = { canSpeak: () => false, panel: (o) => panels.push(o), toast: (m, o) => toasts.push([m, (o && o.type) || 'ok']), confirm: async (o) => { asked.push(o.message); return answer; } };
  // Tra từ điển cho kết quả mẫu: [0] tiếng Anh (n), [1] tiếng Việt (n), [2] tiếng Anh (v)
  TA.wordTools.dict = async (word) => ({ word, core: null, merged: TA.vocab.dictOf({ dict: SAMPLE }), online: true });
  TA.forms.vocab();
  assert.match(String(panels[0].body), /<p class="field__hint" data-meaning-note hidden aria-live="polite"><\/p>/, 'gợi ý nghĩa tiếng Anh có sẵn trong panel, ẩn');
  const el = new FakeEl();
  const form = el.querySelector('form');
  for (const k of ['word', 'meaning', 'ipa', 'pos', 'example', 'collocations', 'note']) form[k] = new FakeEl();
  panels[0].onMount(el, { close() {} });
  const dictBox = el.querySelector('[data-dict-box]');
  const note = el.querySelector('[data-meaning-note]');
  const pick = async (i) => {
    await dictBox.fire('change', { target: { closest: (sel) => (sel === '[data-dict-sense]' ? { dataset: { dictSense: String(i) } } : null) } });
    await settle();
  };
  const type = async (v) => { form.meaning.value = v; await form.meaning.fire('input'); };
  const last = () => toasts[toasts.length - 1];
  form.word.value = 'record';
  await el.querySelector('[data-dict-lookup]').fire('click');
  assert.ok(!dictBox.hidden && dictBox.innerHTML.includes('class="dict-lang"'), 'danh sách nghĩa hiện, nghĩa tiếng Anh có nhãn');

  // Ô trống + nghĩa tiếng Anh: điền, hiện gợi ý "đây là nghĩa tiếng Anh, có thể ghi thêm tiếng Việt"
  await pick(0);
  assert.deepEqual([form.meaning.value, form.pos.value, note.hidden], [SAMPLE.senses[0].en, 'n', false]);
  assert.match(note.textContent, /^Đây là nghĩa tiếng Anh\. Bạn có thể ghi thêm nghĩa tiếng Việt/);
  assert.deepEqual(last(), ['Đã điền nghĩa tiếng Anh và từ loại', 'ok']);
  // Chữ vừa tự điền (chưa sửa): chọn nghĩa tiếng Anh khác thì thay, không hỏi
  await pick(2);
  assert.deepEqual([form.meaning.value, form.pos.value, note.hidden, asked.length], [SAMPLE.senses[2].en, 'v', false, 0]);
  // Nghĩa tiếng Việt thay nghĩa tiếng Anh tự điền: không hỏi, gợi ý biến mất
  await pick(1);
  assert.deepEqual([form.meaning.value, form.pos.value, note.hidden, asked.length], ['hồ sơ, bản ghi', 'n', true, 0]);
  assert.deepEqual(last(), ['Đã điền nghĩa và từ loại', 'ok']);
  // Nghĩa tiếng Anh không đè nghĩa tiếng Việt vừa điền, cũng không hỏi; từ loại vẫn theo nghĩa vừa chọn
  await pick(2);
  assert.deepEqual([form.meaning.value, form.pos.value, note.hidden, asked.length], ['hồ sơ, bản ghi', 'v', true, 0]);
  assert.deepEqual(last(), ['Đã điền từ loại. Ô Nghĩa giữ nguyên vì đã có chữ', 'ok']);

  // Người học tự gõ nghĩa và chọn từ loại: nghĩa tiếng Anh không bao giờ thay nghĩa (kể cả khi hỏi); chỉ từ loại khác mới hỏi
  await type('ghi chép');
  form.pos.value = 'adj'; // người học tự chọn, khác từ loại tự điền ('v') và khác từ loại của nghĩa [0] ('n')
  await pick(0);
  assert.equal(asked.length, 1);
  assert.ok(!/nghĩa “/.test(asked[0]) && /từ loại/.test(asked[0]), `chỉ hỏi về từ loại: ${asked[0]}`);
  assert.deepEqual([form.meaning.value, form.pos.value, note.hidden], ['ghi chép', 'n', true]);
  assert.deepEqual(last(), ['Đã điền từ loại. Ô Nghĩa giữ nguyên vì đã có chữ', 'ok']);
  // Từ loại đã trùng, không có gì để điền: chỉ báo ô Nghĩa giữ nguyên, nghĩa tiếng Anh vẫn nằm trong khối Từ điển khi lưu
  form.pos.value = 'v';
  const before = toasts.length;
  await pick(2);
  assert.deepEqual([form.meaning.value, form.pos.value, asked.length, toasts.length], ['ghi chép', 'v', 1, before + 1]);
  assert.deepEqual(last(), ['Ô Nghĩa đã có chữ nên giữ nguyên. Nghĩa tiếng Anh này vẫn được lưu cùng từ, xem ở mục Từ điển.', 'info']);
  // Nghĩa tiếng Việt thay chữ người học gõ: hỏi; không đồng ý thì giữ nguyên cả nghĩa lẫn từ loại, đồng ý thì thay
  answer = false;
  await pick(1);
  assert.deepEqual([form.meaning.value, form.pos.value, asked.length], ['ghi chép', 'v', 2]);
  assert.match(asked[1], /nghĩa “ghi chép” bằng “hồ sơ, bản ghi”/);
  answer = true;
  await pick(1);
  assert.deepEqual([form.meaning.value, form.pos.value, asked.length, note.hidden], ['hồ sơ, bản ghi', 'n', 3, true]);

  // Sửa ô Nghĩa sau khi điền nghĩa tiếng Anh: gợi ý biến mất, chữ đã sửa là của người học
  await type('');
  await pick(0);
  assert.deepEqual([form.meaning.value, note.hidden], [SAMPLE.senses[0].en, false]);
  await type(`${SAMPLE.senses[0].en}; ghi lại`);
  assert.equal(note.hidden, true);
  await pick(2);
  assert.equal(form.meaning.value, `${SAMPLE.senses[0].en}; ghi lại`, 'chữ người học đã sửa không bị nghĩa tiếng Anh tự điền thay');
  assert.equal(asked.length, 3, 'từ đầu đến cuối chỉ hỏi khi nghĩa tiếng Việt hoặc từ loại sẽ thay chữ của người học');
});

test('TA.wordTools.dict: lõi trong trang khi offline; /api/dict?online=1 chỉ khi mở bằng Nhip.cmd và được yêu cầu, kết quả qua dictOf, có đệm', async () => {
  const calls = [];
  const fetch = async (url) => {
    calls.push(String(url));
    return { ok: true, status: 200, json: async () => ({ word: 'record', core: { lemma: 'record', via: 'lemma' }, online: { wikt: {} }, cached: false,
      merged: { senses: [{ pos: 'n', vi: 'hồ sơ', source: 'vi-wiktionary' }, { pos: 'n', en: 'x', source: 'la' }] } }) };
  };
  const { TA, window, st } = loadUi({ globals: { fetch } });
  window.TA_DICT_CORE = MINI; // đã nạp: ensureCore không cần trang
  const W = TA.wordTools;
  let r = await W.dict('records', 'n', { online: true });
  assert.equal(calls.length, 0, 'mở bằng index.html: không bao giờ gọi máy chủ');
  assert.deepEqual([r.core.lemma, r.core.via, r.online], ['record', 'form', false]);
  assert.deepEqual(clone(r.merged), clone(TA.dict.fromCore('records', 'n', { today: TA.util.todayISO() })));
  assert.equal(await W.dict('  '), null);
  TA.storage.mode = 'server';
  assert.equal(W.onlineAllowed(), false, 'mặc định tắt tra trực tuyến');
  await W.dict('record', 'n');
  assert.equal(calls.length, 0, 'không yêu cầu trực tuyến: chỉ tra lõi');
  r = await W.dict('record', 'n', { online: true });
  assert.deepEqual(calls, ['/api/dict?w=record&pos=n&online=1']);
  assert.deepEqual(clone(r.merged), { senses: [{ pos: 'n', vi: 'hồ sơ', source: 'vi-wiktionary' }] }, 'qua dictOf: mục nguồn lạ bị bỏ');
  assert.equal(r.online, true);
  await W.dict('record', 'n', { online: true });
  assert.equal(calls.length, 1, 'đệm trong trang');
  st.settings.dict = { online: true, autoLookup: false };
  assert.equal(W.onlineAllowed(), true);
  TA.storage.mode = undefined;
  assert.equal(W.onlineAllowed(), false, 'bật trong Cài đặt nhưng mở bằng index.html: không có máy chủ');
});

test('Panel từ, Cài đặt, trang Nguồn, index.html: nút Tra từ điển, huy hiệu phiên âm, lưu dict và ipa2 đúng từ; mục Từ điển; ghi công đủ nguồn', () => {
  const forms = read('js/features/shared/forms.js');
  assert.match(forms, /data-dict-lookup[^>]*>Tra từ điển</);
  assert.match(forms, /<div data-dict-box hidden><\/div>/);
  assert.match(forms, /data-ipa-check/);
  assert.match(forms, /TA\.dict\.ensureCore\(\)/, 'mở panel từ là nạp lõi (lười)');
  assert.match(forms, /looked && same\(looked\.word, v\.word\) \? TA\.vocab\.dictOf\(/, 'chỉ lưu kết quả tra của đúng từ đang lưu');
  assert.match(forms, /other && same\(other\.word, v\.word\)\) \{ v\.ipa2 = other\.ipa2; v\.ipa2Source = 'wiktionary'; \}/);
  assert.match(forms, /TA\.dictView\.block\(item\)/, 'chi tiết từ có khối Từ điển');
  const settings = read('js/features/settings.js');
  assert.match(settings, /function dictSection\(state\)/);
  assert.match(settings, /\$\{dictSection\(state\)\}/);
  assert.match(settings, /TA\.storage\.mode === 'server' \? html`<div>\s*<label class="check"><input type="checkbox" data-dict-opt="online"/, 'tra trực tuyến chỉ khi mở bằng Nhip.cmd');
  assert.match(settings, /data-dict-opt="autoLookup"/);
  assert.match(settings, /s\.settings\.dict = \{ \.\.\.\(s\.settings\.dict \|\| \{\}\), \[el\.dataset\.dictOpt\]: el\.checked \}/);
  const credits = read('js/features/credits.js');
  const notice = read('data/tu-dien-loi.NOTICE.md');
  for (const name of ['Open English WordNet', 'CMU Pronouncing Dictionary', 'Britfone', 'CEFR-J', 'Octanove', 'Google Books', '2of12id', 'AGID']) {
    assert.ok(credits.includes(name), `trang Nguồn thiếu ${name}`);
    assert.ok(notice.includes(name), `NOTICE thiếu ${name}`);
  }
  for (const name of ['Wiktionary', 'Datamuse', 'TSL', 'CC BY-SA 4.0', 'CC BY 4.0', 'data/tu-dien-loi.NOTICE.md']) assert.ok(credits.includes(name), `trang Nguồn thiếu ${name}`);
  const index = read('index.html');
  assert.match(index, /<link rel="stylesheet" href="css\/pages\.css">\s*<link rel="stylesheet" href="css\/dict\.css">/);
  assert.ok(index.indexOf('js/features/shared/dict-view.js') < index.indexOf('js/features/shared/forms.js'));
  // CSS mới chỉ dùng token màu (không mã màu cứng)
  assert.ok(!/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i.test(read('css/dict.css')), 'css/dict.css chỉ dùng biến trong css/tokens.css');
});

/** Mọi tệp .js dưới một thư mục (đường dẫn tương đối so với ROOT, dấu /). */
function jsFilesUnder(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? jsFilesUnder(`${dir}/${d.name}`) : d.name.endsWith('.js') ? [`${dir}/${d.name}`] : []));
}

test('Trang "Nguồn và giấy phép" (#/nguon, đường dẫn giữ nguyên): một tên ở tiêu đề, đường dẫn mở trang, bảng lệnh, liên kết trong ứng dụng và hướng dẫn', () => {
  const { TA, st } = loadUi({ files: [...FILES, ...UI, 'js/features/credits.js'] });
  const NAME = 'Nguồn và giấy phép';
  const page = TA.registry.pages().find((p) => p.id === 'credits');
  assert.deepEqual([page.path, page.title], ['/nguon', NAME]);
  const out = String(page.render({ state: st }));
  assert.ok(out.includes(`<h1 class="page-title">${NAME}</h1>`), 'tiêu đề trang');
  assert.ok(out.includes(`<span>${NAME}</span></nav>`), 'đường dẫn breadcrumb');
  assert.match(text(out), /phiên âm và từ điển \(WordNet, Wiktionary…\)/, 'lời dẫn nói trang có cả nguồn của từ điển');
  assert.equal(TA.registry.commands().find((c) => c.id === 'credits').label, NAME, 'bảng lệnh Ctrl K');
  // Mọi liên kết tới #/nguon trong js/ đều mang tên mới; không còn tên cũ ở js/, index.html, hướng dẫn
  const OLD = 'Nguồn âm thanh và ảnh';
  const files = [...jsFilesUnder('js'), 'index.html', 'huong-dan.html'];
  const links = [];
  for (const f of files) {
    const src = read(f);
    assert.ok(!src.includes(OLD), `${f} còn tên cũ "${OLD}"`);
    for (const m of src.matchAll(/<a href="#\/nguon"[^>]*>([^<]*)<\/a>/g)) links.push([f, m[1]]);
  }
  assert.ok(links.length >= 3, `có ít nhất ba liên kết tới #/nguon (panel từ, Cài đặt → Phát âm, Cài đặt → Từ điển): ${links.length}`);
  for (const [f, t] of links) assert.equal(t, NAME, `liên kết #/nguon trong ${f}`);
  assert.ok(read('huong-dan.html').includes(`<span class="ui">${NAME}</span>`), 'hướng dẫn nhắc đúng tên trang');
});
