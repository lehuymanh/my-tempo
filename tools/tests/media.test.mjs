// Âm thanh, ảnh của từ vựng (lệnh audio, image) và các trường v2 của schema (ADR-003).
// Mọi yêu cầu mạng đi qua fetch giả với dữ liệu JSON nhỏ tự soạn và đồng hồ giả: test không bao giờ ra mạng.
import { test } from 'node:test';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  ROOT, check, compile, formatJSON, readJSON, writeJSON, isOneEmoji, missingMauHeadings, TRO_LY_PREFIX,
} from '../lib/content.mjs';
import * as wm from '../lib/wikimedia.mjs';
import { runAudio, readCredits, CREDITS, chooseRecording, audioCreditFor, mediaSlug, windowsSapi, UsageError } from '../lib/audio.mjs';
import { listImages, pickImage, parsePick, autoImages, reviewSheet } from '../lib/images.mjs';
import { viMatch, normVi, resolveConcept, rankCandidates, unsafeReason, autoChoice, cleanImage } from '../lib/image-pick.mjs';

// ---------- Đồng hồ giả, fetch giả, dữ liệu mẫu ----------
const T0 = Date.UTC(2026, 8, 25, 1, 0, 0);
const TODAY = '2026-09-25';
const UA = 'NhipToeic/1.0 (cong cu hoc ca nhan)';

function fakeClock(start = T0) {
  const c = { t: start, sleeps: [] };
  c.now = () => c.t;
  c.sleep = async (ms) => { c.sleeps.push(ms); c.t += ms; };
  return c;
}

/** fetch giả: ghi lại từng yêu cầu (url, init, thời điểm theo đồng hồ giả) rồi trả lời theo route(url, lần thứ n). */
function fakeFetch(clock, route) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, init, headers: { ...init.headers }, at: clock.now() });
    return route(url, calls.length);
  };
  fn.calls = calls;
  return fn;
}
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const bin = (buf, status = 200, headers = {}) => new Response(buf, { status, headers });
const notFound = () => new Response('not found', { status: 404 });

const mp3 = (n = 3000, seed = 1) => { const b = Buffer.alloc(n, seed); b.write('ID3', 0, 'latin1'); b[3] = 4; return b; };
const ogg = (n = 4000) => { const b = Buffer.alloc(n, 7); b.write('OggS', 0, 'latin1'); return b; };
const wav = (n = 6000, seed = 5) => { const b = Buffer.alloc(n, seed); b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(n - 8, 4); b.write('WAVE', 8, 'latin1'); return b; };
// Ảnh giả đúng cấu trúc (lệnh image kiểm tra từng đoạn và xoá siêu dữ liệu): JPEG có EXIF (kèm "GPS") và chú thích,
// PNG có khối tEXt; phần dữ liệu ảnh là byte đệm không chứa 0xFF
const seg = (m, body) => { const h = Buffer.alloc(4); h[0] = 0xff; h[1] = m; h.writeUInt16BE(body.length + 2, 2); return Buffer.concat([h, body]); };
const jpg = (n = 5000, seed = 3) => Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  seg(0xe0, Buffer.from([0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0])),
  seg(0xe1, Buffer.concat([Buffer.from([0x45, 0x78, 0x69, 0x66, 0, 0]), Buffer.from('GPS 21.0285N 105.8542E', 'latin1')])),
  seg(0xfe, Buffer.from('chu thich cua may anh', 'latin1')),
  seg(0xdb, Buffer.alloc(65, 1)),
  seg(0xc0, Buffer.from([8, 0, 16, 0, 16, 1, 1, 0x11, 0])),
  seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])),
  Buffer.alloc(Math.max(16, n - 160), seed),
  Buffer.from([0xff, 0xd9]),
]);
const chunk = (type, body) => { const len = Buffer.alloc(4); len.writeUInt32BE(body.length); const tb = Buffer.concat([Buffer.from(type, 'latin1'), body]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(tb) >>> 0); return Buffer.concat([len, tb, crc]); };
const png = (n = 4000) => Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', Buffer.from([0, 0, 0, 16, 0, 0, 0, 16, 8, 2, 0, 0, 0])),
  chunk('tEXt', Buffer.concat([Buffer.from('Author', 'latin1'), Buffer.from([0]), Buffer.from('Nguoi chup', 'latin1')])),
  chunk('IDAT', Buffer.alloc(Math.max(16, n - 100), 1)),
  chunk('IEND', Buffer.alloc(0)),
]);
const htmlPage = () => Buffer.from('<!doctype html><html><body>Error</body></html>'.padEnd(4000, ' '));

const UP = 'https://upload.wikimedia.org/wikipedia/commons';
const enc = (name) => encodeURIComponent(name.replace(/ /g, '_'));

// Wikitext tự soạn: bản ghi Mỹ, Anh (nhãn), tiếng Pháp (bị bỏ), bản ghi theo loại từ
const WIKITEXT = {
  itinerary: [
    '==English==', '===Pronunciation===', '* {{IPA|en|/aɪˈtɪnəˌɹɛɹi/|a=GA}}', '* {{audio|en|En-us-itinerary.ogg|a=US}}',
    '* {{audio|en|LL-Q1860 (eng)-Vealhurl-itinerary.wav|a=Southern England}}', '==French==', '* {{audio|fr|Fr-itinéraire.ogg}}',
  ].join('\n'),
  warehouse: '* {{audio|en|En-us-warehouse.ogg|Audio (US)}}\n* {{audio|en|En-uk-warehouse.ogg|Audio (UK)}}\n* {{audio|en|En-au-warehouse.ogg|a={{lb|en|Australia}}}}',
  record: '===Etymology 1===\n* {{audio|en|En-us-record-noun.ogg|a=US}}\n===Etymology 2===\n* {{audio|en|En-us-record-verb.ogg|a=US}}',
  refund: '* {{audio|en|En-us-refund (noun).ogg|a=US}}\n* {{audio|en|En-us-refund (verb).ogg|a=US}}',
};
const lic = (short, code, url = '') => ({ short, code, url });
const PD = lic('Public domain', 'pd');
// Tệp Commons tự soạn: giấy phép nhận được (CC BY-SA, CC0, PD) và bị loại (NC, GFDL)
const FILES = {
  'File:En-us-itinerary.ogg': { ...lic('CC BY-SA 3.0', 'cc-by-sa-3.0', 'https://creativecommons.org/licenses/by-sa/3.0'), artist: '<a href="//commons.wikimedia.org/wiki/User:Flukas" title="User:Flukas">Flukas</a>', mime: 'application/ogg', size: 31000, mp3: true },
  'File:LL-Q1860 (eng)-Vealhurl-itinerary.wav': { ...lic('CC BY-SA 4.0', 'cc-by-sa-4.0', 'https://creativecommons.org/licenses/by-sa/4.0'), artist: 'Vealhurl', mime: 'audio/wav', size: 90000, mp3: false },
  'File:En-us-warehouse.ogg': { ...lic('CC0', 'cc0'), artist: 'Anonymous &amp; friends', mime: 'application/ogg', size: 20000, mp3: true },
  'File:En-uk-warehouse.ogg': { ...lic('CC BY-NC-SA 3.0', 'cc-by-nc-sa-3.0'), artist: 'X', mime: 'application/ogg', size: 20000, mp3: true },
  'File:En-au-warehouse.ogg': { ...lic('GFDL', 'gfdl'), artist: 'Y', mime: 'application/ogg', size: 20000, mp3: true },
  'File:En-us-record-noun.ogg': { ...PD, artist: 'Z', mime: 'application/ogg', size: 20000, mp3: true },
  'File:En-us-record-verb.ogg': { ...PD, artist: 'Z', mime: 'application/ogg', size: 20000, mp3: true },
  'File:En-us-refund (noun).ogg': { ...PD, artist: 'Z', mime: 'application/ogg', size: 20000, mp3: true },
  'File:En-us-refund (verb).ogg': { ...PD, artist: 'Z', mime: 'application/ogg', size: 20000, mp3: true },
};
const origUrl = (title) => `${UP}/a/ab/${enc(title.slice(5))}`;
const mp3Url = (title) => `${UP}/transcoded/a/ab/${enc(title.slice(5))}/${enc(title.slice(5))}.mp3`;
const meta = (f) => ({ LicenseShortName: { value: f.short }, License: { value: f.code }, LicenseUrl: { value: f.url }, Artist: { value: f.artist } });

function wiktionaryAnswer(url) {
  const titles = new URL(url).searchParams.get('titles').split('|');
  return json({ batchcomplete: true, query: { pages: titles.map((t) => (WIKITEXT[t] ? { pageid: 1, ns: 0, title: t, revisions: [{ slots: { main: { contentmodel: 'wikitext', content: WIKITEXT[t] } } }] } : { ns: 0, title: t, missing: true })) } });
}
function videoinfoAnswer(url) {
  const titles = new URL(url).searchParams.get('titles').split('|');
  return json({
    batchcomplete: true,
    query: {
      pages: titles.map((t) => {
        const f = FILES[t];
        if (!f) return { ns: 6, title: t, missing: true };
        return {
          ns: 6, title: t, videoinfo: [{
            timestamp: '2020-01-02T03:04:05Z', size: f.size, url: origUrl(t), descriptionurl: `https://commons.wikimedia.org/wiki/${enc(t)}`, mime: f.mime, extmetadata: meta(f),
            derivatives: [{ src: origUrl(t), type: f.mime, transcodekey: '' }, ...(f.mp3 ? [{ src: mp3Url(t), type: 'audio/mpeg', transcodekey: 'mp3' }] : [])],
          }],
        };
      }),
    },
  });
}

// Ảnh tự soạn trên Commons (tìm kiếm và imageinfo) và Openverse
const IMAGES = {
  'File:Warehouse interior.jpg': { index: 2, ...lic('CC BY-SA 4.0', 'cc-by-sa-4.0', 'https://creativecommons.org/licenses/by-sa/4.0'), artist: 'Foo', mime: 'image/jpeg' },
  'File:Warehouse NC.jpg': { index: 1, ...lic('CC BY-NC 2.0', 'cc-by-nc-2.0'), artist: 'Nc', mime: 'image/jpeg' },
  'File:Warehouse logo.svg': { index: 3, ...lic('CC0', 'cc0'), artist: 'Svg', mime: 'image/svg+xml' },
  'File:Old warehouse.png': { index: 4, ...PD, artist: 'Bar', mime: 'image/png' },
  'File:Warehouse big.jpg': { index: 5, ...PD, artist: 'Big', mime: 'image/jpeg' },
  'File:Warehouse html.jpg': { index: 6, ...PD, artist: 'Html', mime: 'image/jpeg' },
};
const thumbUrl = (title) => `${UP}/thumb/c/cd/${enc(title.slice(5))}/330px-${enc(title.slice(5))}`;
const imagePage = (t) => {
  const f = IMAGES[t];
  return {
    ns: 6, title: t, index: f.index, imageinfo: [{
      url: `${UP}/c/cd/${enc(t.slice(5))}`, thumburl: thumbUrl(t), thumbwidth: 330, descriptionurl: `https://commons.wikimedia.org/wiki/${enc(t)}`,
      mime: f.mime, size: 200000, timestamp: '2019-05-06T07:08:09Z', extmetadata: meta(f),
    }],
  };
};
const OV1 = '0b0c0d0e-1111-4222-8333-944445555666';
const OV2 = '1b0c0d0e-1111-4222-8333-944445555666';
const OV3 = '2b0c0d0e-1111-4222-8333-944445555666';
const OPENVERSE = {
  [OV1]: { id: OV1, title: 'Warehouse shelves', foreign_landing_url: 'https://www.flickr.com/photos/x/1', creator: 'Ann', license: 'by', license_version: '2.0', license_url: 'https://creativecommons.org/licenses/by/2.0/', source: 'flickr', thumbnail: `https://api.openverse.org/v1/images/${OV1}/thumb/` },
  [OV2]: { id: OV2, title: 'NC shelves', foreign_landing_url: 'https://www.flickr.com/photos/x/2', creator: 'Nc', license: 'by-nc', license_version: '2.0', source: 'flickr', thumbnail: `https://api.openverse.org/v1/images/${OV2}/thumb/` },
  [OV3]: { id: OV3, title: 'Warehouse on Commons', foreign_landing_url: 'https://commons.wikimedia.org/wiki/File:Warehouse_Commons.jpg', creator: 'Cid', license: 'cc0', license_version: '1.0', source: 'wikimedia', thumbnail: `https://api.openverse.org/v1/images/${OV3}/thumb/` },
};

// Wikidata tự soạn: "warehouse" (nhà kho) có ảnh đại diện; một mục trùng tên là ban nhạc (không khớp nghĩa)
const WIKIDATA = {
  Q181623: { labels: { en: { value: 'warehouse' }, vi: { value: 'nhà kho' } }, descriptions: { en: { value: 'building for storing goods' } }, claims: { P18: [{ mainsnak: { datavalue: { value: 'Warehouse interior.jpg' } } }] } },
  Q900001: { labels: { en: { value: 'Warehouse' } }, descriptions: { en: { value: 'American rock band' } }, claims: {} },
};
function wikidataAnswer(p) {
  if (p.get('action') === 'wbsearchentities') {
    const ids = p.get('language') === 'vi' ? (p.get('search') === 'nhà kho' ? ['Q181623'] : []) : (p.get('search') === 'warehouse' ? ['Q900001', 'Q181623'] : []);
    return json({ search: ids.map((id) => ({ id })) });
  }
  if (p.get('action') === 'wbgetentities') return json({ entities: Object.fromEntries(p.get('ids').split('|').map((id) => [id, WIKIDATA[id] || { id, missing: '' }])) });
  return notFound();
}

/** Bộ định tuyến chung cho fetch giả: Wiktionary, Commons (videoinfo, imageinfo, tìm kiếm), upload.wikimedia.org, Openverse. */
function route(extra = {}) {
  return (url, n) => {
    if (extra[url]) return extra[url](url, n);
    const u = new URL(url);
    const p = u.searchParams;
    if (u.hostname === 'en.wiktionary.org') return wiktionaryAnswer(url);
    if (u.hostname === 'www.wikidata.org') return wikidataAnswer(p);
    if (u.hostname === 'commons.wikimedia.org' && p.get('generator') === 'search') {
      return json({ query: { pages: Object.keys(IMAGES).slice(0, 4).map(imagePage) } });
    }
    if (u.hostname === 'commons.wikimedia.org' && p.get('prop') === 'imageinfo') {
      return json({ query: { pages: p.get('titles').split('|').map((t) => (IMAGES[t] ? imagePage(t) : { ns: 6, title: t, missing: true })) } });
    }
    if (u.hostname === 'commons.wikimedia.org' && p.get('prop') === 'videoinfo') return videoinfoAnswer(url);
    if (u.hostname === 'upload.wikimedia.org') {
      if (url === thumbUrl('File:Warehouse big.jpg')) return bin(jpg(90 * 1024));
      if (url === thumbUrl('File:Warehouse html.jpg')) return bin(htmlPage());
      if (url.includes('/thumb/')) return bin(url.endsWith('.png') ? png(4500) : jpg(5000 + (url.length % 50)));
      if (url.endsWith('.mp3')) return bin(mp3(3000 + (url.length % 97), url.length % 251));
      if (url.endsWith('.wav')) return bin(wav());
      if (url.endsWith('.ogg')) return bin(ogg());
      return notFound();
    }
    if (u.hostname === 'api.openverse.org') {
      const one = u.pathname.match(/^\/v1\/images\/([0-9a-f-]{36})\/(thumb\/)?$/);
      if (one && one[2]) return bin(png(4200));
      if (one) return OPENVERSE[one[1]] ? json(OPENVERSE[one[1]]) : json({ detail: 'Not found.' }, 404);
      return json({ result_count: 3, results: Object.values(OPENVERSE) });
    }
    return notFound();
  };
}

// ---------- Dự án tạm ----------
const SESSION_ID = '2026-10-02-tu-vung-thu';
function tmpProject(vocab, extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-media-'));
  const dir = path.join(root, 'content', 'sessions', SESSION_ID);
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(root, 'tai-lieu'), { recursive: true });
  const file = path.join(dir, 'session.json');
  writeJSON(file, { $schema: '../../schema/session.schema.json', date: '2026-10-02', title: 'Part 1: Từ vựng thử', parts: [1], vocab, exercises: [], ...extra });
  return {
    root, dir, file,
    json: () => readJSON(file),
    vocab: (w) => readJSON(file).vocab.find((v) => v.word === w),
    has: (rel) => fs.existsSync(path.join(root, ...rel.split('/'))),
    read: (rel) => fs.readFileSync(path.join(root, ...rel.split('/'))),
    rm: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

/** Chạy lệnh audio trên dự án tạm với fetch giả; trả về báo cáo, fetch (có calls) và đồng hồ. */
async function audioRun(p, opts = {}, r = route(), clock = fakeClock()) {
  const fetch = fakeFetch(clock, r);
  const client = wm.createClient({ fetch, now: clock.now, sleep: clock.sleep });
  const report = await runAudio({ root: p.root, sessionFile: p.file, client, today: TODAY, ...opts });
  return { report, fetch, clock };
}
async function imageRun(fn, p, opts = {}, r = route(), clock = fakeClock()) {
  const fetch = fakeFetch(clock, r);
  const client = wm.createClient({ fetch, now: clock.now, sleep: clock.sleep });
  const res = await fn({ root: p.root, sessionFile: p.file, client, today: TODAY, ...opts });
  return { res, fetch, clock };
}
const hosts = (calls) => calls.map((c) => new URL(c.url).hostname);
const gaps = (calls) => calls.slice(1).map((c, i) => c.at - calls[i].at);

// ---------- Lệnh audio ----------
test('audio: chọn bản ghi theo giọng (tiền tố tệp, nhãn), bỏ tiếng Pháp, lọc giấy phép, theo loại từ; tải MP3 hoặc tệp gốc WAV nhỏ', async () => {
  const p = tmpProject([
    { word: 'itinerary', meaning: 'lịch trình', pos: 'n' },
    { word: 'warehouse', meaning: 'nhà kho', pos: 'n' },
    { word: 'record', meaning: 'hồ sơ, bản ghi', pos: 'n' },
    { word: 'refund', meaning: 'hoàn tiền' },
    { word: 'agenda', meaning: 'chương trình họp', pos: 'n' },
  ]);
  try {
    const { report: r, fetch } = await audioRun(p);
    assert.equal(r.stopped, '');
    // 1 Wiktionary (5 từ một lô) + 1 Commons (9 tệp một lô) + 4 lần tải
    assert.deepEqual(hosts(fetch.calls), ['en.wiktionary.org', 'commons.wikimedia.org', ...Array(4).fill('upload.wikimedia.org')]);
    assert.equal(r.requests, 6);
    const commonsTitles = new URL(fetch.calls[1].url).searchParams.get('titles').split('|');
    assert.ok(!commonsTitles.some((t) => t.startsWith('File:Fr-')), 'bản ghi tiếng Pháp không được hỏi');
    assert.equal(new URL(fetch.calls[1].url).searchParams.get('prop'), 'videoinfo');
    // Tải bản chuyển mã MP3; tệp gốc WAV nhỏ khi không có MP3
    assert.ok(fetch.calls[2].url.endsWith('En-us-itinerary.ogg.mp3'), fetch.calls[2].url);
    assert.ok(fetch.calls[3].url.endsWith('Vealhurl-itinerary.wav'), fetch.calls[3].url);
    assert.deepEqual(p.vocab('itinerary').audio, { us: 'tai-lieu/tu-vung/itinerary.us.commons.mp3', uk: 'tai-lieu/tu-vung/itinerary.uk.commons.wav' });
    assert.deepEqual(p.vocab('warehouse').audio, { us: 'tai-lieu/tu-vung/warehouse.us.commons.mp3' });
    assert.deepEqual(p.vocab('record').audio, { us: 'tai-lieu/tu-vung/record.us.commons.mp3' });
    assert.ok(fetch.calls.some((c) => c.url.includes('record-noun')) && !fetch.calls.some((c) => c.url.includes('record-verb.ogg.mp3')));
    assert.equal(p.vocab('refund').audio, undefined);
    assert.equal(p.vocab('agenda').audio, undefined);
    for (const f of ['itinerary.us.commons.mp3', 'itinerary.uk.commons.wav', 'warehouse.us.commons.mp3', 'record.us.commons.mp3']) {
      assert.ok(p.has(`tai-lieu/tu-vung/${f}`), f);
    }
    // Giấy phép bị loại: NC và GFDL; giọng Anh, Úc của warehouse không có
    assert.deepEqual(r.rejected.map((x) => [x.title, x.accent]).sort(), [['File:En-au-warehouse.ogg', 'au'], ['File:En-uk-warehouse.ogg', 'uk']]);
    assert.deepEqual(r.ambiguous.map((x) => [x.word, [...x.kinds].sort()]), [['refund', ['n', 'v']]]);
    assert.deepEqual(r.silent.sort(), ['agenda', 'refund']);
    assert.deepEqual(r.missing.find((m) => m.word === 'warehouse').accents, ['uk', 'au', 'ca']);
    // Ghi công từng giọng; tác giả từ HTML
    assert.equal(p.vocab('itinerary').audioCredit, 'Mỹ: Flukas · CC BY-SA 3.0 · Wikimedia Commons (En-us-itinerary.ogg); '
      + 'Anh: Vealhurl · CC BY-SA 4.0 · Wikimedia Commons (LL-Q1860 (eng)-Vealhurl-itinerary.wav)');
    assert.equal(p.vocab('warehouse').audioCredit, 'Mỹ: Anonymous & friends · CC0 · Wikimedia Commons (En-us-warehouse.ogg)');
    // Kết quả hợp lệ với validator (tệp có thật, có ghi công) và giữ định dạng formatJSON
    const e = { id: SESSION_ID, dir: p.dir, json: p.json(), lesson: '', errors: [], warnings: [] };
    check([e], { root: p.root });
    assert.deepEqual([e.errors, e.warnings], [[], []]);
    assert.equal(fs.readFileSync(p.file, 'utf8'), `${formatJSON(p.json())}\n`);
    assert.ok(fs.readFileSync(p.file, 'utf8').split('\n').some((l) => l.includes('"word": "itinerary"') && l.includes('"audio": { "us": ')), 'từ vẫn trên một dòng');
  } finally { p.rm(); }
});

test('audio: tệp ghi công _nguon.json đủ trường; chạy lại không tải lại, không đổi tệp nào; mất giá trị trong session.json thì dùng lại tệp đã tải (0 yêu cầu)', async () => {
  const p = tmpProject([{ word: 'itinerary', meaning: 'lịch trình', pos: 'n' }, { word: 'warehouse', meaning: 'nhà kho' }, { word: 'record', meaning: 'hồ sơ', pos: 'n' }]);
  try {
    const first = await audioRun(p, { accents: ['us'] });
    assert.equal(first.report.downloaded.length, 3);
    const credits = readCredits(p.root);
    assert.deepEqual(Object.keys(credits), ['itinerary.us.commons.mp3', 'record.us.commons.mp3', 'warehouse.us.commons.mp3']);
    const FIELDS = ['term', 'accent', 'kind', 'source', 'sourceTitle', 'sourceUrl', 'author', 'license', 'licenseUrl', 'retrieved', 'modified', 'sha256'];
    for (const [name, x] of Object.entries(credits)) {
      assert.deepEqual(Object.keys(x), FIELDS, name);
      assert.equal(x.sha256, (await import('node:crypto')).createHash('sha256').update(p.read(`tai-lieu/tu-vung/${name}`)).digest('hex'));
    }
    assert.deepEqual(credits['itinerary.us.commons.mp3'], {
      term: 'itinerary', accent: 'us', kind: 'word', source: 'commons', sourceTitle: 'File:En-us-itinerary.ogg',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File%3AEn-us-itinerary.ogg', author: 'Flukas', license: 'CC BY-SA 3.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0', retrieved: TODAY, modified: '2020-01-02T03:04:05Z', sha256: credits['itinerary.us.commons.mp3'].sha256,
    });
    const snap = () => [fs.readFileSync(p.file, 'utf8'), fs.readFileSync(path.join(p.root, ...CREDITS.split('/')), 'utf8'), fs.readdirSync(path.join(p.root, 'tai-lieu', 'tu-vung')).sort()];
    const before = snap();
    const second = await audioRun(p, { accents: ['us'] });
    assert.equal(second.fetch.calls.length, 0, 'mọi từ đã có giọng Mỹ: không gọi mạng');
    assert.deepEqual(snap(), before);
    // session.json mất audio (vd. ghi dở): lần sau dùng lại tệp đã tải, không gọi mạng
    const j = p.json();
    for (const v of j.vocab) { delete v.audio; delete v.audioCredit; }
    writeJSON(p.file, j);
    const third = await audioRun(p, { accents: ['us'] });
    assert.equal(third.fetch.calls.length, 0);
    assert.equal(third.report.reused.length, 3);
    assert.deepEqual(snap(), before);
    // Cả 4 giọng: chỉ tìm giọng còn thiếu, không tải lại tệp đã có
    const all = await audioRun(p);
    assert.ok(!all.fetch.calls.some((c) => c.url.includes('En-us-itinerary.ogg.mp3')), 'không tải lại bản đã có');
    assert.deepEqual(all.report.downloaded.map((d) => `${d.word}.${d.accent}`), ['itinerary.uk']);
  } finally { p.rm(); }
});

test('audio: không ghi đè giá trị đã có nếu thiếu --overwrite; giữ ghi công cũ của tệp người học; đọc lại session.json trước khi ghi', async () => {
  const p = tmpProject([
    { word: 'itinerary', meaning: 'lịch trình', audio: { us: 'tai-lieu/rieng/itinerary.mp3' }, audioCredit: 'Bản ghi của người học' },
    { word: 'warehouse', meaning: 'nhà kho' },
  ]);
  try {
    fs.mkdirSync(path.join(p.root, 'tai-lieu', 'rieng'));
    fs.writeFileSync(path.join(p.root, 'tai-lieu', 'rieng', 'itinerary.mp3'), mp3(4000, 9));
    // Trong lúc tải, người học (hoặc agent) sửa session.json: thêm ghi chú, thêm từ, đặt audio cho warehouse
    let edited = false;
    const r = route({
      [mp3Url('File:En-us-warehouse.ogg')]: (url) => {
        if (!edited) {
          edited = true;
          const j = readJSON(p.file);
          j.vocab[0].note = 'ghi chú mới';
          j.vocab.push({ word: 'memo', meaning: 'bản ghi nhớ' });
          j.vocab[1].audio = { us: 'tai-lieu/rieng/itinerary.mp3' };
          writeJSON(p.file, j);
        }
        return bin(mp3(3500, 2));
      },
    });
    const { report, fetch } = await audioRun(p, { accents: ['us', 'uk'] }, r);
    assert.ok(!new URL(fetch.calls[1].url).searchParams.get('titles').includes('En-us-itinerary'), 'giọng Mỹ đã có: không tìm');
    const it = p.vocab('itinerary');
    assert.equal(it.audio.us, 'tai-lieu/rieng/itinerary.mp3');
    assert.equal(it.audio.uk, 'tai-lieu/tu-vung/itinerary.uk.commons.wav');
    assert.equal(it.audioCredit, 'Bản ghi của người học; Anh: Vealhurl · CC BY-SA 4.0 · Wikimedia Commons (LL-Q1860 (eng)-Vealhurl-itinerary.wav)');
    assert.equal(it.note, 'ghi chú mới', 'thay đổi trong lúc tải được giữ');
    assert.ok(p.vocab('memo'));
    assert.deepEqual(p.vocab('warehouse').audio, { us: 'tai-lieu/rieng/itinerary.mp3' }, 'giá trị vừa có không bị ghi đè');
    assert.deepEqual(report.kept.map((k) => [k.word, k.accent]), [['warehouse', 'us']]);
    // --overwrite: thay giá trị cũ bằng bản ghi tìm được; tệp cũ của người học vẫn còn
    const again = await audioRun(p, { accents: ['us'], overwrite: true });
    assert.equal(again.report.stopped, '');
    assert.equal(p.vocab('itinerary').audio.us, 'tai-lieu/tu-vung/itinerary.us.commons.mp3');
    assert.ok(p.has('tai-lieu/rieng/itinerary.mp3'));
    assert.match(p.vocab('itinerary').audioCredit, /^Mỹ: Flukas .*; Anh: Vealhurl/);
  } finally { p.rm(); }
});

test('audio: --dry-run chỉ tìm (gọi API), không tải, không ghi tệp nào', async () => {
  const p = tmpProject([{ word: 'itinerary', meaning: 'lịch trình' }, { word: 'agenda', meaning: 'chương trình họp' }]);
  try {
    const before = fs.readFileSync(p.file, 'utf8');
    const { report, fetch } = await audioRun(p, { dryRun: true, accents: ['us', 'uk'] });
    assert.deepEqual(hosts(fetch.calls), ['en.wiktionary.org', 'commons.wikimedia.org']);
    assert.deepEqual(report.planned.map((x) => [x.word, x.accent, x.title]), [['itinerary', 'us', 'File:En-us-itinerary.ogg'], ['itinerary', 'uk', 'File:LL-Q1860 (eng)-Vealhurl-itinerary.wav']]);
    assert.deepEqual(report.silent, ['agenda']);
    assert.equal(fs.readFileSync(p.file, 'utf8'), before);
    assert.ok(!p.has('tai-lieu/tu-vung'));
  } finally { p.rm(); }
});

test('audio: bản MP3 trả 404 thì lấy tệp gốc Ogg nhỏ; tệp tải về sai byte đầu hoặc quá nhỏ thì bỏ, không ghi', async () => {
  const p = tmpProject([{ word: 'warehouse', meaning: 'nhà kho' }, { word: 'itinerary', meaning: 'lịch trình' }, { word: 'record', meaning: 'hồ sơ', pos: 'n' }]);
  try {
    const r = route({
      [mp3Url('File:En-us-warehouse.ogg')]: () => notFound(),
      [mp3Url('File:En-us-itinerary.ogg')]: () => bin(htmlPage()),
      [origUrl('File:En-us-itinerary.ogg')]: () => bin(htmlPage()),
      [mp3Url('File:En-us-record-noun.ogg')]: () => bin(mp3(1000)),
    });
    const { report } = await audioRun(p, { accents: ['us'] }, r);
    assert.equal(report.stopped, '');
    assert.deepEqual(p.vocab('warehouse').audio, { us: 'tai-lieu/tu-vung/warehouse.us.commons.ogg' });
    assert.equal(p.vocab('itinerary').audio, undefined);
    assert.equal(p.vocab('record').audio, undefined);
    assert.deepEqual(report.failed.map((f) => f.word).sort(), ['itinerary', 'record']);
    assert.match(report.failed.find((f) => f.word === 'itinerary').why, /không phải âm thanh/);
    assert.match(report.failed.find((f) => f.word === 'record').why, /quá nhỏ/);
    assert.deepEqual(Object.keys(readCredits(p.root)), ['warehouse.us.commons.ogg']);
  } finally { p.rm(); }
});

test('audio: lỗi mạng giữa chừng thì dừng gọn, giữ tệp đã tải (có ghi công, có trong session.json), không tạo giọng máy; chạy lại tải tiếp', async () => {
  const p = tmpProject([{ word: 'itinerary', meaning: 'lịch trình' }, { word: 'warehouse', meaning: 'nhà kho' }]);
  try {
    let sapiCalled = false;
    const sapiEngine = { voices: async () => { sapiCalled = true; return []; }, synth: async () => new Map() };
    const r = route({
      [origUrl('File:LL-Q1860 (eng)-Vealhurl-itinerary.wav')]: () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); },
    });
    const { report, fetch } = await audioRun(p, { accents: ['us', 'uk'], sapi: true, sapiEngine }, r);
    assert.match(report.stopped, /không kết nối được upload\.wikimedia\.org \(ECONNRESET\)/);
    assert.equal(fetch.calls.length, 4, 'dừng ngay sau lỗi, không thử các tệp còn lại');
    assert.equal(sapiCalled, false);
    assert.deepEqual(p.vocab('itinerary').audio, { us: 'tai-lieu/tu-vung/itinerary.us.commons.mp3' });
    assert.deepEqual(Object.keys(readCredits(p.root)), ['itinerary.us.commons.mp3']);
    const next = await audioRun(p, { accents: ['us', 'uk'] });
    assert.equal(next.report.stopped, '');
    assert.ok(!next.fetch.calls.some((c) => c.url.endsWith('En-us-itinerary.ogg.mp3')));
    assert.deepEqual(p.vocab('itinerary').audio, { us: 'tai-lieu/tu-vung/itinerary.us.commons.mp3', uk: 'tai-lieu/tu-vung/itinerary.uk.commons.wav' });
    assert.deepEqual(p.vocab('warehouse').audio, { us: 'tai-lieu/tu-vung/warehouse.us.commons.mp3' });
  } finally { p.rm(); }
});

test('audio: _nguon.json hỏng thì dừng trước khi gọi mạng, không ghi gì', async () => {
  const p = tmpProject([{ word: 'itinerary', meaning: 'lịch trình' }]);
  try {
    fs.mkdirSync(path.join(p.root, 'tai-lieu', 'tu-vung'));
    fs.writeFileSync(path.join(p.root, 'tai-lieu', 'tu-vung', '_nguon.json'), '{ hỏng');
    const clock = fakeClock();
    const fetch = fakeFetch(clock, route());
    await assert.rejects(runAudio({ root: p.root, sessionFile: p.file, client: wm.createClient({ fetch, now: clock.now, sleep: clock.sleep }) }), (e) => e instanceof UsageError && /_nguon\.json/.test(e.message));
    assert.equal(fetch.calls.length, 0);
  } finally { p.rm(); }
});

test('audio --sapi: giọng Windows cho giọng còn trống; không có giọng vùng đó thì dùng giọng Mỹ và ghi vào "us"; không thay bản ghi đã có; dữ liệu đi qua biến môi trường', async () => {
  const p = tmpProject([
    { word: 'itinerary', meaning: 'lịch trình' },
    { word: 'agenda', meaning: 'chương trình họp' },
    { word: 'memo', meaning: 'bản ghi nhớ', audio: { us: 'tai-lieu/rieng/memo.mp3' }, audioCredit: 'Bản ghi của người học' },
  ]);
  try {
    fs.mkdirSync(path.join(p.root, 'tai-lieu', 'rieng'));
    fs.writeFileSync(path.join(p.root, 'tai-lieu', 'rieng', 'memo.mp3'), mp3(4000, 8));
    const synthCalls = [];
    const engine = (voices) => ({
      voices: async () => voices,
      synth: async (tasks) => {
        synthCalls.push(...tasks);
        const out = new Map();
        for (const t of tasks) { fs.writeFileSync(t.out, wav(5000 + t.text.length, t.voice.length)); out.set(t.i, { ok: true, error: '' }); }
        return out;
      },
    });
    const { report } = await audioRun(p, { accents: ['us', 'uk'], sapi: true, overwrite: true, sapiEngine: engine([{ name: 'Microsoft Zira Desktop', culture: 'en-US' }]) });
    // itinerary: Mỹ và Anh từ Commons; agenda: không có bản ghi → giọng Zira cho "us" (Anh không có giọng: không gắn nhãn sai)
    assert.deepEqual(synthCalls.map((t) => [t.text, t.voice]), [['agenda', 'Microsoft Zira Desktop']]);
    assert.deepEqual(p.vocab('agenda').audio, { us: 'tai-lieu/tu-vung/agenda.us.sapi.wav' });
    assert.equal(p.vocab('agenda').audioCredit, 'Mỹ: Giọng Windows (Microsoft Zira Desktop), tạo trên máy');
    assert.ok(report.notes.some((n) => /en-GB/.test(n)), report.notes.join(' | '));
    // memo: bản ghi của người học giữ nguyên, kể cả với --overwrite (máy không thay bản ghi người thật)
    assert.deepEqual(p.vocab('memo').audio, { us: 'tai-lieu/rieng/memo.mp3' });
    assert.ok(!synthCalls.some((t) => t.text === 'memo'));
    const credits = readCredits(p.root);
    assert.deepEqual({ ...credits['agenda.us.sapi.wav'], sha256: '' }, {
      term: 'agenda', accent: 'us', kind: 'word', source: 'windows-sapi', sourceTitle: 'Microsoft Zira Desktop', sourceUrl: '',
      author: 'Giọng Windows (Microsoft Zira Desktop)', license: '', licenseUrl: '', retrieved: TODAY, modified: '', sha256: '',
    });
    assert.ok(!fs.readdirSync(path.join(p.root, 'tai-lieu', 'tu-vung')).some((f) => f.endsWith('.part')), 'không còn tệp tạm');
    // Có giọng Anh: tạo "uk" cho các từ còn trống giọng Anh (itinerary đã có bản ghi người thật)
    synthCalls.length = 0;
    await audioRun(p, { accents: ['uk'], sapi: true, sapiEngine: engine([{ name: 'Microsoft Zira Desktop', culture: 'en-US' }, { name: 'Microsoft Hazel Desktop', culture: 'en-GB' }]) });
    assert.deepEqual(synthCalls.map((t) => [t.text, t.voice]), [['agenda', 'Microsoft Hazel Desktop'], ['memo', 'Microsoft Hazel Desktop']]);
    assert.deepEqual(p.vocab('agenda').audio, { us: 'tai-lieu/tu-vung/agenda.us.sapi.wav', uk: 'tai-lieu/tu-vung/agenda.uk.sapi.wav' });
    assert.deepEqual(p.vocab('memo').audio, { us: 'tai-lieu/rieng/memo.mp3', uk: 'tai-lieu/tu-vung/memo.uk.sapi.wav' });
    assert.equal(p.vocab('memo').audioCredit, 'Bản ghi của người học; Anh: Giọng Windows (Microsoft Hazel Desktop), tạo trên máy');
  } finally { p.rm(); }

  // windowsSapi: mã PowerShell cố định (-EncodedCommand), chữ và đường dẫn chỉ đi qua biến môi trường
  const spawned = [];
  const spawn = (cmd, args, opts) => {
    spawned.push({ cmd, args, env: opts.env });
    return { status: 0, stdout: opts.env.NHIP_SAPI_MODE === 'voices' ? 'Microsoft Zira Desktop\ten-US\r\n' : 'OK\t0\r\n', stderr: '' };
  };
  const eng = windowsSapi({ spawn, platform: 'win32' });
  assert.deepEqual(await eng.voices(), [{ name: 'Microsoft Zira Desktop', culture: 'en-US' }]);
  const res = await eng.synth([{ i: 0, voice: 'Microsoft Zira Desktop', out: 'C:\\x\\a.wav', text: "it's $(Remove-Item x)\tz" }]);
  assert.deepEqual(res.get(0), { ok: true, error: '' });
  const last = spawned[spawned.length - 1];
  assert.equal(last.cmd, 'powershell.exe');
  const script = Buffer.from(last.args[last.args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
  assert.match(script, /System\.Speech/);
  assert.ok(!script.includes('Remove-Item') && !last.args.join(' ').includes('Remove-Item'), 'chữ không nằm trong mã hay đối số');
  assert.equal(last.env.NHIP_SAPI_JOBS, "0\tMicrosoft Zira Desktop\tC:\\x\\a.wav\tit's $(Remove-Item x) z");
  await assert.rejects(windowsSapi({ spawn, platform: 'linux' }).voices(), /chỉ có trên Windows/);
});

test('audio: hàm chọn — nhãn giọng, loại từ, mẫu wikitext, giấy phép', () => {
  assert.equal(wm.accentOf('En-us-x.ogg'), 'us');
  assert.equal(wm.accentOf('En-GB-x.ogg'), 'uk');
  assert.equal(wm.accentOf('LL-Q1860 (eng)-A-x.wav', 'Southern England'), 'uk');
  assert.equal(wm.accentOf('x.ogg', 'General Australian'), 'au');
  assert.equal(wm.accentOf('x.ogg', 'Canada'), 'ca');
  assert.equal(wm.accentOf('x.ogg', 'Audio (US)'), 'us');
  assert.equal(wm.accentOf('x.ogg', 'US, UK'), '', 'mơ hồ');
  assert.equal(wm.accentOf('x.ogg', 'Scotland'), '');
  assert.equal(wm.accentOf('x.ogg', ''), '');
  assert.equal(wm.posHint('En-us-record-noun.ogg'), 'n');
  assert.equal(wm.posHint('En-us-refund (verb).ogg'), 'v');
  assert.equal(wm.posHint('En-us-envelope.ogg'), '');
  assert.deepEqual(wm.audioTemplates('{{audio|en|En-us-a.ogg|a={{lb|en|US}}}} {{audio|En-uk-a.ogg|Audio (UK)|lang=en}} {{audio|de|De-a.ogg}} {{Audio-IPA|en|En-au-a.ogg|/a/}}'),
    [{ file: 'En-us-a.ogg', label: 'US' }, { file: 'En-uk-a.ogg', label: 'Audio (UK)' }, { file: 'En-au-a.ogg', label: '/a/' }]);
  const recs = wm.pageRecordings(WIKITEXT.record);
  assert.deepEqual(chooseRecording(recs, 'v').pick.title, 'File:En-us-record-verb.ogg');
  assert.deepEqual(chooseRecording(recs, '').ambiguous.sort(), ['n', 'v']);
  const ok = (x) => wm.licenseInfo(x).ok;
  for (const x of [{ code: 'cc-by-sa-3.0' }, { code: 'cc-by-4.0' }, { code: 'cc0' }, { code: 'pd' }, { short: 'Public domain' }, { short: 'CC BY-SA 3.0 de' }, { short: 'CC BY 2.5' }]) {
    assert.equal(ok(x), true, JSON.stringify(x));
  }
  for (const x of [{ code: 'cc-by-nc-sa-3.0' }, { code: 'cc-by-nd-4.0' }, { code: 'gfdl' }, { code: 'fal' }, { short: 'Attribution' }, { code: 'cc-by-sa-3.0', nonFree: 'true' }, {}]) {
    assert.equal(ok(x), false, JSON.stringify(x));
  }
  assert.equal(wm.licenseInfo({ code: 'cc-by-sa-4.0' }).short, 'CC BY-SA 4.0');
  assert.equal(wm.plainText('<a href="x">A &amp; B</a>&lt;i&gt;C&lt;/i&gt; &#x1F4E6;'), 'A & BC 📦');
  assert.equal(mediaSlug('Take over'), 'take-over');
  assert.equal(mediaSlug('Résumé'), 'resume');
  assert.equal(audioCreditFor({ us: 'tai-lieu/rieng/a.mp3' }, {}, 'Mỹ: cũ; Bản ghi của người học'), 'Bản ghi của người học');
});

// ---------- Giới hạn tốc độ (đồng hồ giả) ----------
test('mạng: ≤ 10 yêu cầu mỗi phút (cách nhau ≥ 6 giây), theo Retry-After (giây và ngày HTTP), dừng khi phải chờ quá lâu; nhớ yêu cầu cuối của lần chạy trước', async () => {
  const clock = fakeClock();
  const fetch = fakeFetch(clock, () => json({ ok: 1 }));
  const c = wm.createClient({ fetch, now: clock.now, sleep: clock.sleep });
  for (let i = 0; i < 25; i++) await c.getJSON(`${wm.COMMONS_API}?i=${i}`);
  assert.equal(fetch.calls[0].at, T0, 'yêu cầu đầu không phải chờ');
  assert.ok(gaps(fetch.calls).every((g) => g >= 6000), gaps(fetch.calls).join(','));
  for (const call of fetch.calls) assert.ok(fetch.calls.filter((x) => x.at >= call.at && x.at < call.at + 60000).length <= 10);
  assert.equal(c.stats.requests, 25);

  // 429 kèm Retry-After: 20 giây → chờ 20 giây rồi thử lại
  const c2 = fakeClock();
  const f2 = fakeFetch(c2, (url, n) => (n === 1 ? json({}, 429, { 'retry-after': '20' }) : json({ ok: 2 })));
  assert.deepEqual(await wm.createClient({ fetch: f2, now: c2.now, sleep: c2.sleep }).getJSON(wm.WIKTIONARY_API), { ok: 2 });
  assert.equal(f2.calls[1].at - f2.calls[0].at, 20000);
  // 503 kèm Retry-After dạng ngày HTTP
  const c3 = fakeClock();
  const f3 = fakeFetch(c3, (url, n) => (n === 1 ? json({}, 503, { 'retry-after': new Date(T0 + 45000).toUTCString() }) : json({ ok: 3 })));
  await wm.createClient({ fetch: f3, now: c3.now, sleep: c3.sleep }).getJSON(wm.WIKTIONARY_API);
  assert.equal(f3.calls[1].at - f3.calls[0].at, 45000);
  // Retry-After một giờ: dừng ngay, không ngồi chờ
  const c4 = fakeClock();
  const f4 = fakeFetch(c4, () => json({}, 429, { 'retry-after': '3600' }));
  await assert.rejects(wm.createClient({ fetch: f4, now: c4.now, sleep: c4.sleep }).getJSON(wm.WIKTIONARY_API), (e) => e instanceof wm.NetError && e.code === 'rate' && /3600 giây/.test(e.message));
  assert.equal(f4.calls.length, 1);
  assert.ok(c4.t - T0 < 120000);
  // 503 không có Retry-After: chờ tăng dần, sau 3 lần thì dừng
  const c5 = fakeClock();
  const f5 = fakeFetch(c5, () => json({}, 503));
  await assert.rejects(wm.createClient({ fetch: f5, now: c5.now, sleep: c5.sleep }).getJSON(wm.WIKTIONARY_API), (e) => e.code === 'rate');
  assert.deepEqual(gaps(f5.calls), [12000, 24000]);
  // Lần chạy trước vừa gọi 1 giây trước: yêu cầu đầu chờ thêm 5 giây
  const c6 = fakeClock();
  const f6 = fakeFetch(c6, () => json({}));
  await wm.createClient({ fetch: f6, now: c6.now, sleep: c6.sleep, lastAt: T0 - 1000 }).getJSON(wm.WIKTIONARY_API);
  assert.equal(f6.calls[0].at, T0 + 5000);
  // Lỗi của API MediaWiki (HTTP 200 kèm error) và dữ liệu không phải JSON
  const c7 = fakeClock();
  const f7 = fakeFetch(c7, (url, n) => (n === 1 ? json({ error: { code: 'ratelimited', info: 'chậm lại' } }) : new Response('<html>')));
  const cl7 = wm.createClient({ fetch: f7, now: c7.now, sleep: c7.sleep });
  await assert.rejects(cl7.getJSON(wm.COMMONS_API), /ratelimited/);
  await assert.rejects(cl7.getJSON(wm.COMMONS_API), /không phải JSON/);
  assert.equal(wm.retryAfterMs('7', 0), 7000);
  assert.equal(wm.retryAfterMs('abc', 0), null);
});

test('mạng: chỉ gọi https tới Wiktionary, Commons, upload.wikimedia.org, Openverse (không Unsplash); chuyển hướng ra ngoài bị chặn; tệp quá lớn bị từ chối', async () => {
  const clock = fakeClock();
  const fetch = fakeFetch(clock, (url) => (url.includes('/redirect') ? new Response(null, { status: 302, headers: { location: 'https://images.unsplash.com/x.jpg' } }) : bin(Buffer.alloc(3000), 200, { 'content-length': '3000' })));
  const c = wm.createClient({ fetch, now: clock.now, sleep: clock.sleep });
  for (const bad of ['http://commons.wikimedia.org/w/api.php', 'https://images.unsplash.com/photo.jpg', 'https://example.com/x', 'https://user:pw@commons.wikimedia.org/', 'https://commons.wikimedia.org:8443/']) {
    await assert.rejects(c.getJSON(bad), (e) => e instanceof wm.NetError && e.code === 'url', bad);
  }
  assert.equal(fetch.calls.length, 0, 'URL bị chặn trước khi gọi fetch');
  await assert.rejects(c.getBinary(`${UP}/redirect`), (e) => e.code === 'url');
  assert.equal(fetch.calls.length, 1);
  await assert.rejects(c.getBinary(`${UP}/x.mp3`, { maxBytes: 1000 }), (e) => e.code === 'size');
  assert.ok(!wm.ALLOWED_HOSTS.some((h) => /unsplash/i.test(h)));
});

test('mạng: User-Agent chung, không có email, tên hay dữ liệu cá nhân trong mã dựng header, header và URL của mọi yêu cầu', async () => {
  const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
  const read = (f) => fs.readFileSync(new URL(`../lib/${f}`, import.meta.url), 'utf8');
  const src = read('wikimedia.mjs');
  const m = src.match(/===== Header của mọi yêu cầu: BẮT ĐẦU =====([\s\S]*?)===== Header của mọi yêu cầu: KẾT THÚC =====/);
  assert.ok(m, 'wikimedia.mjs cần đoạn dựng header có đánh dấu');
  assert.ok(!m[1].includes('@'), 'đoạn dựng header không được có "@"');
  assert.ok(!EMAIL.test(m[1]));
  assert.ok(!/process\.env|os\.|userInfo|hostname|USERNAME|USERPROFILE|homedir/.test(m[1]), 'không đọc dữ liệu của máy hay người dùng');
  assert.equal(wm.USER_AGENT, UA);
  assert.ok(!wm.USER_AGENT.includes('@'));
  for (const f of ['wikimedia.mjs', 'audio.mjs', 'images.mjs']) assert.ok(!EMAIL.test(read(f)), `${f} có địa chỉ email`);
  assert.deepEqual(wm.requestHeaders(), { 'User-Agent': UA, Accept: 'application/json' });
  assert.deepEqual(wm.requestHeaders(true), { 'User-Agent': UA, Accept: '*/*' });

  // Mọi yêu cầu thật sự gửi đi (audio, tìm ảnh, chọn ảnh)
  const p = tmpProject([{ word: 'itinerary', meaning: 'lịch trình' }, { word: 'warehouse', meaning: 'nhà kho' }]);
  try {
    const calls = [];
    calls.push(...(await audioRun(p)).fetch.calls);
    calls.push(...(await imageRun(listImages, p, { word: 'warehouse' })).fetch.calls);
    calls.push(...(await imageRun(pickImage, p, { pick: 'warehouse=File:Warehouse interior.jpg' })).fetch.calls);
    assert.ok(calls.length >= 8);
    const personal = [os.userInfo().username, os.hostname()].filter((x) => x && x.length >= 4).map((x) => x.toLowerCase());
    for (const c of calls) {
      assert.deepEqual(Object.keys(c.headers).sort(), ['Accept', 'User-Agent']);
      assert.equal(c.headers['User-Agent'], UA);
      assert.equal(c.init.method, 'GET');
      assert.equal(c.init.body, undefined);
      const all = decodeURIComponent(`${c.url} ${JSON.stringify(c.headers)}`).toLowerCase();
      assert.ok(!all.includes('@'), c.url);
      for (const x of personal) assert.ok(!all.includes(x) && !all.includes(x.replace(/ /g, '+')), `dữ liệu máy trong yêu cầu: ${c.url}`);
    }
  } finally { p.rm(); }
});

// ---------- Lệnh image ----------
test('image --list: ứng viên Commons (bitmap, lọc giấy phép, ảnh thu nhỏ 330 px), thêm Openverse khi ít; không tải gì', async () => {
  const p = tmpProject([{ word: 'warehouse', meaning: 'nhà kho', pos: 'n' }, { word: 'reimbursement', meaning: 'sự hoàn tiền', image: 'tai-lieu/x.jpg' }]);
  try {
    const { res, fetch } = await imageRun(listImages, p);
    assert.deepEqual(res.words.map((w) => w.word), ['warehouse'], 'chỉ từ chưa có ảnh');
    assert.deepEqual(hosts(fetch.calls), ['www.wikidata.org', 'www.wikidata.org', 'www.wikidata.org', 'commons.wikimedia.org', 'commons.wikimedia.org', 'api.openverse.org'], 'chỉ gọi API, không tải ảnh');
    const wd = fetch.calls.slice(0, 2).map((c) => new URL(c.url).searchParams);
    assert.deepEqual(wd.map((q) => [q.get('language'), q.get('search')]), [['en', 'warehouse'], ['vi', 'nhà kho']], 'tìm theo từ và theo nghĩa tiếng Việt');
    const q = new URL(fetch.calls[4].url).searchParams;
    assert.equal(q.get('gsrsearch'), 'warehouse filetype:bitmap');
    assert.equal(q.get('iiurlwidth'), '330');
    assert.equal(new URL(fetch.calls[5].url).searchParams.get('license'), 'cc0,pdm,by,by-sa');
    assert.equal(new URL(fetch.calls[5].url).searchParams.get('mature'), 'false');
    const w = res.words[0];
    assert.equal(w.concept.id, 'Q181623', 'khái niệm khớp nghĩa "nhà kho", không phải ban nhạc');
    assert.equal(w.concept.confidence, 'cao');
    assert.equal(w.candidates[0].fromP18, true, 'ảnh đại diện của khái niệm lên đầu');
    assert.equal(w.auto.pick, 'File:Warehouse interior.jpg', 'chắc chắn: được tự chọn');
    assert.equal(w.rejected, 1, 'ảnh CC BY-NC bị loại');
    assert.equal(w.fallback, true);
    assert.deepEqual(w.candidates.map((c) => [c.source, c.pick, c.license.short]), [
      ['commons', 'File:Warehouse interior.jpg', 'CC BY-SA 4.0'],
      ['commons', 'File:Old warehouse.png', 'Public domain'],
      ['openverse', `openverse:${OV1}`, 'CC BY 2.0'],
      ['openverse', 'File:Warehouse Commons.jpg', 'CC0 1.0'],
    ]);
    for (const c of w.candidates) assert.ok(c.title && c.author && c.thumbUrl.startsWith('https://') && c.pageUrl.startsWith('https://'), JSON.stringify(c));
    assert.match(w.candidates[0].thumbUrl, /\/330px-/);
    // --word cho một từ (kể cả từ đã có ảnh); từ không có trong buổi → lỗi, không gọi mạng
    const one = await imageRun(listImages, p, { word: 'Reimbursement' });
    assert.deepEqual(one.res.words.map((x) => x.word), ['reimbursement']);
    const none = await imageRun(listImages, p, { word: 'khong-co' }).catch((e) => e);
    assert.ok(none instanceof UsageError);
  } finally { p.rm(); }
});

test('image --pick: tải ảnh 330 px (< 80 KB, đúng byte đầu), ghi công, đặt image/imageCredit; chọn lại thì dùng lại; từ chối giấy phép, ảnh lớn, tệp không phải ảnh', async () => {
  const p = tmpProject([{ word: 'warehouse', meaning: 'nhà kho', pos: 'n' }, { word: 'shelf', meaning: 'kệ' }, { word: 'pallet', meaning: 'tấm kê hàng' }]);
  try {
    const { res, fetch } = await imageRun(pickImage, p, { pick: 'warehouse=File:Warehouse interior.jpg' });
    assert.equal(fetch.calls.length, 2);
    assert.equal(new URL(fetch.calls[0].url).searchParams.get('iiurlwidth'), '330', 'cỡ chuẩn 330 (320 bị HTTP 400)');
    assert.equal(fetch.calls[1].url, thumbUrl('File:Warehouse interior.jpg'));
    assert.equal(res.file, 'tai-lieu/tu-vung/img/warehouse.jpg');
    assert.ok(p.read(res.file).length < 80 * 1024);
    assert.equal(p.vocab('warehouse').image, 'tai-lieu/tu-vung/img/warehouse.jpg');
    assert.equal(p.vocab('warehouse').imageCredit, 'Foo · CC BY-SA 4.0 · Wikimedia Commons (Warehouse interior.jpg)');
    const entry = readCredits(p.root)['warehouse.jpg'];
    assert.deepEqual({ ...entry, sha256: '' }, {
      term: 'warehouse', accent: null, kind: 'image', source: 'commons', sourceTitle: 'File:Warehouse interior.jpg',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File%3AWarehouse_interior.jpg', author: 'Foo', license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', retrieved: TODAY, modified: '2019-05-06T07:08:09Z', sha256: '',
    });
    const e = { id: SESSION_ID, dir: p.dir, json: p.json(), lesson: '', errors: [], warnings: [] };
    check([e], { root: p.root });
    assert.deepEqual([e.errors, e.warnings], [[], []]);
    // Đã có ảnh: cần --overwrite; chọn lại đúng ảnh đó với --overwrite thì dùng lại, không gọi mạng
    await assert.rejects(imageRun(pickImage, p, { pick: 'warehouse=File:Old warehouse.png' }), (x) => x instanceof UsageError && /--overwrite/.test(x.message));
    const same = await imageRun(pickImage, p, { pick: 'warehouse=File:Warehouse_interior.jpg', overwrite: true });
    assert.equal(same.fetch.calls.length, 0);
    assert.equal(same.res.reused, true);
    // Ảnh khác cho cùng từ (--overwrite): tên mới, ảnh cũ vẫn còn
    const other = await imageRun(pickImage, p, { pick: 'warehouse=File:Old warehouse.png', overwrite: true });
    assert.equal(other.res.file, 'tai-lieu/tu-vung/img/warehouse.png');
    assert.ok(p.has('tai-lieu/tu-vung/img/warehouse.jpg'));
    // Openverse: mã lấy từ --list; PNG nhận theo byte đầu
    const ov = await imageRun(pickImage, p, { pick: `shelf=openverse:${OV1}` });
    assert.deepEqual(hosts(ov.fetch.calls), ['api.openverse.org', 'api.openverse.org']);
    assert.equal(p.vocab('shelf').image, 'tai-lieu/tu-vung/img/shelf.png');
    assert.equal(p.vocab('shelf').imageCredit, 'Ann · CC BY 2.0 · flickr.com, qua Openverse');
    // Từ chối: giấy phép NC (không tải), ảnh ≥ 80 KB, tệp HTML; không ghi gì
    const before = fs.readFileSync(p.file, 'utf8');
    const nc = await imageRun(pickImage, p, { pick: 'pallet=File:Warehouse NC.jpg' }).catch((x) => x);
    assert.ok(nc instanceof UsageError && /CC BY-NC 2.0/.test(nc.message), String(nc));
    const ovNc = await imageRun(pickImage, p, { pick: `pallet=openverse:${OV2}` }).catch((x) => x);
    assert.ok(ovNc instanceof UsageError);
    await assert.rejects(imageRun(pickImage, p, { pick: 'pallet=File:Warehouse big.jpg' }), (x) => x instanceof UsageError && /80 KB/.test(x.message));
    await assert.rejects(imageRun(pickImage, p, { pick: 'pallet=File:Warehouse html.jpg' }), (x) => x instanceof UsageError && /không phải ảnh/.test(x.message));
    await assert.rejects(imageRun(pickImage, p, { pick: 'pallet=File:Không có.jpg' }), (x) => x instanceof UsageError && /không tìm thấy/.test(x.message));
    assert.equal(fs.readFileSync(p.file, 'utf8'), before);
    assert.ok(!fs.readdirSync(path.join(p.root, 'tai-lieu', 'tu-vung', 'img')).some((f) => f.startsWith('pallet')));
  } finally { p.rm(); }
  assert.deepEqual(parsePick('take over=https://commons.wikimedia.org/wiki/File:Take_over.jpg'), { word: 'take over', source: 'commons', title: 'File:Take over.jpg' });
  assert.deepEqual(parsePick(`a=OpenVerse:${OV1.toUpperCase()}`), { word: 'a', source: 'openverse', id: OV1 });
  for (const bad of ['warehouse', '=File:X.jpg', 'x=khong-phai-tep', 'x=openverse:123', 'x=File:a|b.jpg', true]) assert.throws(() => parsePick(bad), UsageError, String(bad));
});

// ---------- Schema và validator: trường mới ----------
function checkOne(root, json, lesson = '') {
  const e = { id: '2026-10-02-thu', dir: path.join(root, 'content', 'sessions', '2026-10-02-thu'), json, lesson, errors: [], warnings: [] };
  check([e], { root });
  return { errors: e.errors.map((x) => x.msg), warnings: e.warnings.map((x) => x.msg), e };
}
const session = (vocab, extra = {}) => ({ date: '2026-10-02', title: 'Buổi thử', vocab, ...extra });

test('schema v2: audio (giọng, tệp có thật trong tai-lieu/, đuôi), image, ghi công ≤ 300 ký tự, emoji đúng một, family 2–8 dạng từ', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-schema-'));
  try {
    const nfdName = `giọng-${'Việt'.normalize('NFD')}.mp3`;
    for (const f of ['tai-lieu/tu-vung/a.us.commons.mp3', 'tai-lieu/tu-vung/a.flac', 'tai-lieu/tu-vung/img/a.jpg', `tai-lieu/tu-vung/${nfdName}`]) {
      fs.mkdirSync(path.join(root, path.dirname(f)), { recursive: true });
      fs.writeFileSync(path.join(root, ...f.split('/')), 'x');
    }
    const good = {
      word: 'itinerary', meaning: 'lịch trình', pos: 'n', audio: { us: 'tai-lieu/tu-vung/a.us.commons.mp3', uk: `tai-lieu/tu-vung/${nfdName}` }, audioCredit: 'A · CC0 · Wikimedia Commons (A.ogg)',
      image: 'tai-lieu/tu-vung/img/a.jpg', imageCredit: 'B · CC BY 2.0 · Wikimedia Commons (B.jpg)', emoji: '🧳',
      family: [{ word: 'itinerary', pos: 'n' }, { word: 'itinerant', pos: 'adj' }],
    };
    let r = checkOne(root, session([good]));
    assert.deepEqual([r.errors, r.warnings], [[], []], 'đường dẫn NFD trong audio giữ nguyên, không bị nhắc NFC');
    for (const emoji of ['👍🏽', '👨‍👩‍👧', '🇻🇳', '1️⃣', '❤️']) assert.deepEqual(checkOne(root, session([{ ...good, emoji }])).errors, [], emoji);

    // Lỗi của validator (tệp, đường dẫn, đuôi, emoji)
    const err = (patch, re) => {
      const x = checkOne(root, session([{ ...good, ...patch }]));
      assert.ok(x.errors.some((m) => re.test(m)), `${JSON.stringify(patch)} → ${x.errors.join(' | ') || '(không lỗi)'}`);
    };
    err({ audio: { us: 'tai-lieu/tu-vung/khong-co.mp3' } }, /^\/vocab\/0: audio\.us: không tìm thấy tệp/);
    err({ audio: { us: 'tai-lieu\\tu-vung\\a.us.commons.mp3' } }, /phải dùng dấu \//);
    err({ audio: { us: 'content/a.mp3' } }, /phải là tệp trong tai-lieu\//);
    err({ audio: { us: 'tai-lieu/../x.mp3' } }, /phải là tệp trong tai-lieu\//);
    err({ audio: { us: 'C:/nhac/a.mp3' } }, /đường dẫn tương đối/);
    err({ audio: { us: 'https://upload.wikimedia.org/a.mp3' } }, /đường dẫn tương đối/);
    err({ audio: { us: 'tai-lieu/tu-vung/a.flac' } }, /đuôi phải là \.mp3, \.ogg, \.oga, \.opus, \.m4a, \.wav/);
    err({ image: 'tai-lieu/tu-vung/a.us.commons.mp3' }, /image: .*đuôi phải là \.jpg/);
    err({ image: 'tai-lieu/tu-vung/img/khong-co.png' }, /image: không tìm thấy tệp/);
    err({ image: '' }, /image: cần đường dẫn tệp/);
    err({ emoji: 'ab' }, /"emoji" phải là đúng một emoji/);
    err({ emoji: '😀😀' }, /đúng một emoji/);
    err({ emoji: '☎' }, /U\+FE0F/);
    // Lỗi schema (kiểu, khoá, độ dài, số phần tử)
    err({ audio: { fr: 'tai-lieu/tu-vung/a.us.commons.mp3' } }, /trường không hợp lệ "fr"/);
    err({ audio: 'tai-lieu/tu-vung/a.us.commons.mp3' }, /phải có kiểu object/);
    err({ audioCredit: 'x'.repeat(301) }, /tối đa 300 ký tự/);
    err({ imageCredit: 'x'.repeat(301) }, /tối đa 300 ký tự/);
    err({ family: [{ word: 'a', pos: 'n' }] }, /cần ít nhất 2 phần tử/);
    err({ family: Array.from({ length: 9 }, (_, i) => ({ word: `w${i}`, pos: 'n' })) }, /tối đa 8 phần tử/);
    err({ family: [{ word: 'a', pos: 'n' }, { word: 'b' }] }, /thiếu trường bắt buộc "pos"/);
    err({ family: [{ word: 'a', pos: 'n' }, { word: 'b', pos: 'noun' }] }, /phải là một trong/);
    err({ emoji: '' }, /cần ít nhất 1 ký tự/);

    // Lưu ý (▲)
    const warn = (v, re) => {
      const x = checkOne(root, session([v]));
      assert.deepEqual(x.errors, [], JSON.stringify(v));
      assert.ok(x.warnings.some((m) => re.test(m)), `${JSON.stringify(v)} → ${x.warnings.join(' | ') || '(không lưu ý)'}`);
    };
    const bare = { word: 'itinerary', meaning: 'lịch trình' };
    warn({ ...bare, audio: { us: 'tai-lieu/tu-vung/a.us.commons.mp3' } }, /có "audio" nhưng thiếu "audioCredit"/);
    warn({ ...bare, audioCredit: 'x' }, /có "audioCredit" nhưng không có "audio"/);
    warn({ ...bare, audio: {} }, /"audio" trống/);
    warn({ ...bare, image: 'tai-lieu/tu-vung/img/a.jpg' }, /có "image" nhưng thiếu "imageCredit"/);
    warn({ ...bare, imageCredit: 'x' }, /có "imageCredit" nhưng không có "image"/);
    warn({ ...bare, family: [{ word: 'a', pos: 'n' }, { word: 'A', pos: 'n' }] }, /\/vocab\/0\/family\/1: dạng từ "A" \(n\) bị lặp/);
    warn({ ...bare, family: [{ word: 'a', pos: 'n' }, { word: 'b /bi/', pos: 'v' }] }, /còn \/phiên âm\//);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  assert.equal(isOneEmoji('📦'), true);
  assert.equal(isOneEmoji('a📦'), false);
  assert.equal(isOneEmoji(''), false);
});

test('schema v2: mẫu 7 phần ("mau": 7) cần ## Tóm tắt, ## Trọng tâm, ## Tự kiểm tra trong lesson.md; cờ "flags" nhắc ▲ và đi vào data/content.js', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-schema-'));
  try {
    const vocab = [{ word: 'memo', meaning: 'bản ghi nhớ' }];
    const full = '## 1. Tóm tắt\nÝ chính.\n\n## Trọng tâm: giới từ\n- by / until\n\n## Tự kiểm tra (5 câu)\n1. …';
    assert.deepEqual(checkOne(root, session(vocab, { mau: 7 }), full).warnings, []);
    const miss = checkOne(root, session(vocab, { mau: 7 }), '## Tóm tắt\n### Trọng tâm\n## Tóm tắtx');
    assert.deepEqual(miss.warnings, ['mẫu 7 phần ("mau": 7): lesson.md thiếu mục "## Trọng tâm", "## Tự kiểm tra"']);
    assert.match(miss.e.warnings[0].file, /lesson\.md$/);
    assert.equal(checkOne(root, session(vocab, { mau: 7 }), '').warnings.length, 1);
    assert.deepEqual(checkOne(root, session(vocab), '## Khác').warnings, [], 'không có "mau": không kiểm mẫu');
    assert.match(checkOne(root, session(vocab, { mau: 5 })).errors.join(), /phải là một trong: 7/);
    assert.deepEqual(missingMauHeadings('## TÓM TẮT\n## Trọng tâm\n## Tự kiểm tra'), []);

    const flags = [{ where: '/exercises/0/questions/2', why: 'ảnh mờ ở lựa chọn (C)' }, { where: 'lesson.md', why: 'bảng thiếu một cột' }];
    const f = checkOne(root, session(vocab, { flags }));
    assert.deepEqual(f.errors, []);
    assert.equal(f.warnings.length, 1);
    assert.match(f.warnings[0], /^còn 2 cờ chưa xử lý \("flags": \/exercises\/0\/questions\/2: ảnh mờ ở lựa chọn \(C\); lesson\.md: bảng thiếu một cột\)/);
    assert.match(checkOne(root, session(vocab, { flags: [{ where: 'x' }] })).errors.join(), /thiếu trường bắt buộc "why"/);
    assert.match(checkOne(root, session(vocab, { flags: [{ where: 'x', why: 'y', level: 1 }] })).errors.join(), /trường không hợp lệ "level"/);
    // data/content.js: có cờ, "mau" thì mang theo; không có thì hash buổi giữ nguyên như trước
    const compiled = (json) => {
      const e = { id: '2026-10-02-thu', dir: root, json, lesson: '', errors: [], warnings: [] };
      return compile(check([e], { root })).sessions[0];
    };
    const withFlags = compiled(session(vocab, { flags, mau: 7 }));
    assert.deepEqual(withFlags.flags, flags);
    assert.equal(withFlags.mau, 7);
    const plain = compiled(session(vocab));
    assert.ok(!('flags' in plain) && !('mau' in plain));
    assert.equal(compiled(session(vocab, { flags: [] })).hash, plain.hash);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('schema v2: bài do trợ lý soạn ("origin": "tro-ly"): đáp án phải của trợ lý (không bao giờ "tai-lieu"), câu có đáp án phải có explain', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-schema-'));
  try {
    const q = (id, extra) => ({ id, no: Number(id.slice(1)), prompt: 'The report is due ___ Friday.', options: ['by', 'until', 'on', 'at'], ...extra });
    const ex = (questions, origin = 'tro-ly') => session([], { exercises: [{ id: 'luyen-them', title: 'Luyện thêm từ lỗi sai', scope: '5', kind: 'self', ...(origin ? { origin } : {}), questions }] });
    const good = q('q1', { answer: 'A', answerSource: 'tro-ly', explain: `${TRO_LY_PREFIX}**by** + mốc = hạn chót.` });
    assert.deepEqual(checkOne(root, ex([good])).errors, []);
    assert.deepEqual(checkOne(root, ex([good])).warnings, []);
    const r = checkOne(root, ex([
      good,
      q('q2', { answer: 'A', answerSource: 'tai-lieu', explain: 'Vì by là hạn chót.' }),
      q('q3', { answer: 'A', answerSource: 'tro-ly', explain: TRO_LY_PREFIX.trim() }),
      q('q4', { answer: null }),
      q('q5', { answer: 'B' }),
    ]));
    assert.ok(r.errors.some((m) => /^\/exercises\/0\/questions\/1: bài do trợ lý soạn .*"answerSource" phải là "tro-ly" \(không bao giờ "tai-lieu"\), nhận "tai-lieu"/.test(m)), r.errors.join(' | '));
    assert.ok(r.errors.some((m) => /^\/exercises\/0\/questions\/2: bài do trợ lý soạn .*phải có "explain"/.test(m)), r.errors.join(' | '));
    assert.ok(r.errors.some((m) => /^\/exercises\/0\/questions\/4: .*"answerSource" phải là "tro-ly".*nhận null/.test(m)), r.errors.join(' | '));
    assert.ok(r.errors.some((m) => /^\/exercises\/0\/questions\/4: bài do trợ lý soạn .*phải có "explain"/.test(m)), r.errors.join(' | '));
    assert.ok(!r.errors.some((m) => /questions\/[03]:/.test(m)), r.errors.join(' | '));
    assert.ok(r.warnings.some((m) => /^\/exercises\/0\/questions\/3: bài do trợ lý soạn .*chưa có đáp án/.test(m)), r.warnings.join(' | '));
    assert.ok(!r.warnings.some((m) => /questions\/2: có đáp án nhưng chưa có "explain"/.test(m)), 'thiếu explain là lỗi, không chỉ là lưu ý');
    // Mặc định (không ghi origin) và "tai-lieu": quy tắc cũ (thiếu explain chỉ là lưu ý)
    for (const origin of ['', 'tai-lieu']) {
      const d = checkOne(root, ex([q('q1', { answer: 'A', answerSource: 'tai-lieu' })], origin));
      assert.deepEqual(d.errors, [], origin);
      assert.ok(d.warnings.some((m) => /có đáp án nhưng chưa có "explain"/.test(m)), origin);
    }
    assert.match(checkOne(root, ex([good], 'giao-vien')).errors.join(), /phải là một trong: "tai-lieu", "tro-ly"/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('formatJSON: từ có audio, family vẫn một dòng (≤ 600 ký tự); từ dài hơn thì mỗi khoá một dòng, giá trị lồng một dòng; đường dẫn giữ nguyên byte', () => {
  const nfdPath = `tai-lieu/tu-vung/${'giọng'.normalize('NFD')}.mp3`;
  const short = { word: 'compete', meaning: 'cạnh tranh', pos: 'v', audio: { us: 'tai-lieu/tu-vung/compete.us.commons.mp3', uk: nfdPath }, family: [{ word: 'competition', pos: 'n' }, { word: 'competitive', pos: 'adj' }] };
  const long = { ...short, word: 'competitive', example: 'x'.repeat(300), audioCredit: 'y'.repeat(250), meaning: 'Cạnh tranh'.normalize('NFD') };
  const value = { title: 't', vocab: [short, long] };
  const out = formatJSON(value);
  const back = JSON.parse(out);
  assert.equal(back.vocab[0].audio.uk, nfdPath, 'đường dẫn NFD giữ nguyên');
  assert.equal(back.vocab[1].meaning, 'Cạnh tranh'.normalize('NFC'), 'chữ ghi NFC');
  assert.deepEqual({ ...back, vocab: [back.vocab[0], { ...back.vocab[1], meaning: long.meaning }] }, value);
  const lines = out.split('\n');
  assert.ok(lines.some((l) => l.trim().startsWith('{ "word": "compete"') && l.includes('"family": [{ "word": "competition", "pos": "n" }')), out);
  assert.ok(lines.some((l) => l.trim() === `"audio": { "us": "tai-lieu/tu-vung/compete.us.commons.mp3", "uk": ${JSON.stringify(nfdPath)} },`), out);
  assert.ok(lines.some((l) => l.trim().startsWith('"family": [{ "word": "competition"')), out);
});

// ---------- CLI và cấu hình (không gọi mạng: đều dừng trước bước mạng) ----------
test('CLI audio, image: có trong help kèm cờ; sai đối số thoát 1 trước khi gọi mạng', () => {
  const cli = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'content.mjs'), ...args], { cwd: ROOT, encoding: 'utf8' });
  const help = cli('help').stdout;
  for (const s of ['  audio <session-id>', '  image <session-id>', '--giong', '--sapi', '--dry-run', '--overwrite', '--list', '--word', '--pick', 'GỌI MẠNG']) assert.ok(help.includes(s), s);
  const cases = [
    [['audio'], /Dùng: node tools\/content\.mjs audio/],
    [['audio', 'a', 'b'], /Dùng:/],
    [['audio', '2099-01-01-khong-co-buoi', '--giong', 'fr'], /--giong không hiểu "fr"/],
    [['audio', '2099-01-01-khong-co-buoi'], /Không có buổi/],
    [['image', '2099-01-01-khong-co-buoi'], /Dùng: node tools\/content\.mjs image/],
    [['image', '2099-01-01-khong-co-buoi', '--list', '--pick', 'a=File:A.jpg'], /Dùng:/],
    [['image', '2099-01-01-khong-co-buoi', '--list', '--word'], /--word cần một từ/],
    [['image', '2099-01-01-khong-co-buoi', '--pick', 'a=File:A.jpg'], /Không có buổi/],
  ];
  for (const [args, re] of cases) {
    const r = cli(...args);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, re, args.join(' '));
  }
});

// Quy tắc hỏi trước trong .claude/settings.json là cài đặt quyền: người học tự thêm (agent không tự sửa quyền).
// Chưa có thì test bỏ qua kèm lý do (hiện trên dòng tóm tắt của npm run check); có rồi thì phải đủ cả Bash và PowerShell.
const ASK_RULES = ['Bash', 'PowerShell'].flatMap((tool) => ['audio', 'image'].map((c) => `${tool}(node tools/content.mjs ${c}*)`));
const askRules = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, '.claude', 'settings.json'), 'utf8')).permissions.ask || []; } catch { return []; }
})();
const NO_ASK = ASK_RULES.some((r) => askRules.includes(r)) ? false
  : 'chưa có quy tắc ask cho audio, image trong .claude/settings.json (người học tự thêm)';

test('Harness: settings.json hỏi trước lệnh audio, image (gọi mạng) cho cả Bash và PowerShell', { skip: NO_ASK }, () => {
  for (const r of ASK_RULES) assert.ok(askRules.includes(r), `thiếu "ask": ${r}`);
});

test('Harness: AGENTS.md nêu audio, image trong bảng lệnh và trong "Hỏi trước" (gọi mạng)', () => {
  const agents = fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8');
  assert.match(agents, /node tools\/content\.mjs audio <session-id>/);
  assert.match(agents, /node tools\/content\.mjs image <session-id>/);
  const ask = agents.slice(agents.indexOf('Hỏi trước:'), agents.indexOf('Không bao giờ:'));
  assert.ok(/`audio`/.test(ask) && /`image`/.test(ask) && /mạng/.test(ask), ask);
});

// ---------- Ảnh sát nghĩa, an toàn (tools/lib/image-pick.mjs) ----------
test('Ảnh: khái niệm theo nghĩa tiếng Việt (giữ dấu: "biển Lại Hộ" không phải "biên lai"); khớp một phần cần tên tiếng Anh', () => {
  assert.equal(normVi('Hóa đơn'), normVi('hoá đơn'), 'vị trí dấu thanh cũ/mới');
  assert.notEqual(normVi('biển'), normVi('biên'));
  assert.equal(viMatch(['biển nội địa Seto', 'biển Lại Hộ'], 'biên lai'), '');
  assert.equal(viMatch(['thang'], 'cái thang'), 'exact');
  assert.equal(viMatch(['Hóa đơn'], '(n) hoá đơn; phiếu tính tiền'), 'exact');
  const E = new Map([
    ['Q1', { en: 'crane', vi: 'sếu', desc: 'family of birds', p18: 'File:Bird.jpg' }],
    ['Q2', { en: 'crane', vi: 'Cần trục', viAliases: ['cần cẩu'], desc: 'machine for lifting', p18: 'File:Crane.jpg' }],
    ['Q3', { en: 'Podium', vi: 'Podium', desc: 'genus of insects', p18: 'File:Insect.jpg' }],
    ['Q4', { en: 'shopping cart conveyor', vi: 'Băng chuyền giỏ hàng', desc: 'device', p18: 'File:Cart.jpg' }],
    ['Q5', { en: 'schedule', vi: 'lịch trình', desc: 'time management tool', p18: '' }],
  ]);
  const c = resolveConcept({ word: 'crane', meaning: 'cần cẩu' }, ['Q1', 'Q2'], ['Q2'], E);
  assert.deepEqual([c.id, c.confidence], ['Q2', 'cao'], 'cần cẩu, không phải con sếu');
  assert.equal(resolveConcept({ word: 'crane', meaning: 'con sếu' }, ['Q1', 'Q2'], [], E).id, 'Q1', 'cùng từ, nghĩa khác: khái niệm khác');
  assert.equal(resolveConcept({ word: 'crane', meaning: 'máy xúc' }, ['Q1', 'Q2'], [], E), null, 'nghĩa không khớp tên nào: không đoán');
  assert.equal(resolveConcept({ word: 'podium', meaning: 'bục phát biểu' }, ['Q3'], [], E), null);
  assert.equal(resolveConcept({ word: 'conveyor belt', meaning: 'băng chuyền' }, [], ['Q4'], E), null, 'khớp một phần mà tên tiếng Anh khác: không nhận');
  const abs = resolveConcept({ word: 'itinerary', meaning: 'lịch trình' }, [], ['Q5'], E);
  assert.equal(abs.p18, '', 'từ trừu tượng: khái niệm không có ảnh đại diện');
});

test('Ảnh: bỏ ảnh không an toàn; trừ điểm logo/bản đồ; chỉ tự chọn ảnh đại diện sạch của khái niệm chắc chắn', () => {
  const L = { ok: true, short: 'CC0' };
  const list = [
    { title: 'File:Warehouse interior.jpg', pick: 'File:Warehouse interior.jpg', source: 'commons', license: L, fromP18: true, width: 1200, height: 800 },
    { title: 'File:Nude model in warehouse.jpg', pick: 'File:Nude model in warehouse.jpg', source: 'commons', license: L },
    { title: 'File:Storage.jpg', pick: 'File:Storage.jpg', source: 'commons', license: L, categories: ['Erotic photography'] },
    { title: 'File:Warehouse logo.png', pick: 'File:Warehouse logo.png', source: 'commons', license: L },
    { title: 'File:NC.jpg', pick: 'File:NC.jpg', source: 'commons', license: { ok: false } },
  ];
  const { ranked, unsafe } = rankCandidates(list, { word: 'warehouse' });
  assert.equal(unsafe, 2);
  assert.deepEqual(ranked.map((c) => c.pick), ['File:Warehouse interior.jpg', 'File:Warehouse logo.png']);
  assert.ok(ranked[1].why.includes('giống logo'));
  assert.ok(unsafeReason({ title: 'File:Execution scene.jpg' }));
  assert.equal(unsafeReason({ title: 'File:Forklift in warehouse.jpg', categories: ['Forklifts'] }), '');
  assert.equal(autoChoice({ confidence: 'cao' }, ranked).pick, 'File:Warehouse interior.jpg');
  assert.equal(autoChoice({ confidence: 'vua' }, ranked), null, 'chưa chắc: để người chọn');
  assert.equal(autoChoice({ confidence: 'cao' }, ranked.slice(1)), null, 'không phải ảnh đại diện: để người chọn');
});

test('Ảnh: xoá siêu dữ liệu (EXIF có GPS, chú thích, tEXt), giữ phần ảnh; tệp hỏng hoặc không phải JPEG/PNG bị từ chối', () => {
  const j = cleanImage(jpg(4000));
  assert.deepEqual(j.removed.sort(), ['EXIF', 'chú thích']);
  assert.ok(!j.buf.includes(Buffer.from('GPS')), 'không còn vị trí GPS');
  assert.ok(j.buf.includes(Buffer.from('JFIF', 'latin1')));
  assert.deepEqual([...j.buf.subarray(-2)], [0xff, 0xd9]);
  const p = cleanImage(png(3000));
  assert.deepEqual(p.removed, ['tEXt']);
  assert.ok(!p.buf.includes(Buffer.from('Nguoi chup')));
  const cut = jpg(4000).subarray(0, 60);
  assert.throws(() => cleanImage(cut), /JPEG hỏng/);
  const badCrc = png(3000); badCrc[40] ^= 0xff;
  assert.throws(() => cleanImage(badCrc), /PNG hỏng/);
  assert.throws(() => cleanImage(Buffer.from('GIF89a'.padEnd(64, 'x'))), /chỉ nhận ảnh JPEG hoặc PNG/);
});

test('image --auto: tự chọn khi chắc chắn (tải một ảnh đã làm sạch, ghi công); từ khác để người chọn', async () => {
  const p = tmpProject([{ word: 'warehouse', meaning: 'nhà kho', pos: 'n' }, { word: 'pallet', meaning: 'tấm kê hàng', pos: 'n' }]);
  try {
    const { res, fetch } = await imageRun(autoImages, p);
    assert.deepEqual(res.picked.map((x) => [x.word, x.file]), [['warehouse', 'tai-lieu/tu-vung/img/warehouse.jpg']]);
    assert.ok(res.picked[0].removed.includes('EXIF'));
    assert.deepEqual(res.review.map((w) => w.word), ['pallet'], 'không có khái niệm khớp nghĩa: để người chọn');
    assert.ok(!p.read('tai-lieu/tu-vung/img/warehouse.jpg').includes(Buffer.from('GPS')), 'ảnh lưu không còn EXIF');
    assert.equal(p.vocab('warehouse').imageCredit, 'Foo · CC BY-SA 4.0 · Wikimedia Commons (Warehouse interior.jpg)');
    assert.equal(p.vocab('pallet').image, undefined);
    assert.equal(fetch.calls.filter((c) => c.url.includes('/thumb/')).length, 1, 'chỉ tải đúng một ảnh');
  } finally { p.rm(); }
});

test('image --xem: tải ảnh ứng viên (đã làm sạch) vào .tmp/xem-anh/ để xem rồi chọn; không ghi session.json', async () => {
  const p = tmpProject([{ word: 'pallet', meaning: 'tấm kê hàng', pos: 'n' }]);
  try {
    const before = fs.readFileSync(p.file, 'utf8');
    // Ảnh PNG thật (giải mã được) để ghép bảng ảnh: 40×30 px, màu theo thứ tự
    let k = 0;
    const realPng = () => { k++; const w = 40, h = 30; const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([60 * k % 256, 120, 200], y * (w * 3 + 1) + 1 + x * 3); const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8); return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); };
    const base = route();
    const { res } = await imageRun(reviewSheet, p, { per: 3 }, (url, n) => (url.includes('/thumb') ? bin(realPng()) : base(url, n)));
    assert.equal(res.dir, '.tmp/xem-anh');
    const w = res.words[0];
    assert.equal(w.items.length, 3);
    assert.deepEqual(w.items.map((x) => x.n), [1, 2, 3]);
    for (const x of w.items) {
      assert.ok(p.has(x.file), x.file);
      assert.ok(!p.read(x.file).includes(Buffer.from('GPS')), 'ảnh xem trước cũng đã làm sạch');
    }
    if (process.platform === 'win32') assert.ok(w.sheet && p.has(w.sheet), 'bảng ảnh đánh số (Windows)');
    assert.equal(fs.readFileSync(p.file, 'utf8'), before);
  } finally { p.rm(); }
});
