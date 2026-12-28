/**
 * Tra tệp nghe và khoảng thời gian cần chép lời thoại từ session.json (trình duyệt không gửi đường dẫn/thời gian).
 * Chặn "..", đường dẫn tuyệt đối, content/examples và symlink trỏ ra ngoài tai-lieu/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readJSON, isSessionId } from './content.mjs';
import { loadDomain, plain, LoaderError } from './domain-loader.mjs';
import { MockError } from './mock.mjs';

const DOMAIN = ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/toeic.js', 'js/domain/exam.js'];
const AUDIO_EXT = new Set(['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.oga', '.opus', '.flac']);
const ID_MAX = 120;

const TA = () => {
  try { return loadDomain(DOMAIN); } catch (e) { if (e instanceof LoaderError) throw new MockError(e.message, { status: 500, code: 'NO_APP' }); throw e; }
};

const text = (v, name) => {
  if (typeof v !== 'string') throw new MockError(typeof v === 'undefined' ? `thiếu ${name}` : `${name} phải là chữ`);
  if (!v || v.length > ID_MAX) throw new MockError(`${name} không hợp lệ`);
  return v;
};

/** Tệp nghe `src` (đường dẫn trong nội dung) → đường dẫn thật trong tai-lieu/ của dự án, hoặc ném MockError. */
function mediaFile(root, src) {
  const outside = () => new MockError('Tệp nghe của đề nằm ngoài thư mục tai-lieu của Nhịp nên máy không chép.', { status: 400, code: 'outside' });
  const s = String(src || '').trim();
  if (!/^tai-lieu\/[^?#\\:]+$/.test(s) || s.split('/').some((x) => !x || x === '.' || x === '..')) throw outside();
  if (!AUDIO_EXT.has(path.extname(s).toLowerCase())) throw outside();
  let base;
  try { base = fs.realpathSync(path.join(root, 'tai-lieu')); } catch { throw new MockError('Không thấy tệp nghe của đề.', { status: 404, code: 'missing' }); }
  let decoded = s;
  try { decoded = decodeURIComponent(s); } catch { /* giữ nguyên */ }
  for (const cand of new Set([s, decoded])) {
    let real;
    try { real = fs.realpathSync(path.join(root, cand)); } catch { continue; }
    if (!real.startsWith(base + path.sep)) throw outside();
    if (!fs.statSync(real).isFile()) continue;
    return { file: real, rel: cand };
  }
  throw new MockError('Không thấy tệp nghe của đề. Thêm tệp bằng mock audio hoặc kiểm tra thư mục tai-lieu.', { status: 404, code: 'missing' });
}

export function resolveClip({ root = ROOT, sessionId, exerciseId, questionId } = {}) {
  root = path.resolve(root);
  const sid = String(text(sessionId, 'sessionId')).replace(/\\/g, '/').replace(/\/+$/, '').replace(/^(?:\.\/)?content\/sessions\//, '');
  const eid = text(exerciseId, 'exerciseId');
  const qid = text(questionId, 'questionId');
  if (!isSessionId(sid)) throw new MockError(`mã buổi "${String(sessionId).slice(0, 60)}" không hợp lệ (sessionId: dạng YYYY-MM-DD-slug)`);
  const jf = path.join(root, 'content', 'sessions', sid, 'session.json');
  if (!fs.existsSync(jf)) throw new MockError(`không có buổi "${sid}"`);
  let json;
  try { json = readJSON(jf); } catch (e) { throw new MockError(`session.json của ${sid} không đọc được: ${e.message}`); }
  const ex = (Array.isArray(json && json.exercises) ? json.exercises : []).find((x) => x && x.id === eid);
  if (!ex) throw new MockError(`buổi ${sid} không có bài "${eid}"`);
  const X = TA().exam;
  const copy = JSON.parse(JSON.stringify(ex));
  const items = plain(X.items(copy, null));
  const idx = items.findIndex((x) => x.id === qid);
  if (idx < 0) throw new MockError(`bài ${eid} không có câu "${qid}"`, { status: 404, code: 'no_question' });
  const it = items[idx];
  if (it.section !== 'listening') throw new MockError('Chỉ chép lời thoại cho câu nghe (Part 1–4).', { status: 422, code: 'not_listening' });
  if (String((it.q && it.q.transcript) || '').trim()) throw new MockError('Câu này đã có lời thoại của đề; máy không chép đè.', { status: 409, code: 'has_transcript' });
  const plan = X.listeningPlan(copy);
  const seg = plain(X.replaySegment(copy, idx, plan));
  if (!seg || !seg.src) throw new MockError('Câu này chưa có đoạn nghe riêng (đề thiếu tệp nghe hoặc chỗ bắt đầu câu) nên máy chưa cắt được.', { status: 422, code: 'no_clip' });
  const media = mediaFile(root, seg.src);
  const start = Number(seg.start) || 0;
  const end = seg.end == null ? null : Number(seg.end);
  const qids = items.filter((x) => x.section === 'listening' && x.screen === it.screen && !String((x.q && x.q.transcript) || '').trim()).map((x) => x.id);
  return { ...media, start, end, qid, no: it.no, part: it.part, qids };
}
