/**
 * Phiên âm tự động (tools/lib/ipa.mjs) và kiểm tra chính tả (tools/lib/spell.mjs).
 * Wikitext mẫu dựng theo đúng cấu trúc các trang Wiktionary thật (record, object, increase, content, schedule, refund…);
 * không gọi mạng. Chính tả dùng bộ kiểm tra thật của Windows (bỏ qua trên máy khác).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  pronunciations, chooseIpa, normalizeIpa, accentSet, lookupIpa, fillIpa, ipaTodo, joinPhrase, deriveIpa, sapiToIpa,
  tokenizeIpa, fromArpabet, fromBritfone, compareIpa, validateIpa, crossCheck, inflectIpa, baseCandidates, stressShiftSuffix,
  isAccentSplit, SUFFIXES, STRESS_SHIFTING, joinCompound, inflectionBases, ipa2Todo, missingReason,
} from '../lib/ipa.mjs';
import { checkWords, createSpellWorker, spellTokens } from '../lib/spell.mjs';
import { ROOT, PATHS, check } from '../lib/content.mjs';
import { serializeCore } from '../lib/dict-core.mjs';

const page = (pron, rest = '===Noun===\n# x\n') => `==English==\n===Pronunciation===\n${pron}\n${rest}==French==\n===Pronunciation===\n* {{IPA|fr|/ʁə.kɔʁ/}}\n`;
const pick = (text, accent, pos) => chooseIpa(pronunciations(text), { accent, pos });

const RECORD = `==English==
===Etymology 1===
====Pronunciation====
* {{enPR|rĕkʹôrd|a=RP}}, {{IPA|en|/ˈɹɛk.ɔːd/}}
* {{enPR|rĕkʹərd|rĕkʹôrd|a=GA}}, {{IPA|en|/ˈɹɛk.ɚd/|/ˈɹɛk.ɔɹd/}}
====Noun====
# x
====Adjective====
# x
===Etymology 2===
====Pronunciation====
* {{IPA|en|/ɹɪˈkɔːd/|/ɹə-/|a=RP}}
* {{enPR|rĭ-kôrdʹ|a=GA}}, {{IPA|en|/ɹɪˈkɔɹd/}}
====Verb====
# x
`;
const OBJECT = page(`* {{a|en|noun}}: {{enPR|ŏb'jĕkt}}
** {{IPA|en|/ˈɒb.d͡ʒɛkt/|a=RP}}
** {{IPA|en|/ˈɑb.d͡ʒɛkt/|a=GA}}
* {{a|en|verb}}: {{enPR|əb-jĕkt'}}
** {{IPA|en|/əbˈd͡ʒɛkt/|a=RP,GA}}`, '===Noun===\n# x\n===Verb===\n# x\n');
const INCREASE = page(`** {{enPR|ĭnkrēsʹ}}, {{IPA|en|/ɪnˈkɹiːs/}}
** {{enPR|ĭnʹkrēs}}, {{IPA|en|/ˈɪnkɹiːs/}}`, '===Verb===\n# x\n===Noun===\n# x\n');
const CONTENT = `==English==
===Etymology 1===
====Pronunciation====
* {{enPR|kəntĕnt'}}, {{IPA|en|/kənˈtɛnt/}}
====Adjective====
# satisfied
====Verb====
# x
===Etymology 2===
====Pronunciation====
* {{IPA|en|/ˈkɒn.tɛnt/|a=RP}}
* {{enPR|kŏn'tĕnt|a=GA,CA}}, {{IPA|en|/ˈkɑn.tɛnt/}}
====Adjective====
# relating to content
====Noun====
# x
`;
const SCHEDULE = page(`* {{a|en|RP}}<ref>x</ref>
** {{IPA|en|/ˈʃɛd͡ʒuːl/|/ˈskɛd͡ʒ.uːl/|a=yod-coalescence}}
** {{IPA|en|/ˈʃɛdj.uːl/|a=no <<yod-coalescence>>}}
* {{IPA|en|/ˈskɛd͡ʒ.ʊl/|a=GA,Philippines}}
* {{IPA|en|/ˈsked͡ʒ.ʉːl/|a=Australia}}
* {{IPA|en|/ˈsɛdjuːl/|a=obsolete}}`);
const REFUND = page(`* {{enPR|rĭfŭnd'|a=verb}}, {{IPA|en|/ɹɪˈfʌnd/}}
* {{enPR|rē'fŭnd'|a=noun}}, {{IPA|en|/ˈɹiːfʌnd/}}`, '===Verb===\n# x\n===Noun===\n# x\n');
const AGENDA = page(`* {{IPA|en|/əˈd͡ʒɛn.də/|[əˈd͡ʒɛn.də]}}
** {{IPA|en|/əˈd͡ʒɪn.də/|a=Southern US,AAVE,Appalachian}}`);

test('IPA: nhãn giọng (RP, GA, "RP,GA,CA", North America; giọng vùng và hiện tượng ngữ âm không phải giọng chuẩn)', () => {
  assert.deepEqual(accentSet('RP,GA,CA,AU').sort(), ['au', 'ca', 'uk', 'us']);
  assert.deepEqual(accentSet('North America'), ['us']);
  assert.deepEqual(accentSet('Southern US,AAVE'), ['other']);
  assert.deepEqual(accentSet('yod-coalescence'), []);
  assert.equal(pick(SCHEDULE, 'uk', 'n').ipa, '/ˈʃedʒuːl/', 'nhãn RP của dòng cha, không bị "a=yod-coalescence" che');
  assert.equal(pick(SCHEDULE, 'us', 'n').ipa, '/ˈskedʒʊl/');
  assert.equal(pick(AGENDA, 'us', 'n').ipa, '/əˈdʒendə/', 'không lấy cách đọc Southern US; bỏ [..] hẹp');
  assert.ok(!pronunciations(page('* {{IPA|fr|/ʁə/}}')).length, 'chỉ mục tiếng Anh');
});

test('IPA: theo từ loại (danh từ/động từ đọc khác nhau), đúng cho từng giọng', () => {
  const cases = [
    // Quy ước đích kiểu OALD: giọng Mỹ giữ dấu dài và viết ər (GA /ˈɹɛk.ɚd/ → /ˈrekərd/, /ɹɪˈkɔɹd/ → /rɪˈkɔːrd/, /ˈɑb.d͡ʒɛkt/ → /ˈɑːbdʒekt/)
    [RECORD, 'n', '/ˈrekərd/', '/ˈrekɔːd/'], [RECORD, 'v', '/rɪˈkɔːrd/', '/rɪˈkɔːd/'],
    [OBJECT, 'n', '/ˈɑːbdʒekt/', '/ˈɒbdʒekt/'], [OBJECT, 'v', '/əbˈdʒekt/', '/əbˈdʒekt/'],
    [INCREASE, 'n', '/ˈɪnkriːs/', '/ˈɪnkriːs/'], [INCREASE, 'v', '/ɪnˈkriːs/', '/ɪnˈkriːs/'],
    [REFUND, 'n', '/ˈriːfʌnd/', '/ˈriːfʌnd/'], [REFUND, 'v', '/rɪˈfʌnd/', '/rɪˈfʌnd/'],
  ];
  for (const [text, pos, us, uk] of cases) {
    const a = pick(text, 'us', pos), b = pick(text, 'uk', pos);
    assert.equal(a.ipa, us, `${pos} Mỹ`);
    assert.equal(b.ipa, uk, `${pos} Anh`);
    assert.equal(a.exact, true);
  }
  // Hai gốc từ cùng có tính từ, đọc khác nhau: lấy gốc từ đầu, đánh dấu cần xem lại
  const c = pick(CONTENT, 'us', 'adj');
  assert.equal(c.ipa, '/kənˈtent/');
  assert.equal(c.exact, false);
  assert.equal(pick(CONTENT, 'uk', 'n').ipa, '/ˈkɒntent/');
});

test('IPA: thiếu giọng thì dùng giọng còn lại (đánh dấu); chuẩn hoá cách ghi như Cambridge/Oxford', () => {
  const only = page('* {{IPA|en|/dɪˈpɑː(ɹ)tjə(ɹ)/|a=UK}}');
  const r = pick(only, 'us', 'n');
  assert.equal(r.fallbackAccent, true);
  assert.equal(r.accent, 'uk');
  assert.equal(r.ipa, '/dɪˈpɑːtjə/', '(ɹ) tuỳ chọn bỏ ở giọng Anh');
  // Giọng Mỹ giữ r; nguyên âm SQUARE của giọng Mỹ là er (OALD /ˈwerhaʊs/), giọng Anh eə không có r
  assert.equal(normalizeIpa('/ˈwɛə(ɹ)haʊs/', { accent: 'us' }), '/ˈwerhaʊs/', 'giọng Mỹ giữ r');
  assert.equal(normalizeIpa('/ˈwɛə(ɹ)haʊs/', { accent: 'uk' }), '/ˈweəhaʊs/');
  assert.equal(normalizeIpa('/pɹəˈmoʊ.ʃn̩/'), '/prəˈmoʊʃən/');
  assert.equal(normalizeIpa('/ˈæd.vɚˌtaɪ̯z/'), '/ˈædvərˌtaɪz/', 'ɚ viết ər (quy ước đích không có ɚ)');
  assert.equal(normalizeIpa('/ˈɡʊd/'), '/gʊd/', 'ɡ → g; từ một âm tiết không ghi trọng âm (OALD)');
  assert.equal(pick(page('* {{audio|en|x.ogg|a=US}}'), 'us', 'n'), null, 'trang chỉ có bản ghi: không có IPA');
});

test('IPA: tra theo lô, cụm từ ghép từng từ, từ phái sinh từ từ gốc, không có thì để trống', async () => {
  const pages = new Map([
    ['record', RECORD],
    ['quarter', page('* {{IPA|en|/ˈkwɔː.tə(ɹ)/|a=RP}}\n* {{IPA|en|/ˈk(w)ɔɹ.tɚ/|a=GA}}')],
    ['take', page('* {{IPA|en|/teɪk/}}')], ['into', page('* {{IPA|en|/ˈɪn.tuː/}}')], ['account', page('* {{IPA|en|/əˈkaʊnt/}}')],
  ]);
  const asked = [];
  const fetchPages = async (titles) => { asked.push(titles); return new Map(titles.map((t) => [t, pages.get(t) || ''])); };
  const m = await lookupIpa(null, [{ word: 'record', pos: 'v' }, { word: 'take into account', pos: 'phr' }, { word: 'quarterly', pos: 'adj' }, { word: 'xqzt', pos: '' }], { accent: 'uk', pages: fetchPages });
  assert.equal(m.get('record').ipa, '/rɪˈkɔːd/');
  assert.equal(m.get('take into account').ipa, '/teɪk ɪntuː əˈkaʊnt/', 'từ chức năng không mang trọng âm');
  assert.equal(m.get('quarterly').ipa, '/ˈkwɔːtəli/');
  assert.equal(m.get('quarterly').exact, false, 'ghép từ gốc: cần người học xem');
  assert.equal(m.get('xqzt'), null, 'không bịa');
  assert.equal(asked.length, 2, 'một lượt cho mọi từ, một lượt cho từ gốc');
  assert.equal(joinPhrase([{ word: 'a', ipa: '/ˈeɪ/' }, { word: 'x', ipa: '' }]), '');
  assert.equal(deriveIpa('/ˈhæpi/', 'li', { yToI: true }), '/ˈhæpɪli/');
  assert.equal(sapiToIpa([7, 39, 30, 21, 29, 43, 31, 7]), '/skedʒʊl/');
});

test('IPA: ghi vào buổi học không bao giờ đè phiên âm của tài liệu; chỗ chưa chắc thành cờ; --overwrite chỉ thay bản tự lấy', () => {
  const json = { vocab: [
    { word: 'record', meaning: 'ghi âm', pos: 'v' },
    { word: 'content', meaning: 'hài lòng', pos: 'adj' },
    { word: 'schedule', meaning: 'lịch', ipa: '/ˈʃedjuːl/' }, // của giáo viên
    { word: 'invoice', meaning: 'hoá đơn', ipa: '/ˈɪnvɔɪs/', ipaSource: 'wiktionary' },
    { word: 'xqzt', meaning: '?' },
  ] };
  assert.deepEqual(ipaTodo(json).map((x) => x.v.word), ['record', 'content', 'xqzt']);
  assert.deepEqual(ipaTodo(json, { overwrite: true }).map((x) => x.v.word), ['record', 'content', 'invoice', 'xqzt']);
  const res = new Map([
    ['record', { ipa: '/rɪˈkɔːd/', exact: true, rule: 'khối từ nguyên' }],
    ['content', { ipa: '/kənˈtent/', exact: false, rule: 'gốc từ đầu tiên' }],
    ['schedule', { ipa: '/ˈskedʒuːl/', exact: true }],
    ['invoice', { ipa: '/ˈɪnˌvɔɪs/', exact: true }],
  ]);
  const dry = fillIpa(JSON.parse(JSON.stringify(json)), res, { dryRun: true });
  assert.equal(dry.filled.length, 2);
  const r = fillIpa(json, res, { accent: 'uk' });
  assert.deepEqual(json.vocab.map((v) => [v.ipa, v.ipaSource]), [
    ['/rɪˈkɔːd/', 'wiktionary'], ['/kənˈtent/', 'wiktionary'], ['/ˈʃedjuːl/', undefined], ['/ˈɪnvɔɪs/', 'wiktionary'], [undefined, undefined],
  ]);
  assert.deepEqual(r.missing, ['xqzt']);
  assert.deepEqual(json.flags.map((f) => f.where), ['/vocab/1/ipa']);
  fillIpa(json, res, { overwrite: true });
  assert.equal(json.vocab[3].ipa, '/ˈɪnˌvɔɪs/', '--overwrite thay bản tự lấy');
  assert.equal(json.vocab[2].ipa, '/ˈʃedjuːl/', 'nhưng không bao giờ thay phiên âm của giáo viên');
  assert.equal(json.flags.length, 1, 'không nhân đôi cờ');
});

test('Schema và kiểm tra: "ipaSource" chỉ nhận "wiktionary"; có ipaSource mà không có ipa thì nhắc', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-ipa-'));
  try {
    const mk = (vocab) => {
      const d = path.join(dir, `2026-10-0${vocab.length}-x`);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, 'session.json'), JSON.stringify({ date: `2026-10-0${vocab.length}`, title: 'Từ vựng', vocab }));
      return { id: path.basename(d), dir: d, json: JSON.parse(fs.readFileSync(path.join(d, 'session.json'), 'utf8')), lesson: '', errors: [], warnings: [] };
    };
    const [ok, bad, warn] = check([
      mk([{ word: 'record', meaning: 'ghi', ipa: '/rɪˈkɔːd/', ipaSource: 'wiktionary' }]),
      mk([{ word: 'a', meaning: 'b', ipa: '/x/', ipaSource: 'bịa' }, { word: 'c', meaning: 'd' }]),
      mk([{ word: 'e', meaning: 'f', ipaSource: 'wiktionary' }, { word: 'g', meaning: 'h' }, { word: 'i', meaning: 'k' }]),
    ]);
    assert.equal(ok.errors.length, 0, JSON.stringify(ok.errors));
    assert.ok(bad.errors.some((e) => /ipaSource/.test(e.msg)), JSON.stringify(bad.errors));
    assert.ok(warn.warnings.some((w) => /ipaSource/.test(w.msg)), JSON.stringify(warn.warnings));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- Phiên âm chuẩn xác (docs/luu-tru/ke-hoach-v3.md §A2) ----------
// Dòng thật của CMUdict (cmusphinx/cmudict, BSD) và Britfone 3.0.1 (MIT), chép nguyên văn
const CMU = {
  record: 'R AH0 K AO1 R D', 'record(2)': 'R EH1 K ER0 D', schedule: 'S K EH1 JH UH0 L', 'schedule(2)': 'S K EH1 JH UW0 L',
  data: 'D EY1 T AH0', 'data(2)': 'D AE1 T AH0', comfortable: 'K AH1 M F ER0 T AH0 B AH0 L', certain: 'S ER1 T AH0 N',
  vegetable: 'V EH1 JH T AH0 B AH0 L', privacy: 'P R AY1 V AH0 S IY0', interest: 'IH1 N T R AH0 S T', 'interest(3)': 'IH1 N T ER0 AH0 S T',
  explain: 'IH0 K S P L EY1 N', thirteen: 'TH ER1 T IY1 N', garage: 'G ER0 AA1 ZH', influence: 'IH1 N F L UW0 AH0 N S',
};
const BRIT = {
  'RECORD(1)': 'ɹ ˈɛ k ɔː d', 'RECORD(2)': 'ɹ ɪ k ˈɔː d', 'SCHEDULE(1)': 'ʃ ˈɛ dʒ uː l', 'SCHEDULE(2)': 's k ˈɛ dʒ uː l',
  'DATA(1)': 'd ˈeɪ t ə', 'DATA(2)': 'd ˈɑː t ə', 'COMFORTABLE(1)': 'k ˈɐ m f t ə b ə l', 'COMFORTABLE(2)': 'k ˈɐ m f ə t ə b ə l',
  CERTAIN: 's ˈɜː t ə n', VEGETABLE: 'v ˈɛ dʒ t ə b ə l', 'PRIVACY(1)': 'p ɹ ˈaɪ v ə s i', 'PRIVACY(2)': 'p ɹ ˈɪ v ə s i',
  'INTEREST(1)': 'ˈɪ n t ɹ ɪ s t', 'INTEREST(2)': 'ˈɪ n t ə ɹ ɪ s t', 'ECONOMIC(1)': 'ˌiː k ə n ˈɒ m ɪ k', 'SITUATION': 's ˌɪ tʃ ʊ ˈeɪ ʃ ə n',
};

test('IPA: bộ tách ký hiệu khớp dài nhất (eɪ, tʃ, iː là một ký hiệu; dấu chấm âm tiết là ranh giới: t.ʃ không thành tʃ)', () => {
  assert.deepEqual(tokenizeIpa('/ˈeɪdʒ/'), ['ˈ', 'eɪ', 'dʒ'], 'eɪ không bị tách');
  assert.deepEqual(tokenizeIpa('tʃ'), ['tʃ']);
  assert.deepEqual(tokenizeIpa('ˈnʌt.ʃel'), ['ˈ', 'n', 'ʌ', 't', 'ʃ', 'e', 'l'], 'nutshell: t + ʃ');
  assert.deepEqual(tokenizeIpa('ˈɡʊd.iː'), ['ˈ', 'ɡ', 'ʊ', 'd', 'iː']);
  assert.deepEqual(tokenizeIpa('kætː'), ['k', 'æ', 'tː'], 'dấu dài đi theo ký hiệu trước (để bắt lỗi)');
  assert.deepEqual(tokenizeIpa('teɪk ɪnˈtuː'), ['t', 'eɪ', 'k', ' ', 'ɪ', 'n', 'ˈ', 't', 'uː']);
  // Trước đây thay ký tự lẻ e → ɛ… dễ phá eɪ: nay chuẩn hoá theo ký hiệu
  assert.equal(normalizeIpa('/ˈɛɪ.dʒənt/', { accent: 'uk' }), '/ˈeɪdʒənt/');
});

test('IPA: bảng ánh xạ theo nguồn, quy ước đích kiểu OALD (Wiktionary RP, GA; CMUdict; Britfone; dữ liệu thật)', () => {
  const wikt = [
    // [Wiktionary, giọng, kết quả]
    ['/ˈɹɛk.ɔːd/', 'uk', '/ˈrekɔːd/'], ['/ˈɹɛk.ɚd/', 'us', '/ˈrekərd/'], ['/ɹɪˈkɔːd/', 'uk', '/rɪˈkɔːd/'], ['/ɹɪˈkɔɹd/', 'us', '/rɪˈkɔːrd/'],
    ['/ˈʃɛd͡ʒuːl/', 'uk', '/ˈʃedʒuːl/'], ['/ˈskɛd͡ʒ.ʊl/', 'us', '/ˈskedʒʊl/'], ['/ˈskɛd͡ʒ.ul/', 'us', '/ˈskedʒuːl/'],
    ['/ˈdeɪ.tə/', 'uk', '/ˈdeɪtə/'], ['/ˈdæ.tə/', 'us', '/ˈdætə/'], ['/ˈdɑ.tə/', 'us', '/ˈdɑːtə/'],
    ['/ˈkʌmf.tə.bl̩/', 'uk', '/ˈkʌmftəbəl/'], ['/ˈkʌm.fɚ.tə.bl̩/', 'us', '/ˈkʌmfərtəbəl/'],
    ['/ˈsɜː.tn̩/', 'uk', '/ˈsɜːtən/'], ['/ˈsɝ.tn̩/', 'us', '/ˈsɜːrtən/'], ['/ˈvɛd͡ʒ.tə.bl̩/', 'uk', '/ˈvedʒtəbəl/'],
    ['/ˈpɹɪv.ə.sɪ/', 'uk', '/ˈprɪvəsi/'], ['/ˈpɹaɪ.və.si/', 'us', '/ˈpraɪvəsi/'],
    ['/ˈɪn.t(ə)ɹəst/', 'uk', '/ˈɪntərəst/'], ['/ˈɪn.t(ə)ɹɪst/', 'us', '/ˈɪntərɪst/'],
    // GA: u yếu chỉ trước nguyên âm; i yếu luôn là i; ɝ → ɜːr; RP: (ɹ) bỏ; r cuối âm tiết không đọc
    ['/ˈæk.t͡ʃu.əl/', 'us', '/ˈæktʃuəl/'], ['/ˈvæl.ju/', 'us', '/ˈvæljuː/'], ['/ˈɛvɹiˌθɪŋ/', 'us', '/ˈevriˌθɪŋ/'], ['/ˈbɜɹd/', 'us', '/bɜːrd/'],
    ['/ˈkwɔː.tə(ɹ)/', 'uk', '/ˈkwɔːtə/'], ['/ˈk(w)ɔɹ.tɚ/', 'us', '/ˈkwɔːrtər/'], ['/ˈkʌlɚ/', 'uk', '/ˈkʌlə/'], ['[ˈwɔɾɚ]', 'us', '/ˈwɔːtər/'],
  ];
  for (const [src, accent, want] of wikt) assert.equal(normalizeIpa(src, { accent }), want, `${src} (${accent})`);
  for (const [src, accent, want] of wikt) assert.equal(normalizeIpa(want, { accent }), want, `chạy lại không đổi: ${want}`);
  // CMUdict (Mỹ): dòng thật → quy ước đích, trọng âm đưa ra trước âm tiết
  const cmu = { record: '/rəˈkɔːrd/', 'record(2)': '/ˈrekərd/', schedule: '/ˈskedʒʊl/', 'schedule(2)': '/ˈskedʒuːl/', data: '/ˈdeɪtə/', 'data(2)': '/ˈdætə/',
    comfortable: '/ˈkʌmfərtəbəl/', certain: '/ˈsɜːrtən/', vegetable: '/ˈvedʒtəbəl/', privacy: '/ˈpraɪvəsi/', interest: '/ˈɪntrəst/',
    'interest(3)': '/ˈɪntərəst/', explain: '/ɪkˈspleɪn/', thirteen: '/ˌθɜːrˈtiːn/', garage: '/gəˈrɑːʒ/', influence: '/ˈɪnfluəns/' };
  for (const [k, want] of Object.entries(cmu)) assert.equal(fromArpabet(CMU[k]), want, `CMUdict ${k}`);
  // Britfone (Anh): ɐ → ʌ, ɛ → e, ɹ → r, trọng âm dời khỏi nguyên âm
  const brit = { 'RECORD(1)': '/ˈrekɔːd/', 'RECORD(2)': '/rɪˈkɔːd/', 'SCHEDULE(1)': '/ˈʃedʒuːl/', 'SCHEDULE(2)': '/ˈskedʒuːl/', 'DATA(1)': '/ˈdeɪtə/',
    'DATA(2)': '/ˈdɑːtə/', 'COMFORTABLE(1)': '/ˈkʌmftəbəl/', 'COMFORTABLE(2)': '/ˈkʌmfətəbəl/', CERTAIN: '/ˈsɜːtən/', VEGETABLE: '/ˈvedʒtəbəl/',
    'PRIVACY(1)': '/ˈpraɪvəsi/', 'PRIVACY(2)': '/ˈprɪvəsi/', 'INTEREST(1)': '/ˈɪntrɪst/', 'INTEREST(2)': '/ˈɪntərɪst/', 'ECONOMIC(1)': '/ˌiːkəˈnɒmɪk/',
    SITUATION: '/ˌsɪtʃʊˈeɪʃən/' };
  for (const [k, want] of Object.entries(brit)) assert.equal(fromBritfone(BRIT[k]), want, `Britfone ${k}`);
  for (const x of [...Object.values(cmu)]) assert.deepEqual(validateIpa(x, 'us'), [], `hợp lệ giọng Mỹ: ${x}`);
  for (const x of [...Object.values(brit)]) assert.deepEqual(validateIpa(x, 'uk'), [], `hợp lệ giọng Anh: ${x}`);
  assert.equal(fromArpabet('R XX1 D'), '', 'ký hiệu lạ: không đoán');
});

test('IPA: dời trọng âm từ CMUdict theo khởi âm tối đa (R IH0 K AO1 R D → /rɪˈkɔːrd/; ex.plain, de.scribe, tran.sition)', () => {
  assert.equal(fromArpabet('R IH0 K AO1 R D'), '/rɪˈkɔːrd/');
  assert.equal(fromArpabet(['D', 'IH0', 'S', 'K', 'R', 'AY1', 'B']), '/dɪˈskraɪb/', 'khởi âm skr');
  assert.equal(fromArpabet('T R AE0 N Z IH1 SH AH0 N'), '/trænˈzɪʃən/', 'nz không là khởi âm: n ở âm tiết trước');
  assert.equal(fromArpabet('IH2 M P AO1 R T AH0 N T'), '/ˌɪmˈpɔːrtənt/', 'r cuối âm tiết, t mở âm tiết sau');
  assert.equal(fromArpabet('HH OW1 S T'), '/hoʊst/', 'từ một âm tiết không ghi trọng âm');
  assert.equal(fromArpabet('K W AO1 R T ER0 L IY0'), '/ˈkwɔːrtərli/', 'giống bài mẫu content/examples');
});

test('IPA: so sánh nghiêm và lỏng (bỏ dấu dài, nguyên âm yếu ≡ ə, lược một ə không nhấn), trọng âm theo hạt nhân', () => {
  assert.deepEqual(compareIpa('/rɪˈkɔːrd/', '/rɪˈkɔːrd/', { accent: 'us' }), { segStrict: true, segLenient: true, stressOk: true, nuclei: [2, 2] });
  assert.deepEqual(compareIpa('/rɪˈkɔːrd/', '/rəˈkɔːrd/', { accent: 'us' }), { segStrict: false, segLenient: true, stressOk: true, nuclei: [2, 2] });
  assert.deepEqual(compareIpa('/ˈrekərd/', '/rəˈkɔːrd/', { accent: 'us' }).segLenient, false, 'danh từ và động từ khác nhau');
  assert.deepEqual(compareIpa('/ˈfæməli/', '/ˈfæmli/', { accent: 'us' }), { segStrict: false, segLenient: true, stressOk: true, nuclei: [3, 2] });
  assert.deepEqual(compareIpa('/ˈrekɔːd/', '/rekˈɔːd/', { accent: 'uk' }), { segStrict: true, segLenient: true, stressOk: false, nuclei: [2, 2] });
  assert.equal(compareIpa('/ˈkɔːfi/', '/ˈkɑːfi/', { accent: 'us' }).segLenient, true, 'giọng Mỹ ɔ ≡ ɑ (cot–caught)');
  assert.equal(compareIpa('/ˈkʌmftərbəl/', '/ˈkʌmfərtəbəl/', { accent: 'us' }).segLenient, false, 'đảo âm không phải quy ước');
  assert.equal(compareIpa('/ˈskedʒuːl/', '/ˈskedʒul/', { accent: 'us' }).segLenient, true, 'dấu dài');
  assert.equal(compareIpa('/ˈskedʒuːl/', '/ˈskedʒʊl/', { accent: 'us' }).segStrict, false);
});

test('IPA: kiểm tra hợp lệ (15 ca: ký hiệu, giọng, dấu dài, trọng âm, ngoặc, khoảng trắng, cụm từ)', () => {
  const codes = (ipa, accent, word) => validateIpa(ipa, accent, { word }).map((p) => `${p.level}:${p.code}`);
  assert.deepEqual(codes('/ˈrekərd/', 'us'), []);
  assert.deepEqual(codes('/ˈrekɔːd/', 'uk'), []);
  assert.deepEqual(codes('/ˈreˈkɔːd/', 'uk'), ['warn:trong-am'], 'hai trọng âm chính');
  assert.deepEqual(codes('/rekɔːd/', 'uk'), ['warn:trong-am'], 'thiếu trọng âm chính');
  assert.deepEqual(codes('/hɒt/', 'us'), ['error:giong-my'], 'ɒ trong giọng Mỹ');
  assert.deepEqual(codes('/ˈgəʊld/', 'us'), ['error:giong-my'], 'əʊ trong giọng Mỹ');
  assert.deepEqual(codes('/bɜːd/', 'us'), ['error:giong-my'], 'ɜː không có r trong giọng Mỹ');
  assert.deepEqual(codes('/kɑːrd/', 'uk'), ['error:giong-anh'], 'r cuối âm tiết trong giọng Anh');
  assert.deepEqual(codes('/ˈkætː/', 'us'), ['error:dau-dai'], 'ː sau phụ âm');
  assert.deepEqual(codes('/ˈbəːd/', 'uk'), ['error:dau-dai'], 'ː sau ə');
  assert.deepEqual(codes('/ˈrek(ɔːd/', 'uk'), ['error:ngoac']);
  assert.deepEqual(codes('/ˈre kɔːd/', 'uk', 'record'), ['error:khoang-trang']);
  assert.deepEqual(codes('/reˈ/', 'uk'), ['warn:dau-trong-am'], 'trọng âm đứng cuối từ');
  assert.deepEqual(codes("/rɪ'kɔ:d/", 'uk'), ['error:ky-hieu', 'warn:trong-am'], "dấu ' và : thay cho ˈ ː (nên cũng thiếu trọng âm)");
  assert.deepEqual(codes('/ˈyes/', 'us'), ['error:ky-hieu'], 'y thay cho j');
  assert.deepEqual(codes('/teɪk ɪntuː əˈkaʊnt/', 'uk', 'take into account'), [], 'cụm từ: từ chức năng không cần trọng âm');
  assert.deepEqual(codes('/teɪk ɪn ˈkt/', 'uk', 'take in kt'), ['warn:dau-trong-am', 'warn:cum'], 'từ trong cụm không có nguyên âm');
  assert.deepEqual(codes('/ˈskedʒʊl/', ''), [], 'không rõ giọng: bảng chung');
});

// Lõi giả (cùng hình data/tu-dien-loi.js): nhân chứng CMUdict, Britfone đã đổi sang quy ước đích
const CORE = { v: 1, w: {
  record: { p: ['n', 'v'], f: { pl: 'records', s: 'records', pa: 'recorded', ing: 'recording' }, pr: { us: ['rəˈkɔːrd', 'ˈrekərd'], uk: ['ˈrekɔːd', 'rɪˈkɔːd'] } },
  present: { p: ['n', 'v', 'adj'], pr: { us: ['ˈprezənt', 'priˈzent'], uk: ['prɪˈzent', 'ˈprezənt'] } },
  schedule: { pr: { us: ['ˈskedʒʊl', 'ˈskedʒuːl'], uk: ['ˈʃedʒuːl', 'ˈskedʒuːl'] } },
  family: { pr: { us: ['ˈfæməli', 'ˈfæmli'] } },
  comfortable: { pr: { us: ['ˈkʌmfərtəbəl'] } },
  hotel: { pr: { us: ['hoʊˈtel'] } },
  agenda: { pr: { us: ['əˈdʒendə'], uk: ['əˈdʒendə'] } },
  increase: { pr: { us: ['ɪnˈkriːs', 'ˈɪnkriːs'] } },
} };

test('IPA: kiểm chéo, ma trận quyết định (đã kiểm chéo · một nguồn · xem lại kèm lý do cụ thể)', () => {
  const run = (word, pos, accent, wikitext, opts = {}) => crossCheck(word, pos, accent, { wikt: wikitext, core: CORE, ...opts });
  // 1. Khớp nhân chứng thứ nhất
  let r = run('agenda', 'n', 'us', AGENDA);
  assert.deepEqual([r.status, r.code, r.ipa], ['kiem-cheo', 'ok', '/əˈdʒendə/']);
  assert.deepEqual(r.witnesses.map((w) => [w.source, w.agree]), [['cmudict', true]]);
  // 2. Cặp đồng tự: Wiktionary tách theo từ loại, nhân chứng có cả hai cách nhấn → mỗi từ loại khớp một biến thể
  r = run('record', 'n', 'us', RECORD);
  assert.deepEqual([r.status, r.ipa], ['kiem-cheo', '/ˈrekərd/']);
  r = run('record', 'v', 'us', RECORD);
  assert.deepEqual([r.status, r.ipa], ['kiem-cheo', '/rɪˈkɔːrd/'], 'rɪ ≡ rə khi so lỏng');
  // 3. Giọng Anh so với Britfone
  r = run('record', 'v', 'uk', RECORD);
  assert.deepEqual([r.status, r.witnesses[0].source], ['kiem-cheo', 'britfone']);
  // 4. Không có nhân chứng → một nguồn (không phải cờ)
  r = run('xylophone', 'n', 'us', page('* {{IPA|en|/ˈzaɪ.lə.foʊn/}}'));
  assert.deepEqual([r.status, r.code], ['mot-nguon', 'no-witness']);
  // 5. Lệch trọng âm
  r = run('hotel', 'n', 'us', page('* {{IPA|en|/ˈhoʊ.tɛl/|a=GA}}'));
  assert.deepEqual([r.status, r.code], ['xem-lai', 'stress']);
  assert.match(r.notes[0], /lệch trọng âm: Wiktionary \/ˈhoʊtel\/, CMUdict \/hoʊˈtel\//);
  // 6. Khác số âm tiết
  r = run('comfortable', 'adj', 'us', page('* {{IPA|en|/ˈkʌmf.tɚ.bl̩/|a=GA}}'));
  assert.deepEqual([r.status, r.code], ['xem-lai', 'syllables']);
  assert.match(r.notes[0], /khác số âm tiết: Wiktionary \/ˈkʌmftərbəl\/ \(3\), CMUdict \/ˈkʌmfərtəbəl\/ \(4\)/);
  // 7. Khác âm, cùng số âm tiết, cùng trọng âm
  r = run('comfortable', 'adj', 'us', page('* {{IPA|en|/ˈkʌm.pɚ.tə.bl̩/|a=GA}}'));
  assert.deepEqual([r.status, r.code], ['xem-lai', 'segments']);
  // 8. Nhân chứng có hai cách nhấn, Wiktionary không tách theo từ loại, danh từ mà cách đọc nhấn âm sau → cặp đồng tự cần xem
  //    (từ loại rỗng thì khớp kiểu nhấn nào cũng tính: xem test "cặp đồng tự" bên dưới)
  r = run('increase', 'n', 'us', page('* {{IPA|en|/ɪnˈkɹiːs/}}'));
  assert.deepEqual([r.status, r.code], ['xem-lai', 'homograph']);
  // 9. Cách đọc đã chọn không khớp, cách đọc khác trên trang thì khớp
  r = run('schedule', 'n', 'uk', page('* {{IPA|en|/ˈʃɛdjuːl/|/ˈskɛd͡ʒuːl/|a=RP}}'));
  assert.deepEqual([r.status, r.code], ['xem-lai', 'variant']);
  // 10. Hai gốc từ cùng từ loại đọc khác nhau (exact = false): khớp nhân chứng vẫn cần xem
  r = crossCheck('content', 'adj', 'us', { wikt: CONTENT, witnesses: ['/kənˈtent/'] });
  assert.deepEqual([r.status, r.code], ['xem-lai', 'inexact']);
  // 11. Wiktionary không có cách đọc
  r = run('record', 'n', 'us', '');
  assert.deepEqual([r.status, r.code, r.ipa], ['xem-lai', 'none', '']);
  // 12. Dạng biến đổi đều không có trong lõi: nhân chứng suy từ lemma (records ← record + -s)
  r = crossCheck('records', 'n', 'us', { core: CORE, chosen: { ipa: '/ˈrekərdz/', exact: true, rule: 'x' }, wikt: RECORD });
  assert.deepEqual([r.status, r.witnesses.map((w) => w.ipa)], ['kiem-cheo', ['/rəˈkɔːrdz/', '/ˈrekərdz/']]);
  // Lược ə không nhấn vẫn là khớp (family /ˈfæm(ɪ)li/)
  assert.equal(run('family', 'n', 'us', page('* {{IPA|en|/ˈfæm(ɪ)li/|a=GA}}')).status, 'kiem-cheo');
});

test('IPA: cặp đồng tự (record, present, increase): pos rỗng thì khớp kiểu nhấn nào của nhân chứng cũng tính; pos n, v thì so theo kiểu nhấn của từ loại', () => {
  const run = (word, pos, accent, wikitext, opts = {}) => crossCheck(word, pos, accent, { wikt: wikitext, core: CORE, ...opts });
  const VERB = page('* {{IPA|en|/ɪnˈkɹiːs/}}');  // Wiktionary chỉ có cách đọc nhấn âm sau, không tách theo từ loại
  const NOUN = page('* {{IPA|en|/ˈɪnkɹiːs/}}');  // chỉ có cách đọc nhấn âm đầu
  // Từ loại không rõ: cả hai kiểu nhấn của nhân chứng đều là khớp (trước đây "xem lại: cặp đồng tự")
  for (const wikitext of [VERB, NOUN]) {
    const r = run('increase', '', 'us', wikitext);
    assert.deepEqual([r.status, r.code, r.notes], ['kiem-cheo', 'ok', []]);
  }
  // Động từ nhấn âm sau, danh từ nhấn âm đầu: khớp kiểu nhấn của từ loại
  assert.equal(run('increase', 'v', 'us', VERB).status, 'kiem-cheo');
  assert.equal(run('increase', 'n', 'us', NOUN).status, 'kiem-cheo');
  // Cách đọc nhấn kiểu của từ loại khác: xem lại, nói rõ vì sao
  let r = run('increase', 'n', 'us', VERB);
  assert.deepEqual([r.status, r.code], ['xem-lai', 'homograph']);
  assert.equal(r.notes[0], 'CMUdict có hai cách nhấn (/ɪnˈkriːs/, /ˈɪnkriːs/); danh từ thường nhấn âm đầu, mà Wiktionary /ɪnˈkriːs/ nhấn âm sau: kiểm tra trọng âm theo từ loại đang học');
  assert.deepEqual(r.witnesses.map((w) => w.agree), [true, false], 'khớp nhân chứng kiểu động từ, không phải kiểu danh từ');
  r = run('increase', 'v', 'us', NOUN);
  assert.deepEqual([r.status, r.code], ['xem-lai', 'homograph']);
  assert.match(r.notes[0], /; động từ thường nhấn âm sau, mà Wiktionary \/ˈɪnkriːs\/ nhấn âm đầu: /);
  // Tính từ và từ loại khác: không có mẫu theo từ loại (content tính từ nhấn âm sau, present tính từ nhấn âm đầu)
  assert.equal(run('increase', 'adj', 'us', VERB).status, 'kiem-cheo');
  assert.equal(run('increase', 'phr', 'us', NOUN).status, 'kiem-cheo');
  // Từ chỉ là danh từ trong lõi (decade, emergency): hai kiểu nhấn là hai cách đọc của cùng nghĩa, không phải cặp danh/động từ
  const decade = { v: 1, w: { decade: { p: ['n'], pr: { us: ['ˈdekeɪd', 'dɪˈkeɪd'] } } } };
  for (const ipa of ['/ˈdekeɪd/', '/dɪˈkeɪd/']) assert.equal(crossCheck('decade', 'n', 'us', { core: decade, chosen: { ipa, exact: true, rule: 'x' } }).status, 'kiem-cheo', ipa);
  // Lõi không ghi từ loại của từ (không có "p"): chưa biết có phải cặp danh/động từ, vẫn so theo từ loại
  const permit = { v: 1, w: { permit: { pr: { us: ['pərˈmɪt', 'ˈpɜːrmɪt'] } } } };
  assert.equal(crossCheck('permit', 'n', 'us', { core: permit, chosen: { ipa: '/pərˈmɪt/', exact: true, rule: 'x' } }).code, 'homograph');
  assert.equal(crossCheck('permit', 'v', 'us', { core: permit, chosen: { ipa: '/pərˈmɪt/', exact: true, rule: 'x' } }).status, 'kiem-cheo');
  // Nhân chứng chỉ có một kiểu nhấn (không phải cặp): mọi từ loại khớp như cũ
  assert.equal(run('hotel', 'v', 'us', page('* {{IPA|en|/hoʊˈtɛl/|a=GA}}')).status, 'kiem-cheo');
  assert.equal(run('agenda', 'v', 'us', AGENDA).status, 'kiem-cheo');
  // Nhân chứng giả (witnesses), như dữ liệu lõi nhỏ: ba cách đọc của present, hai kiểu nhấn
  const present = { witnesses: ['/ˈprezənt/', '/prɪˈzent/', '/pərˈzent/'] };
  assert.equal(run('present', 'v', 'us', page('* {{IPA|en|/pɹɪˈzɛnt/}}'), present).status, 'kiem-cheo');
  assert.equal(run('present', 'n', 'us', page('* {{IPA|en|/ˈpɹɛz.ənt/}}'), present).status, 'kiem-cheo');
  assert.equal(run('present', 'n', 'us', page('* {{IPA|en|/pɹɪˈzɛnt/}}'), present).code, 'homograph');
  assert.equal(run('present', '', 'us', page('* {{IPA|en|/pɹɪˈzɛnt/}}'), present).status, 'kiem-cheo');
  // Chính Wiktionary đã tách theo từ loại (cách đọc chọn theo nhãn danh từ, động từ): tin nhãn của trang, không so lại kiểu nhấn
  const ADDRESS = page(`* {{a|en|noun}}: {{IPA|en|/əˈdɹɛs/|a=GA}}\n* {{a|en|verb}}: {{IPA|en|/ˈæ.dɹɛs/|a=GA}}`, '===Noun===\n# x\n===Verb===\n# x\n');
  const addr = { witnesses: ['/ˈædres/', '/əˈdres/'] };
  r = run('address', 'n', 'us', ADDRESS, addr);
  assert.deepEqual([r.status, r.ipa], ['kiem-cheo', '/əˈdres/'], 'nhãn danh từ của trang: cách đọc /əˈdres/ dù nhấn âm sau');
  // Cùng nhân chứng mà trang không tách theo từ loại: phải khớp kiểu nhấn của danh từ
  assert.equal(run('address', 'n', 'us', page('* {{IPA|en|/əˈdɹɛs/|a=GA}}'), addr).code, 'homograph');
  // Mã cũ vẫn còn: lệch trọng âm khi nhân chứng chỉ có một kiểu nhấn, không có cách đọc thì xem lại
  assert.equal(run('hotel', 'n', 'us', page('* {{IPA|en|/ˈhoʊ.tɛl/|a=GA}}')).code, 'stress');
  assert.equal(run('increase', 'n', 'us', '').code, 'none');
});

test('IPA: dạng biến đổi đều (-s, -es, -ed, -ing; 9 ca), hậu tố đổi trọng âm không ghép, từ khác giọng', () => {
  const cases = [
    ['/ˈrekərd/', 's', {}, '/ˈrekərdz/'], ['/bʌs/', 'es', {}, '/ˈbʌsɪz/'], ['/wɑːtʃ/', 'es', {}, '/ˈwɑːtʃɪz/'], ['/stɑːp/', 's', {}, '/stɑːps/'],
    ['/ˈstʌdi/', 'ed', {}, '/ˈstʌdid/'], ['/wɑːnt/', 'ed', {}, '/ˈwɑːntɪd/'], ['/wɜːrk/', 'ed', {}, '/wɜːrkt/'], ['/pleɪ/', 'ing', {}, '/ˈpleɪɪŋ/'],
    ['/ˈɒfə/', 'ing', { accent: 'uk', word: 'offer' }, '/ˈɒfərɪŋ/'],
  ];
  for (const [base, sfx, opt, want] of cases) assert.equal(inflectIpa(base, sfx, opt), want, `${base} + ${sfx}`);
  assert.equal(inflectIpa('/ˈɒfə/', 's', { accent: 'uk', word: 'offer' }), '/ˈɒfəz/', 'không có r nối trước phụ âm');
  assert.equal(inflectIpa('/ˈmænɪdʒ/', 'ed'), '/ˈmænɪdʒd/');
  assert.equal(inflectIpa('/teɪk ɑːf/', 's'), '', 'cụm từ: không biến đổi');
  assert.deepEqual(inflectionBases('planned').map((x) => x.base), ['plann', 'planne', 'plan']);
  assert.ok(inflectionBases('studies').some((x) => x.base === 'study' && x.suffix === 's'));
  assert.deepEqual(inflectionBases('analysis'), [], 'không bỏ -s của -is');
  // Hậu tố mới không đổi trọng âm; hậu tố đổi trọng âm thì không bao giờ ghép
  for (const s of ['er', 'ish', 'hood', 'wise', 'able']) assert.ok(SUFFIXES.some(([x]) => x === s), s);
  for (const s of STRESS_SHIFTING) assert.ok(!SUFFIXES.some(([x]) => x === s), `không ghép -${s}`);
  assert.equal(stressShiftSuffix('economic'), 'ic');
  assert.equal(stressShiftSuffix('photography'), 'graphy');
  assert.equal(stressShiftSuffix('quarterly'), '');
  assert.match(missingReason('productivity'), /đổi trọng âm "-ity"/);
  assert.ok(baseCandidates('manager').some((x) => x.base === 'manage'));
  assert.ok(baseCandidates('planner').some((x) => x.base === 'plan'));
  assert.equal(deriveIpa('/kaɪnd/', 'nəs'), '/ˈkaɪndnəs/', 'từ gốc một âm tiết thêm ˈ');
  assert.equal(deriveIpa('/ˈmænɪdʒ/', 'ər', { accent: 'uk' }), '/ˈmænɪdʒə/', 'giọng Anh: -er là ə');
  assert.equal(deriveIpa('/kənˈsɪdə/', 'əbəl', { accent: 'uk', baseWord: 'consider' }), '/kənˈsɪdərəbəl/', 'r nối');
  assert.equal(joinCompound('/wer/', '/haʊs/'), '/ˈwerˌhaʊs/');
  assert.equal(joinPhrase([{ word: 'set', ipa: '/set/' }, { word: 'up', ipa: '/ʌp/' }], { pos: 'phr' }), '/ˌset ˈʌp/', 'cụm động từ: nhấn tiểu từ');
  assert.equal(joinPhrase([{ word: 'take', ipa: '/teɪk/' }, { word: 'over', ipa: '/ˈoʊvər/' }]), '/ˌteɪk ˈoʊvər/');
  assert.equal(joinPhrase([{ word: 'trade', ipa: '/treɪd/' }, { word: 'show', ipa: '/ʃoʊ/' }], { pos: 'n' }), '/ˈtreɪd ʃoʊ/', 'danh từ ghép: nhấn từ đầu');
  assert.equal(isAccentSplit('schedule'), true);
  assert.equal(isAccentSplit('address', 'n'), true);
  assert.equal(isAccentSplit('address', 'v'), false);
  assert.equal(isAccentSplit('record'), false);
});

test('IPA: tra theo lô trả cả hai giọng và kết quả kiểm chéo; từ khác giọng không mượn giọng kia; dạng biến đổi suy từ gốc', async () => {
  const pages = new Map([
    ['record', RECORD], ['schedule', page('* {{IPA|en|/ˈʃɛd͡ʒuːl/|a=RP}}')], ['agenda', AGENDA],
    ['records', '==English==\n===Noun===\n# {{plural of|en|record}}\n'], ['hotel', page('* {{IPA|en|/ˈhoʊ.tɛl/|a=GA}}\n* {{IPA|en|/həʊˈtɛl/|a=RP}}')],
  ]);
  const fetchPages = async (titles) => new Map(titles.map((t) => [t, pages.get(t) || '']));
  const m = await lookupIpa(null, [{ word: 'record', pos: 'n' }, { word: 'schedule', pos: 'n' }, { word: 'records', pos: 'n' }, { word: 'hotel', pos: 'n' }, { word: 'agenda', pos: 'n' }],
    { accent: 'us', pages: fetchPages, core: CORE });
  const rec = m.get('record');
  assert.deepEqual([rec.ipa, rec.ipa2, rec.accent2, rec.check.status, rec.check2.status], ['/ˈrekərd/', '/ˈrekɔːd/', 'uk', 'kiem-cheo', 'kiem-cheo']);
  const sch = m.get('schedule');
  assert.equal(sch.ipa, '', 'schedule chỉ có giọng Anh: không mượn cho giọng Mỹ');
  assert.equal(sch.check.code, 'split');
  const recs = m.get('records');
  assert.deepEqual([recs.ipa, recs.ipa2, recs.rule, recs.check.status], ['/ˈrekərdz/', '/ˈrekɔːdz/', 'dạng biến đổi của "record"', 'kiem-cheo']);
  assert.equal(recs.exact, true, 'lõi xác nhận records là dạng của record');
  assert.equal(m.get('hotel').check.code, 'stress');
  assert.equal(m.get('agenda').ipa2, undefined, 'hai giọng như nhau: không có ipa2');

  // Ghi vào buổi học: ipa + ipa2 (nguồn wiktionary), cờ ghi lý do cụ thể; --strict chỉ ghi bản đã kiểm chéo
  const mk = () => ({ vocab: [
    { word: 'record', meaning: 'hồ sơ', pos: 'n' }, { word: 'hotel', meaning: 'khách sạn', pos: 'n' }, { word: 'schedule', meaning: 'lịch', pos: 'n' },
    { word: 'agenda', meaning: 'chương trình', ipa: '/əˈdʒendə/', ipaSource: 'wiktionary' },
  ] });
  let json = mk();
  let r = fillIpa(json, m, { accent: 'us' });
  assert.deepEqual(json.vocab.slice(0, 2).map((v) => [v.ipa, v.ipa2, v.ipa2Source]), [['/ˈrekərd/', '/ˈrekɔːd/', 'wiktionary'], ['/ˈhoʊtel/', '/həʊˈtel/', 'wiktionary']]);
  assert.deepEqual(r.filled.map((f) => [f.word, f.status, f.code]), [['record', 'kiem-cheo', 'ok'], ['hotel', 'xem-lai', 'stress']]);
  assert.deepEqual(json.flags.map((f) => f.where), ['/vocab/1/ipa']);
  assert.match(json.flags[0].why, /lệch trọng âm/);
  assert.deepEqual(r.missing, ['schedule']);
  assert.ok(r.review.some((x) => /schedule.*không mượn/.test(x)));
  assert.deepEqual(ipa2Todo(mk()).map((x) => x.v.word), ['agenda']);
  json = mk();
  r = fillIpa(json, m, { accent: 'us', strict: true });
  assert.deepEqual(r.filled.map((f) => f.word), ['record']);
  assert.deepEqual(r.skipped.map((f) => [f.word, f.code]), [['hotel', 'stress']]);
  assert.equal(json.vocab[1].ipa, undefined, '--strict: không ghi bản chưa kiểm chéo');
});

test('CLI: ipa in bảng kiểm chéo từng từ, ghi ipa2 và cờ có lý do; --strict chỉ ghi bản đã kiểm chéo (mạng giả, lõi giả)', { timeout: 60000 }, () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-ipa-cli-'));
  const root = path.join(dir, 'app');
  try {
    fs.cpSync(path.join(ROOT, 'tools'), path.join(root, 'tools'), { recursive: true, filter: (p) => !/(^|[\\/])(evals|tests)([\\/]|$)/.test(path.relative(ROOT, p)) });
    fs.mkdirSync(path.join(root, 'content', 'schema'), { recursive: true });
    fs.copyFileSync(PATHS.schema, path.join(root, 'content', 'schema', 'session.schema.json'));
    fs.mkdirSync(path.join(root, 'data'), { recursive: true });
    fs.writeFileSync(path.join(root, 'data', 'tu-dien-loi.js'), serializeCore(CORE));
    const sdir = path.join(root, 'content', 'sessions', '2026-10-01-tu');
    fs.mkdirSync(sdir, { recursive: true });
    const file = path.join(sdir, 'session.json');
    const vocab = [
      { word: 'record', meaning: 'hồ sơ', pos: 'n' }, { word: 'hotel', meaning: 'khách sạn', pos: 'n' },
      { word: 'xylophone', meaning: 'đàn phiến gỗ', pos: 'n' }, { word: 'schedule', meaning: 'lịch', pos: 'n' },
      { word: 'agenda', meaning: 'chương trình', ipa: '/əˈdʒendə/' },
    ];
    fs.writeFileSync(file, JSON.stringify({ date: '2026-10-01', title: 'Từ vựng', vocab }));
    const fixture = path.join(dir, 'mang.json');
    fs.writeFileSync(fixture, JSON.stringify({ en: {
      record: RECORD, hotel: page('* {{IPA|en|/ˈhoʊ.tɛl/|a=GA}}\n* {{IPA|en|/həʊˈtɛl/|a=RP}}'), xylophone: page('* {{IPA|en|/ˈzaɪ.lə.foʊn/|a=GA}}'),
      schedule: page('* {{IPA|en|/ˈʃɛd͡ʒuːl/|a=RP}}'),
    } }));
    const cli = (args) => spawnSync(process.execPath, [path.join(root, 'tools', 'content.mjs'), ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, NHIP_NET_FIXTURE: fixture, NO_COLOR: '1' } });
    let r = cli(['ipa', '2026-10-01-tu', '--strict']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /record \(n\)\s+\/ˈrekərd\/  Anh \/ˈrekɔːd\/  ✔ đã kiểm chéo/);
    assert.match(r.stdout, /--strict: không ghi 2 từ chưa kiểm chéo: hotel \(lệch trọng âm\), xylophone \(một nguồn\)/);
    assert.match(r.stdout, /Không tìm được phiên âm: schedule/);
    assert.match(r.stdout, /schedule.*không mượn giọng Anh/);
    let j = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual([j.vocab[0].ipa, j.vocab[0].ipa2, j.vocab[0].ipa2Source], ['/ˈrekərd/', '/ˈrekɔːd/', 'wiktionary']);
    assert.equal(j.vocab[1].ipa, undefined);
    assert.equal(j.vocab[4].ipa2, undefined, 'phiên âm của tài liệu: không thêm ipa2');
    r = cli(['ipa', '2026-10-01-tu']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /hotel \(n\)\s+\/ˈhoʊtel\/  Anh \/həʊˈtel\/  ▲ lệch trọng âm · lệch trọng âm: Wiktionary \/ˈhoʊtel\/, CMUdict \/hoʊˈtel\//);
    assert.match(r.stdout, /xylophone \(n\)\s+\/ˈzaɪləfoʊn\/  • một nguồn/);
    assert.match(r.stdout, /Kiểm chéo: 0 đã kiểm chéo · 1 cần xem lại · 1 một nguồn/);
    j = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(j.flags.map((f) => f.where), ['/vocab/1/ipa']);
    assert.match(j.flags[0].why, /lệch trọng âm/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const win = process.platform === 'win32';
const probe = win ? checkWords(['recieve']) : { available: false };
const noSpell = !probe.available ? `không có bộ kiểm tra chính tả tiếng Anh của Windows (${probe.error || 'không phải Windows'})` : false;

test('Chính tả: bộ kiểm tra của Windows bắt lỗi đánh máy và lỗi OCR, không báo nhầm từ đúng', { skip: noSpell }, () => {
  const r = checkWords(['recieve', 'itinerary', 'take sth into acount', 'Despire', 'TOEIC', 'e-mail', 'reimbursment']);
  assert.equal(r.available, true);
  const bad = (t) => r.results.get(t).map((e) => [e.word, e.suggestions[0]]);
  assert.deepEqual(bad('recieve'), [['recieve', 'receive']]);
  assert.deepEqual(bad('take sth into acount'), [['acount', 'account']], 'sb/sth không bị báo');
  assert.ok(r.results.get('Despire')[0].suggestions.includes('Despite'));
  assert.deepEqual(bad('reimbursment'), [['reimbursment', 'reimbursement']]);
  for (const t of ['itinerary', 'TOEIC', 'e-mail']) assert.deepEqual(r.results.get(t), [], t);
  assert.deepEqual(spellTokens('take sb/sth into account, 2026 HR'), ['take', 'into', 'account']);
});

test('Chính tả: tiến trình sống lâu (máy chủ) trả nhanh sau lần đầu, tự khởi động lại sau khi dừng', { skip: noSpell, timeout: 60000 }, async () => {
  const w = createSpellWorker({ idleMs: 60000 });
  try {
    let r = await w.check(['warehose']);
    assert.equal(r.results.get('warehose')[0].suggestions[0], 'warehouse');
    const t = Date.now();
    r = await w.check(['invoice']);
    assert.deepEqual(r.results.get('invoice'), []);
    assert.ok(Date.now() - t < 1000, `lần sau nhanh (${Date.now() - t} ms)`);
    w.stop();
    r = await w.check(['colleage']);
    assert.ok(r.results.get('colleage')[0].suggestions.includes('colleague'), 'khởi động lại');
  } finally { w.stop(); }
});

test('CLI: vocab tự kiểm tra chính tả từ vừa thêm; spell kiểm tra cả buổi (không sửa gì)', { skip: noSpell, timeout: 60000 }, () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-spell-'));
  const root = path.join(dir, 'app');
  try {
    fs.cpSync(path.join(ROOT, 'tools'), path.join(root, 'tools'), { recursive: true, filter: (p) => !/(^|[\\/])(evals|tests)([\\/]|$)/.test(path.relative(ROOT, p)) });
    fs.mkdirSync(path.join(root, 'content', 'schema'), { recursive: true });
    fs.copyFileSync(PATHS.schema, path.join(root, 'content', 'schema', 'session.schema.json'));
    const sdir = path.join(root, 'content', 'sessions', '2026-10-01-tu');
    fs.mkdirSync(sdir, { recursive: true });
    const file = path.join(sdir, 'session.json');
    fs.writeFileSync(file, JSON.stringify({ date: '2026-10-01', title: 'Từ vựng', vocab: [{ word: 'invoice', meaning: 'hoá đơn' }] }));
    const env = { ...process.env };
    delete env.NHIP_NO_SPELL;
    const cli = (args, input) => spawnSync(process.execPath, [path.join(root, 'tools', 'content.mjs'), ...args], { cwd: root, input, encoding: 'utf8', env });
    let r = cli(['vocab', '2026-10-01-tu', '-'], 'recieve - nhận\nwarehouse - nhà kho\n');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /▲ chính tả \(từ vừa thêm\): "recieve".*"receive"/);
    assert.ok(!/"warehouse" không có/.test(r.stdout));
    const before = fs.readFileSync(file, 'utf8');
    r = cli(['spell', '2026-10-01-tu', '--json']);
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.deepEqual(j.issues.map((x) => x.text), ['recieve']);
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'spell không sửa tệp');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
