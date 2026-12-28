/**
 * Chép chính tả: lõi TA.dictation (js/domain/dictation-engine.js), thời lượng và PCM tệp nghe (tools/lib/media-info.mjs),
 * lệnh `dictation new` trên bản sao tạm, và màn chép / tab buổi học trong vm (kể cả file:// không fetch).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { ROOT, PATHS, readJSON } from '../lib/content.mjs';
import { loadDomain, plain, LoaderError } from '../lib/domain-loader.mjs';
import { mediaDuration, wavDuration, mp3Duration, mp3Frame, mp4Duration, flacDuration, readWavPcm, wavBytes } from '../lib/media-info.mjs';
import { decodePcm, planDictations, PS_TRANSCODE } from '../lib/dictation.mjs';

const TA = loadDomain();
const E = TA.dictation;
const N = (t) => plain(E.normalize(t)).join(' ');
const ops = (r, t) => plain(E.alignWords(r, t)).map((o) => `${o.op}:${o.ref ?? ''}/${o.typed ?? ''}`);

// ---------- Âm thanh tổng hợp ----------
/** Giả lời nói: "âm tiết" điều biên 4,5 Hz trên sóng sin 140–220 Hz, nghỉ ngắn giữa từ; plan: [{ dur, speech? }]. */
function synth(plan, { sr = 16000, noiseDb = null, seed = 7, amp = 0.4 } = {}) {
  let a = seed >>> 0;
  const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const total = plan.reduce((s, p) => s + p.dur, 0);
  const out = new Float32Array(Math.round(total * sr));
  const noise = noiseDb == null ? 0 : Math.pow(10, noiseDb / 20) * Math.sqrt(3);
  const truth = [];
  let t0 = 0;
  for (const p of plan) {
    const n0 = Math.round(t0 * sr), n1 = Math.round((t0 + p.dur) * sr);
    if (p.speech) {
      truth.push({ start: t0, end: t0 + p.dur });
      const f = 140 + rnd() * 80;
      for (let n = n0; n < n1; n++) {
        const t = (n - n0) / sr;
        const syll = 0.5 + 0.5 * Math.sin(2 * Math.PI * 4.5 * t - Math.PI / 2);
        const gap = Math.floor(t / 0.45) % 3 === 2 && t % 0.45 > 0.33 ? 0.15 : 1;   // nghỉ ~0,12 s giữa từ
        out[n] = amp * syll * gap * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t));
      }
    }
    if (noise) for (let n = n0; n < n1; n++) out[n] += (rnd() * 2 - 1) * noise;
    t0 += p.dur;
  }
  return { samples: out, sr, total, truth };
}
const tmpDir = (p) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));

// ---------- normalize ----------
test('normalize: ≥ 40 ca (co rút hai chiều, số chữ ↔ chữ số, Anh ↔ Mỹ, dấu câu, viết hoa, từ đệm, viết tắt)', () => {
  const exact = [
    ['Hello, World!', 'hello world'], ["I'm here.", 'i am here'], ["won't", 'will not'], ["can't", 'can not'], ['cannot', 'can not'],
    ["it's", 'it is'], ["they're", 'they are'], ["we've", 'we have'], ["she'll", 'she will'], ["I'd", 'i would'], ["let's", 'let us'],
    ["isn't", 'is not'], ["doesn't", 'does not'], ["wouldn't", 'would not'], ["I'd've", 'i would have'], ["Daniel's", 'daniels'],
    ["the students' books", 'the students books'], ['twenty-one', '21'], ['twenty one', '21'], ['a hundred', '100'],
    ['one hundred and five', '105'], ['ninety-nine', '99'], ['first', '1st'], ['twenty-third', '23rd'], ['tenth', '10th'], ['zero', '0'],
    ['two thousand twenty-six', '2026'], ['$5', '5 dollars'], ['20%', '20 percent'], ['6:30', '6 30'], ['1,000', '1000'], ['5.5', '5.5'],
    ['uh, um, the report', 'the report'], ['R&D & sales', 'r and d and sales'], ['U.S.', 'us'], ['well-known', 'well known'],
    ['**W:** Hi, Daniel.', 'hi daniel'], ['(A) The man is planting a tree.', 'the man is planting a tree'],
    ['[music] Welcome (laughs) everyone', 'welcome everyone'], ['HELLO   there', 'hello there'], ['He said “don’t”', 'he said do not'],
    ['gonna', 'going to'], ['one two three', '1 2 3'], ['the blue one', 'the blue 1'],
  ];
  const same = [
    ["I'm late", 'I am late'], ["can't", 'can not'], ['five', '5'], ['five dollars', '$5'], ['twenty percent', '20%'], ['twenty per cent', '20%'],
    ['six thirty', '6:30'], ["six o'clock", '6:00'], ['a thousand', '1,000'], ['one thousand', '1000'], ['the third floor', 'The 3rd floor'],
    ['colour', 'color'], ['centre', 'center'], ['organisation', 'organization'], ['programme', 'program'], ['travelling', 'traveling'],
    ['cheque', 'check'], ['catalogue', 'catalog'], ['licence', 'license'], ['analyse', 'analyze'], ['realised', 'realized'],
    ['neighbourhood', 'neighborhood'], ['favourite', 'favorite'], ['jewellery', 'jewelry'], ['enrolment', 'enrollment'],
    ['Mr. Smith', 'mister smith'], ['Mr Smith', 'Mr. Smith'], ['Dr. Kim', 'doctor Kim'], ['9 a.m.', 'nine AM'], ['e-mail', 'email'],
    ['on-line', 'online'], ['okay', 'OK'], ['Main St.', 'main street'], ['wanna', 'want to'], ['harbour', 'Harbor'],
  ];
  for (const [t, want] of exact) assert.equal(N(t), want, t);
  for (const [a, b] of same) assert.equal(N(a), N(b), `${a} = ${b}`);
  assert.ok(exact.length + same.length >= 40);
  assert.ok(Object.keys(E.BRIT_AM).length >= 200, 'bảng Anh–Mỹ ≥ 200 cặp');
  assert.ok(Object.keys(E.CONTRACTIONS).length >= 30, 'bảng co rút ≥ 30 cặp');
  // detail: chỉ số từ hiển thị để tô màu đúng từ của câu gốc
  const d = plain(E.normalize("I'm at twenty-one Main St.", { detail: true }));
  assert.deepEqual(d.map((x) => [x.t, x.w]), [['i', 0], ['am', 0], ['at', 1], ['21', 2], ['main', 3], ['street', 4]]);
  assert.deepEqual(plain(E.words('**M:** Sure, [music] bye.')), ['Sure,', 'bye.']);
});

test('normalize: từ trùng tên thuộc tính Object.prototype không bị hỏng thành hàm hay ném TypeError', () => {
  assert.deepEqual(plain(E.normalize('constructor toString valueOf')), ['constructor', 'tostring', 'valueof']);
  assert.doesNotThrow(() => E.normalize('three constructor and fifty cents'));
  assert.deepEqual(plain(E.normalize('three constructor and fifty cents')), ['3', 'constructor', 'and', '50', 'cents']);
});

// ---------- alignWords, score ----------
test('alignWords: đúng, thay, thiếu, thừa, lỗi chính tả; hai từ đổi chỗ; câu rỗng; score', () => {
  assert.deepEqual(ops('the cat sat', 'the cat sat'), ['ok:the/the', 'ok:cat/cat', 'ok:sat/sat']);
  assert.deepEqual(ops('the cat sat', 'the dog sat'), ['ok:the/the', 'sub:cat/dog', 'ok:sat/sat']);
  assert.deepEqual(ops('did you call the caterer', 'did you call caterer'), ['ok:did/did', 'ok:you/you', 'ok:call/call', 'del:the/', 'ok:caterer/caterer']);
  assert.deepEqual(ops('see you soon', 'see you very soon'), ['ok:see/see', 'ok:you/you', 'ins:/very', 'ok:soon/soon']);
  assert.deepEqual(ops('catering quotes', 'catring quotes'), ['typo:catering/catring', 'ok:quotes/quotes']);
  assert.deepEqual(ops('receive it', 'recieve it'), ['typo:receive/recieve', 'ok:it/it'], 'hoán vị hai chữ cái là lỗi chính tả');
  assert.deepEqual(ops('in time', 'on time'), ['sub:in/on', 'ok:time/time'], 'từ ngắn khác chữ là sai, không phải lỗi chính tả');
  assert.deepEqual(ops('room 15', 'room 16'), ['ok:room/room', 'sub:15/16'], 'số sai là sai');
  // Hai từ đổi chỗ: một từ đúng, một thiếu, một thừa (không phải hai từ sai)
  const swap = plain(E.alignWords('the quote from', 'quote the from'));
  assert.deepEqual(swap.map((o) => o.op).sort(), ['del', 'ins', 'ok', 'ok']);
  assert.equal(plain(E.score(swap)).ratio, 2 / 3);
  // co rút, 's / 'd nhiều nghĩa
  assert.deepEqual(ops('I am here', "I'm here"), ['ok:i/i', 'ok:am/am', 'ok:here/here']);
  assert.ok(ops("It's been done", 'it has been done').every((o) => o.startsWith('ok')));
  assert.ok(ops("I'd gone", 'I had gone').every((o) => o.startsWith('ok')));
  // câu rỗng
  assert.deepEqual(ops('', ''), []);
  assert.deepEqual(plain(E.score(E.alignWords('', ''))), { total: 0, correct: 0, typo: 0, missing: 0, extra: 0, wrong: 0, wer: 0, ratio: 1 });
  assert.deepEqual(ops('', 'hello'), ['ins:/hello']);
  assert.equal(plain(E.score(E.alignWords('', 'hello'))).ratio, 0);
  assert.deepEqual(ops('is the venue ready', ''), ['del:is/', 'del:the/', 'del:venue/', 'del:ready/']);
  // score: ratio tính nửa điểm lỗi chính tả, từ thừa tính như từ sai; wer tính cả từ thừa
  const sc = plain(E.score(E.alignWords('The guests arrive at five thirty', 'the guest arrive at 5:30 today')));
  assert.deepEqual([sc.total, sc.correct, sc.typo, sc.missing, sc.extra, sc.wrong], [6, 5, 1, 0, 1, 0]);
  assert.equal(sc.ratio, 5.5 / 7);
  assert.equal(sc.wer, 2 / 6);
  // bước mang chỉ số từ của câu gốc (i) và từ hiển thị (w, tw)
  const o = plain(E.alignWords('Is the venue ready?', 'is the venu ready'));
  assert.deepEqual(o.map((x) => [x.op, x.i, x.w, x.tw]), [['ok', 0, 0, 0], ['ok', 1, 1, 1], ['typo', 2, 2, 2], ['ok', 3, 3, 3]]);
});

test('alignWords: câu 60 từ chấm dưới 5 ms', () => {
  const words = 'the quarterly report shows that our regional sales increased by twelve percent while operating costs remained stable'.split(' ');
  const ref = Array.from({ length: 60 }, (_, k) => words[k % words.length]).join(' ');
  const typed = ref.split(' ').map((w, k) => (k % 7 === 3 ? `${w}s` : k % 11 === 5 ? '' : w)).filter(Boolean).join(' ') + ' extra words';
  for (let k = 0; k < 5; k++) E.alignWords(ref, typed);   // khởi động JIT
  const times = [];
  for (let k = 0; k < 25; k++) { const t = process.hrtime.bigint(); E.alignWords(ref, typed); times.push(Number(process.hrtime.bigint() - t) / 1e6); }
  times.sort((a, b) => a - b);
  assert.ok(times[12] < 5, `trung vị ${times[12].toFixed(2)} ms`);
});

test('compare: tô từng từ (đúng, sai kèm chữ đã gõ, thiếu, thừa, lỗi chính tả); "I\'m" được chấp nhận cho "I am"; chữ cái đầu; điền khuyết', () => {
  const r = plain(E.compare('Did you call the caterer?', 'did you cold caterer today'));
  assert.deepEqual(r.marks.map((m) => [m.word, m.status]), [['Did', 'ok'], ['you', 'ok'], ['call', 'wrong'], ['the', 'missing'], ['caterer?', 'ok']]);
  assert.deepEqual(r.marks[2].typed, ['cold']);
  assert.deepEqual(r.extras, [{ after: 4, typed: 'today' }]);
  const typo = plain(E.compare('The guests arrive', 'the guest arrive'));
  assert.deepEqual([typo.marks[1].status, typo.marks[1].typed], ['typo', ['guest']]);
  assert.equal(plain(E.compare('I am here.', "I'm here")).score.ratio, 1, 'nghiệm thu: gõ "I\'m" cho "I am"');
  assert.equal(plain(E.compare("I'm here.", 'I am here')).score.ratio, 1);
  assert.deepEqual(plain(E.wrongWords(E.compare('Did you call the caterer?', 'did you cal caterer'))), ['call', 'the']);
  // Chữ cái đầu: "itvr", "i t v r", hoặc gõ cả từ đều được; chữ sai là sai
  for (const t of ['itvr', 'i t v r', 'is the venue ready', 'I. T. V. R.']) assert.equal(plain(E.compare('Is the venue ready?', t, { mode: 'first' })).score.ratio, 1, t);
  const f = plain(E.compare('Is the venue ready?', 'itmr', { mode: 'first' }));
  assert.deepEqual(f.marks.map((m) => m.status), ['ok', 'ok', 'wrong', 'ok']);
  // Điền khuyết: chỉ chấm từ bị che, từ khác là "given"
  const text = 'Did you call the caterer about the lunch order?';
  const mask = plain(E.maskForMode(text, 'cloze', 0.25, 3));
  const answer = mask.answers.join(' ');
  const c = plain(E.compare(text, answer, { mode: 'cloze', ratio: 0.25, seed: 3 }));
  assert.equal(c.score.ratio, 1);
  assert.equal(c.score.total, mask.blanks.length);
  assert.ok(c.marks.filter((m) => m.status === 'given').length === c.marks.length - mask.blanks.length);
  // Loại lỗi: âm cuối, số, tên riêng, từ chức năng
  const cls = plain(E.compare('Daniel ordered five chairs for the office', 'daniel order nine chair for office'));
  const by = Object.fromEntries(cls.marks.map((m, k) => [m.word, E.errorClass(m, k === 0)]));
  assert.deepEqual(by, { Daniel: null, ordered: 'endings', five: 'numbers', chairs: 'endings', for: null, the: 'function', office: null });
  assert.equal(E.errorClass({ word: 'Harbor', status: 'wrong', typed: ['harper'], refs: ['harbor'] }, false), 'proper');
  assert.equal(E.errorClass({ word: 'Harbor', status: 'wrong', typed: ['harper'], refs: ['harbor'] }, true), 'other', 'đầu câu viết hoa không phải tên riêng');
});

// ---------- Tách câu ----------
test('splitSentences: ≥ 25 ca (viết tắt, số thập phân, dấu ba chấm, ngoặc kép, lượt nói, thẻ âm thanh, Markdown, regex dự phòng)', () => {
  const T = (s, opts) => plain(E.splitSentences(s, opts)).map((x) => x.text);
  const cases = [
    ['Hello there. How are you?', ['Hello there.', 'How are you?']],
    ['Mr. Smith arrived. He was late.', ['Mr. Smith arrived.', 'He was late.']],
    ['Call Dr. Kim at No. 5 Main St. tomorrow.', ['Call Dr. Kim at No. 5 Main St. tomorrow.']],
    ['The meeting is at 9 a.m. Please be on time.', ['The meeting is at 9 a.m.', 'Please be on time.']],
    ['We met at 9 a.m. and left at noon.', ['We met at 9 a.m. and left at noon.']],
    ['It costs 5.5 dollars. That is cheap.', ['It costs 5.5 dollars.', 'That is cheap.']],
    ['I was thinking... maybe we could go.', ['I was thinking... maybe we could go.']],
    ['Wait... Let me check.', ['Wait...', 'Let me check.']],
    ['She asked, "Are you coming?" and left.', ['She asked, "Are you coming?" and left.']],
    ['She asked, "Are you coming?" Then she left.', ['She asked, "Are you coming?"', 'Then she left.']],
    ['He works for Acme Inc. in Boston.', ['He works for Acme Inc. in Boston.']],
    ['He works for Acme Inc. The company is big.', ['He works for Acme Inc.', 'The company is big.']],
    ['The U.S. economy grew. Prices rose.', ['The U.S. economy grew.', 'Prices rose.']],
    ['Prof. Lee and Ms. Park met e.g. at lunch.', ['Prof. Lee and Ms. Park met e.g. at lunch.']],
    ['Really?! Yes.', ['Really?!', 'Yes.']],
    ['Do you have it? No. I lost it.', ['Do you have it?', 'No.', 'I lost it.']],
    ['[music]\nWelcome to the show.', ['Welcome to the show.']],
    ['Thank you (laughs) for coming.', ['Thank you for coming.']],
    ['♪ la la la ♪\nGood morning.', ['Good morning.']],
    ['When will it arrive?\n(A) On Monday.\n(B) In the lobby.', ['When will it arrive?', '(A) On Monday.', '(B) In the lobby.']],
    ['This is *really* **important**.', ['This is really important.']],
    ['Note: the office is closed.', ['Note: the office is closed.']],
    ['The quote from Harbor Kitchen\nis the lowest.', ['The quote from Harbor Kitchen is the lowest.']],
    ['First paragraph.\n\nSecond paragraph.', ['First paragraph.', 'Second paragraph.']],
    ['- First line.\n- Second line.', ['First line.', 'Second line.']],
    ['Our office is at 45 Oak St. Please visit.', ['Our office is at 45 Oak St.', 'Please visit.']],
  ];
  for (const [s, want] of cases) assert.deepEqual(T(s), want, s);
  assert.ok(cases.length >= 25);
  // Lượt nói: người nói, đơn vị lượt
  const turns = plain(E.splitSentences('**W:** Hi, Daniel. Did you get the quotes?\n**M:** I did.\nW: Great.\nMan: Excuse me.\n>> JOHN: Welcome back.\nWoman 2: Yes?'));
  assert.deepEqual(turns.map((x) => [x.text, x.speaker, x.unit]), [
    ['Hi, Daniel.', 'W', 0], ['Did you get the quotes?', 'W', 0], ['I did.', 'M', 1], ['Great.', 'W', 2], ['Excuse me.', 'Man', 3],
    ['Welcome back.', 'JOHN', 4], ['Yes?', 'Woman 2', 5],
  ]);
  // Cờ thẻ âm thanh
  assert.deepEqual(plain(E.splitSentences('The price is [inaudible] dollars.'))[0].flags, ['inaudible']);
  assert.deepEqual(plain(E.splitSentences('Thank you (laughs) for coming.'))[0].flags, ['sound']);
  // Regex dự phòng (trình duyệt không có Intl.Segmenter)
  assert.deepEqual(T('Mr. Smith arrived. He was late. Wait... let me see. It costs 5.5 dollars.', { segmenter: false }),
    ['Mr. Smith arrived.', 'He was late.', 'Wait... let me see.', 'It costs 5.5 dollars.']);
  assert.deepEqual(T('She asked, "Are you coming?" Then she left. Call No. 5 now.', { segmenter: false }), ['She asked, "Are you coming?"', 'Then she left.', 'Call No. 5 now.']);
});

test('segmentsFromTranscript: mốc nội suy theo số ký tự, liền nhau, confidence 0,3; gộp câu ngắn cùng lượt; tách câu dài; đoạn [start, end]; giọng máy không mốc', () => {
  const t = '**W:** Hi, Daniel. Did you get a chance to look at the catering quotes for the client dinner?\n**M:** I did.\n**W:** Great.';
  const segs = plain(E.segmentsFromTranscript(t, { duration: 20 }));
  assert.deepEqual(segs.map((s) => [s.i, s.text, s.speaker]), [
    [0, 'Hi, Daniel. Did you get a chance to look at the catering quotes for the client dinner?', 'W'],
    [1, 'I did.', 'M'], [2, 'Great.', 'W'],
  ], 'câu dưới 3 từ gộp với câu sau cùng lượt; lượt một câu ngắn giữ riêng');
  assert.equal(segs[0].start, 0);
  assert.equal(segs[segs.length - 1].end, 20);
  segs.forEach((s, k) => { assert.ok(s.start < s.end); assert.equal(s.confidence, 0.3); if (k) assert.equal(s.start, segs[k - 1].end); });
  assert.ok(segs[0].end - segs[0].start > segs[1].end - segs[1].start, 'câu dài được nhiều thời gian hơn');
  const long = 'We are pleased to announce that the annual company picnic will be held at Riverside Park next Saturday, and all employees are encouraged to bring their families, although space is limited and registration is required by Friday.';
  const parts = plain(E.segmentsFromTranscript(long, { duration: 15 }));
  assert.ok(parts.length >= 2 && parts.every((p) => p.text.split(' ').length <= E.PARAMS.MAX_WORDS), JSON.stringify(parts.map((p) => p.text)));
  assert.equal(parts.map((p) => p.text).join(' '), long, 'tách không mất chữ');
  const ranged = plain(E.segmentsFromTranscript(['First sentence here.', 'Second sentence here.'], { start: 10, end: 14 }));
  assert.deepEqual([ranged[0].start, ranged[1].end], [10, 14]);
  const tts = plain(E.segmentsFromTranscript('Please sign the form. Thank you very much.'));
  assert.deepEqual(tts, [{ i: 0, text: 'Please sign the form.' }, { i: 1, text: 'Thank you very much.' }]);
});

// ---------- Khoảng lặng ----------
test('silenceBoundaries: PCM tổng hợp (sin + im lặng), nhiễu nền −50 dBFS, khoảng ngắn bị bỏ, tệp im lặng, ngưỡng cho trước, tiếng lách cách', () => {
  const plan = [{ dur: 0.4 }, { speech: true, dur: 1.2 }, { dur: 0.6 }, { speech: true, dur: 1.5 }, { dur: 0.5 }, { speech: true, dur: 1.0 }, { dur: 0.4 }];
  const near = (sil, want) => {
    assert.equal(sil.length, want.length, JSON.stringify(sil));
    sil.forEach((s, k) => { assert.ok(Math.abs(s.start - want[k][0]) <= 0.05 && Math.abs(s.end - want[k][1]) <= 0.05, `${JSON.stringify(s)} ~ ${want[k]}`); });
  };
  const want = [[0, 0.4], [1.6, 2.2], [3.7, 4.2], [5.2, 5.6]];
  const clean = synth(plan);
  near(plain(E.silenceBoundaries(clean.samples, clean.sr)), want);
  const noisy = synth(plan, { noiseDb: -50 });
  const sn = E.silenceBoundaries(noisy.samples, noisy.sr);
  near(plain(sn), want);
  assert.ok(sn.threshold > -50 && sn.threshold < -15, `ngưỡng ${sn.threshold} dBFS nằm giữa nhiễu nền và lời nói`);
  // Khoảng nghỉ 0,2 s (giữa từ) không phải ranh giới câu
  const short = synth([{ speech: true, dur: 1 }, { dur: 0.2 }, { speech: true, dur: 1 }]);
  assert.deepEqual(plain(E.silenceBoundaries(short.samples, short.sr)), []);
  // Tệp im lặng, tệp rỗng
  assert.deepEqual(plain(E.silenceBoundaries(new Float32Array(16000), 16000)), []);
  assert.deepEqual(plain(E.silenceBoundaries(new Float32Array(0), 16000)), []);
  // Ngưỡng cho trước (dBFS): −60 thì nhiễu −50 không còn là lặng
  assert.equal(E.silenceBoundaries(noisy.samples, noisy.sr, { threshold: -60 }).length, 0);
  assert.equal(E.silenceBoundaries(noisy.samples, noisy.sr, { threshold: -30 }).length, 4);
  // Một tiếng lách cách 20 ms giữa khoảng lặng không cắt đôi khoảng lặng
  const click = synth(plan);
  for (let n = Math.round(1.9 * click.sr); n < Math.round(1.92 * click.sr); n++) click.samples[n] = 0.5;
  near(plain(E.silenceBoundaries(click.samples, click.sr)), want);
});

test('Nghiệm thu: bài chép mẫu + WAV tổng hợp (lời nói giả + khoảng lặng, nhiễu −50 dBFS): mốc tách theo khoảng lặng lệch ≤ 0,3 s', () => {
  const ex = readJSON(path.join(PATHS.examples, '2026-10-09-vi-du-chep-chinh-ta', 'session.json')).dictations[0];
  const texts = ex.segments.map((s) => s.text);
  const plan = [{ dur: 0.35 }, { speech: true, dur: 1.1 }, { dur: 0.5 }, { speech: true, dur: 1.9 }, { dur: 0.45 }, { speech: true, dur: 1.4 }, { dur: 0.6 }, { speech: true, dur: 1.3 }, { dur: 0.4 }];
  const s = synth(plan, { noiseDb: -50 });
  // Qua tệp WAV thật (ghi rồi đọc lại), như lệnh CLI làm
  const pcm = readWavPcm(wavBytes(s.samples, s.sr));
  assert.ok(Math.abs(pcm.duration - s.total) < 0.01);
  const sil = plain(E.silenceBoundaries(pcm.samples, pcm.sampleRate));
  const rough = plain(E.segmentsFromTranscript(texts, { duration: pcm.duration }));
  assert.equal(rough.length, 4);
  const fit = plain(E.refineSegments(rough, sil, { duration: pcm.duration }));
  fit.forEach((seg, k) => {
    assert.ok(Math.abs(seg.start - s.truth[k].start) <= 0.3 && Math.abs(seg.end - s.truth[k].end) <= 0.3, `câu ${k}: ${seg.start}–${seg.end} so với ${s.truth[k].start}–${s.truth[k].end}`);
    assert.equal(seg.confidence, 0.7);
    assert.equal(seg.text, texts[k]);
  });
  // Mốc nội suy thuần lệch nhiều hơn (để thấy tách khoảng lặng có ích)
  assert.ok(rough.some((seg, k) => Math.abs(seg.start - s.truth[k].start) > 0.3));
  // Ít khoảng lặng hơn số câu: ranh giới thiếu được nội suy (confidence 0,3)
  const two = synth([{ dur: 0.3 }, { speech: true, dur: 2 }, { dur: 0.6 }, { speech: true, dur: 2 }, { dur: 0.3 }]);
  const f2 = plain(E.fitBoundaries(E.silenceBoundaries(two.samples, two.sr), ['One two three four.', 'Five six seven eight.', 'Nine ten eleven twelve.'], two.total));
  assert.equal(f2.length, 3);
  assert.ok(f2.some((x) => x.confidence === 0.3));
  // Tỉ lệ thời gian lệch hơn 40% so với độ dài chữ: gắn cờ
  const skew = plain(E.fitBoundaries([{ start: 0, end: 0.2, dur: 0.2, mid: 0.1 }, { start: 0.9, end: 1.3, dur: 0.4, mid: 1.1 }, { start: 9.8, end: 10, dur: 0.2, mid: 9.9 }],
    ['A fairly long first sentence with many words in it.', 'Short one.'], 10));
  assert.ok(skew.every((x) => x.flag && x.confidence === 0.4), JSON.stringify(skew));
});

// ---------- Gợi ý, che từ, lịch ----------
test('hintsFor: 1 số từ + •••, 2 chữ cái đầu, 3 nghe chậm, 4 hiện câu', () => {
  assert.deepEqual(plain(E.hintsFor({ text: 'Is the venue ready?' }, 1)), { level: 1, words: 4, mask: '•• ••• ••••• •••••?' });
  assert.deepEqual(plain(E.hintsFor('Is the venue ready?', 2)), { level: 2, words: 4, mask: 'I• t•• v•••• r••••?' });
  assert.deepEqual(plain(E.hintsFor("I'm late.", 3)), { level: 3, words: 2, mask: "I'• l•••.", slow: true, speed: 0.6 });
  assert.deepEqual(plain(E.hintsFor('(A) On Monday.', 4)), { level: 4, words: 2, mask: '(A) On Monday.', reveal: true });
  assert.equal(plain(E.hintsFor('Go now.', 9)).level, 4);
});

test('maskForMode: điền khuyết 25%/50% xác định theo seed, ưu tiên từ nội dung, không che mạo từ, giới từ khi còn từ khác; chữ cái đầu', () => {
  const text = 'Did you call the caterer about the lunch order for the client dinner?';
  const a = plain(E.maskForMode(text, 'cloze', 0.25, 1));
  assert.deepEqual(plain(E.maskForMode(text, 'cloze', 0.25, 1)), a, 'cùng seed, cùng kết quả');
  const seen = new Set();
  for (let seed = 0; seed < 10; seed++) seen.add(plain(E.maskForMode(text, 'cloze', 0.25, seed)).blanks.join(','));
  assert.ok(seen.size > 1, 'seed khác thì che từ khác');
  const ws = plain(E.words(text));
  const half = plain(E.maskForMode(text, 'cloze', 0.5, 2));
  assert.equal(half.blanks.length, Math.round(0.5 * ws.length));
  assert.equal(a.blanks.length, Math.round(0.25 * ws.length));
  const art = new Set(['the', 'about', 'for']);
  for (const m of [a, half]) assert.ok(m.blanks.every((k) => !art.has(ws[k].toLowerCase().replace(/[^a-z]/g, ''))), JSON.stringify(m.blanks.map((k) => ws[k])));
  assert.ok(a.blanks.every((k) => !['did', 'you'].includes(ws[k].toLowerCase())), '25%: chỉ từ nội dung');
  assert.match(a.display, /•/);
  assert.equal(a.display.split(' ').length, ws.length);
  // Câu toàn từ chức năng: vẫn che được
  assert.equal(plain(E.maskForMode('It is on the table.', 'cloze', 0.5, 0)).blanks.length, 3);
  assert.deepEqual(plain(E.maskForMode('Is the venue ready?', 'first')).answers, ['i', 't', 'v', 'r']);
  assert.equal(plain(E.maskForMode('Is the venue ready?', 'first')).display, 'I• t•• v•••• r••••?');
});

test('schedule: câu sai quay lại sau 3–5 câu đến khi đạt hai lần; câu đúng ngay thì xong; progressOf, effective', () => {
  const q = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ i }));
  assert.deepEqual(plain(E.schedule(q, 0, 1)), { queue: q, requeued: false, at: -1 });
  for (const [rand, gap] of [[0, 3], [0.5, 4], [0.99, 5]]) {
    const r = plain(E.schedule(q, 1, 0.5, rand));
    assert.equal(r.at, 1 + 1 + gap);
    assert.deepEqual(r.queue[r.at], { i: 1, relearn: true, ok: 0 });
    assert.equal(r.queue.length, q.length + 1);
  }
  // Cuối hàng: chèn vào cuối
  assert.equal(plain(E.schedule(q, 7, 0.2, 0)).at, 8);
  // Học lại: cần đạt 0,95 hai lần
  let r = plain(E.schedule([{ i: 3, relearn: true, ok: 0 }, { i: 4 }], 0, 1, 0));
  assert.deepEqual([r.requeued, r.queue[r.at]], [true, { i: 3, relearn: true, ok: 1 }]);
  r = plain(E.schedule([{ i: 3, relearn: true, ok: 1 }], 0, 0.96, 0));
  assert.equal(r.requeued, false, 'đạt lần thứ hai thì xong');
  r = plain(E.schedule([{ i: 3, relearn: true, ok: 1 }], 0, 0.5, 0));
  assert.deepEqual(r.queue[r.at], { i: 3, relearn: true, ok: 1 }, 'sai thì quay lại, giữ số lần đã đạt');
  const rec = { segments: [{ i: 0, start: 0, end: 1, text: 'A b c.' }, { i: 1, start: 1, end: 2, text: 'D e f.' }, { i: 2, start: 2, end: 3, text: 'G h.' }],
    progress: { 0: { tries: 2, best: 1 }, 1: { tries: 1, best: 0.5 } }, overrides: { 1: { start: 1.2, text: 'D, e f!' } } };
  assert.deepEqual(plain(E.progressOf(rec)), { total: 3, attempted: 2, done: 1, pct: 33, avg: 0.75, wrong: [1], fresh: [2] });
  const e1 = plain(E.effective(rec, rec.segments[1]));
  assert.deepEqual([e1.start, e1.end, e1.text, e1.original, e1.edited, e1.retimed], [1.2, 2, 'D, e f!', 'D e f.', true, true]);
  assert.equal(rec.segments[1].text, 'D e f.', 'chữ gốc không đổi');
});

test('sourcesFromExercise: câu có audio + transcript (Part 1–2), đoạn có audio với lời thoại chung (Part 3, gộp trùng), đề thi thử có cues', () => {
  const ex = readJSON(path.join(PATHS.examples, '2026-10-02-vi-du-nghe-part1-4', 'session.json')).exercises[0];
  const src = plain(E.sourcesFromExercise(ex));
  assert.deepEqual(src.map((s) => [s.key.split('/').pop(), s.part, s.nos, s.transcripts.length]), [
    ['p1-q1.wav', '1', [1], 1], ['p2-q7.wav', '2', [7], 1], ['p3-hoi-thoai-1.wav', '3', [32, 33, 34], 1],
  ]);
  assert.equal(src[2].passage, 'hoi-thoai-1');
  assert.match(src[2].title, /^Hội thoại 1 \(câu 32–34\) · /);
  assert.deepEqual(src[2].transcripts[0].nos, [32, 33, 34], 'ba câu cùng một lời thoại: lấy một lần');
  // Câu không có tệp nghe thì bỏ qua; đề thi thử: tệp chung, đoạn theo mốc câu
  const mock = {
    title: 'Đề thử', scope: 'L', exam: { listening: { audio: 'tai-lieu/x/full.mp3', cues: [{ no: 7, start: 30 }, { no: 8, start: 45 }, { no: 32, start: 300 }, { no: 33, start: 300 }] } },
    questions: [
      { id: 'a', no: 7, part: '2', transcript: 'Where is the lobby?\n(A) Downstairs.' },
      { id: 'b', no: 8, part: '2', transcript: 'Who called?\n(A) Mr. Lee did.' },
      { id: 'c', no: 32, part: '3', transcript: 'W: Hello.\nM: Hi there, how are you?' },
      { id: 'd', no: 33, part: '3', transcript: 'W: Hello.\nM: Hi there, how are you?' },
      { id: 'e', no: 101, part: '5', prompt: 'x' },
    ],
  };
  const ms = plain(E.sourcesFromExercise(mock));
  assert.deepEqual(ms.map((s) => [s.key, s.range, s.nos]), [['x:7', [30, 45], [7]], ['x:8', [45, 300], [8]], ['x:32', [300, null], [32, 33]]]);
  assert.deepEqual(plain(E.sourcesFromExercise({ questions: [{ id: 'q', transcript: 'No audio here.' }] })), []);
  assert.equal(E.signature('tai-lieu/a.mp3', ['Hello there.']), E.signature('tai-lieu/a.mp3', ['hello there']));
});

// ---------- Thời lượng, PCM ----------
function mp3Frames({ count, v1 = true, bi = 9, si = 0, mono = false, xing = null, vbri = null }) {
  const hdr = Buffer.from([0xff, v1 ? 0xfb : 0xf3, (bi << 4) | (si << 2), mono ? 0xc0 : 0x00]);
  const f = mp3Frame(Buffer.concat([hdr, Buffer.alloc(8)]), 0);
  const frames = [];
  for (let k = 0; k < count; k++) {
    const b = Buffer.alloc(f.length);
    hdr.copy(b, 0);
    if (k === 0 && xing != null) { const x = 4 + (v1 ? (mono ? 17 : 32) : (mono ? 9 : 17)); b.write('Xing', x, 'latin1'); b.writeUInt32BE(1, x + 4); b.writeUInt32BE(xing, x + 8); }
    if (k === 0 && vbri != null) { b.write('VBRI', 36, 'latin1'); b.writeUInt16BE(1, 40); b.writeUInt32BE(count * f.length, 46); b.writeUInt32BE(vbri, 50); }
    frames.push(b);
  }
  return { buf: Buffer.concat(frames), frame: f };
}
function wavHeader({ rate = 16000, channels = 1, bits = 16, format = 1, dataLen, extra = null, extensible = false }) {
  const fmtLen = extensible ? 40 : 16;
  const parts = [];
  const fmt = Buffer.alloc(8 + fmtLen);
  fmt.write('fmt ', 0, 'latin1'); fmt.writeUInt32LE(fmtLen, 4); fmt.writeUInt16LE(extensible ? 0xfffe : format, 8); fmt.writeUInt16LE(channels, 10);
  fmt.writeUInt32LE(rate, 12); fmt.writeUInt32LE(rate * channels * bits / 8, 16); fmt.writeUInt16LE(channels * bits / 8, 20); fmt.writeUInt16LE(bits, 22);
  if (extensible) { fmt.writeUInt16LE(22, 24); fmt.writeUInt16LE(bits, 26); fmt.writeUInt16LE(format, 32); }
  parts.push(fmt);
  if (extra) parts.push(extra);
  const data = Buffer.alloc(8); data.write('data', 0, 'latin1'); data.writeUInt32LE(dataLen, 4);
  parts.push(data);
  const body = Buffer.concat(parts);
  const riff = Buffer.alloc(12); riff.write('RIFF', 0, 'latin1'); riff.writeUInt32LE(4 + body.length + (dataLen === 0xffffffff ? 0 : dataLen), 4); riff.write('WAVE', 8, 'latin1');
  return Buffer.concat([riff, body]);
}

test('media-info: thời lượng WAV (khối LIST, ghi theo luồng, stereo), MP3 (CBR, ID3v2, ID3v1, Xing, VBRI, MPEG-2), MP4 mvhd, FLAC; tệp rác là null', () => {
  const dir = tmpDir('nhip-media-');
  try {
    const w = (name, buf) => { const p = path.join(dir, name); fs.writeFileSync(p, buf); return p; };
    assert.equal(mediaDuration(w('a.wav', wavBytes(new Float32Array(24000), 16000))), 1.5);
    const list = Buffer.concat([Buffer.from('LIST', 'latin1'), Buffer.from([5, 0, 0, 0]), Buffer.from('INFOx'), Buffer.alloc(1)]);
    assert.equal(mediaDuration(w('b.wav', Buffer.concat([wavHeader({ rate: 44100, channels: 2, dataLen: 44100 * 4 * 2, extra: list }), Buffer.alloc(44100 * 4 * 2)]))), 2);
    assert.equal(mediaDuration(w('c.wav', Buffer.concat([wavHeader({ dataLen: 0xffffffff }), Buffer.alloc(16000)]))), 0.5, 'kích thước 0xFFFFFFFF: tới hết tệp');
    assert.equal(wavDuration(Buffer.from('not a wav file at all')), null);
    // MP3 CBR 128 kbps, 44,1 kHz: 100 khung ≈ 2,61 s; có ID3v2 ở đầu, ID3v1 ở cuối
    const cbr = mp3Frames({ count: 100 });
    const exact = (100 * 1152) / 44100;
    assert.ok(Math.abs(mediaDuration(w('d.mp3', cbr.buf)) - exact) / exact < 0.01);
    const id3 = Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.from([3, 0, 0, 0, 0, 0x02, 0x00]), Buffer.alloc(256)]);
    const tag = Buffer.concat([Buffer.from('TAG', 'latin1'), Buffer.alloc(125)]);
    assert.ok(Math.abs(mediaDuration(w('e.mp3', Buffer.concat([id3, cbr.buf, tag]))) - exact) / exact < 0.01, 'bỏ qua thẻ ID3v2, ID3v1');
    assert.equal(mp3Duration(mp3Frames({ count: 3, xing: 500 }).buf), (500 * 1152) / 44100, 'Xing: số khung');
    assert.equal(mp3Duration(mp3Frames({ count: 3, mono: true, xing: 40 }).buf), (40 * 1152) / 44100);
    assert.equal(mp3Duration(mp3Frames({ count: 3, vbri: 1234 }).buf), (1234 * 1152) / 44100, 'VBRI');
    const m2 = mp3Frames({ count: 50, v1: false, bi: 8, si: 0 });   // MPEG-2 Layer III 64 kbps, 22,05 kHz: 576 mẫu/khung
    assert.ok(Math.abs(mp3Duration(m2.buf) - (50 * 576) / 22050) < 0.03);
    // MP4/M4A: hộp moov/mvhd (bản 0 và 1)
    const mvhd = (v, ts, dur) => {
      const body = Buffer.alloc(v ? 112 : 100);
      body[0] = v;
      if (v) { body.writeUInt32BE(ts, 20); body.writeBigUInt64BE(BigInt(dur), 24); } else { body.writeUInt32BE(ts, 12); body.writeUInt32BE(dur, 16); }
      const h = Buffer.alloc(8); h.writeUInt32BE(8 + body.length, 0); h.write('mvhd', 4, 'latin1');
      return Buffer.concat([h, body]);
    };
    const box = (type, inner) => { const h = Buffer.alloc(8); h.writeUInt32BE(8 + inner.length, 0); h.write(type, 4, 'latin1'); return Buffer.concat([h, inner]); };
    const ftyp = box('ftyp', Buffer.from('M4A \0\0\0\0isomM4A ', 'latin1'));
    assert.equal(mediaDuration(w('f.m4a', Buffer.concat([ftyp, box('free', Buffer.alloc(10)), box('moov', mvhd(0, 1000, 12345))]))), 12.345);
    assert.equal(mediaDuration(w('g.mp4', Buffer.concat([ftyp, box('moov', mvhd(1, 600, 600 * 75))]))), 75);
    assert.equal(mp4Duration((p, n) => Buffer.alloc(0), 100), null);
    // FLAC: STREAMINFO (44,1 kHz, 88 200 mẫu = 2 s)
    const si = Buffer.alloc(34);
    si[10] = 0x0a; si[11] = 0xc4; si[12] = 0x42; si[13] = 0xf0; si.writeUInt32BE(88200, 14);
    assert.equal(mediaDuration(w('h.flac', Buffer.concat([Buffer.from('fLaC', 'latin1'), Buffer.from([0x00, 0, 0, 34]), si]))), 2);
    assert.equal(flacDuration(Buffer.from('fLaC')), null);
    assert.equal(mediaDuration(w('i.m4a', Buffer.from('rác không phải tệp nghe'))), null);
    assert.equal(mediaDuration(path.join(dir, 'khong-co.mp3')), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('readWavPcm: PCM 8/16/24/32 bit, float 32, WAVE_FORMAT_EXTENSIBLE, stereo trộn về mono; tệp không đọc được báo lỗi tiếng Việt', () => {
  const s16 = readWavPcm(wavBytes(Float32Array.from([0, 0.5, -0.5, 1]), 8000));
  assert.deepEqual([s16.sampleRate, s16.channels, s16.samples.length], [8000, 1, 4]);
  assert.ok(Math.abs(s16.samples[1] - 0.5) < 1e-3 && Math.abs(s16.samples[2] + 0.5) < 1e-3);
  const u8 = Buffer.concat([wavHeader({ bits: 8, dataLen: 3, rate: 8000 }), Buffer.from([128, 192, 64]), Buffer.alloc(1)]);
  assert.deepEqual(Array.from(readWavPcm(u8).samples), [0, 0.5, -0.5]);
  const p24 = Buffer.alloc(6); p24.writeIntLE(4194304, 0, 3); p24.writeIntLE(-4194304, 3, 3);
  assert.deepEqual(Array.from(readWavPcm(Buffer.concat([wavHeader({ bits: 24, dataLen: 6 }), p24])).samples), [0.5, -0.5]);
  const p32 = Buffer.alloc(8); p32.writeInt32LE(1073741824, 0); p32.writeInt32LE(-1073741824, 4);
  assert.deepEqual(Array.from(readWavPcm(Buffer.concat([wavHeader({ bits: 32, dataLen: 8 }), p32])).samples), [0.5, -0.5]);
  const f32 = Buffer.alloc(8); f32.writeFloatLE(0.25, 0); f32.writeFloatLE(-0.75, 4);
  assert.deepEqual(Array.from(readWavPcm(Buffer.concat([wavHeader({ bits: 32, format: 3, dataLen: 8, extensible: true }), f32])).samples), [0.25, -0.75]);
  const st = Buffer.alloc(8); st.writeInt16LE(16384, 0); st.writeInt16LE(0, 2); st.writeInt16LE(-16384, 4); st.writeInt16LE(-16384, 6);
  assert.deepEqual(Array.from(readWavPcm(Buffer.concat([wavHeader({ channels: 2, dataLen: 8 }), st])).samples), [0.25, -0.5]);
  assert.throws(() => readWavPcm(Buffer.from('xx')), /không phải tệp WAV/);
  assert.throws(() => readWavPcm(Buffer.concat([wavHeader({ format: 85, dataLen: 4 }), Buffer.alloc(4)])), /không phải PCM/);
});

const ffmpegOk = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;

test('media-info: MP3 do ffmpeg (LAME) mã hoá: thời lượng từ khung Info/Xing', { skip: !ffmpegOk && 'máy không có ffmpeg' }, () => {
  const dir = tmpDir('nhip-mp3-');
  try {
    const wav = path.join(dir, 'a.wav'), mp3 = path.join(dir, 'a.mp3');
    fs.writeFileSync(wav, wavBytes(synth([{ speech: true, dur: 2 }, { dur: 0.5 }]).samples, 16000));
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '64k', mp3], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(Math.abs(mediaDuration(mp3) - 2.5) < 0.08, String(mediaDuration(mp3)));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('decodePcm: WAV đọc thẳng; tệp khác qua ffmpeg (tệp tạm trong .tmp/dictation/); không có ffmpeg thì WinRT trên Windows; không được thì bỏ qua kèm lý do', () => {
  const dir = tmpDir('nhip-dec-');
  try {
    const wav = path.join(dir, 'a.wav');
    fs.writeFileSync(wav, wavBytes(new Float32Array(8000), 16000));
    const direct = decodePcm(wav, { root: dir, spawn: () => { throw new Error('không được gọi ffmpeg cho WAV'); } });
    assert.deepEqual([direct.via, direct.sampleRate, direct.samples.length], ['wav', 16000, 8000]);
    const mp3 = path.join(dir, 'b.mp3');
    fs.writeFileSync(mp3, mp3Frames({ count: 10 }).buf);
    // ffmpeg giả: ghi WAV vào đường dẫn cuối cùng của đối số
    const calls = [];
    const fakeFfmpeg = (cmd, args) => { calls.push([cmd, args]); fs.writeFileSync(args[args.length - 1], wavBytes(new Float32Array(1600), 16000)); return { status: 0 }; };
    const viaFf = decodePcm(mp3, { root: dir, spawn: fakeFfmpeg, windows: false });
    assert.equal(viaFf.via, 'ffmpeg');
    assert.deepEqual(calls[0][1].slice(0, 7), ['-v', 'error', '-y', '-i', mp3, '-vn', '-ac']);
    assert.ok(calls[0][1].includes('16000') && calls[0][1].includes('pcm_s16le'));
    assert.ok(viaFf.wav.startsWith(path.join(dir, '.tmp', 'dictation')), viaFf.wav);
    // Không có ffmpeg, Windows: WinRT MediaTranscoder (PowerShell) ghi WAV
    const noFf = () => ({ error: Object.assign(new Error('spawn ffmpeg ENOENT'), { code: 'ENOENT' }) });
    const jobs = [];
    const fakeRun = (body, job, opts) => { jobs.push({ body, job, opts }); fs.writeFileSync(path.join(job.outDir, job.outName), wavBytes(new Float32Array(800), 16000)); return { ok: true }; };
    const viaWin = decodePcm(mp3, { root: dir, spawn: noFf, run: fakeRun, windows: true });
    assert.equal(viaWin.via, 'winrt');
    assert.equal(jobs[0].body, PS_TRANSCODE);
    assert.match(jobs[0].opts.prelude, /Windows\.Media\.Transcoding\.MediaTranscoder/);
    assert.match(PS_TRANSCODE, /CreateWav/);
    assert.match(PS_TRANSCODE, /SampleRate = \[uint32\]16000/);
    assert.equal(jobs[0].job.src, path.resolve(mp3));
    // Không phải Windows, không có ffmpeg: bỏ qua, không ném lỗi
    const skip = decodePcm(mp3, { root: dir, spawn: noFf, windows: false });
    assert.match(skip.skip, /không có ffmpeg.*không phải Windows/);
    assert.match(skip.skip, /winget install Gyan\.FFmpeg/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- Lệnh dictation new (bản sao tạm) ----------
function tmpProject() {
  const dir = tmpDir('nhip-ct-cli-');
  const root = path.join(dir, 'app');
  // Lọc theo đường dẫn tương đối với ROOT, như mock-env.mjs: dự án nằm dưới một thư mục tên evals (bản sao eval, máy người học) thì
  // đường dẫn tuyệt đối của mọi tệp đều có "/evals/", bản sao tạm rỗng và lệnh báo "Cannot find module …/tools/content.mjs" (mã thoát 1)
  for (const d of ['tools', 'js']) fs.cpSync(path.join(ROOT, d), path.join(root, d), { recursive: true, filter: (p) => !/(^|[\\/])(evals|tests)([\\/]|$)/.test(path.relative(ROOT, p)) });
  fs.mkdirSync(path.join(root, 'content', 'schema'), { recursive: true });
  fs.copyFileSync(PATHS.schema, path.join(root, 'content', 'schema', 'session.schema.json'));
  fs.mkdirSync(path.join(root, 'content', 'sessions'), { recursive: true });
  return { dir, root };
}
const cliAt = (root) => (args, env = {}) => spawnSync(process.execPath, [path.join(root, 'tools', 'content.mjs'), ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, NHIP_TODAY: '2026-10-02', ...env } });

/** Buổi nghe từ bài mẫu Part 1–4, tệp nghe thật (WAV lời nói giả có khoảng lặng) trong tai-lieu/<id>/. */
function listeningSession(root, id = '2026-10-02-nghe-part-1-3') {
  const sdir = path.join(root, 'content', 'sessions', id);
  const media = path.join(root, 'tai-lieu', id);
  fs.mkdirSync(sdir, { recursive: true });
  fs.mkdirSync(media, { recursive: true });
  const json = readJSON(path.join(PATHS.examples, '2026-10-02-vi-du-nghe-part1-4', 'session.json'));
  delete json.$schema;
  Object.assign(json, { source: 'Bài thử của test', resources: [] });
  const turns = [4.2, 5.0, 3.6, 3.8, 4.5, 2.4];
  const p3 = synth([{ dur: 0.4 }, ...turns.flatMap((d) => [{ speech: true, dur: d }, { dur: 0.6 }])], { noiseDb: -55 });
  fs.writeFileSync(path.join(media, 'p3.wav'), wavBytes(p3.samples, p3.sr));
  fs.writeFileSync(path.join(media, 'p2.wav'), wavBytes(synth([{ dur: 0.3 }, { speech: true, dur: 2.2 }, { dur: 0.7 }, { speech: true, dur: 1.4 }, { dur: 0.7 }, { speech: true, dur: 1.8 }, { dur: 0.7 }, { speech: true, dur: 1.6 }, { dur: 0.4 }]).samples, 16000));
  fs.writeFileSync(path.join(media, 'p1.wav'), wavBytes(synth([{ dur: 0.3 }, { speech: true, dur: 1.5 }, { dur: 0.6 }, { speech: true, dur: 1.5 }, { dur: 0.6 }, { speech: true, dur: 1.5 }, { dur: 0.6 }, { speech: true, dur: 1.4 }, { dur: 0.4 }]).samples, 16000));
  fs.copyFileSync(path.join(PATHS.examples, '2026-10-02-vi-du-nghe-part1-4', 'media', 'p1-q1.png'), path.join(media, 'p1.png'));
  const ex = json.exercises[0];
  ex.passages[0].audio = `tai-lieu/${id}/p3.wav`;
  Object.assign(ex.questions[0], { audio: `tai-lieu/${id}/p1.wav`, image: `tai-lieu/${id}/p1.png` });
  ex.questions[1].audio = `tai-lieu/${id}/p2.wav`;
  fs.writeFileSync(path.join(sdir, 'session.json'), JSON.stringify(json, null, 2));
  fs.writeFileSync(path.join(sdir, 'lesson.md'), 'Bài nghe thử.\n');
  return { id, file: path.join(sdir, 'session.json'), truth: p3.truth };
}

test('CLI dictation new: dựng bài từ transcript + tệp nghe (Part 1, 2 mỗi câu một bài; Part 3 theo lượt, câu), validator 0 lỗi; --dry-run; chạy lại không trùng; --tach-khoang-lang', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    const { id, file, truth } = listeningSession(root);
    const before = fs.readFileSync(file, 'utf8');
    let r = cli(['dictation', 'new', id, '--from', 'nghe-part1-3', '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Xem trước \(chưa ghi gì\): 3 bài chép/);
    assert.match(r.stdout, /ct-nghe-part1-3-3 +9 /);
    assert.equal(fs.readFileSync(file, 'utf8'), before, '--dry-run không ghi');

    r = cli(['dictation', 'new', id, '--from', 'nghe-part1-3']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /✔ Thêm 3, thay 0 bài chép chính tả/);
    assert.match(r.stdout, /nội suy theo độ dài chữ/);
    const j = readJSON(file);
    assert.deepEqual(j.dictations.map((d) => [d.id, d.source, d.media.path.split('/').pop(), d.segments.length, d.tags]), [
      ['ct-nghe-part1-3-1', 'tai-lieu', 'p1.wav', 4, ['part-1']], ['ct-nghe-part1-3-2', 'tai-lieu', 'p2.wav', 4, ['part-2']],
      ['ct-nghe-part1-3-3', 'tai-lieu', 'p3.wav', 9, ['part-3']],
    ]);
    const p3 = j.dictations[2];
    assert.deepEqual(p3.segments.slice(0, 2).map((s) => [s.speaker, s.text]), [
      ['W', 'Hi, Daniel. Did you get a chance to look at the catering quotes for the client dinner?'],
      ['M', "I did. The quote from Harbor Kitchen is the lowest, but they can't deliver before six o'clock."],
    ]);
    for (const d of j.dictations) d.segments.forEach((s, k) => { assert.ok(s.start < s.end); assert.equal(s.confidence, 0.3); if (k) assert.ok(s.start >= d.segments[k - 1].end - 1e-9); });
    assert.equal(j.dictations[1].segments[1].text, '(A) On the second floor.', 'lời thoại giữ nguyên văn (kể cả nhãn lựa chọn)');
    r = cli(['validate']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /1 buổi · 0 lỗi · 0 lưu ý/);

    // Chạy lại: đã có, không thêm bài trùng
    r = cli(['dictation', 'new', id, '--from', 'nghe-part1-3']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Thêm 0, thay 0/);
    assert.match(r.stdout, /đã có/);
    assert.equal(readJSON(file).dictations.length, 3);

    // --tach-khoang-lang (WAV đọc thẳng, không cần ffmpeg) + --overwrite: mốc theo khoảng lặng, lượt nói khớp ±0,3 s
    r = cli(['dictation', 'new', id, '--from', 'nghe-part1-3', '--tach-khoang-lang', '--overwrite'], { PATH: '' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Thêm 0, thay 3/);
    assert.match(r.stdout, /khoảng lặng \(wav\)/);
    const k = readJSON(file).dictations[2];
    const starts = k.segments.filter((s) => s.confidence === 0.7 || s === k.segments[0]).map((s) => s.start);
    for (const t of truth) assert.ok(k.segments.some((s) => Math.abs(s.start - t.start) <= 0.3), `có câu bắt đầu gần ${t.start} (${starts})`);
    assert.match(r.stdout, /câu nội suy giữa hai khoảng lặng/);
    r = cli(['validate']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('CLI dictation new: --group chia bài dài; thời lượng không đọc được thì từ chối, có --duration thì dùng; lỗi đối số rõ ràng; trùng id cần --overwrite', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    const { id, file } = listeningSession(root);
    let r = cli(['dictation', 'new', id, '--from', 'nghe-part1-3', '--group', '4', '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /ct-nghe-part1-3-3 +3 /);
    assert.match(r.stdout, /ct-nghe-part1-3-5 +3 /, '9 câu, tối đa 4 mỗi bài → 3 phần 3 câu');
    // Tệp không đọc được thời lượng
    const j = readJSON(file);
    fs.writeFileSync(path.join(root, 'tai-lieu', id, 'p3.m4a'), Buffer.from('không phải m4a'));
    j.exercises[0].passages[0].audio = `tai-lieu/${id}/p3.m4a`;
    fs.writeFileSync(file, JSON.stringify(j, null, 2));
    r = cli(['dictation', 'new', id, '--from', 'nghe-part1-3']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /không đọc được thời lượng của tai-lieu\/.*p3\.m4a.*--duration/);
    assert.equal(readJSON(file).dictations, undefined, 'lỗi thì không ghi gì');
    r = cli(['dictation', 'new', id, '--from', 'nghe-part1-3', '--duration', '27,5']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /dùng thời lượng --duration 27,5 giây/);
    const p3 = readJSON(file).dictations[2];
    assert.equal(p3.segments[p3.segments.length - 1].end, 27.5);
    // Lỗi đối số
    assert.match(cli(['dictation', 'new', id]).stderr, /Cần --from/);
    assert.match(cli(['dictation', 'new', id, '--from', 'khong-co']).stderr, /không có bài "khong-co".*bài có lời thoại: nghe-part1-3/);
    assert.match(cli(['dictation', 'new', 'sai-ma', '--from', 'x']).stderr, /Mã buổi "sai-ma" không hợp lệ/);
    assert.match(cli(['dictation', 'new', id, '--from', 'nghe-part1-3', '--group', '0']).stderr, /--group phải là số nguyên 1–50/);
    assert.match(cli(['dictation']).stderr, /Dùng: node tools\/content\.mjs dictation new/);
    // Trùng id với nội dung khác: giữ nguyên, báo cần --overwrite
    const j2 = readJSON(file);
    j2.dictations[0].segments[0].text = 'Câu người khác đã sửa.';
    fs.writeFileSync(file, JSON.stringify(j2, null, 2));
    r = cli(['dictation', 'new', id, '--from', 'nghe-part1-3', '--duration', '27.5']);
    assert.match(r.stdout, /trùng id/);
    assert.match(r.stdout, /ct-nghe-part1-3-1 đã có trong session\.json với nội dung khác: giữ nguyên/);
    assert.equal(readJSON(file).dictations[0].segments[0].text, 'Câu người khác đã sửa.');
    assert.match(cli(['help']).stdout, /dictation new <session-id> --from <exercise-id>/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('CLI dictation new: tệp MP3 + --tach-khoang-lang giải mã bằng ffmpeg', { skip: !ffmpegOk && 'máy không có ffmpeg' }, () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    const { id, file } = listeningSession(root);
    const wav = path.join(root, 'tai-lieu', id, 'p3.wav');
    const mp3 = path.join(root, 'tai-lieu', id, 'p3.mp3');
    assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '48k', mp3]).status, 0);
    const j = readJSON(file);
    j.exercises[0].passages[0].audio = `tai-lieu/${id}/p3.mp3`;
    fs.writeFileSync(file, JSON.stringify(j, null, 2));
    const r = cli(['dictation', 'new', id, '--from', 'nghe-part1-3', '--tach-khoang-lang']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /ct-nghe-part1-3-3 .*khoảng lặng \(ffmpeg\)/);
    assert.ok(fs.readdirSync(path.join(root, '.tmp', 'dictation')).some((f) => f.endsWith('.wav')), 'WAV tạm nằm trong .tmp/ (lệnh clean xoá)');
    assert.equal(cliAt(root)(['validate']).status, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('domain-loader: CLI dùng chính lõi của ứng dụng; thiếu js/ thì báo rõ', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'lib', 'dictation.mjs'), 'utf8');
  assert.match(src, /loadDomain\(/);
  assert.doesNotMatch(src, /Intl\.Segmenter|function splitSentences/, 'không chép lại bộ tách câu');
  const dir = tmpDir('nhip-loader-');
  try {
    assert.throws(() => loadDomain(undefined, { root: dir }), (e) => e instanceof LoaderError && /thiếu js\/core\/namespace\.js/.test(e.message));
    assert.throws(() => planDictations({ json: { exercises: [] }, exerciseId: 'x', root: dir }), /thiếu js\//);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- Màn hình trong vm ----------
const PAGE_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js', 'js/domain/first-session.js', 'js/domain/dictation-engine.js',
  'js/features/shared/views.js', 'js/features/session/dictation.js', 'js/features/dictation.js',
];
/** Nạp tầng core → domain → trang chép trong vm. protocol 'file:' (index.html) hoặc 'http:' (máy chủ). */
function loadPage({ protocol = 'file:', globals = {}, realStore = false, storage = null } = {}) {
  const fetched = [];
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ls = storage || new Map();
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {}, Float32Array,
    localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) },
    location: { hash: '', protocol }, fetch: (u) => { fetched.push(u); return Promise.reject(new Error('không được fetch')); }, ...globals,
  });
  for (const f of PAGE_FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const T = window.TA;
  const toasts = [];
  T.ui = { toast: (m) => toasts.push(m), announce() {}, canSpeak: () => true, confirm: async () => true };
  let st = null;
  if (!realStore) {
    st = T.store.defaults();
    T.store.get = () => st;
    T.store.update = (fn) => fn(st);
  }
  return { T, fetched, toasts, ctx, window, st: () => (realStore ? T.store.get() : st) };
}
const text = (s) => String(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const exampleDictation = () => readJSON(path.join(PATHS.examples, '2026-10-09-vi-du-chep-chinh-ta', 'session.json')).dictations[0];
function addExample(T, state) {
  const ses = T.sessions.create(state, { date: '2026-10-09', title: 'Part 3: Chép chính tả' });
  const ex = exampleDictation();
  const rec = T.dictations.add(state, {
    title: ex.title, sessionId: ses.id, source: { kind: 'content' }, contentOwned: true, media: { path: ex.media.path },
    segments: ex.segments.map((s, i) => ({ ...s, i })), summary: ex.summary, focus: ex.focus, tags: ex.tags, level: ex.level,
  });
  return { ses, rec };
}

test('Màn chép (vm, mở bằng index.html): giới thiệu → câu → kiểm tra (tô từng từ) → kết quả → sổ lỗi sai; tab buổi học, danh sách, trang chủ; không fetch', () => {
  const { T, fetched, st } = loadPage();
  const { ses, rec } = addExample(T, st());
  const page = T.registry.pages().find((p) => p.id === 'dictation');
  const c = { params: { id: rec.id }, query: {}, get state() { return st(); } };
  let out = text(page.render(c));
  assert.match(out, /Hội thoại 1: chuẩn bị sự kiện/);
  assert.match(out, /4 câu · 0\/4 câu đạt/);
  assert.match(out, /Gõ hết .*Chữ cái đầu .*Điền khuyết 25% .*Điền khuyết 50%/);
  assert.match(out, /Bắt đầu/);
  assert.match(out, /Đánh dấu câu/);
  assert.doesNotMatch(out, /Is the venue ready/, 'màn giới thiệu không lộ lời thoại');
  assert.equal(page.focus(c), false);

  const P = T.dictationPage;
  assert.ok(P.begin(rec, 'all'));
  c.query = { i: '0' };   // địa chỉ của lượt: #/dictation/:id?i=
  assert.equal(page.focus(c), true, 'đang chép: chế độ tập trung');
  out = String(page.render(c));
  assert.match(text(out), /Câu 1 \/4/);
  assert.match(out, /data-action="replay"[^>]*>.*Nghe lại <kbd>Tab<\/kbd>/s);
  assert.match(out, /Chậm 0,8× <kbd>Shift Tab<\/kbd>/);
  assert.match(out, /Lùi 2 giây <kbd>Ctrl ←<\/kbd>/);
  assert.match(out, /Kiểm tra <kbd[^>]*>Enter<\/kbd>/);
  assert.match(out, /Gợi ý <kbd>F1<\/kbd>/);
  assert.match(out, /Hiện đáp án <kbd>Ctrl →<\/kbd>/);
  assert.match(out, /spellcheck="false"/, 'ô gõ tắt kiểm tra chính tả của trình duyệt (khỏi lộ đáp án)');
  assert.doesNotMatch(text(out), /venue ready/);

  P.setTyped("is the venue reddy");
  const res = P.check(rec);
  assert.equal(res.score.typo, 1);
  out = String(page.render(c));
  assert.match(out, /class="dw dw--typo">ready<span class="dw__typed" lang="en"><span class="sr-only">, bạn gõ <\/span>reddy[\s\S]*?<\/span><span class="dw-punct">\?<\/span>/);
  assert.match(text(out), /88% từ đúng · 1 lỗi chính tả/);
  assert.match(out, /data-add-word="ready"/);
  assert.match(out, /Câu tiếp <kbd/);
  assert.deepEqual(plain(st().dictations[0].progress[0]).wrong, ['ready'], 'lưu tiến độ ngay sau khi kiểm tra');
  assert.equal(P.run.queue.length, 5, 'câu chưa đạt quay lại sau vài câu');

  P.advance();
  P.setTyped("I'm sorry"); P.check(rec);   // sai
  P.advance();
  P.setTyped('Did you call the caterer?'); P.check(rec);
  P.advance();
  P.setTyped('yes lunch is at noon'); P.check(rec);
  while (P.run.phase === 'seg') { P.advance(); if (P.run.phase !== 'seg') break; P.setTyped(T.dictation.effective(rec, rec.segments.find((s) => s.i === P.run.queue[P.run.pos].i)).text); P.check(rec); }
  out = text(page.render(c));
  assert.match(out, /Kết quả · Hội thoại 1/);
  assert.match(out, /% từ đúng 4 câu/);
  assert.match(out, /2 câu tự chép đúng 0 câu có gợi ý 0 câu đã xem đáp án/);
  assert.match(out, /Làm lại 2 câu sai/);
  assert.match(out, /Ghi vào sổ lỗi sai/);
  assert.match(out, /Từ nghe sai nhiều nhất/);
  assert.match(out, /Loại lỗi/);
  assert.doesNotMatch(out, /Đọc theo/, 'không có MediaRecorder thì ẩn Đọc theo');
  const s = P.runStats();
  assert.deepEqual([s.n, s.self, s.hinted, s.revealed], [4, 2, 0, 0]);
  assert.deepEqual(plain(s.wrong), [0, 1], 'câu chép lần đầu chưa đạt');

  // Sổ lỗi sai: bài tự luyện "Chép chính tả: …", một lỗi nghe cho mỗi câu sai (q: câu, chosen: chữ gõ, answer: câu gốc);
  // câu đã chép lại đạt trong lượt (học lại nối tiếp) được đánh dấu đã sửa
  P.logMistakes(rec);
  const ex = st().exercises.find((e) => e.title === `Chép chính tả: ${rec.title}`);
  assert.deepEqual([ex.kind, ex.scope, ex.status, ex.sessionId, ex.mistakes.length], ['self', '3', 'done', ses.id, 2]);
  const m1 = ex.mistakes.find((m) => m.dictation.i === 1);
  assert.deepEqual([m1.q, m1.chosen, m1.answer, m1.errorType, m1.fixed], ['Almost. The chairs just arrived.', "I'm sorry", 'Almost. The chairs just arrived.', 'listening', true]);
  assert.equal(ex.mistakes.find((m) => m.dictation.i === 0).chosen, 'is the venue reddy');
  assert.deepEqual(plain(P.logMistakes(rec)), { added: 0, updated: 0 }, 'bấm lần hai: không có gì mới (M31)');
  assert.equal(st().exercises.filter((e) => e.title === ex.title).length, 1, 'ghi lại thì cập nhật, không tạo bài thứ hai');
  assert.equal(ex.mistakes.length, 2);
  // Mở lại #/dictation/:id (không ?i=): về màn giới thiệu
  assert.match(text(page.render({ ...c, query: {}, state: st() })), /Chép lại từ đầu/);
  assert.equal(P.run, null);

  // Danh sách, tab buổi học, trang chủ, bảng lệnh
  assert.match(text(T.registry.pages().find((p) => p.id === 'dictations').render(c)), /Hội thoại 1: chuẩn bị sự kiện 4 câu · Âm thanh/);
  const tab = T.registry.sessionSections().find((x) => x.id === 'dictation');
  assert.deepEqual([tab.label, tab.order, tab.count(st(), ses)], ['Chép chính tả', 45, 1]);
  assert.match(text(tab.render({ state: st(), session: ses })), /Tài liệu lớp 4 câu · 4\/4 câu đạt/, 'câu sai đã chép lại đạt trong lượt (học lại nối tiếp)');
  const widget = T.registry.widgets().find((w) => w.id === 'dictation-today');
  const today = T.util.todayISO();
  assert.equal(widget.render({ state: st(), today }), '', 'mọi câu đã đạt, không có câu đến hạn: ẩn');
  assert.equal(widget.render({ state: T.store.defaults(), today }), '', 'chưa có bài chép thì ẩn');
  const fresh = T.dictations.add(st(), { title: 'Câu ví dụ của từ', segments: [{ text: 'The shipment was delayed.' }] });
  assert.match(text(widget.render({ state: st(), today })), /Chép chính tả hôm nay .*Câu ví dụ của từ 0\/1 câu đạt · chưa chép câu nào Bắt đầu/);
  T.dictations.setProgress(st(), fresh.id, 0, { score: 0.5, at: `${T.util.addDays(today, -1)}T08:00:00` });
  assert.match(text(widget.render({ state: st(), today })), /1 câu đến lượt chép lại .*Ôn ngay/);
  assert.match(String(widget.render({ state: st(), today })), new RegExp(`href="#/dictation/${fresh.id}\\?on=1"`));
  // Trang có mục điều hướng riêng; lệnh Ctrl K đi thẳng vào câu đến hạn hoặc bài dở (hai mục, hai tên)
  assert.ok(T.registry.navItems().some((x) => x.id === 'dictations' && x.nav.label === 'Chép chính tả'));
  assert.ok(T.registry.commands().some((x) => x.id === 'dictation' && x.label === 'Chép tiếp bài đang dở'));
  assert.deepEqual(fetched, [], 'mở bằng index.html: không fetch');
});

test('Màn chép (vm): chế độ chữ cái đầu và điền khuyết, gợi ý tăng dần, hiện đáp án (0 điểm, quay lại), đánh dấu câu ghi overrides không đụng text', () => {
  const { T, st } = loadPage();
  const { rec } = addExample(T, st());
  const page = T.registry.pages().find((p) => p.id === 'dictation');
  const c = { params: { id: rec.id }, query: {}, get state() { return st(); } };
  const P = T.dictationPage;
  P.begin(rec, 'all', { mode: 'first' });
  let out = text(page.render(c));
  assert.match(out, /Chữ cái đầu/);
  assert.match(out, /I• t•• v•••• r••••\?/);
  P.setTyped('itvr');
  assert.equal(P.check(rec).score.ratio, 1);
  P.advance();
  P.run.mode = 'cloze'; P.run.ratio = 0.5;
  out = String(page.render(c));
  assert.match(out, /class="dict-mask"/);
  assert.match(text(out), /Điền khuyết 50%/);
  // Gợi ý: số từ → chữ cái đầu
  P.run.hint = 1;
  assert.match(text(page.render(c)), /Gợi ý 1\/4 · 5 từ ••••••\. ••• ••••••/);
  P.run.hint = 2;
  assert.match(text(page.render(c)), /Gợi ý 2\/4 · 5 từ A•••••\. T•• c•••••/);
  // Hiện đáp án: 0 điểm, quay lại sau vài câu
  const q0 = P.run.queue.length;
  P.check(rec, { revealed: true });
  assert.match(text(page.render(c)), /Đã hiện đáp án/);
  assert.equal(st().dictations[0].progress[1].best, 0);
  assert.equal(P.run.queue.length, q0 + 1);
  // Bỏ qua: không chấm, không lưu
  P.advance();
  P.advance(true);
  assert.ok(!(rec.segments[3].i in st().dictations[0].progress) || st().dictations[0].progress[3] === undefined);
  // Đánh dấu câu: mốc mới vào overrides, chữ gốc giữ nguyên
  P.run = { id: rec.id, phase: 'mark', marks: [0.1, 1.0, 1.9, 2.8], endMark: 3.6, editing: null };
  assert.match(text(page.render(c)), /Đã đánh dấu 4 \/4 Đánh dấu câu Bấm Phát từ đầu/);
  assert.deepEqual(plain(P.marksToTimes(rec, 3.7)), [{ i: 0, start: 0.1, end: 1 }, { i: 1, start: 1, end: 1.9 }, { i: 2, start: 1.9, end: 2.8 }, { i: 3, start: 2.8, end: 3.6 }]);
  P.run.marks = [0.1, 1.5, 1.2, 2];
  assert.equal(P.marksToTimes(rec, 3.7), null, 'mốc không tăng dần thì không lưu');
  P.run.marks = [0.1, 1.0];
  assert.equal(P.marksToTimes(rec, 3.7), null, 'chưa đủ mốc');
  for (const t of [{ i: 0, start: 0.1, end: 1 }, { i: 3, start: 2.8, end: 3.6 }]) T.dictations.setOverride(st(), rec.id, t.i, t);
  T.dictations.setOverride(st(), rec.id, 2, { text: 'Did you call the caterers?' });
  const e2 = T.dictation.effective(rec, rec.segments[2]);
  assert.deepEqual([e2.text, rec.segments[2].text], ['Did you call the caterers?', 'Did you call the caterer?']);
  P.run = null;
  assert.match(text(page.render(c)), /Đánh dấu câu/);
});

test('Tab buổi học: "Tạo bài chép" từ bài nghe (gộp lời thoại trùng); index.html: mốc nội suy, không fetch; máy chủ: tách khoảng lặng bằng decodeAudioData', async () => {
  const ex = readJSON(path.join(PATHS.examples, '2026-10-02-vi-du-nghe-part1-4', 'session.json')).exercises[0];
  const p3 = synth([{ dur: 0.4 }, ...[4.2, 5.0, 3.6, 3.8, 4.5, 2.4].flatMap((d) => [{ speech: true, dur: d }, { dur: 0.6 }])]);
  for (const protocol of ['file:', 'http:']) {
    const decoded = [];
    const globals = protocol === 'http:' ? {
      fetch: async (u) => { decoded.push(u); return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }; },
      OfflineAudioContext: class { constructor(ch, len, sr) { this.sr = sr; } async decodeAudioData() { return { length: p3.samples.length, numberOfChannels: 1, sampleRate: 16000, getChannelData: () => p3.samples }; } },
    } : {};
    const { T, fetched, st } = loadPage({ protocol, globals });
    const ses = T.sessions.create(st(), { date: '2026-10-02', title: 'Nghe' });
    st().exercises.push({ ...JSON.parse(JSON.stringify(ex)), id: 'e1', sessionId: ses.id });
    const S = T.dictationSession;
    assert.equal(S.canDecode(), protocol === 'http:');
    const cands = S.candidates(st(), ses);
    assert.deepEqual(plain(cands.map((x) => [x.src.key.split('/').pop(), x.exists])), [['p1-q1.wav', false], ['p2-q7.wav', false], ['p3-hoi-thoai-1.wav', false]]);
    const tab = T.registry.sessionSections().find((x) => x.id === 'dictation');
    const html = String(tab.render({ state: st(), session: ses }));
    assert.match(text(html), /Tạo bài chép từ bài nghe/);
    assert.match(text(html), protocol === 'file:' ? /Mở bằng index\.html: mốc câu ước lượng/ : /Mốc câu đặt theo khoảng lặng/);
    const key = cands[2].src.key;
    const r = await S.createFrom(ses.id, 'e1', key, { readDuration: async () => p3.total });
    assert.ok(r.rec, r.error);
    const rec = st().dictations[0];
    assert.deepEqual([rec.source.kind, rec.media.kind, rec.media.path, rec.sessionId, rec.segments.length, plain(rec.tags)], ['file', 'audio', cands[2].src.audio, ses.id, 9, ['part-3']]);
    if (protocol === 'file:') {
      assert.equal(r.refined, false);
      assert.ok(rec.segments.every((s) => s.confidence === 0.3));
      assert.deepEqual(fetched, [], 'index.html: không fetch');
    } else {
      assert.equal(r.refined, true);
      assert.deepEqual(decoded, [cands[2].src.audio]);
      assert.ok(rec.segments.some((s) => s.confidence === 0.7));
    }
    assert.ok(rec.segments.every((s, k) => s.start < s.end && (!k || s.start >= rec.segments[k - 1].end - 1e-9)));
    assert.equal(S.candidates(st(), ses)[2].exists, true, 'đã tạo thì nút thành "Đã tạo"');
    const missing = await S.createFrom(ses.id, 'e1', key, { readDuration: async () => null });
    assert.match(missing.error, /Không mở được tệp nghe p3-hoi-thoai-1\.wav/);
  }
});

test('Trình phát: phát từ start − 0,2 s, giữ cao độ, dừng trước end 50 ms (timeupdate, hẹn giờ dự phòng); giọng máy dùng TA.speech', async () => {
  const listeners = {};
  const media = {
    tagName: 'AUDIO', paused: true, ended: false, currentTime: 0, playbackRate: 1, preservesPitch: false, remove() {}, removeAttribute() {}, load() {},
    setAttribute() {}, addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || new Set()).add(fn); },
    removeEventListener: (ev, fn) => { listeners[ev] && listeners[ev].delete(fn); },
    play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; },
  };
  const said = [];
  const { T, st } = loadPage({ globals: { document: { createElement: () => media, querySelector: () => null } } });
  T.speech = { canSpeak: () => true, say: async (t, o) => { said.push([t, o]); return { ok: true }; }, stop() {} };
  const { rec } = addExample(T, st());
  const P = T.dictationPage;
  const seg = T.dictation.effective(rec, rec.segments[2]);
  assert.equal(P.player.ensure(rec), media);
  assert.equal(media.preservesPitch, true);
  const ok = await P.player.play(seg.start - 0.2, seg.end - 0.05, 0.8);
  assert.equal(ok, true);
  assert.deepEqual([media.currentTime, media.playbackRate, media.paused], [seg.start - 0.2, 0.8, false]);
  media.currentTime = seg.end - 0.06;
  for (const fn of listeners.timeupdate) fn();
  assert.equal(media.paused, false, 'chưa tới mốc dừng');
  media.currentTime = seg.end - 0.05;
  for (const fn of [...listeners.timeupdate]) fn();
  assert.equal(media.paused, true, 'dừng trước end 50 ms');
  // Hẹn giờ dự phòng khi timeupdate thưa
  await P.player.play(0, 0.03, 1);
  media.currentTime = 0.05;
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(media.paused, true);
  P.player.dispose();
  // Giọng máy
  const tts = T.dictations.add(st(), { title: 'Câu ví dụ', segments: [{ text: 'The shipment was delayed.' }] });
  assert.equal(P.playable(tts), true);
  P.begin(tts, 'all');
  const page = T.registry.pages().find((p) => p.id === 'dictation');
  const out = String(page.render({ params: { id: tts.id }, query: {}, state: st() }));
  assert.doesNotMatch(out, /Lùi 2 giây/, 'giọng máy không có lùi 2 giây');
  assert.match(text(out), /Giọng máy|Gõ hết/);
});

test('Nghiệm thu: tiến độ tự lưu còn sau khi tải lại trang (localStorage), màn giới thiệu mời chép tiếp từ câu chưa chép', async () => {
  const storage = new Map();
  const a = loadPage({ realStore: true, storage });
  await a.T.store.init();
  let rec;
  a.T.store.update((s) => { rec = addExample(a.T, s).rec; });
  const P = a.T.dictationPage;
  P.begin(a.T.dictations.get(a.T.store.get(), rec.id), 'all');
  P.setTyped('Is the venue ready?');
  P.check(a.T.dictations.get(a.T.store.get(), rec.id));
  a.T.store.saveNow();
  await new Promise((r) => setImmediate(r));
  // Tải lại: ngữ cảnh mới, cùng localStorage
  const b = loadPage({ realStore: true, storage });
  await b.T.store.init();
  const again = b.T.dictations.get(b.T.store.get(), rec.id);
  assert.equal(again.progress[0].best, 1);
  assert.equal(again.progress[0].tries, 1);
  const page = b.T.registry.pages().find((p) => p.id === 'dictation');
  const out = text(page.render({ params: { id: rec.id }, query: {}, state: b.T.store.get() }));
  assert.match(out, /1\/4 câu đạt/);
  assert.match(out, /Tiếp tục từ câu 2/);
});

test('gy-chep-2: nút "Đọc theo câu này" chỉ sau khi chấm; không lộ câu gốc trước đó; vẽ lại không tắt mic', () => {
  const mic = { MediaRecorder: function MediaRecorder() {}, navigator: { mediaDevices: { getUserMedia() {} } } };
  const { T, st } = loadPage({ globals: mic });
  const { rec } = addExample(T, st());
  const page = T.registry.pages().find((p) => p.id === 'dictation');
  const c = { params: { id: rec.id }, query: { i: '0' }, get state() { return st(); } };
  const P = T.dictationPage;
  assert.match(text(page.render({ params: { id: rec.id }, query: {}, get state() { return st(); } })), /bạn có thể đọc theo câu đó ngay/, 'màn giới thiệu nhắc có Đọc theo từng câu');
  assert.ok(P.begin(rec, 'all'));
  // Chưa chấm: không có nút, và dù cờ bật cũng không dựng khung đọc theo (khung này có câu gốc)
  let out = String(page.render(c));
  assert.doesNotMatch(out, /shadow-one|data-shadow/);
  P.run.shadowOne = 0;
  out = String(page.render(c));
  assert.doesNotMatch(out, /data-shadow|Is the venue ready/i, 'chưa chấm thì không lộ câu gốc');
  assert.equal(P.shadowOpen(rec.id), false, 'chưa chấm: khung chưa mở');
  P.run.shadowOne = null;
  // Đã chấm: có nút, chưa bấm thì chưa có khung
  P.setTyped('is the venue ready'); P.check(rec);
  out = String(page.render(c));
  assert.match(out, /data-action="shadow-one"[^>]*aria-pressed="false"[^>]*>[\s\S]*?Đọc theo câu này/);
  assert.doesNotMatch(out, /data-shadow-rec/);
  // Bấm nút (cờ theo số câu): khung ghi âm hiện ngay dưới kết quả, và vẽ lại giữ mic
  P.run.shadowOne = P.run.queue[P.run.pos].i;
  out = String(page.render(c));
  assert.match(out, /data-shadow-rec="0"/);
  assert.match(out, /data-shadow-play="0"/);
  assert.match(out, /data-action="shadow-one"[^>]*aria-pressed="true"/);
  assert.equal(P.shadowOpen(rec.id), true, 'khung mở: vẽ lại để cập nhật nút Dừng ghi không được tắt mic');
  // Sang câu sau: khung đóng, mic phải tắt ở lần vẽ sau
  P.advance();
  assert.equal(P.run.shadowOne ?? null, null);
  assert.equal(P.shadowOpen(rec.id), false);
  // Không có MediaRecorder: không có nút
  const none = loadPage();
  const r2 = addExample(none.T, none.st());
  none.T.dictationPage.begin(r2.rec, 'all');
  none.T.dictationPage.setTyped('is the venue ready'); none.T.dictationPage.check(r2.rec);
  assert.doesNotMatch(String(none.T.registry.pages().find((p) => p.id === 'dictation').render({ params: { id: r2.rec.id }, query: { i: '0' }, get state() { return none.st(); } })), /shadow-one/);
});

test('gy-chep-3: trang chép trống có hai nút trong khung; trang chủ gợi ý chép khi có buổi nghe mà chưa có bài chép', () => {
  const { T, st } = loadPage();
  const page = T.registry.pages().find((p) => p.id === 'dictations');
  const c = { params: {}, query: {}, get state() { return st(); } };
  // Chưa có buổi nào: một nút (video, âm thanh); không nút "Lấy từ buổi học"
  let out = String(page.render(c));
  assert.match(out, /Chưa có bài chép chính tả/);
  assert.match(text(out), /Nghe từng câu rồi gõ lại\. Chép xong thì đọc theo để luyện nói\./);
  assert.match(out, /href="#\/dictation\/new"[^>]*>[\s\S]*?Có video hoặc âm thanh/);
  assert.doesNotMatch(out, /Lấy từ buổi học/);
  // Có buổi học: thêm nút sang lịch buổi học
  T.sessions.create(st(), { date: '2026-10-09', title: 'Part 3' });
  out = String(page.render(c));
  assert.match(out, /href="#\/calendar"[^>]*>[\s\S]*?Lấy từ buổi học/);

  // Widget trang chủ
  const widget = T.registry.widgets().find((w) => w.id === 'dictation-today');
  const today = T.util.todayISO();
  const s0 = T.store.defaults();
  assert.equal(widget.render({ state: s0, today }), '', 'chưa có buổi, chưa có bài chép: ẩn (như cũ)');
  const ses = T.sessions.create(s0, { date: '2026-10-09', title: 'Part 3: Nghe' });
  assert.equal(widget.render({ state: s0, today }), '', 'có buổi nhưng không có bài nghe có lời thoại: ẩn');
  const ex = T.exercises.add(s0, { title: 'Nghe', kind: 'self', scope: '3', sessionId: ses.id, total: 1 });
  ex.questions = [{ no: 1, q: 'x', transcript: 'Is the venue ready?', audio: 'tai-lieu/x/a.wav', choices: ['a', 'b'], answer: 'a' }];
  const w = String(widget.render({ state: s0, today }));
  assert.match(text(w), /Thử chép chính tả .*Nghe từng câu rồi gõ lại/);
  assert.match(w, new RegExp(`href="#/session/${ses.id}\\?tab=dictation"`));
  // Chưa qua phiên đầu (đã có bài 8 câu nhưng chưa xong): không chen vào
  T.firstSession.start(s0);
  assert.equal(widget.render({ state: s0, today }), '', 'phiên đầu chưa xong: ẩn');
  // Đã có bài chép: về hành vi cũ
  const fresh = T.dictations.add(s0, { title: 'Câu ví dụ', segments: [{ text: 'The shipment was delayed.' }] });
  assert.doesNotMatch(text(widget.render({ state: s0, today })), /Thử chép chính tả/);
  void fresh;
});

test('co rút 2 chiều mở rộng (full/first/cloze), clitic \'s, WH+\'d, LEADING_APOS, khẩu ngữ, từ mơ hồ bị từ chối', () => {
  // Chuẩn hoá ký tự nháy Unicode mới (′ và ＇)
  assert.equal(E.compare('I\u2032m here', 'I am here').score.ratio, 1);
  assert.equal(E.compare('I\uFF07m here', 'I am here').score.ratio, 1);

  // WH + 'd (would/had/did), chuẩn thiếu, LEADING_APOS, khẩu ngữ, dạng bỏ dấu nháy an toàn
  const fullPairs = [
    ["I'm ready.", 'I am ready.'], ["aren't", 'are not'],
    ["John's coming.", 'John is coming.'], ['John is coming.', "John's coming."],
    ["John's finished.", 'John has finished.'], ['John has finished.', "John's finished."],
    ["The train's late.", 'The train is late.'], ['The train is late.', "The train's late."],
    ["Daniel's", 'Daniels'],
    ["how'd", 'how did'], ["how'd", 'how would'], ["how'd", 'how had'],
    ["what'd", 'what did'], ["where'd", 'where did'], ["who'd", 'who had'], ["why'd", 'why did'], ["when'd", 'when did'],
    ["oughtn't", 'ought not'], ["daren't", 'dare not'], ["mayn't", 'may not'], ["usedn't", 'used not'],
    ["this'll", 'this will'], ["here'll", 'here will'], ["where'll", 'where will'], ["when'll", 'when will'], ["how'll", 'how will'],
    ["where're", 'where are'], ["when're", 'when are'], ["how're", 'how are'], ["why're", 'why are'], ["that're", 'that are'],
    ["there've", 'there have'], ["what've", 'what have'], ["where've", 'where have'], ["when've", 'when have'], ["how've", 'how have'], ["why've", 'why have'],
    ["ne'er", 'never'], ["e'er", 'ever'], ["o'er", 'over'],
    ["'cause", 'because'], ["'cause,", 'because'], ["'til", 'until'], ["('til)", 'until'],
    ["'em", 'them'], ["'bout", 'about'], ["'round", 'around'], ["'tis", 'it is'], ["'twas", 'it was'],
    ["c'mon", 'come on'], ['cmon', 'come on'], ['cuz', 'because'], ['outta', 'out of'],
    ['lotsa', 'lots of'], ['lotta', 'lot of'], ['cuppa', 'cup of'],
    ['coulda', 'could have'], ['woulda', 'would have'], ['shoulda', 'should have'], ['musta', 'must have'], ['mighta', 'might have'],
    ['hafta', 'have to'], ['hasta', 'has to'], ['oughta', 'ought to'], ['tryna', 'trying to'],
    ['gotcha', 'got you'], ['betcha', 'bet you'], ['whatcha', 'what are you'], ['dontcha', 'do not you'],
    ["i'ma", 'I am going to'], ['imma', 'I am going to'], ["y'know", 'you know'], ["d'you", 'do you'], ["let'em", 'let them'],
    ['ive', "I've"], ['youd', "you'd"], ['hed', "he'd"], ['theyd', "they'd"], ['whod', "who'd"],
    ['thatd', "that'd"], ['thered', "there'd"], ['whatd', "what'd"], ['whered', "where'd"], ['whend', "when'd"],
    ['howd', "how'd"], ['whyd', "why'd"], ['itll', "it'll"], ['thatll', "that'll"], ['therell', "there'll"],
    ['wholl', "who'll"], ['whatll', "what'll"], ['couldve', "could've"], ['wouldve', "would've"], ['shouldve', "should've"],
    ['mightve', "might've"], ['mustve', "must've"], ['whove', "who've"], ['heres', "here's"], ['wheres', "where's"],
    ['whens', "when's"], ['whys', "why's"], ['hows', "how's"], ['yall', "y'all"], ['maam', "ma'am"],
    ['aint', "ain't"], ['shant', "shan't"], ['mustnt', "mustn't"], ['neednt', "needn't"], ['mightnt', "mightn't"],
    ['oughtnt', "oughtn't"], ['darent', "daren't"], ['therere', "there're"], ['whatre', "what're"], ['wherere', "where're"],
  ];
  for (const [a, b] of fullPairs) {
    assert.equal(E.compare(a, b, { mode: 'full' }).score.ratio, 1, `full: ${a} ↔ ${b}`);
    assert.equal(E.compare(b, a, { mode: 'full' }).score.ratio, 1, `full ngược: ${b} ↔ ${a}`);
  }
  // Không tự khớp "trains" (không có dấu nháy) thành "train is"
  assert.ok(E.compare('The train is late.', 'The trains late.', { mode: 'full' }).score.ratio < 1);
  // Từ mơ hồ vẫn bị từ chối và không có "whore"
  for (const [ref, typed] of [["it's", 'its'], ["we'll", 'well'], ["I'll", 'ill'], ["we're", 'were'], ["he'll", 'hell'], ["she'd", 'shed'], ["she'll", 'shell'], ["we'd", 'wed'], ["I'd", 'id']]) {
    assert.ok(E.compare(ref, typed, { mode: 'full' }).score.ratio < 1, `từ mơ hồ ${typed} ↔ ${ref}`);
  }
  assert.equal(Object.prototype.hasOwnProperty.call(E.CONTRACTIONS, 'whore'), false);

  // Chế độ first: 1-đối-1, 1-đối-k, k-đối-1 chỉ khi token gõ là từ co rút thật
  for (const typed of ['ir', 'i r', 'iar', 'i a r', 'I am ready']) {
    const r = E.compare("I'm ready.", typed, { mode: 'first' });
    assert.equal(r.score.ratio, 1, `first I'm ready / ${typed}`);
    assert.ok(r.marks.every((m) => m.status === 'ok'));
  }
  for (const typed of ['tanh', 't a n h', 'They are not here']) {
    const r = E.compare("They aren't here.", typed, { mode: 'first' });
    assert.equal(r.score.ratio, 1, `first They aren't here / ${typed}`);
    assert.ok(r.marks.every((m) => m.status === 'ok'));
  }
  for (const typed of ['jc', 'jic', 'j i c', 'jhc', 'John is coming', 'John has coming']) {
    const r = E.compare("John's coming.", typed, { mode: 'first' });
    assert.equal(r.score.ratio, 1, `first John's coming / ${typed}`);
    assert.ok(r.marks.every((m) => m.status === 'ok'));
  }
  // k-đối-1: "I'm" / "aren't" / "John's" khớp dạng mở rộng, marks tô 'ok' đủ từng từ
  let rf = E.compare('I am ready.', "I'm ready", { mode: 'first' });
  assert.equal(rf.score.ratio, 1);
  assert.deepEqual(plain(rf.marks.map((m) => m.status)), ['ok', 'ok', 'ok']);
  rf = E.compare('They are not here.', "They aren't here", { mode: 'first' });
  assert.equal(rf.score.ratio, 1);
  assert.deepEqual(plain(rf.marks.map((m) => m.status)), ['ok', 'ok', 'ok', 'ok']);
  assert.ok(E.compare('They are not here.', 'tah', { mode: 'first' }).score.ratio < 1, 'không tự tha khi gõ thiếu chữ tah');
  assert.equal(E.compare('Is Monday?', 'im', { mode: 'first' }).score.ratio, 1, 'im khớp chữ cái đầu i+m');
  assert.equal(E.compare('I am', 'im', { mode: 'first' }).score.ratio, 1, 'im khớp co rút I am');

  // Chế độ cloze: gõ "I'm" khi "I" hiện sẵn + "am" bị che (hay "aren't" khi "are" hiện + "not" bị che) không sinh extras đỏ
  const findSeed = (text, wantBlank, wantGiven, ratio = 0.5) => {
    const ws = plain(E.words(text)).map((w) => w.toLowerCase().replace(/[^a-z']/g, ''));
    const bi = ws.indexOf(wantBlank), gi = ws.indexOf(wantGiven);
    for (let seed = 0; seed < 200; seed++) {
      const b = plain(E.maskForMode(text, 'cloze', ratio, seed).blanks);
      if (b.includes(bi) && !b.includes(gi)) return { seed, b };
    }
    return null;
  };
  const c1Text = 'I am happy.';
  const s1 = findSeed(c1Text, 'am', 'i', 0.5);
  assert.ok(s1, 'tìm được seed che am, giữ I');
  const ans1 = plain(E.maskForMode(c1Text, 'cloze', 0.5, s1.seed).answers).map((w) => (w.toLowerCase() === 'am' ? "I'm" : w)).join(' ');
  const r1 = plain(E.compare(c1Text, ans1, { mode: 'cloze', ratio: 0.5, seed: s1.seed }));
  assert.equal(r1.score.ratio, 1);
  assert.deepEqual(r1.extras, []);

  const c2Text = 'We are not ready.';
  const s2 = findSeed(c2Text, 'not', 'are', 0.5);
  assert.ok(s2, 'tìm được seed che not, giữ are');
  const ans2 = plain(E.maskForMode(c2Text, 'cloze', 0.5, s2.seed).answers).map((w) => (w.toLowerCase().replace(/\./g, '') === 'not' ? "aren't" : w)).join(' ');
  const r2 = plain(E.compare(c2Text, ans2, { mode: 'cloze', ratio: 0.5, seed: s2.seed }));
  assert.equal(r2.score.ratio, 1);
  assert.deepEqual(r2.extras, []);
});

test('softWordLimit & splitLong: dung sai mềm (20/21, 40 = 18+22) và tách câu dài cân đối ưu tiên dấu câu', () => {
  assert.equal(E.softWordLimit(20), 24);
  assert.equal(E.softWordLimit(22), 26);
  assert.equal(E.softWordLimit(25), 30);
  assert.equal(E.softWordLimit(35), 40);

  // 21 từ kết thúc bằng dấu chấm ở ngưỡng 20 → giữ nguyên
  const s21 = 'The regional sales manager announced yesterday that our new branch office near the central station will open early next Monday morning.';
  assert.equal(s21.split(' ').length, 21);
  assert.deepEqual(plain(E.segmentsFromTranscript(s21, { maxWords: 20 })).map((x) => x.text), [s21]);
  assert.ok(plain(E.segmentsFromTranscript(s21, { maxWords: 20, strict: true })).length >= 1);

  // 40 từ gồm câu 18 từ + câu 22 từ ở ngưỡng 20 → giữ nguyên 2 câu 18 và 22
  const a18 = 'Our engineering team finished reviewing the technical specifications for the updated mobile application earlier this morning before lunch.';
  const b22 = 'After speaking carefully with all department heads about staffing needs and budget limits, the director finally decided to postpone the launch date.';
  assert.equal(a18.split(' ').length, 18);
  assert.equal(b22.split(' ').length, 22);
  const segs40 = plain(E.segmentsFromTranscript(`${a18} ${b22}`, { maxWords: 20 }));
  assert.deepEqual(segs40.map((x) => x.text), [a18, b22]);

  // Câu dài vượt ngưỡng mềm ưu tiên ';' hơn ',' hơn liên từ
  const semi = 'Please review the attached financial summary carefully before the board meeting tomorrow; otherwise the committee will delay approving the entire annual project budget for next year.';
  const sp = plain(E.segmentsFromTranscript(semi, { maxWords: 20 }));
  assert.equal(sp.length, 2);
  assert.match(sp[0].text, /;$/);
  assert.equal(sp.map((x) => x.text).join(' '), semi);
});

test('Đọc theo (shadowing): vào thẳng từ màn giới thiệu, blind, loop, shadow-sync, compare, revokeRecordings, lỗi MediaRecorder, guard Đánh dấu câu', async () => {
  const revoked = [];
  let blobSeq = 0;
  let haltCalls = 0;
  let recThrow = false;
  let tracksStopped = 0;
  const audioCreated = [];
  class FakeURL extends URL {
    static createObjectURL() { return `blob:shadow/${++blobSeq}`; }
    static revokeObjectURL(u) { revoked.push(u); }
  }
  class FakeAudio {
    constructor(u) { this.src = u; this.paused = true; this.onended = null; this.onerror = null; audioCreated.push(this); }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  class FakeRecorder {
    constructor() { if (recThrow) throw new Error('không ghi được'); this.state = 'inactive'; this.mimeType = 'audio/webm'; }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      if (this.ondataavailable) this.ondataavailable({ data: { size: 4 } });
      if (this.onstop) this.onstop();
    }
  }
  const globals = {
    URL: FakeURL,
    Audio: FakeAudio,
    MediaRecorder: FakeRecorder,
    setInterval, clearInterval,
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() { tracksStopped += 1; } }] }) } },
    document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null },
  };
  const { T, st, toasts } = loadPage({ globals });
  const { rec } = addExample(T, st());
  const P = T.dictationPage;
  const origHalt = P.player.halt.bind(P.player);
  P.player.halt = () => { haltCalls += 1; return origHalt(); };
  const page = T.registry.pages().find((p) => p.id === 'dictation');

  const handlers = [], cleanups = [];
  let guardFn = null;
  let rerenders = 0;
  const ctx = {
    params: { id: rec.id }, query: {}, get state() { return st(); },
    on(ev, sel, fn, opts) { handlers.push({ ev, sel, fn, opts }); },
    cleanup(fn) { cleanups.push(fn); },
    guard(fn) { guardFn = fn; },
    rerender() { rerenders += 1; },
    setQuery(q) { ctx.query = { ...ctx.query, ...q }; },
    navigate() {},
    fire(ev, sel, el = {}) {
      const h = handlers.find((x) => x.ev === ev && x.sel === sel);
      assert.ok(h, `thiếu handler ${ev} ${sel}`);
      return h.fn({ target: el, preventDefault() {} }, el);
    },
  };
  const fakeRoot = { querySelector: () => null, querySelectorAll: () => [] };
  try {
  // ?on=1 không tự begin khi bài không playable
  const unplayable = T.dictations.add(st(), { title: 'Không phát được', source: { kind: 'file' }, media: { kind: 'audio' }, segments: [{ text: 'Hello world.' }] });
  page.render({ params: { id: unplayable.id }, query: { on: '1' }, state: st() });
  assert.equal(P.run, null);

  // Intro có nút Đọc theo và vào thẳng phase: 'shadow'
  const introHtml = String(page.render(ctx));
  assert.match(introHtml, /data-action="shadow-start"/);
  page.mount(fakeRoot, ctx);
  ctx.fire('click', '[data-action="shadow-start"]');
  assert.equal(P.run.phase, 'shadow');
  assert.equal(page.focus(ctx), true);
  assert.equal(P.shadowOpen(rec.id), true);

  // Mount shadowScreen: kiểm blind, loop, view, sync không halt player
  handlers.length = 0;
  page.mount(fakeRoot, ctx);
  let htmlOut = String(page.render(ctx));
  assert.match(htmlOut, /data-shadow-rec="0"[^>]*aria-pressed="false"/);
  assert.match(htmlOut, /data-shadow-sync="0"/);
  ctx.fire('click', '[data-shadow-blind]');
  assert.equal(P.run.shadowBlind, true);
  htmlOut = String(page.render(ctx));
  assert.match(htmlOut, /data-shadow-blind[^>]*aria-pressed="true"/);
  assert.doesNotMatch(htmlOut, /Is the venue ready/);
  ctx.fire('click', '[data-shadow-blind]');
  assert.equal(P.run.shadowBlind, false);
  ctx.fire('click', '[data-shadow-loop]');
  assert.equal(P.run.shadowLoop, true);
  assert.match(String(page.render(ctx)), /data-shadow-loop[^>]*aria-pressed="true"/);
  ctx.fire('click', '[data-shadow-loop]');
  assert.equal(P.run.shadowLoop, false);

  // shadow-sync không gọi player.halt() khi bắt đầu ghi âm
  const haltsBefore = haltCalls;
  await ctx.fire('click', '[data-shadow-sync]', { dataset: { shadowSync: '0' } });
  assert.equal(P.run.recording, 0);
  assert.equal(P.run.recMode, 'sync');
  assert.equal(haltCalls, haltsBefore, 'shadow-sync không được gọi player.halt()');
  // Dừng ghi -> lưu blob URL vào run.recordings[0]
  await ctx.fire('click', '[data-shadow-rec]', { dataset: { shadowRec: '0' } });
  assert.equal(P.run.recording, null);
  assert.ok(P.run.recordings[0]);
  assert.match(String(page.render(ctx)), /data-shadow-compare="0"/);

  // Lỗi khởi tạo MediaRecorder: dừng tracks, báo toast, không treo
  recThrow = true;
  const stoppedBefore = tracksStopped;
  await ctx.fire('click', '[data-shadow-rec]', { dataset: { shadowRec: '0' } });
  assert.equal(tracksStopped, stoppedBefore + 1);
  assert.equal(P.run.recording, null);
  assert.ok(toasts.some((m) => /trình ghi âm|mic/i.test(m)));
  recThrow = false;

  // Nghe bản ghi rồi onended cleanup
  ctx.fire('click', '[data-shadow-listen]', { dataset: { shadowListen: '0' } });
  assert.equal(P.run.listening, 0);
  audioCreated.at(-1).onended();
  assert.equal(P.run.listening, null);

  // Compare: dừng sau khi test unmount/revokeRecordings
  const url0 = P.run.recordings[0];
  page.unmount();
  assert.ok(revoked.includes(url0), 'unmount phải revoke bản ghi');
  assert.equal(P.run, null);

  // begin() revoke bản ghi cũ
  P.run = { id: rec.id, phase: 'done', recordings: { 0: 'blob:old/1' } };
  P.begin(rec, 'all');
  assert.ok(revoked.includes('blob:old/1'));

  // mountMark guard khi run.marks.length > 0
  P.run = { id: rec.id, phase: 'mark', marks: [0.5], endMark: null, editing: null };
  handlers.length = 0; guardFn = null;
  page.mount(fakeRoot, ctx);
  assert.ok(guardFn && guardFn(), 'mountMark phải bật guard khi có mốc chưa lưu');
  P.run.marks = [];
  assert.equal(guardFn(), '');
  page.unmount();
  assert.ok(rerenders >= 1);
  } finally {
    page.unmount();
  }
});
