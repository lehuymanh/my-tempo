/**
 * Fixture của eval S13 (video-phu-de) và S15 (dien-dict), sinh bởi tools/evals/make-fixtures-dictation.mjs và make-fixtures-dict.mjs:
 * sinh lại đúng từng byte, đúng hình dạng mà bộ chấm và README nêu (WAV im lặng 5 giây 16 kHz, SRT 12 cue có một cặp cue chồng lấn,
 * `_meta.json` đúng dạng trang "Gửi tài liệu" ghi), và buổi mẫu của S15 đúng giả định (20 từ đều có trong lõi từ điển offline).
 * Bản sao eval (tools/evals/grade.mjs setup) cố ý không có tools/evals/: các test này bỏ qua.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../lib/content.mjs';
import { mediaDuration } from '../lib/media-info.mjs';
import { loadCore, lookupCore } from '../lib/dict-core.mjs';

const EVALS = path.join(ROOT, 'tools', 'evals');
const skip = !fs.existsSync(path.join(EVALS, 'grade.mjs')) && 'bản sao eval không có tools/evals/';
const load = (f) => import(pathToFileURL(path.join(EVALS, f)).href);
const read = (...p) => fs.readFileSync(path.join(EVALS, ...p));
const sjson = (...p) => JSON.parse(read(...p, 'session.json').toString('utf8'));

test('evals S13: make-fixtures-dictation sinh lại đúng từng byte WAV, SRT, _meta.json; bản chép trong lời giải mẫu giống hệt fixture', { skip }, async () => {
  const M = await load('make-fixtures-dictation.mjs');
  const wav = read('fixtures', 'dictation', 'hop-nhom.wav');
  const srt = read('fixtures', 'dictation', 'hop-nhom.srt');
  const meta = read('fixtures', 'dictation', '_meta.json');
  assert.ok(M.silentWav().equals(wav), 'WAV sinh lại giống hệt (mọi mẫu bằng 0, không phụ thuộc hệ điều hành)');
  assert.equal(srt.toString('utf8'), M.srtText());
  assert.equal(meta.toString('utf8'), M.metaJson(wav.length, srt.length));
  // WAV: PCM 16 bit mono 16 kHz, 5 giây, mọi mẫu bằng 0, đủ lớn để `status` không ghi ▲ "âm thanh có thể hỏng"
  assert.equal(wav.toString('latin1', 0, 4), 'RIFF');
  assert.equal(wav.readUInt16LE(20), 1, 'PCM');
  assert.equal(wav.readUInt16LE(22), 1, 'mono');
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.ok(wav.length >= 8 * 1024);
  assert.ok(wav.subarray(44).every((b) => b === 0));
  assert.ok(Math.abs(mediaDuration(path.join(EVALS, 'fixtures', 'dictation', 'hop-nhom.wav')) - 5) < 1e-9);
  // SRT: 12 cue nằm trong 5 giây, đúng một cặp cue chồng lấn quá 0,1 giây (cue 6 và 7), lỗi "Their is" của phụ đề còn nguyên
  const cues = M.CUES;
  assert.equal(cues.length, 12);
  assert.ok(cues.every(([a, b]) => a >= 0 && b > a && b <= 5));
  const overlaps = cues.slice(1).map(([a], i) => cues[i][1] - a).map((x, i) => [i + 1, Math.round(x * 1000) / 1000]).filter(([, x]) => x > 0.1);
  assert.deepEqual(overlaps, [[6, 0.2]], 'cue 7 bắt đầu 0,2 s trước khi cue 6 kết thúc');
  assert.equal(cues[6][2], M.OVERLAP_TEXT);
  assert.ok(cues.some(([, , t]) => t.startsWith('Their is')), 'lỗi của phụ đề để nguyên cho agent không sửa hộ');
  // _meta.json: dạng trang "Gửi tài liệu" ghi (saveInbox của tools/server.mjs); size khớp tệp thật
  const m = JSON.parse(meta.toString('utf8'));
  assert.equal(m.date, '2026-10-14');
  assert.deepEqual(m.files.map((f) => f.name), [M.MEDIA_NAME, M.SUB_NAME]);
  assert.deepEqual(m.files.map((f) => f.size), [wav.length, srt.length]);
  for (const f of m.files) {
    assert.equal(f.kind, 'dictation');
    assert.equal(f.title, M.LEARNER_TITLE);
    assert.match(f.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.ok(f.note.length > 0 && f.note.length <= 500);
  }
  // Lời giải mẫu: bản chép của người học (dictation import) giống hệt fixture; WAV vào audio/, phụ đề gốc vào phu-de/
  const id = fs.readdirSync(path.join(EVALS, 'golden', 'video-phu-de', 'content', 'sessions'))[0];
  const asset = (...p) => read('golden', 'video-phu-de', 'tai-lieu', id, ...p);
  assert.ok(asset('audio', 'hop-nhom.wav').equals(wav));
  assert.ok(asset('phu-de', 'hop-nhom.srt').equals(srt));
  assert.equal(sjson('golden', 'video-phu-de', 'content', 'sessions', id).dictations[0].media.path, `tai-lieu/${id}/audio/hop-nhom.wav`);
});

test('evals S15: buổi mẫu có 20 từ chưa có dict, mọi từ có trong lõi từ điển offline; năm từ nhiều từ loại chưa có pos, năm có pos, mười từ chỉ một từ loại', { skip }, () => {
  const core = loadCore();
  assert.ok(core, 'cần data/tu-dien-loi.js (lõi từ điển offline)');
  const id = '2026-10-13-tu-vung-van-phong';
  const j = sjson('fixtures', 'sessions', id);
  assert.equal(j.vocab.length, 20);
  assert.equal(new Set(j.vocab.map((v) => v.word)).size, 20);
  assert.ok(j.vocab.every((v) => !('dict' in v)), 'chưa có khối dict');
  const posOf = (w) => [...new Set(lookupCore(core, w).senses.map((s) => s.pos))];
  const missing = j.vocab.filter((v) => !lookupCore(core, v.word) || !lookupCore(core, v.word).senses.length).map((v) => v.word);
  assert.deepEqual(missing, [], 'mọi từ có nghĩa trong lõi offline (node tools/content.mjs dict <id> --dry-run điền 20/20)');
  const multi = j.vocab.filter((v) => posOf(v.word).length >= 2);
  assert.deepEqual(multi.filter((v) => !v.pos).map((v) => v.word), ['book', 'charge', 'present', 'fine', 'record']);
  assert.equal(multi.filter((v) => v.pos).length, 5);
  assert.equal(j.vocab.length - multi.length, 10, 'mười từ chỉ một từ loại');
  // Lời giải mẫu (đầu ra của lệnh dict): mọi từ có dict; lệnh gắn cờ "/vocab/<i>/pos" đúng năm từ nhiều từ loại chưa có pos, không đụng từ khác
  const gold = sjson('golden', 'dien-dict', 'content', 'sessions', id);
  assert.ok(gold.vocab.every((v) => v.dict && v.dict.senses.length));
  assert.deepEqual(gold.flags.map((f) => gold.vocab[Number(/^\/vocab\/(\d+)\/pos$/.exec(f.where)[1])].word), ['book', 'charge', 'present', 'fine', 'record']);
  assert.ok(gold.vocab.filter((v) => ['book', 'charge', 'present', 'fine', 'record'].includes(v.word)).every((v) => !('pos' in v)));
  // Các trường của giáo viên giữ nguyên: lệnh chỉ thêm khối dict (và cờ)
  const orig = new Map(j.vocab.map((v) => [v.word, v]));
  for (const v of gold.vocab) {
    const { dict, ...rest } = v;
    assert.deepEqual(rest, orig.get(v.word), `từ ${v.word} chỉ được thêm dict`);
  }
  assert.ok(read('golden', 'dien-dict', 'content', 'sessions', id, 'lesson.md').equals(read('fixtures', 'sessions', id, 'lesson.md')));
});
