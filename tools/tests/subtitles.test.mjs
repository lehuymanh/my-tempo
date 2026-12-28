/**
 * Bộ phân tích phụ đề TA.subtitles (js/domain/subtitles.js): bảng mã, từng định dạng, nhận dạng, dọn cue,
 * tách câu, nhóm, độ khó, dán lời thoại, WebVTT. Nạp qua tools/lib/domain-loader.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/content.mjs';
import { loadDomain, plain, SUBTITLE_FILES } from '../lib/domain-loader.mjs';

const TA = loadDomain(SUBTITLE_FILES);
const S = TA.subtitles;
const enc = (s) => new TextEncoder().encode(s);
const P = (text, format, opts) => plain(S.parse(text, format, opts));
const texts = (cues) => cues.map((c) => c.text);
/** [bắt đầu, kết thúc] của từng cue, làm tròn cho dễ so. */
const times = (cues) => cues.map((c) => [c.start, c.end]);
const seg = (cues, opts) => plain(S.toSentences(S.clean(P(cues.text, cues.format), opts), opts));
const approx = (a, b, eps = 0.002, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} ≠ ${b}`);

// ---------- Bảng mã ----------
test('decode: 0x93 0x48 0x69 0x94 là “Hi” (bảng riêng 32 mục cho 0x80–0x9F; TextDecoder của Node 22.13+ bỏ lặng các byte này)', () => {
  const r = plain(S.decode(new Uint8Array([0x93, 0x48, 0x69, 0x94])));
  assert.deepEqual(r, { text: '“Hi”', encoding: 'windows-1252', bom: false });
  // đủ 32 mục: ký tự đúng với đặc tả WHATWG (năm byte không gán cho ký tự điều khiển cùng số)
  const high = [...Array(32)].map((_, k) => 0x80 + k);
  const out = S.decode(new Uint8Array(high)).text;
  assert.equal(out, '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ');
  assert.equal(S.decode(new Uint8Array([0xe9, 0xa0, 0xff, 0xa9])).text, 'é ÿ©', '0xA0–0xFF như Latin-1');
  // Ghi chú về lỗi của Node (22.13+, 20.18.3+, sửa ở 25.4): TextDecoder('windows-1252') cho ký tự điều khiển U+0093, U+0094 thay vì ngoặc kép cong
  // (hoặc bỏ mất, tuỳ bản). Bản đã sửa cho “Hi”. Chỉ ghi nhận: mã của Nhịp không phụ thuộc vào TextDecoder.
  const node = new TextDecoder('windows-1252').decode(new Uint8Array([0x93, 0x48, 0x69, 0x94]));
  assert.ok(['“Hi”', 'Hi', '\u0093Hi\u0094'].includes(node), `TextDecoder: ${JSON.stringify(node)}`);
});

test('decode: BOM UTF-8, UTF-16 LE, UTF-16 BE thắng mọi suy đoán; UTF-16 không BOM nhận qua byte NUL (kể cả chữ Latinh thuần)', () => {
  const utf8 = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Xin chào “quý” vị', 'utf8')]);
  assert.deepEqual(plain(S.decode(utf8)), { text: 'Xin chào “quý” vị', encoding: 'utf-8', bom: true });
  assert.deepEqual(plain(S.decode(Buffer.from('Xin chào, tôi là Nam', 'utf8'))), { text: 'Xin chào, tôi là Nam', encoding: 'utf-8', bom: false });
  const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Hello “world” 😀', 'utf16le')]);
  assert.deepEqual(plain(S.decode(le)), { text: 'Hello “world” 😀', encoding: 'utf-16le', bom: true });
  const be = Buffer.from('Hello “world”', 'utf16le').swap16();
  assert.deepEqual(plain(S.decode(Buffer.concat([Buffer.from([0xfe, 0xff]), be]))), { text: 'Hello “world”', encoding: 'utf-16be', bom: true });
  // không BOM: ASCII thuần qua được UTF-8 nghiêm (NUL hợp lệ) nên phải xét NUL trước
  assert.deepEqual(plain(S.decode(Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nHi\n', 'utf16le'))), { text: '1\n00:00:01,000 --> 00:00:02,000\nHi\n', encoding: 'utf-16le', bom: false });
  assert.deepEqual(plain(S.decode(Buffer.from('Hello there, friend', 'utf16le').swap16())), { text: 'Hello there, friend', encoding: 'utf-16be', bom: false });
  assert.equal(S.decode(Buffer.from('Xin chào', 'utf16le')).encoding, 'utf-16le');
  assert.deepEqual(plain(S.decode(new Uint8Array(0))), { text: '', encoding: 'utf-8', bom: false });
  // byte lạ không phải UTF-8 hợp lệ → windows-1252, không ném lỗi, không mất ký tự
  assert.deepEqual(plain(S.decode(Buffer.from([0x63, 0x61, 0x66, 0xe9]))), { text: 'café', encoding: 'windows-1252', bom: false });
  // ép bảng mã (người học chọn lại); có BOM thì BOM thắng; tên lạ báo lỗi có mã
  assert.equal(S.decode(Buffer.from([0x63, 0x61, 0x66, 0xe9]), { encoding: 'latin1' }).text, 'café');
  assert.equal(S.decode(utf8, { encoding: 'windows-1252' }).encoding, 'utf-8');
  assert.throws(() => S.decode(utf8.subarray(3), { encoding: 'koi8-r' }), (e) => e.code === 'ENCODING');
  // ArrayBuffer, Uint8Array con trỏ giữa vùng đệm (Buffer của Node), mảng số
  const ab = Buffer.from('abc', 'utf8').buffer.slice(0, 0);
  assert.equal(S.decode(ab).text, '');
  assert.equal(S.decode(Buffer.from('xyz')).text, 'xyz');
  assert.equal(S.decode([104, 105]).text, 'hi');
  assert.throws(() => S.decode('chuỗi'), (e) => e.code === 'BYTES');
});

test('decode: UTF-8 nghiêm khớp TextDecoder("utf-8", { fatal: true }) trên 4.000 dãy byte ngẫu nhiên (hợp lệ, dạng dài thừa, nửa thay thế, cắt cụt)', () => {
  let a = 12345;
  const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const samples = [];
  const pools = [[0x41, 0x7f], [0xc2, 0xc3, 0xe0, 0xa0, 0xed, 0x9f, 0xa0, 0xbf, 0x80, 0xf0, 0x90, 0xf4, 0x8f, 0xf5, 0xc0, 0xc1, 0xff, 0xfe, 0xe2, 0x82, 0xac, 0xf0, 0x9f, 0x98, 0x80]];
  for (let k = 0; k < 4000; k++) {
    const pool = pools[k % 2];
    const len = 1 + Math.floor(rnd() * 6);
    samples.push(Uint8Array.from({ length: len }, () => pool[Math.floor(rnd() * pool.length)]));
  }
  // chuỗi hợp lệ thật: mọi vùng mã
  for (const s of ['é', '€', '😀', '߿', 'ࠀ', '￿', '\u{10ffff}', 'aé€😀z']) samples.push(Uint8Array.from(Buffer.from(s)));
  let valid = 0, invalid = 0;
  for (const b of samples) {
    let want = null;
    try { want = strict.decode(b); } catch { want = null; }
    const got = S.decode(b);
    if (want == null) { invalid += 1; assert.equal(got.encoding, 'windows-1252', `byte ${[...b].map((x) => x.toString(16))}`); } else {
      valid += 1;
      assert.ok(got.text === want && (got.encoding === 'utf-8' || [...b].every((x) => x < 0x80)), `byte ${[...b].map((x) => x.toString(16))}`);
    }
  }
  assert.ok(valid > 500 && invalid > 500, `${valid} hợp lệ, ${invalid} sai`);
});

// ---------- Từng định dạng ----------
test('SRT: {\\an8}, thẻ font, CRLF, số thứ tự lệch, giờ 1 chữ số, dấu chấm, phần nghìn 1–4 chữ số, thiếu dòng trống, thẻ không đóng; không giải mã thực thể', () => {
  const src = '﻿1\r\n00:00:01,000 --> 00:00:03,500 X1:100 X2:200 Y1:300 Y2:400\r\n{\\an8}<font color="#ff0000">Hello,</font> <i>world</i>.\r\nSecond line <b>bold</b>\r\n\r\n'
    + '7\r\n0:00:04.5 --> 0:00:06.25\r\nOne digit hour, dot separators.\r\n\r\n'
    + '-3\r\n00:00:07,2 --> 00:00:08,75\r\nR&amp;D at AT&T <u>unclosed\r\n00:00:09,000 --> 00:00:10,000\r\nNo blank line before me.\r\n'
    + '11\r\n00:00:10,0004 --> 00:00:11,5\r\nNumber index glued\r\n';
  const cues = P(src, 'srt');
  assert.deepEqual(texts(cues), ['Hello, world. Second line bold', 'One digit hour, dot separators.', 'R&amp;D at AT&T unclosed', 'No blank line before me.', 'Number index glued']);
  assert.equal(cues[0].raw, 'Hello, world.\nSecond line bold', 'raw giữ xuống dòng');
  assert.deepEqual(times(cues), [[1, 3.5], [4.5, 6.25], [7.2, 8.75], [9, 10], [10, 11.5]]);
  assert.deepEqual(cues.map((c) => c.n), [0, 1, 2, 3, 4]);
  // CR đơn lẻ và LF lẫn nhau
  assert.deepEqual(texts(P('1\r00:00:01,000 --> 00:00:02,000\rA\r\r2\n00:00:02,000 --> 00:00:03,000\nB\n', 'srt')), ['A', 'B']);
  // thiếu dòng trống cuối, cue rỗng bị bỏ
  assert.deepEqual(texts(P('1\n00:00:01,000 --> 00:00:02,000\nA\n\n2\n00:00:02,000 --> 00:00:03,000\n\n3\n00:00:03,000 --> 00:00:04,000\nC', 'srt')), ['A', 'C']);
  assert.deepEqual(texts(P('{\\an1}{\\pos(10,20)}Chỉ vị trí kiểu ASS', 'srt')), [], 'không có mốc thời gian: không có cue');
});

test('WebVTT: NOTE, STYLE, REGION, định danh, cài đặt, <v>, <c>, <i>, thực thể, giờ tuỳ chọn, mốc từng từ <00:00:05.500>, rubi', () => {
  const src = 'WEBVTT - tiêu đề\nKind: captions\nLanguage: en\n\nNOTE đây là ghi chú\nnhiều dòng\n\nSTYLE\n::cue { color: lime }\n\nREGION\nid:fred width:40%\n\n'
    + 'intro-id\n00:00:01.000 --> 00:00:03.000 align:start position:10% line:90%\n<v Fred>Hello &amp; welcome, <c.yellow>everyone</c>&nbsp;here.</v>\n\n'
    + '00:03.500 --> 00:05.000\n<i>Short form</i> with no hours &lt;tag&gt; &lrm;ok\n\n'
    + '00:00:05.000 --> 00:00:08.000\nNever<00:00:05.500> gonna<00:00:06.000> give<00:00:06.500> you<00:00:07.000> up\n\n'
    + '01:02:03.250 --> 01:02:04.000\n<ruby>漢<rt>han</rt></ruby> kanji\n';
  const cues = P(src, 'vtt');
  assert.equal(cues.length, 4, 'NOTE, STYLE, REGION không thành cue');
  assert.deepEqual(texts(cues), ['Hello & welcome, everyone here.', 'Short form with no hours <tag> ok', 'Never gonna give you up', '漢 kanji']);
  assert.equal(cues[0].speaker, 'Fred');
  assert.equal(cues[0].words, undefined, 'không có thẻ mốc thì không có mốc từng từ');
  assert.deepEqual(times(cues), [[1, 3], [3.5, 5], [5, 8], [3723.25, 3724]]);
  assert.deepEqual(cues[2].words.map((w) => [w.w, w.t, w.e]), [['Never', 5, 5.5], ['gonna', 5.5, 6], ['give', 6, 6.5], ['you', 6.5, 7], ['up', 7, 8]]);
  // nhiều giọng trong một cue: dấu riêng cho clean tách lượt (không thành "từ")
  const multi = P('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Ann>Hi there.</v> <v Bob>Hello!</v>\n', 'vtt');
  assert.equal(multi[0].speaker, undefined);
  const cleaned = plain(S.clean(multi));
  assert.deepEqual(cleaned.map((c) => [c.speaker, c.text]), [['Ann', 'Hi there.'], ['Bob', 'Hello!']]);
  // VTT thiếu dòng WEBVTT (dán): vẫn nhận ra
  assert.equal(S.fromPaste('00:01.000 --> 00:02.000\nHi there\n').format, 'vtt');
});

test('ASS/SSA: đọc dòng Format (thứ tự cột tuỳ ý), Name là người nói, \\N, \\k âm tiết, bỏ khối {\\…}, Comment:, hình vẽ \\p1, dấu phẩy trong chữ', () => {
  const ass = '[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname\nStyle: Default,Arial\n\n[Events]\n'
    + 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n'
    + 'Dialogue: 0,0:00:01.00,0:00:03.50,Default,Anna,0,0,0,,{\\i1}Hello, there{\\i0}\\Nsecond line\n'
    + 'Comment: 0,0:00:02.00,0:00:03.00,Default,,0,0,0,,không phải lời thoại\n'
    + 'Dialogue: 0,0:00:04.00,0:00:06.00,Default,,0,0,0,,{\\k50}Hel{\\k50}lo {\\k100}world\n'
    + 'Dialogue: 0,0:00:06.00,0:00:07.00,Default,,0,0,0,,{\\p1}m 0 0 l 100 0 100 100{\\p0}\n'
    + 'Dialogue: 1,0:00:08.00,0:00:09.00,Default,,0,0,0,,a\\hb\\nc\n';
  const cues = P(ass, 'ass');
  assert.deepEqual(texts(cues), ['Hello, there second line', 'Hello world', 'a b c']);
  assert.equal(cues[0].raw, 'Hello, there\nsecond line');
  assert.equal(cues[0].speaker, 'Anna');
  assert.deepEqual(times(cues), [[1, 3.5], [4, 6], [8, 9]]);
  // \k: thời lượng âm tiết tính bằng phần trăm giây; "Hel"+"lo" là một từ, mốc của "Hel"
  assert.deepEqual(cues[1].words.map((w) => [w.w, w.t, w.e]), [['Hello', 4, 5], ['world', 5, 6]]);
  // SSA cũ: cột Marked thay Layer, Format đổi thứ tự cột
  const ssa = '[Script Info]\nScriptType: v4.00\n[Events]\nFormat: Marked, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: Marked=0,0:00:01.00,0:00:02.00,*Default,Bob,0000,0000,0000,,SSA, line\n';
  assert.deepEqual(P(ssa, 'ssa').map((c) => [c.text, c.speaker]), [['SSA, line', 'Bob']]);
  const reorder = '[Events]\nFormat: Start, End, Text, Style\nDialogue: 0:00:01.00,0:00:02.00,Chữ đứng trước, Default\n';
  assert.equal(P(reorder, 'ass')[0].text, 'Chữ đứng trước', 'cột Text nằm giữa Format: lấy đúng cột, không giả định Text là cột cuối');
});

test('TTML/DFXP: đồng hồ, giây thập phân, bù s|ms|f|t, hh:mm:ss:ff theo ttp:frameRate, dur, begin của <div> cộng dồn, <br/>, span có begin', () => {
  const tt = (head, body) => `<?xml version="1.0" encoding="utf-8"?><tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" xmlns:tts="http://www.w3.org/ns/ttml#styling" xml:lang="en" ${head}><head><styling><style xml:id="s1" tts:color="white"/></styling></head><body><div>${body}</div></body></tt>`;
  // đồng hồ và bù
  let cues = P(tt('', '<p begin="00:00:01.500" end="00:00:03.000" style="s1">Clock <span tts:fontStyle="italic">times</span><br/>here</p>'
    + '<p begin="4.25s" dur="1.5s">Offset seconds &amp; dur</p><p begin="6500ms" end="7s">Milliseconds</p><p begin="0.5m" end="0.55m">Minutes</p>'), 'ttml');
  assert.deepEqual(texts(cues), ['Clock times here', 'Offset seconds & dur', 'Milliseconds', 'Minutes']);
  assert.equal(cues[0].raw, 'Clock times\nhere');
  assert.deepEqual(times(cues), [[1.5, 3], [4.25, 5.75], [6.5, 7], [30, 33]]);
  // khung hình: f = khung/giây; hh:mm:ss:ff theo ttp:frameRate × multiplier
  cues = P(tt('ttp:frameRate="25"', '<p begin="50f" end="100f">Frames</p><p begin="00:00:04:12" end="00:00:05:00">Smpte</p>'), 'ttml');
  assert.deepEqual(times(cues), [[2, 4], [4.48, 5]]);
  cues = P(tt('ttp:frameRate="30" ttp:frameRateMultiplier="1000 1001"', '<p begin="30f" end="60f">NTSC</p>'), 'ttml');
  approx(cues[0].start, 30 / (30 * 1000 / 1001), 0.001);
  // không ghi frameRate: 30 khung/giây; tick: ttp:tickRate
  assert.deepEqual(times(P(tt('', '<p begin="30f" end="60f">No rate</p>'), 'ttml')), [[1, 2]]);
  assert.deepEqual(times(P(tt('ttp:tickRate="10000000"', '<p begin="10000000t" end="25000000t">Ticks</p>'), 'ttml')), [[1, 2.5]]);
  assert.deepEqual(times(P(tt('ttp:tickRate="1000"', '<p begin="1500t" end="2500t">Tick rate 1000</p>'), 'ttml')), [[1.5, 2.5]]);
  // begin của <div> cha cộng dồn cho p con (time container par)
  const nested = '<?xml version="1.0"?><tt xmlns="http://www.w3.org/ns/ttml"><body><div begin="00:01:00.000"><p begin="00:00:01.000" end="00:00:02.000">A</p><div begin="10s"><p begin="1s" end="3s">B</p></div></div></body></tt>';
  assert.deepEqual(times(P(nested, 'ttml')), [[61, 62], [71, 73]]);
  // span có begin: mốc từng từ (tính từ begin của p)
  const spans = tt('', '<p begin="10s" end="14s"><span begin="0s">One</span> <span begin="1s">two</span> <span begin="2.5s">three</span></p>');
  const w = P(spans, 'ttml')[0].words;
  assert.deepEqual(w.map((x) => [x.w, x.t]), [['One', 10], ['two', 11], ['three', 12.5]]);
  // EBU-TT-D (không tiền tố tts, đồng hồ hh:mm:ss.fraction) và p thiếu end, dur
  const ebu = '<tt:tt xmlns:tt="http://www.w3.org/ns/ttml" ttp:timeBase="media" xmlns:ttp="http://www.w3.org/ns/ttml#parameter"><tt:body><tt:div><tt:p begin="00:00:01.040" end="00:00:02.000">EBU</tt:p><tt:p begin="00:00:03.000">Không end</tt:p></tt:div></tt:body></tt:tt>';
  const e = P(ebu, 'ttml');
  assert.deepEqual(texts(e), ['EBU', 'Không end']);
  assert.deepEqual(e[0].start, 1.04);
  assert.ok(e[1].end > e[1].start);
  assert.throws(() => P('<root/>', 'ttml'), (er) => er.code === 'FORMAT');
});

test('SBV (YouTube): giờ 1 chữ số, [br], không số thứ tự', () => {
  const sbv = '0:00:00.599,0:00:04.160\n>> ALICE: Hi everyone[br]welcome\n\n0:00:04.160,0:00:06.000\nSecond cue\n\n1:02:03.5,1:02:04.0\nHour\n';
  const cues = P(sbv, 'sbv');
  assert.deepEqual(texts(cues), ['>> ALICE: Hi everyone welcome', 'Second cue', 'Hour']);
  assert.deepEqual(times(cues), [[0.599, 4.16], [4.16, 6], [3723.5, 3724]]);
  assert.equal(S.detect(enc(sbv), 'x.sbv').format, 'sbv');
});

test('YouTube json3: bỏ sự kiện cửa sổ (wWinId), tOffsetMs là mốc từng từ, acAsrConf là độ tin cậy, aAppend nối tiếp, seg chỉ có xuống dòng bị bỏ', () => {
  const j = {
    wireMagic: 'pb3',
    events: [
      { tStartMs: 0, dDurationMs: 100000, id: 1, wpWinPosId: 1, wsWinStyleId: 1 },
      { tStartMs: 1000, dDurationMs: 4000, wWinId: 1 },
      { tStartMs: 1000, dDurationMs: 3000, wWinId: 1, segs: [{ utf8: 'hello', acAsrConf: 255 }, { utf8: ' and', tOffsetMs: 400, acAsrConf: 204 }, { utf8: ' welcome', tOffsetMs: 800, acAsrConf: 102 }] },
      { tStartMs: 4000, dDurationMs: 50, wWinId: 1, aAppend: 1, segs: [{ utf8: '\n' }] },
      { tStartMs: 4050, dDurationMs: 2000, wWinId: 1, segs: [{ utf8: 'to' }, { utf8: ' our', tOffsetMs: 300 }, { utf8: ' show', tOffsetMs: 700 }] },
      { tStartMs: 6000, dDurationMs: 1000, aAppend: 1, segs: [{ utf8: ' tonight', tOffsetMs: 100, acAsrConf: 255 }] },
      { tStartMs: 8000, dDurationMs: 500, segs: [{ utf8: '\n' }] },
      { tStartMs: 9000, dDurationMs: 1000, segs: [{ utf8: 'Plain event here' }] },
    ],
  };
  const cues = P(JSON.stringify(j), 'json3');
  assert.deepEqual(texts(cues), ['hello and welcome', 'to our show tonight', 'Plain event here']);
  assert.deepEqual(times(cues), [[1, 4], [4.05, 7], [9, 10]]);
  assert.deepEqual(cues[0].words.map((w) => [w.w, w.t, w.p]), [['hello', 1, 1], ['and', 1.4, 0.8], ['welcome', 1.8, 0.4]]);
  assert.deepEqual(cues[1].words.map((w) => [w.w, w.t]), [['to', 4.05], ['our', 4.35], ['show', 4.75], ['tonight', 6.1]], 'aAppend: tStartMs riêng của sự kiện nối tiếp');
  assert.equal(cues[2].words, undefined, 'một seg không có tOffsetMs: không có mốc từng từ');
  assert.equal(S.detect(enc(JSON.stringify(j)), 'a.json').format, 'json3');
});

test('YouTube srv1 (chữ thoát HTML hai lần) và srv3 (<p t d> với <s t ac> mốc từng từ)', () => {
  const srv1 = '<?xml version="1.0" encoding="utf-8" ?><transcript><text start="0.5" dur="2.3">don&amp;#39;t say &amp;quot;hi&amp;quot; &amp;amp; go</text><text start="3" dur="1.5">Second</text></transcript>';
  const c1 = P(srv1, 'srv1');
  assert.deepEqual(texts(c1), ['don\'t say "hi" & go', 'Second']);
  assert.deepEqual(times(c1), [[0.5, 2.8], [3, 4.5]]);
  assert.equal(S.detect(enc(srv1), 'a.xml').format, 'srv1');
  const srv3 = '<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body><p t="1000" d="3000" w="1"><s ac="0">hello</s><s t="500" ac="250"> big</s><s t="1500" ac="255"> world</s></p><p t="4000" d="500" a="1">\n</p><p t="4500" d="2000">Plain text &amp; more</p></body></timedtext>';
  const c3 = P(srv3, 'srv3');
  assert.deepEqual(texts(c3), ['hello big world', 'Plain text & more']);
  assert.deepEqual(times(c3), [[1, 4], [4.5, 6.5]]);
  assert.deepEqual(c3[0].words.map((w) => [w.w, w.t, Math.round(w.p * 100) / 100]), [['hello', 1, 0], ['big', 1.5, 0.98], ['world', 2.5, 1]]);
  assert.equal(S.detect(enc(srv3), 'a.xml').format, 'srv3');
});

test('Whisper JSON (words, avg_logprob, no_speech_prob), WhisperX (từ thiếu mốc nội suy), whisper.cpp JSON (offsets, tokens)', () => {
  const w = {
    text: 'Hello world. 2026 is here.', language: 'en',
    segments: [
      { id: 0, start: 0, end: 2, text: ' Hello world.', avg_logprob: -0.1, no_speech_prob: 0.01, words: [{ word: ' Hello', start: 0, end: 0.6, probability: 0.99 }, { word: ' world.', start: 0.7, end: 1.5, probability: 0.9 }] },
      { id: 1, start: 5, end: 6, text: ' Thanks for watching!', avg_logprob: -2.5, no_speech_prob: 0.9 },
    ],
  };
  const c = P(JSON.stringify(w), 'whisper');
  assert.deepEqual(texts(c), ['Hello world.', 'Thanks for watching!']);
  assert.deepEqual(c[0].words.map((x) => [x.w, x.t, x.e, x.p]), [['Hello', 0, 0.6, 0.99], ['world.', 0.7, 1.5, 0.9]]);
  approx(c[0].p, Math.exp(-0.1), 0.001);
  assert.equal(c[1].noSpeech, 0.9, 'no_speech_prob cao: ghi nhận');
  assert.equal(S.detect(enc(JSON.stringify(w)), 'a.json').format, 'whisper');
  // WhisperX: số, dấu thiếu mốc
  const wx = { segments: [{ start: 0, end: 4, text: 'In 2026 we grew.', words: [{ word: 'In', start: 0, end: 0.4, score: 0.9 }, { word: '2026' }, { word: 'we', start: 2, end: 2.3, score: 0.8 }, { word: 'grew.', start: 2.4, end: 3, score: 0.95 }] }], word_segments: [] };
  const x = P(JSON.stringify(wx), 'whisperx');
  assert.deepEqual(x[0].words.map((y) => [y.w, y.t]), [['In', 0], ['2026', 1], ['we', 2], ['grew.', 2.4]]);
  assert.equal(S.detect(enc(JSON.stringify(wx)), 'a.json').format, 'whisperx');
  // whisper.cpp
  const cpp = {
    systeminfo: 'x', model: {}, params: {}, result: { language: 'en' },
    transcription: [
      { timestamps: { from: '00:00:00,000', to: '00:00:02,500' }, offsets: { from: 0, to: 2500 }, text: ' And so, my fellow', tokens: [{ text: '[_BEG_]', offsets: { from: 0, to: 0 }, p: 1 }, { text: ' And', offsets: { from: 0, to: 500 }, p: 0.9 }, { text: ' so,', offsets: { from: 500, to: 900 }, p: 0.8 }, { text: ' my', offsets: { from: 900, to: 1200 }, p: 0.7 }, { text: ' fel', offsets: { from: 1200, to: 1500 }, p: 0.6 }, { text: 'low', offsets: { from: 1500, to: 2500 }, p: 0.6 }] },
      { timestamps: { from: '00:00:03,000', to: '00:00:04,000' }, text: ' Americans.' },
    ],
  };
  const k = P(JSON.stringify(cpp), 'whispercpp');
  assert.deepEqual(texts(k), ['And so, my fellow', 'Americans.']);
  assert.deepEqual(k[0].words.map((y) => [y.w, y.t]), [['And', 0], ['so,', 0.5], ['my', 0.9], ['fellow', 1.2]]);
  assert.deepEqual(times(k), [[0, 2.5], [3, 4]]);
  assert.equal(S.detect(enc(JSON.stringify(cpp)), 'a.json').format, 'whispercpp');
  assert.throws(() => P('{ không phải json', 'whisper'), (e) => e.code === 'JSON');
});

test('LRC và LRC mở rộng: nhiều mốc một dòng, [offset:] (dương nghĩa là sớm hơn → trừ), dòng rỗng kết thúc cue, mốc từng từ <mm:ss.xx>', () => {
  const lrc = '[ti:Bài thử]\n[by:whisper.cpp]\n[offset:+500]\n[00:01.00]First line\n[00:03.50][00:10.00]Chorus line\n[00:05.00]\n[00:06.00] <00:06.00>En<00:06.20>hanced <00:06.80>words\n[00:12.00]Last one\n';
  const c = P(lrc, 'lrc');
  assert.deepEqual(texts(c), ['First line', 'Chorus line', 'Enhanced words', 'Chorus line', 'Last one']);
  assert.deepEqual(times(c), [[0.5, 3], [3, 4.5], [5.5, 9.5], [9.5, 11.5], [11.5, 13.5]]);
  assert.deepEqual(c[2].words.map((w) => [w.w, w.t]), [['Enhanced', 5.5], ['words', 6.3]]);
  assert.equal(S.detect(enc(lrc), 'a.lrc').format, 'lrc');
  assert.deepEqual(times(P('[00:01.000]a\n[00:02]b\n', 'lrc')), [[1, 2], [2, 4]]);
});

test('SAMI: SYNC Start không ngoặc kép, nhiều lớp ngôn ngữ (ưu tiên tiếng Anh), &nbsp; xoá phụ đề, thực thể, thẻ không đóng; mốc cuối là SYNC sau', () => {
  const smi = '<SAMI><HEAD><TITLE>x</TITLE><STYLE TYPE="text/css"><!-- P { margin-left:8pt } .KRCC { lang: ko-KR } .ENUSCC { lang: en-US } --></STYLE></HEAD><BODY>\n'
    + '<SYNC Start=1000><P Class=KRCC>안녕하세요<P Class=ENUSCC>Hello<br>there &amp; welcome\n'
    + '<SYNC Start=3000><P Class=KRCC>&nbsp;<P Class=ENUSCC>&nbsp;\n'
    + '<sync start="5000"><p class="ENUSCC">Second <i>line</i>\n'
    + '<SYNC Start=7500><P Class=ENUSCC>Third\n</BODY></SAMI>';
  const c = P(smi, 'sami');
  assert.deepEqual(texts(c), ['Hello there & welcome', 'Second line', 'Third']);
  assert.equal(c[0].raw, 'Hello\nthere & welcome');
  assert.deepEqual(times(c), [[1, 3], [5, 7.5], [7.5, 9.5]]);
  assert.equal(S.detect(enc(smi), 'a.smi').format, 'sami');
});

test('MicroDVD: theo khung hình, fps ở dòng đầu {1}{1}23.976 hoặc tuỳ chọn; mã {y:i}, {c:$..}, |; thiếu fps báo NEED_FPS', () => {
  const sub = '{1}{1}25\n{25}{75}{y:i}Hello|world\n{100}{150}{c:$0000ff}{f:Arial}Second line\n{200}{}Open end\n';
  const d = S.detect(enc(sub), 'a.sub');
  assert.deepEqual([d.format, d.fps, d.needFps], ['microdvd', 25, undefined]);
  const c = P(sub, 'microdvd');
  assert.deepEqual(texts(c), ['Hello world', 'Second line', 'Open end']);
  assert.equal(c[0].raw, 'Hello\nworld');
  assert.deepEqual(times(c).slice(0, 2), [[1, 3], [4, 6]]);
  // không ghi fps: cần opts.fps
  const noFps = '{25}{75}Hello\n{100}{150}World\n';
  const nd = S.detect(enc(noFps), 'a.sub');
  assert.deepEqual([nd.format, nd.needFps], ['microdvd', true]);
  assert.throws(() => S.parse(noFps, 'microdvd'), (e) => e.code === 'NEED_FPS');
  assert.throws(() => S.load(enc(noFps), 'a.sub'), (e) => e.code === 'NEED_FPS');
  assert.deepEqual(times(P(noFps, 'microdvd', { fps: 23.976 })).map((t) => t.map((x) => Math.round(x * 100) / 100)), [[1.04, 3.13], [4.17, 6.26]]);
  assert.equal(S.load(enc(noFps), 'a.sub', { fps: 25 }).cues[0].end, 3);
});

test('Chữ thường không mốc: mỗi dòng một cue không có start, end; ytpaste và text là nhãn của fromPaste', () => {
  const c = P('Hello there.\n\nHow are you today?\n', 'text');
  assert.deepEqual(c.map((x) => [x.text, x.start, x.end]), [['Hello there.', null, null], ['How are you today?', null, null]]);
  assert.equal(S.detect(enc('chỉ là chữ thường\nkhông mốc'), 'bai.txt').format, 'text');
  assert.equal(S.detect(enc('xin chào'), 'x.bin').format, 'text');
});

test('detect: chữ ký thắng đuôi tệp; bảng mã và nhãn; tệp nhị phân, tệp trống bị từ chối với lý do', () => {
  const srt = '1\n00:00:01,000 --> 00:00:02,000\nHi\n';
  let d = S.detect(enc(srt), 'phu-de.vtt');
  assert.deepEqual([d.format, d.encoding, d.bom, d.encodingLabel, d.label], ['srt', 'utf-8', false, 'UTF-8', 'SubRip (.srt)']);
  assert.equal(S.detect(enc(`﻿${srt}`), 'x').bom, true);
  assert.equal(S.detect(Buffer.from(srt, 'utf16le'), 'x.srt').format, 'srt');
  assert.equal(S.detect(Buffer.from(srt, 'utf16le'), 'x.srt').encoding, 'utf-16le');
  assert.equal(S.detect(enc('WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n'), 'x.txt').format, 'vtt');
  assert.equal(S.detect(enc('[Script Info]\nTitle: x\n[Events]\n'), 'x.txt').format, 'ass');
  assert.equal(S.detect(enc('<?xml version="1.0"?><tt xmlns="http://www.w3.org/ns/ttml"><body/></tt>'), 'x.xml').format, 'ttml');
  assert.equal(S.detect(enc('<?xml version="1.0"?><tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ttp:frameRate="24"><body/></tt>'), 'x.xml').fps, 24);
  d = S.detect(Buffer.from([0x00, 0x00, 0x01, 0xba, 0x44, 0x00, 0x04, 0x00, 0x04, 0x01, 0x00, 0x00, 0x03, 0xf8, 0x00, 0x00, 0x01, 0xbd, 0x07, 0xec, 0x81, 0x00, 0x10, 0x20]), 'x.sub');
  assert.equal(d.format, null);
  assert.match(d.reason, /nhị phân/);
  assert.equal(S.detect(enc('   \n  '), 'x.srt').format, null);
  assert.throws(() => S.load(enc('   '), 'x.srt'), (e) => e.code === 'FORMAT');
  assert.equal(S.detect(enc('chữ không mốc'), 'x.srt').format, 'text', '.srt không có mốc: đọc như chữ thường, kèm lý do');
  assert.match(S.detect(enc('chữ không mốc'), 'x.srt').reason, /không thấy mốc thời gian/);
  // load: nhận dạng + phân tích + dịch mốc
  const l = S.load(enc(srt), 'x.srt', { offset: -0.4 });
  assert.deepEqual([l.format, l.cues[0].start, l.cues[0].end], ['srt', 0.6, 1.6]);
  assert.equal(S.load(enc(srt), 'x.srt', { offset: -5 }).cues[0].start, 0, 'mốc không xuống dưới 0');
  assert.equal(S.load(enc('{"a": 1}'), 'x.json', { format: 'srt' }).format, 'srt', 'ép định dạng');
});

// ---------- clean ----------
const YT_VTT = [
  'WEBVTT', 'Kind: captions', 'Language: en', '',
  '00:00:00.160 --> 00:00:03.270 align:start position:0%', ' ', 'hello<00:00:00.640><c> and</c><00:00:00.800><c> welcome</c><00:00:01.040><c> to</c>', '',
  '00:00:03.270 --> 00:00:03.280 align:start position:0%', 'hello and welcome to', ' ', '',
  '00:00:03.280 --> 00:00:05.670 align:start position:0%', 'hello and welcome to', 'this<00:00:03.600><c> video</c><00:00:03.919><c> about</c>', '',
  '00:00:05.670 --> 00:00:05.680 align:start position:0%', 'this video about', ' ', '',
  '00:00:05.680 --> 00:00:08.469 align:start position:0%', 'this video about', 'something<00:00:06.160><c> else</c><00:00:06.400><c> entirely.</c>', '',
  '00:00:08.469 --> 00:00:08.479 align:start position:0%', 'something else entirely.', ' ', '',
].join('\n');

test('clean: cue "cuộn" của phụ đề tự động YouTube (dòng 2 lặp thành dòng 1, cue ma 10 ms, dòng chỉ có khoảng trắng) → mỗi dòng một lần, mốc từng từ còn nguyên', () => {
  const cues = P(YT_VTT, 'vtt');
  assert.equal(cues.length, 6);
  const c = S.clean(cues);
  assert.deepEqual(plain(c.map((x) => [x.start, x.end, x.text])), [[0.16, 3.27, 'hello and welcome to'], [3.28, 5.67, 'this video about'], [5.68, 8.469, 'something else entirely.']]);
  assert.deepEqual(plain(c.stats), { ...plain(c.stats), rolling: true, rollingDropped: 3, input: 6, output: 3 });
  // mốc từng từ của dòng mới giữ nguyên, không lẫn mốc của dòng lặp
  assert.deepEqual(plain(c[1].words).map((w) => [w.w, w.t, w.l]), [['this', 3.28, 0], ['video', 3.6, 0], ['about', 3.919, 0]]);
  assert.deepEqual(plain(c[2].words).map((w) => [w.w, w.t]), [['something', 5.68], ['else', 6.16], ['entirely.', 6.4]]);
  // cả ba cue là một câu (không dấu câu giữa chừng, các cue liền nhau), mốc từng từ nên độ tin cậy 1; cueFrom, cueTo là chỉ số trong tệp
  const segs = plain(S.toSentences(c));
  assert.deepEqual(segs.map((s) => [s.text, s.start, s.end, s.confidence, s.cueFrom, s.cueTo]), [['hello and welcome to this video about something else entirely.', 0.16, 8.469, 1, 0, 4]]);
  assert.equal(S.analyze(cues).stats.rolling, true);
  // tệp bình thường (hai dòng lặp ngẫu nhiên, không có mẫu cuộn) thì không bị khử
  const normal = P('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nA\nB\n\n00:00:02.000 --> 00:00:03.000\nB\nC\n\n00:00:05.000 --> 00:00:06.000\nD\nE\n', 'vtt');
  const n = S.clean(normal);
  assert.equal(n.stats.rolling, false, 'một lần trùng chưa đủ để coi là cuộn');
  assert.equal(n.length, 3);
  // tắt khử cuộn bằng tuỳ chọn
  assert.equal(S.clean(cues, { rolling: false, dedupe: false, minCue: 0 }).stats.rolling, false);
});

test('clean: cue chồng lấn (cắt end của cue trước, cờ overlap khi quá 0,1 s), cùng lúc bắt đầu thì gộp lời, cue lộn xộn được xếp lại, end ≤ start được ước lượng', () => {
  const src = '1\n00:00:00,000 --> 00:00:05,000\nFirst part of the story goes here today.\n\n2\n00:00:03,000 --> 00:00:08,000\nSecond part continues right after that.\n\n'
    + '3\n00:00:07,950 --> 00:00:09,000\nTiny overlap cue stays quiet okay.\n';
  const c = S.clean(P(src, 'srt'));
  assert.deepEqual(plain(c).map((x) => [x.start, x.end, x.text, x.flags]), [
    [0, 3, 'First part of the story goes here today.', undefined],
    [3, 7.95, 'Second part continues right after that.', ['overlap']],
    [7.95, 9, 'Tiny overlap cue stays quiet okay.', undefined],
  ]);
  assert.deepEqual(plain(c.stats.flags), [{ type: 'overlap', n: 1, with: 0, seconds: 2, at: 3 }], 'chồng lấn 0,05 s chỉ cắt, không báo');
  assert.equal(c.stats.overlaps, 1);
  assert.equal(c.stats.unsorted, false);
  // cue lộn xộn (WebVTT cho phép): xếp theo mốc bắt đầu, n giữ thứ tự trong tệp
  const un = S.clean(P('WEBVTT\n\n00:00:05.000 --> 00:00:08.000\nSecond cue here today\n\n00:00:01.000 --> 00:00:04.000\nFirst cue here today\n', 'vtt'));
  assert.deepEqual(plain(un).map((x) => [x.text, x.n]), [['First cue here today', 1], ['Second cue here today', 0]]);
  assert.equal(un.stats.unsorted, true);
  // hai cue bắt đầu cùng lúc (hai người nói đồng thời): gộp lời thành một cue
  const same = S.clean(P('1\n00:00:01,000 --> 00:00:04,000\nHello there my friend\n\n2\n00:00:01,000 --> 00:00:03,000\nlook at this\n', 'srt'));
  assert.deepEqual(plain(same).map((x) => [x.start, x.end, x.text, x.flags]), [[1, 4, 'Hello there my friend look at this', ['overlap']]]);
  // end ≤ start: ước theo độ dài chữ, không quá mốc bắt đầu của cue kế
  const bad = S.clean(P('1\n00:00:01,000 --> 00:00:01,000\nZero length cue text here\n\n2\n00:00:02,000 --> 00:00:04,000\nNext one\n', 'srt'));
  assert.deepEqual(plain(bad).map((x) => [x.start, x.end, x.flags]), [[1, 2, ['badtime']], [2, 4, undefined]]);
  assert.equal(bad.stats.fixedEnd, 1);
  // đầu vào không bị sửa
  const input = P('1\n00:00:00,000 --> 00:00:05,000\nA long first cue\n\n2\n00:00:03,000 --> 00:00:08,000\nSecond cue overlaps\n', 'srt');
  const before = JSON.stringify(input);
  S.clean(input);
  assert.equal(JSON.stringify(input), before);
});

test('clean: thẻ âm thanh [music] (laughs) ♪…♪ bỏ nhưng giữ cờ; [inaudible]; cue chỉ có thẻ bị bỏ; (ngoặc thường) giữ; tắt được', () => {
  const src = '1\n00:00:01,000 --> 00:00:02,000\n[MUSIC]\n\n2\n00:00:02,000 --> 00:00:04,000\n(laughs) Okay, that was funny to me.\n\n3\n00:00:04,000 --> 00:00:05,000\n♪ la la la ♪\n\n'
    + '4\n00:00:05,500 --> 00:00:08,000\n[inaudible] we need to review the budget (by the way) today.\n\n5\n00:00:08,000 --> 00:00:10,000\n[Phone ringing] Please answer it now.\n\n6\n00:00:10,000 --> 00:00:12,000\n(sighs)\n';
  const c = S.clean(P(src, 'srt'));
  assert.deepEqual(plain(c).map((x) => [x.text, x.flags]), [
    ['Okay, that was funny to me.', ['sound']],
    ['we need to review the budget (by the way) today.', ['inaudible']],
    ['Please answer it now.', ['sound']],
  ]);
  assert.equal(c.stats.emptied, 3);
  assert.equal(c.stats.sound, 6);
  const segs = plain(S.toSentences(c));
  assert.deepEqual(segs.map((s) => s.flags), [undefined, ['inaudible'], undefined], 'cờ inaudible đi theo câu; "sound" chỉ là thông tin');
  // tắt: giữ nguyên chữ, kể cả khi tách câu (không mất chữ vì bộ tách câu coi [..] là thẻ âm thanh)
  const keep = S.clean(P(src, 'srt'), { dropSound: false });
  assert.equal(keep[1].text, '(laughs) Okay, that was funny to me.');
  const ks = plain(S.toSentences(keep));
  assert.ok(ks.some((s) => s.text.includes('[inaudible] we need')), JSON.stringify(ks.map((s) => s.text)));
  assert.ok(ks.some((s) => s.text.includes('[Phone ringing] Please answer')));
});

test('clean: người nói từ JOHN:, [JOHN], W:, <v>, Name của ASS, ">>", "- " (cue nhiều lượt chia thời gian theo số chữ), nhãn Title-case lặp ≥ 3 lần; "Note:" không phải người nói', () => {
  const src = '1\n00:00:00,000 --> 00:00:03,000\nJOHN: Hello there, how are you today?\n\n2\n00:00:03,000 --> 00:00:05,000\nI hope you are well.\n\n3\n00:00:05,000 --> 00:00:08,000\n[MARY] I am fine, thank you very much.\n\n'
    + '4\n00:00:08,000 --> 00:00:12,000\n- Are you coming?\n- Yes, I am.\n\n5\n00:00:12,000 --> 00:00:15,000\n>> Next speaker begins right here.\n\n6\n00:00:15,000 --> 00:00:18,000\nNote: this is not a speaker label at all.\n\n'
    + '7\n00:00:18,000 --> 00:00:20,000\nW: Is the venue ready?\n\n8\n00:00:20,000 --> 00:00:22,000\nMom: Dinner is ready now.\n\n9\n00:00:22,000 --> 00:00:24,000\nMom: Wash your hands first.\n\n10\n00:00:24,000 --> 00:00:26,000\nMom: Then come and sit down.\n';
  const c = plain(S.clean(P(src, 'srt')));
  assert.deepEqual(c.map((x) => [x.speaker, x.turn, x.text]), [
    ['JOHN', true, 'Hello there, how are you today?'],
    ['JOHN', undefined, 'I hope you are well.'],      // cue không nhãn kế thừa người nói
    ['MARY', true, 'I am fine, thank you very much.'],
    [undefined, true, 'Are you coming?'],
    [undefined, true, 'Yes, I am.'],
    [undefined, true, 'Next speaker begins right here.'],
    [undefined, undefined, 'Note: this is not a speaker label at all.'],
    ['W', true, 'Is the venue ready?'],
    ['Mom', true, 'Dinner is ready now.'],
    ['Mom', true, 'Wash your hands first.'],
    ['Mom', true, 'Then come and sit down.'],
  ]);
  // cue "- A\n- B" tách thành hai cue, chia thời gian theo số chữ (16 : 11 ký tự), cùng chỉ số n
  approx(c[3].end, 8 + (4 * 16) / 27);
  assert.equal(c[4].start, c[3].end);
  assert.equal(c[4].end, 12);
  assert.deepEqual([c[3].n, c[4].n], [3, 3]);
  // cue nhiều lượt giữ tách đúng trong tách câu: mỗi lượt một câu, đổi người nói là ranh giới
  const segs = plain(S.toSentences(S.clean(P(src, 'srt')), { minWords: 3 }));
  assert.deepEqual(segs.map((s) => [s.speaker, s.text]).slice(0, 4), [
    ['JOHN', 'Hello there, how are you today?'], ['JOHN', 'I hope you are well.'], ['MARY', 'I am fine, thank you very much.'], [undefined, 'Are you coming?'],
  ]);
  // tắt tách lượt: giữ nguyên nhãn trong chữ
  const raw = S.clean(P(src, 'srt'), { speakers: false });
  assert.equal(raw[0].text, 'JOHN: Hello there, how are you today?');
  assert.equal(raw[0].speaker, undefined);
  // VTT <v>, ASS Name: nhãn có sẵn
  assert.deepEqual(plain(S.clean(P('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Esme>Hi there everyone.</v>\n\n00:00:03.000 --> 00:00:05.000\n<v Roger Bingham>Good morning to you.\n', 'vtt'))).map((x) => [x.speaker, x.text]), [['Esme', 'Hi there everyone.'], ['Roger Bingham', 'Good morning to you.']]);
});

test('clean: cue ngắn hơn 0,3 s gộp vào cue kề cùng người nói; cue trùng chữ liền kề gộp; dòng dàn chữ ASS (Style Sign, Effect Banner, hình vẽ) bị bỏ', () => {
  const c = S.clean(P('1\n00:00:00,000 --> 00:00:02,000\nWe should leave\n\n2\n00:00:02,000 --> 00:00:02,100\nnow\n\n3\n00:00:02,200 --> 00:00:04,000\nbefore the rain starts.\n\n4\n00:00:04,000 --> 00:00:06,000\nbefore the rain starts.\n', 'srt'));
  assert.deepEqual(plain(c).map((x) => [x.start, x.end, x.text, x.n, x.nTo]), [[0, 2.1, 'We should leave now', 0, 1], [2.2, 6, 'before the rain starts.', 2, undefined]]);
  assert.equal(c.stats.merged, 1);
  assert.equal(c.stats.duplicates, 1);
  // cue ngắn nhưng khác người nói thì giữ riêng
  const sp = S.clean(P('1\n00:00:00,000 --> 00:00:02,000\nJOHN: We should leave now.\n\n2\n00:00:02,000 --> 00:00:02,100\nMARY: Why?\n', 'srt'));
  assert.equal(sp.length, 2);
  const ass = '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n'
    + 'Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Spoken dialogue line here.\n'
    + 'Dialogue: 0,0:00:03.00,0:00:05.00,Signs,,0,0,0,,{\\an8}SHOP OPEN\n'
    + 'Dialogue: 0,0:00:05.00,0:00:07.00,Default,,0,0,0,Banner;20;0;80,Scrolling credits text\n'
    + 'Dialogue: 0,0:00:08.00,0:00:10.00,OP Romaji,,0,0,0,,la la la song text\n';
  const a = S.clean(P(ass, 'ass'));
  assert.deepEqual(texts(plain(a)), ['Spoken dialogue line here.']);
  assert.equal(a.stats.signs, 3);
  assert.equal(S.clean(P(ass, 'ass'), { dropSigns: false }).length, 4);
});

// ---------- toSentences ----------
test('toSentences: câu vắt qua 3 cue; hai câu trong một cue (nội suy theo ký tự); viết tắt "Mr. Smith" không tách; nguyên văn giữ nháy cong, dấu ba chấm', () => {
  const srt = (rows) => rows.map(([a, b, t], i) => `${i + 1}\n${stamp(a)} --> ${stamp(b)}\n${t}\n`).join('\n');
  const stamp = (t) => `00:${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(3).replace('.', ',').padStart(6, '0')}`;
  // 3 cue một câu
  let s = seg({ format: 'srt', text: srt([[0, 2, 'The company announced that it will'], [2, 4, 'open three new offices across'], [4, 6, 'Asia next year.']]) });
  assert.deepEqual(s.map((x) => [x.text, x.start, x.end, x.cueFrom, x.cueTo, x.confidence]), [['The company announced that it will open three new offices across Asia next year.', 0, 6, 0, 2, 0.7]]);
  // hai câu một cue
  s = seg({ format: 'srt', text: srt([[0, 6, 'Please take a seat. The meeting starts soon.']]) });
  assert.deepEqual(s.map((x) => x.text), ['Please take a seat.', 'The meeting starts soon.']);
  approx(s[0].end, (6 * 19) / 44);
  approx(s[1].start, (6 * 20) / 44);
  assert.equal(s[1].end, 6);
  assert.ok(s.every((x) => x.cueFrom === 0 && x.cueTo === 0 && x.confidence === 0.7));
  // viết tắt
  s = seg({ format: 'srt', text: srt([[0, 5, 'Mr. Smith will arrive at five o\'clock today. Dr. Kim will join him later.']]) });
  assert.deepEqual(s.map((x) => x.text), ['Mr. Smith will arrive at five o\'clock today.', 'Dr. Kim will join him later.']);
  // nguyên văn: nháy cong, dấu ba chấm, gạch ngang dài không bị chuẩn hoá (chuẩn hoá chỉ để chấm)
  const verbatim = '“Hello,” she said — it’s fine… Really? Yes, it’s “fine”.';
  s = seg({ format: 'srt', text: srt([[0, 6, verbatim]]) });
  assert.equal(s.map((x) => x.text).join(' '), verbatim);
});

test('toSentences: khoảng trống > 1 s kết thúc câu dù chưa có dấu; đổi người nói là ranh giới; ghép câu dưới 3 từ cùng lượt; bỏ câu dưới 3 từ khác lượt (dropped); minWords: 0 giữ', () => {
  const gap = seg({ format: 'srt', text: '1\n00:00:00,000 --> 00:00:02,000\nwe waited at the station\n\n2\n00:00:03,500 --> 00:00:05,000\nthen the train arrived\n\n3\n00:00:05,200 --> 00:00:07,000\nwith all of our bags\n' });
  assert.deepEqual(gap.map((x) => [x.text, x.start, x.end]), [['we waited at the station', 0, 2], ['then the train arrived with all of our bags', 3.5, 7]]);
  // ghép câu ngắn cùng lượt
  const merged = seg({ format: 'srt', text: '1\n00:00:00,000 --> 00:00:04,000\nOkay. Let\'s begin the meeting.\n' });
  assert.deepEqual(merged.map((x) => x.text), ['Okay. Let\'s begin the meeting.']);
  // khác lượt: không ghép; câu 1 từ bị bỏ, báo trong dropped
  const turns = S.toSentences(S.clean(P('1\n00:00:00,000 --> 00:00:03,000\nJOHN: Hello there everyone, welcome.\n\n2\n00:00:03,000 --> 00:00:04,000\nMARY: Yes.\n\n3\n00:00:04,000 --> 00:00:07,000\nJOHN: Let us start the meeting now.\n', 'srt')));
  assert.deepEqual(plain(turns).map((x) => [x.speaker, x.text]), [['JOHN', 'Hello there everyone, welcome.'], ['JOHN', 'Let us start the meeting now.']]);
  assert.deepEqual(plain(turns.dropped), [{ text: 'Yes.', start: 3, end: 4, reason: 'short' }]);
  assert.deepEqual(plain(S.toSentences(S.clean(P('1\n00:00:00,000 --> 00:00:03,000\nJOHN: Hello there everyone, welcome.\n\n2\n00:00:03,000 --> 00:00:04,000\nMARY: Yes.\n', 'srt')), { minWords: 0 })).map((x) => x.text), ['Hello there everyone, welcome.', 'Yes.']);
  assert.deepEqual(plain(S.toSentences(S.clean(P('1\n00:00:00,000 --> 00:00:03,000\nJOHN: Hello there everyone, welcome.\n\n2\n00:00:03,000 --> 00:00:04,000\nMARY: Yes, okay then.\n', 'srt')), { minWords: 4 })).map((x) => x.text), ['Hello there everyone, welcome.']);
});

test('toSentences { byCue: true }: mỗi cue một câu (không ghép cue, không tách câu trong cue); vẫn bỏ câu dưới minWords; mốc theo cue', () => {
  const srt = '1\n00:00:00,000 --> 00:00:02,000\nThe company announced that it will\n\n2\n00:00:02,000 --> 00:00:04,000\nopen three new offices across\n\n3\n00:00:04,000 --> 00:00:06,000\nAsia next year. We are excited.\n\n4\n00:00:08,000 --> 00:00:09,000\nYes.\n';
  const cues = S.clean(P(srt, 'srt'));
  const merged = plain(S.toSentences(cues));
  assert.deepEqual(merged.map((x) => x.text), ['The company announced that it will open three new offices across Asia next year.', 'We are excited.']);
  const byCue = S.toSentences(cues, { byCue: true });
  assert.deepEqual(plain(byCue).map((x) => [x.text, x.start, x.end, x.cueFrom, x.cueTo]), [
    ['The company announced that it will', 0, 2, 0, 0], ['open three new offices across', 2, 4, 1, 1], ['Asia next year. We are excited.', 4, 6, 2, 2],
  ]);
  assert.deepEqual(plain(byCue.dropped).map((x) => [x.text, x.reason]), [['Yes.', 'short']]);
  assert.deepEqual(plain(S.toSentences(cues, { byCue: true, minWords: 0 })).map((x) => x.text).slice(-1), ['Yes.']);
  // analyze chuyển tuỳ chọn qua cả ba nơi dùng
  assert.equal(plain(S.analyze(P(srt, 'srt'), { byCue: true })).segments.length, 3);
  assert.equal(plain(S.analyze(P(srt, 'srt'))).segments.length, 2);
});

test('toSentences: câu dài hơn 12 s hoặc 25 từ tách ở dấu phẩy, liên từ gần giữa; phụ đề không dấu câu tách ở ranh giới cue; mọi câu ≤ 25 từ và ≤ 12 s; không mất chữ', () => {
  const clause = 'the quarterly report shows that regional sales increased by twelve percent, while operating costs remained stable across all of our offices and warehouses in Asia, and the finance team is very happy about the final results';
  const one = seg({ format: 'srt', text: `1\n00:00:00,000 --> 00:00:09,000\n${clause}.\n` });
  assert.ok(one.length >= 2, JSON.stringify(one.map((x) => x.text)));
  assert.equal(one.map((x) => x.text).join(' '), `${clause}.`);
  for (const x of one) assert.ok(x.text.split(' ').length <= 25, x.text);
  // chậm: ít từ nhưng dài hơn 12 s
  const slow = seg({ format: 'srt', text: '1\n00:00:00,000 --> 00:00:20,000\nWe will meet at the main office tomorrow morning, and then we will drive to the airport together.\n' });
  assert.ok(slow.length >= 2 && slow.every((x) => x.end - x.start <= 12 + 1e-6), JSON.stringify(slow.map((x) => [x.text, x.start, x.end])));
  // 60 từ không dấu câu (phụ đề tự động), 12 cue liền nhau 5 s: không còn câu nào quá 12 s hay 25 từ; tách ở ranh giới cue
  const words = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima'.split(' ');
  const rows = words.map((w, i) => {
    const text = [0, 1, 2, 3, 4].map((k) => `${w}${k}`).join(' ');
    return [i * 5, (i + 1) * 5, text];
  });
  const stampOf = (t) => `00:${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')},000`;
  const raw = rows.map(([a, b, t], i) => `${i + 1}\n${stampOf(a)} --> ${stampOf(b)}\n${t}\n`).join('\n');
  const auto = seg({ format: 'srt', text: raw });
  assert.ok(auto.length >= 5, `${auto.length} câu`);
  assert.ok(auto.every((x) => x.text.split(' ').length <= 25 && x.end - x.start <= 12 + 1e-6), JSON.stringify(auto.map((x) => [x.text.split(' ').length, x.end - x.start])));
  assert.equal(auto.map((x) => x.text).join(' '), rows.map((r) => r[2]).join(' '), 'không mất chữ');
  assert.ok(auto.every((x, k) => !k || x.start >= auto[k - 1].end - 1e-9), 'mốc không chồng lấn');
  // văn bản rất dài không có chỗ tách nào cũng không vượt 400 ký tự (giới hạn của schema)
  const blob = Array.from({ length: 80 }, (_, k) => `word${k}`).join(' ');
  const hard = seg({ format: 'srt', text: `1\n00:00:00,000 --> 00:00:30,000\n${blob}\n` });
  assert.ok(hard.length >= 2 && hard.every((x) => x.text.length <= 400 && x.text.split(' ').length <= 40), JSON.stringify(hard.map((x) => x.text.length)));
  assert.equal(hard.map((x) => x.text).join(' '), blob);
  // tắt tách câu dài
  const noSplit = seg({ format: 'srt', text: `1\n00:00:00,000 --> 00:00:09,000\n${clause}.\n` }, { split: false });
  assert.equal(noSplit.length, 1);
});

test('toSentences: confidence 1 (mốc từng từ) · 0,7 (theo cue, nội suy) · 0,4 (câu vắt qua cue có khoảng trống, cờ gap) · độ tin cậy nhận dạng thấp hơn thì lấy giá trị đó; cờ long, slow, nonenglish, overlap', () => {
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nHello<00:00:01.500> there<00:00:02.000> my<00:00:02.500> dear<00:00:03.000> friend.\n';
  assert.deepEqual(seg({ format: 'vtt', text: vtt }).map((x) => [x.confidence, x.start, x.end]), [[1, 1, 4]]);
  assert.equal(seg({ format: 'srt', text: '1\n00:00:01,000 --> 00:00:04,000\nHello there my dear friend.\n' })[0].confidence, 0.7);
  const g = seg({ format: 'srt', text: '1\n00:00:00,000 --> 00:00:02,000\nWe went to the store\n\n2\n00:00:02,600 --> 00:00:04,000\nto buy some bread.\n' });
  assert.deepEqual(g.map((x) => [x.text, x.confidence, x.flags]), [['We went to the store to buy some bread.', 0.4, ['gap']]]);
  // tin cậy nhận dạng (Whisper words.probability): lấy giá trị thấp hơn
  const w = JSON.stringify({ segments: [{ start: 0, end: 2.5, text: 'Hello there my friend.', words: [{ word: 'Hello', start: 0, end: 0.5, probability: 0.4 }, { word: ' there', start: 0.5, end: 1, probability: 0.3 }, { word: ' my', start: 1, end: 1.5, probability: 0.5 }, { word: ' friend.', start: 1.5, end: 2.5, probability: 0.4 }] }] });
  assert.deepEqual(seg({ format: 'whisper', text: w }).map((x) => [x.confidence, x.flags]), [[0.4, ['lowconf']]]);
  // dài, rút gọn, không phải tiếng Anh
  const long = seg({ format: 'srt', text: `1\n00:00:00,000 --> 00:00:30,000\n${Array.from({ length: 24 }, (_, k) => `w${k}`).join(' ')}.\n` }, { split: false, maxWords: 99 });
  assert.deepEqual(long[0].flags, ['long', 'slow']);
  const es = seg({ format: 'srt', text: '1\n00:00:00,000 --> 00:00:04,000\nMe gusta mucho esta canción de la banda.\n\n2\n00:00:04,000 --> 00:00:07,000\nTôi không biết là cô ấy có đến không.\n\n3\n00:00:07,000 --> 00:00:10,000\nThis is plain English and it should not be flagged.\n' });
  assert.deepEqual(es.map((x) => x.flags), [['nonenglish'], ['nonenglish'], undefined]);
  assert.equal(S.foreign('这是一个中文句子需要识别出来'), true);
  assert.equal(S.foreign('Quarterly revenue increased significantly'), false, 'câu ngắn, ít từ chức năng: không báo nhầm');
  // cờ chồng lấn đi theo câu
  const ov = seg({ format: 'srt', text: '1\n00:00:00,000 --> 00:00:05,000\nFirst part of the story goes here today.\n\n2\n00:00:03,000 --> 00:00:07,000\nSecond part continues right after that.\n' });
  assert.deepEqual(ov.map((x) => x.flags), [undefined, ['overlap']]);
  // flagList + FLAG_TEXT: lời tiếng Việt cho từng cờ
  const fl = plain(S.flagList(ov));
  assert.deepEqual(fl.map((f) => [f.i, f.code]), [[1, 'overlap']]);
  assert.match(S.FLAG_TEXT.overlap, /chồng lấn/);
  assert.match(S.FLAG_TEXT.slow, /8 ký tự\/giây/);
});

test('toSentences: chữ không mốc: bỏ vào theo thời lượng thì chia theo số chữ (confidence 0,3), không có thời lượng thì chỉ có chữ; giữ nguyên văn', () => {
  const text = 'Is the venue ready?\nAlmost. The chairs just arrived.\nDid you call the caterer?';
  const cues = S.parse(text, 'text');
  const a = plain(S.toSentences(cues));
  assert.deepEqual(a.map((x) => [x.text, x.start, x.confidence]), [['Is the venue ready?', undefined, 0.3], ['Almost. The chairs just arrived.', undefined, 0.3], ['Did you call the caterer?', undefined, 0.3]]);
  const b = plain(S.toSentences(cues, { duration: 20 }));
  assert.equal(b.length, 3);
  assert.equal(b[0].start, 0);
  assert.equal(b[2].end, 20);
  assert.ok(b.every((x, k) => x.end > x.start && (!k || x.start >= b[k - 1].end - 1e-9)));
  assert.ok(b.every((x) => x.confidence === 0.3));
  assert.deepEqual(b.map((x) => x.text), a.map((x) => x.text));
  const c = plain(S.toSentences(cues, { start: 2, end: 12 }));
  assert.equal(c[0].start, 2);
  assert.equal(c[2].end, 12);
});

// ---------- group ----------
test('group: ~10 câu mỗi nhóm, số nhóm = làm tròn(n / cỡ), cắt ở khoảng lặng ≥ 2 s gần chỗ chia đều, tên "Phần k · m:ss–m:ss", đánh số lại i; chặn 3 phút; cỡ 5–20', () => {
  const mk = (n, gaps = {}) => {
    let t = 0;
    return Array.from({ length: n }, (_, i) => {
      t += gaps[i] || 0.3;
      const s = { i, start: t, end: t + 4, text: `Câu số ${i} nói về một chuyện khá dài ở đây.` };
      t += 4;
      return s;
    });
  };
  const segs = mk(35, { 11: 3, 26: 3 });
  const sets = S.group(segs);
  assert.deepEqual(plain(sets.map((s) => [s.k, s.from, s.to, s.count])), [[1, 0, 11, 11], [2, 11, 18, 7], [3, 18, 26, 8], [4, 26, 35, 9]], 'cắt tại khoảng lặng 3 s (trước câu 11 và 26), còn lại đúng vị trí chia đều');
  assert.equal(sets[0].title, 'Phần 1 · 0:00–0:47');
  assert.match(sets[3].title, /^Phần 4 · \d+:\d{2}–\d+:\d{2}$/);
  assert.deepEqual(plain(sets[1].segments.map((s) => s.i)), [0, 1, 2, 3, 4, 5, 6], 'i đánh số lại từ 0 trong nhóm');
  assert.equal(sets[1].segments[0].text, segs[11].text);
  assert.equal(segs[11].i, 11, 'câu gốc không bị sửa');
  // không có khoảng lặng: chia đều
  const even = S.group(mk(30));
  assert.deepEqual(plain(even.map((s) => s.count)), [10, 10, 10]);
  assert.deepEqual(plain(S.group(mk(14)).map((s) => s.count)), [14], '14 câu: một nhóm (làm tròn 1,4)');
  assert.deepEqual(plain(S.group(mk(16)).map((s) => s.count)), [8, 8]);
  assert.deepEqual(plain(S.group(mk(6)).map((s) => s.count)), [6]);
  assert.deepEqual(plain(S.group(mk(40), { size: 5 }).map((s) => s.count)), [5, 5, 5, 5, 5, 5, 5, 5]);
  assert.deepEqual(plain(S.group(mk(40), { size: 99 }).map((s) => s.count)), [20, 20], 'cỡ tối đa 20');
  assert.deepEqual(plain(S.group(mk(40), { group: 2 }).map((s) => s.count)), [5, 5, 5, 5, 5, 5, 5, 5], 'cỡ tối thiểu 5; tên tuỳ chọn group như lệnh --group');
  // nhóm dài quá 3 phút chia đôi
  const slow = Array.from({ length: 10 }, (_, i) => ({ i, start: i * 30, end: i * 30 + 28, text: 'Một câu chậm.' }));
  const capped = S.group(slow);
  assert.ok(capped.length >= 2 && capped.every((s) => s.seconds <= 180 + 1e-6), JSON.stringify(capped.map((s) => s.seconds)));
  assert.deepEqual(plain(S.group([])), []);
  // câu không mốc: nhóm không có start, end
  const untimed = S.group(Array.from({ length: 12 }, (_, i) => ({ i, text: `Câu ${i}.` })));
  assert.deepEqual(plain(untimed).map((s) => [s.title, s.count, s.start]), [['Phần 1', 12, undefined]]);
});

// ---------- difficulty ----------
test('difficulty: nói nhanh, từ dài, câu dài thì khó hơn; nhãn de/vua/kho; lõi từ điển (levelOf) thêm tỉ lệ từ ngoài NGSL và từ TOEIC; độ tin cậy thấp thì khó hơn', () => {
  const easy = { text: 'I am here. It is fine.', start: 0, end: 5 };
  const fast = { text: 'I am here. It is fine.', start: 0, end: 2 };
  const hard = { text: 'The multinational corporation’s comprehensive reorganization necessitates considerable infrastructure investment.', start: 0, end: 6 };
  const dE = S.difficulty(easy), dF = S.difficulty(fast), dH = S.difficulty(hard);
  assert.ok(dF.score > dE.score, `${dF.score} > ${dE.score}`);
  assert.ok(dH.score > dE.score && dH.syllablesPerWord > dE.syllablesPerWord);
  assert.deepEqual([dE.label, dH.label], ['de', 'kho']);
  assert.equal(dE.wps, 1.2);
  assert.equal(dE.words, 6);
  assert.equal(dE.oov, null);
  assert.equal(dE.toeicFit, null);
  assert.ok(S.difficulty({ ...hard, confidence: 0.4 }).score > S.difficulty({ ...hard, confidence: 1 }).score);
  // nhiều câu
  const many = S.difficulty([easy, hard]);
  assert.equal(many.words, dE.words + dH.words);
  assert.ok(many.score > dE.score && many.score < dH.score + 1);
  // lõi từ điển: levelOf trả { ngsl: hạng, tsl, bsl }
  const core = { levelOf: (w) => (['i', 'am', 'here', 'it', 'is', 'fine', 'the', 'and', 'arrived'].includes(w) ? { ngsl: 20 } : ['invoice', 'shipment'].includes(w) ? { ngsl: 1500, tsl: true } : null) };
  const common = S.difficulty(easy, core);
  assert.deepEqual([common.oov, common.toeic, common.toeicFit], [0, 0, false]);
  const biz = S.difficulty({ text: 'The invoice and shipment arrived.', start: 0, end: 4 }, core);
  assert.deepEqual([biz.oov, biz.toeic, biz.toeicFit], [0.4, 0.4, true]);
  assert.ok(biz.score > S.difficulty({ text: 'The invoice and shipment arrived.', start: 0, end: 4 }).score, 'từ ngoài 1.000 từ đầu làm câu khó hơn');
  // levelOf ném lỗi: coi như không biết
  assert.doesNotThrow(() => S.difficulty(easy, { levelOf() { throw new Error('x'); } }));
  assert.equal(S.syllables('banana'), 3);
  assert.equal(S.syllables('the'), 1);
  assert.equal(S.syllables('2026') >= 2, true);
});

// ---------- fromPaste, toVtt ----------
test('fromPaste: bảng "Show transcript" của YouTube (hai kiểu bố cục, có giờ), SRT/VTT dán thẳng, chữ thường không mốc; rỗng; lỗi định dạng', () => {
  const yt1 = '0:00\nhello and welcome\n0:03\nto this video about\nsomething else\n0:07\nand that is all\n1:02:03\nthe end\n';
  let r = plain(S.fromPaste(yt1));
  assert.equal(r.format, 'ytpaste');
  assert.deepEqual(r.cues.map((c) => [c.start, c.end, c.text]), [[0, 3, 'hello and welcome'], [3, 7, 'to this video about something else'], [7, 3723, 'and that is all'], [3723, 3725, 'the end']]);
  const yt2 = '0:01 First line here\n0:04 Second line here\n0:09 Third line\n';
  r = plain(S.fromPaste(yt2));
  assert.deepEqual([r.format, r.cues.map((c) => [c.start, c.end, c.text])], ['ytpaste', [[1, 4, 'First line here'], [4, 9, 'Second line here'], [9, 11, 'Third line']]]);
  // SRT, VTT, ASS dán thẳng
  assert.equal(S.fromPaste('1\n00:00:01,000 --> 00:00:02,000\nHi\n').format, 'srt');
  assert.equal(S.fromPaste('WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n').cues.length, 1);
  // không mốc
  r = plain(S.fromPaste('Hello there.\nHow are you today?'));
  assert.deepEqual([r.format, r.untimed, r.cues.length], ['text', true, 2]);
  // một dòng có giờ không đủ là bảng
  assert.equal(S.fromPaste('0:05 only one stamp').format, 'text');
  // rỗng, JSON hỏng dán nhầm
  assert.equal(S.fromPaste('  \n ').format, null);
  assert.equal(S.fromPaste('{"events": [1, ').format, 'text');
  const bad = S.fromPaste('{"events": [{"tStartMs": 0, "segs": [{"utf8": "hi"}]}]}');
  assert.equal(bad.format, 'json3');
  assert.equal(bad.cues.length, 1);
});

test('toVtt: WebVTT hợp lệ cho <track> (mốc HH:MM:SS.mmm, thoát & < >, bỏ câu hỏng mốc hoặc rỗng)', () => {
  const v = S.toVtt([{ start: 1.5, end: 3, text: 'Tom & Jerry <3\nsecond line' }, { start: 3, end: 3, text: 'bad' }, { start: 3725.25, end: 3726, text: ' ' }, { start: 4000.004, end: 4001.5, text: '“ok”' }]);
  assert.equal(v, 'WEBVTT\n\n00:00:01.500 --> 00:00:03.000\nTom &amp; Jerry &lt;3\nsecond line\n\n01:06:40.004 --> 01:06:41.500\n“ok”\n');
  // đọc lại được bằng chính bộ phân tích
  const back = P(v, 'vtt');
  assert.deepEqual([back.length, back[0].text, back[0].start], [2, 'Tom & Jerry <3 second line', 1.5]);
  assert.equal(S.toVtt([]), 'WEBVTT\n');
  assert.equal(S.toVtt(null), 'WEBVTT\n');
});

// ---------- Cả đường ống, hiệu năng, không mạng ----------
test('analyze: clean + toSentences + group + độ khó + cờ cho cả ba nơi dùng; nguyên văn không mất chữ trên 300 cue ngẫu nhiên', () => {
  let a = 424242;
  const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const vocab = 'the report team budget meeting schedule client office manager review plan market sales quarter contract invoice shipment deadline project customer service please send call about from next last every'.split(' ');
  const sentence = () => {
    const n = 4 + Math.floor(rnd() * 14);
    const w = Array.from({ length: n }, () => vocab[Math.floor(rnd() * vocab.length)]);
    w[0] = w[0][0].toUpperCase() + w[0].slice(1);
    return `${w.join(' ')}${rnd() < 0.2 ? '?' : '.'}`;
  };
  const rows = [];
  let t = 0;
  for (let k = 0; k < 300; k++) {
    const s = sentence();
    const dur = Math.max(1.5, s.length / 14);
    rows.push([t, t + dur, s]);
    t += dur + (rnd() < 0.1 ? 1.5 : 0.1);
  }
  const f = (x) => { const ms = Math.round(x * 1000); return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
  const srt = rows.map(([s, e, x], i) => `${i + 1}\n${f(s)} --> ${f(e)}\n${x}\n`).join('\n');
  const res = S.analyze(S.parse(srt, 'srt'), { size: 10 });
  const out = plain(res);
  assert.equal(out.cues.length, 300);
  assert.ok(out.segments.length >= 250 && out.segments.length <= 320, `${out.segments.length} câu`);
  assert.equal(out.sets.length, Math.round(out.segments.length / 10));
  assert.ok(out.sets.every((s) => s.difficulty && ['de', 'vua', 'kho'].includes(s.difficulty.label)));
  // không mất chữ: các câu (kể cả câu bị bỏ) nối lại đúng bằng các cue; mốc tăng dần, không chồng lấn, start < end
  const joined = [...res.segments, ...res.dropped].sort((x, y) => x.start - y.start).map((x) => x.text).join(' ');
  assert.equal(joined, rows.map((r) => r[2]).join(' '));
  assert.ok(out.segments.every((s, k) => s.start < s.end && (!k || s.start >= out.segments[k - 1].start) && (!k || s.start >= out.segments[k - 1].end - 1e-9)));
  assert.ok(out.segments.every((s) => s.text.length <= 400 && s.text.split(' ').length <= 25));
  assert.equal(out.difficulty.words > 1500, true);
  assert.deepEqual(out.flags, [], 'phụ đề sạch không có cờ');
});

test('Hiệu năng: 1.000 cue (khoảng 60 phút) phân tích dưới 1 giây (đọc + dọn + tách câu + nhóm + độ khó)', () => {
  const lines = ['The quarterly report shows that regional sales increased by twelve percent while operating costs remained stable.', 'Please send the contract to the client before Friday afternoon.', 'We will review the budget, then schedule the next meeting with the team.', 'Thank you all for coming today and for your hard work this year.'];
  const parts = [];
  for (let i = 0; i < 1000; i++) {
    const a = i * 3.6, b = a + 3.4;
    const f = (x) => `${String(Math.floor(x / 3600)).padStart(2, '0')}:${String(Math.floor(x / 60) % 60).padStart(2, '0')}:${(x % 60).toFixed(3).replace('.', ',').padStart(6, '0')}`;
    parts.push(`${i + 1}\r\n${f(a)} --> ${f(b)}\r\n${lines[i % 4]}${i % 7 === 0 ? ' [music]' : ''}\r\n`);
  }
  const bytes = enc(parts.join('\r\n'));
  const run = () => {
    const t0 = process.hrtime.bigint();
    const d = S.load(bytes, 'long.srt');
    const r = S.analyze(d.cues);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    return { ms, n: r.segments.length };
  };
  run();   // khởi động JIT, Intl.Segmenter
  const times = [run(), run(), run()].map((x) => x.ms).sort((x, y) => x - y);
  assert.ok(times[0] < 1000, `tốt nhất ${times[0].toFixed(0)} ms (trung vị ${times[1].toFixed(0)} ms)`);
  assert.ok(run().n >= 900);
});

test('Hiệu năng ca xấu nhất: phụ đề tự động không dấu câu, liên tục (khoảng 9.500 từ, không khoảng lặng nào ≥ 1 s) vẫn dưới 1 giây; mọi câu ≤ 25 từ và ≤ 12 s; không mất chữ', () => {
  const vocab = 'so we went to the store and then we bought some milk because we needed it for the cake that we were making for the party which was happening later that evening at the house of our friend who lives near the park'.split(' ');
  let a = 7;
  const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const f = (x) => `${String(Math.floor(x / 3600)).padStart(2, '0')}:${String(Math.floor(x / 60) % 60).padStart(2, '0')}:${(x % 60).toFixed(3).replace('.', ',').padStart(6, '0')}`;
  const rows = [];
  for (let i = 0; i < 1000; i++) {
    const n = 7 + Math.floor(rnd() * 5);
    rows.push([i * 3.6, i * 3.6 + 3.5, Array.from({ length: n }, () => vocab[Math.floor(rnd() * vocab.length)]).join(' ')]);
  }
  const bytes = enc(rows.map(([s, e, t], i) => `${i + 1}\n${f(s)} --> ${f(e)}\n${t}\n`).join('\n'));
  let res;
  const run = () => {
    const t0 = process.hrtime.bigint();
    res = S.analyze(S.load(bytes, 'asr.srt').cues);
    return Number(process.hrtime.bigint() - t0) / 1e6;
  };
  run();
  const best = Math.min(run(), run());
  assert.ok(best < 1000, `${best.toFixed(0)} ms`);
  const segs = plain(res.segments);
  assert.ok(segs.length > 300);
  assert.ok(segs.every((s) => s.text.split(' ').length <= 25 && s.end - s.start <= 12 + 1e-6));
  assert.equal([...segs, ...plain(res.dropped)].sort((x, y) => x.start - y.start).map((s) => s.text).join(' '), rows.map((r) => r[2]).join(' '));
});

test('detect: tệp nhị phân có byte NUL ở cả vị trí chẵn và lẻ (video, ảnh) không bị nhận nhầm là UTF-16', () => {
  const bin = Buffer.alloc(400);
  for (let i = 0; i < bin.length; i++) bin[i] = i % 3 === 0 ? 0 : (i * 37 + 11) % 256;
  const d = S.detect(bin, 'phim.srt');
  assert.equal(d.format, null);
  assert.notEqual(d.encoding, 'utf-16le');
  assert.match(d.reason, /nhị phân/);
  // MP4 giả (hộp ftyp) đặt nhầm đuôi .srt
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(40), Buffer.from('mdat'), Buffer.alloc(300, 0)]);
  assert.equal(S.detect(mp4, 'a.srt').format, null);
});

test('Không gọi mạng, không dùng TextDecoder, không ES modules; nạp được trong vm không có fetch; thứ tự script trong index.html', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'domain', 'subtitles.js'), 'utf8');
  assert.doesNotMatch(src, /\b(?:fetch|XMLHttpRequest|WebSocket|importScripts|EventSource|require)\s*\(/);
  assert.doesNotMatch(src, /\bnew\s+TextDecoder\b|\bimport\s+[\w{*]|\bexport\s+(?:default|const|function|\{)/);
  assert.equal(typeof globalThis.fetch, 'function', 'Node có fetch, nhưng ngữ cảnh vm của loadDomain thì không');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const order = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(order.indexOf('js/domain/dictation-engine.js') >= 0 && order.indexOf('js/domain/dictation-engine.js') < order.indexOf('js/domain/subtitles.js'), 'subtitles.js sau dictation-engine.js');
  assert.ok(order.indexOf('js/domain/subtitles.js') < order.indexOf('data/content.js'), 'subtitles.js thuộc tầng domain (trước data/content.js)');
  for (const fn of ['detect', 'decode', 'parse', 'clean', 'toSentences', 'group', 'difficulty', 'fromPaste', 'toVtt', 'load', 'analyze']) assert.equal(typeof S[fn], 'function', fn);
});

test('json3: 1 cue không dấu câu nhưng có khoảng nghỉ giữa 2 từ > gapBreak (1,5 s) tách thành 2 câu', () => {
  const payload = JSON.stringify({
    events: [
      {
        tStartMs: 0,
        dDurationMs: 5000,
        segs: [
          { utf8: 'Welcome ', tOffsetMs: 0 },
          { utf8: 'everyone ', tOffsetMs: 500 },
          { utf8: 'here', tOffsetMs: 900 },
          { utf8: ' Now ', tOffsetMs: 2800 },
          { utf8: 'let ', tOffsetMs: 3200 },
          { utf8: 'us ', tOffsetMs: 3600 },
          { utf8: 'begin', tOffsetMs: 4000 },
        ],
      },
    ],
  });
  const cues = S.parse(payload, 'json3');
  assert.equal(cues.length, 1, 'json3 đầu vào có đúng 1 cue');
  const segs = plain(S.toSentences(cues, { gapBreak: 1.0 }));
  assert.equal(segs.length, 2, `Kỳ vọng tách thành 2 câu theo khoảng nghỉ giữa từ, nhận ${JSON.stringify(segs)}`);
  assert.equal(segs[0].text, 'Welcome everyone here');
  assert.equal(segs[1].text, 'Now let us begin');
});

test('refine: dung sai mềm tôn trọng dấu kết câu (20/21, 40 = 18+22) và tách câu dài theo khoảng nghỉ/dấu câu cân đối', () => {
  const s21 = 'The regional sales manager announced yesterday that our new branch office near the central station will open next Monday morning.';
  const keep21 = seg({ format: 'srt', text: `1\n00:00:00,000 --> 00:00:08,000\n${s21}\n` }, { maxWords: 20 });
  assert.equal(keep21.length, 1);
  assert.equal(keep21[0].text, s21);

  const a18 = 'Our engineering team finished reviewing the technical specifications for the updated mobile application earlier this morning before lunch.';
  const b22 = 'After speaking carefully with all department heads about staffing needs and budget limits, the director finally decided to postpone the launch date.';
  const two = seg({ format: 'srt', text: `1\n00:00:00,000 --> 00:00:07,000\n${a18}\n\n2\n00:00:07,100 --> 00:00:16,000\n${b22}\n` }, { maxWords: 20 });
  assert.deepEqual(two.map((x) => x.text), [a18, b22]);

  // Khoảng nghỉ dài giữa từ trong cùng cue (json3) được ưu tiên khi phải cắt câu vượt ngưỡng mềm
  const words = [
    'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
    'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'twentyone', 'twentytwo', 'twentythree', 'twentyfour', 'twentyfive', 'twentysix',
  ];
  const j = JSON.stringify({
    events: [{
      tStartMs: 0, dDurationMs: 11000,
      segs: words.map((w, i) => ({ utf8: (i ? ' ' : '') + w, tOffsetMs: i * 350 + (i >= 13 ? 800 : 0) })),
    }],
  });
  const pauseSplit = plain(S.toSentences(S.clean(S.parse(j, 'json3')), { maxWords: 20, gapBreak: 1.0 }));
  assert.equal(pauseSplit.length, 2);
  assert.equal(pauseSplit[0].text.split(' ').length, 13);
  assert.equal(pauseSplit[1].text.split(' ').length, 13);
});

test('detect: json3 và whisper lớn hơn 30 KB vẫn nhận diện đúng định dạng, không rơi về text thường', () => {
  const pad = 'x'.repeat(32000);
  const j3 = JSON.stringify({ wireMagic: 'pb3', meta: pad, events: [{ tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: 'Hello world.' }] }] });
  assert.ok(j3.length > 30000);
  const d3 = S.detect(enc(j3), 'long.json');
  assert.equal(d3.format, 'json3');
  assert.equal(plain(S.parse(d3.text, d3.format))[0].text, 'Hello world.');

  const wh = JSON.stringify({ text: pad, segments: [{ id: 0, start: 0, end: 2.5, text: 'Good morning.' }] });
  assert.ok(wh.length > 30000);
  const dw = S.detect(enc(wh), 'long.json');
  assert.equal(dw.format, 'whisper');
  assert.equal(plain(S.parse(dw.text, dw.format))[0].text, 'Good morning.');
});
