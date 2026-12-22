/**
 * Bộ vàng phiên âm riêng (docs/luu-tru/ke-hoach-v3.md §A2, "Bộ vàng 300 mục và nghiệm thu"). Người học gõ phiên âm từ từ điển
 * in đang có (OALD hoặc Cambridge; ghi rõ ấn bản) vào tools/tests/fixtures/ipa-gold.private.json. Tệp này git-ignore
 * (.gitignore: tools/tests/fixtures/*.private.json) và không vào gói Windows (tools/package.mjs bỏ *.private.json).
 * Không có tệp thì test bỏ qua, kèm lý do.
 *
 * Hình tệp (JSON, UTF-8):
 *   {
 *     "edition": "Oxford Advanced Learner's Dictionary, 10th edition (2020)",
 *     "items": [
 *       { "word": "record", "pos": "n", "group": "lemma", "us": "/ˈrekərd/", "uk": "/ˈrekɔːd/" },
 *       { "word": "record", "pos": "v", "group": "homograph", "us": "/rɪˈkɔːrd/", "uk": "/rɪˈkɔːd/" },
 *       { "word": "take into account", "pos": "phr", "group": "phrase", "us": "/ˌteɪk ˌɪntu əˈkaʊnt/" },
 *       { "word": "schedule", "pos": "n", "group": "split", "us": "/ˈskedʒuːl/", "uk": "/ˈʃedjuːl/" },
 *       { "word": "records", "pos": "n", "group": "inflection", "us": "/ˈrekərdz/" },
 *       { "word": "economic", "pos": "adj", "group": "stress-chain", "uk": "/ˌiːkəˈnɒmɪk/" }
 *     ]
 *   }
 *   group: lemma (lemma TOEIC lõi) · homograph (cặp đồng tự) · phrase (từ ghép, cụm) · split (khác giọng) ·
 *          inflection (dạng biến đổi đều) · stress-chain (chuỗi đổi trọng âm). "us", "uk": tuỳ chọn, mỗi trường một
 *          giọng, chép đúng như từ điển in (bộ chuẩn hoá đưa về quy ước của Nhịp trước khi so).
 *
 * Tuỳ chọn: tools/tests/fixtures/ipa-gold.wikt.private.json = { "<tiêu đề trang Wiktionary>": "<wikitext>" } (bản chụp
 * các trang của những từ trên, cũng git-ignore). Có tệp này thì chạy cả đường tra thật (lookupIpa + kiểm chéo với lõi
 * data/tu-dien-loi.js) và kiểm theo mục tiêu nghiệm thu: ≥ 95% khớp "bỏ quy ước" và ≥ 90% khớp đúng trên lemma lõi;
 * 100% trọng âm đúng ở cặp đồng tự; 100% dạng biến đổi đều; ≤ 10% từ bị cờ; không ký hiệu ngoài bảng. Không có thì chỉ
 * kiểm bộ vàng hợp lệ và đo độ khớp của nhân chứng trong lõi (CMUdict, Britfone) để tham khảo.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareIpa, validateIpa, lookupIpa, witnessesFor, normalizeIpa } from '../lib/ipa.mjs';
import { loadCore } from '../lib/dict-core.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GOLD = path.join(HERE, 'fixtures', 'ipa-gold.private.json');
const WIKT = path.join(HERE, 'fixtures', 'ipa-gold.wikt.private.json');
const GROUPS = ['lemma', 'homograph', 'phrase', 'split', 'inflection', 'stress-chain'];

function readGold() {
  if (!fs.existsSync(GOLD)) return { skip: 'không có tools/tests/fixtures/ipa-gold.private.json (bộ vàng riêng của người học, xem đầu tệp test)' };
  const j = JSON.parse(fs.readFileSync(GOLD, 'utf8'));
  const items = Array.isArray(j.items) ? j.items : [];
  return { edition: String(j.edition || ''), items };
}
const gold = readGold();
const pct = (a, b) => (b ? `${Math.round((a / b) * 1000) / 10}%` : '–');

test('Bộ vàng phiên âm: tệp đúng hình, mọi phiên âm hợp lệ theo giọng', { skip: gold.skip || false }, () => {
  assert.ok(gold.edition, '"edition": ghi rõ từ điển và ấn bản');
  assert.ok(gold.items.length, '"items" không rỗng');
  const bad = [];
  for (const it of gold.items) {
    if (!it || typeof it.word !== 'string' || !it.word.trim()) { bad.push(`mục thiếu "word": ${JSON.stringify(it)}`); continue; }
    if (!GROUPS.includes(it.group)) bad.push(`${it.word}: "group" phải là ${GROUPS.join(' | ')}`);
    if (!it.us && !it.uk) bad.push(`${it.word}: cần "us" hoặc "uk"`);
    for (const acc of ['us', 'uk']) {
      if (!it[acc]) continue;
      // Chép đúng như từ điển in (ɡ, n̩, t̬…): đưa về quy ước của Nhịp rồi mới kiểm
      const errs = validateIpa(normalizeIpa(it[acc], { accent: acc }), acc, { word: it.word }).filter((p) => p.level === 'error');
      if (errs.length) bad.push(`${it.word} (${acc}) ${it[acc]}: ${errs.map((e) => e.msg).join('; ')}`);
    }
  }
  assert.deepEqual(bad.slice(0, 20), []);
});

test('Bộ vàng phiên âm: nhân chứng trong lõi (CMUdict, Britfone) so với từ điển in (tham khảo)', { skip: gold.skip || (!loadCore() && 'chưa có data/tu-dien-loi.js') || false }, (t) => {
  const core = loadCore();
  for (const acc of ['us', 'uk']) {
    const rows = gold.items.filter((it) => it[acc] && ['lemma', 'homograph', 'split', 'stress-chain'].includes(it.group));
    let have = 0, lenient = 0, stress = 0;
    for (const it of rows) {
      const w = witnessesFor(core, it.word, acc);
      if (!w.length) continue;
      have++;
      const cs = w.map((x) => compareIpa(x.ipa, it[acc], { accent: acc }));
      if (cs.some((c) => c.segLenient && c.stressOk)) lenient++;
      if (cs.some((c) => c.stressOk)) stress++;
    }
    t.diagnostic(`${acc}: ${rows.length} mục, nhân chứng có ${have} · khớp bỏ quy ước ${pct(lenient, have)} · đúng trọng âm ${pct(stress, have)}`);
  }
});

test('Bộ vàng phiên âm: đường tra thật (bản chụp Wiktionary + lõi) đạt mục tiêu nghiệm thu', { skip: gold.skip || (!fs.existsSync(WIKT) && 'không có bản chụp Wiktionary tools/tests/fixtures/ipa-gold.wikt.private.json') || false }, async (t) => {
  const snap = JSON.parse(fs.readFileSync(WIKT, 'utf8'));
  const pages = async (titles) => new Map(titles.map((x) => [x, String(snap[x] || '')]));
  const core = loadCore();
  const fails = [];
  for (const acc of ['us', 'uk']) {
    const rows = gold.items.filter((it) => it[acc]);
    if (!rows.length) continue;
    const by = new Map(GROUPS.map((g) => [g, { n: 0, found: 0, strict: 0, lenient: 0, stress: 0, flagged: 0 }]));
    for (const it of rows) {
      // Từng mục một: cùng từ khác từ loại (record n., v.) là hai mục
      const r = (await lookupIpa(null, [{ word: it.word, pos: it.pos || '' }], { accent: acc, pages, core })).get(it.word);
      const s = by.get(it.group);
      s.n++;
      if (!r || !r.ipa) continue;
      s.found++;
      const c = compareIpa(r.ipa, it[acc], { accent: acc });
      if (c.segStrict && c.stressOk) s.strict++;
      if (c.segLenient && c.stressOk) s.lenient++;
      if (c.stressOk) s.stress++;
      if (!r.exact || (r.check && r.check.status === 'xem-lai')) s.flagged++;
      if (validateIpa(r.ipa, acc).some((p) => p.level === 'error')) fails.push(`${it.word} (${acc}): ký hiệu ngoài bảng trong ${r.ipa}`);
    }
    for (const [g, s] of by) if (s.n) t.diagnostic(`${acc} ${g}: ${s.n} mục, tìm được ${s.found} · khớp đúng ${pct(s.strict, s.found)} · bỏ quy ước ${pct(s.lenient, s.found)} · trọng âm ${pct(s.stress, s.found)} · cờ ${pct(s.flagged, s.found)}`);
    const L = by.get('lemma'), H = by.get('homograph'), I = by.get('inflection');
    if (L.found && L.lenient / L.found < 0.95) fails.push(`${acc} lemma: khớp bỏ quy ước ${pct(L.lenient, L.found)} < 95%`);
    if (L.found && L.strict / L.found < 0.9) fails.push(`${acc} lemma: khớp đúng ${pct(L.strict, L.found)} < 90%`);
    if (H.found && H.stress !== H.found) fails.push(`${acc} cặp đồng tự: trọng âm đúng ${H.stress}/${H.found}`);
    if (I.found && I.lenient !== I.found) fails.push(`${acc} dạng biến đổi đều: ${I.lenient}/${I.found}`);
    const all = [...by.values()].reduce((a, s) => ({ found: a.found + s.found, flagged: a.flagged + s.flagged }), { found: 0, flagged: 0 });
    if (all.found && all.flagged / all.found > 0.1) fails.push(`${acc}: ${pct(all.flagged, all.found)} từ bị cờ (> 10%)`);
  }
  assert.deepEqual(fails, []);
});
