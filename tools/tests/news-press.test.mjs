/** Trích báo giấy phép mở và gợi ý dịch MyMemory: lọc hãng tin, giấy phép, khoá Guardian, đệm, máy chủ cho phép (fetch giả, không ra mạng). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ALLOWED_HOSTS, USER_AGENT } from '../lib/wikimedia.mjs';
import {
  fetchNews, translateHint, readGuardianKey, newsStatus, isWireCopy, parseVoaArticle, parseRss, isPartnerCopy, wikinewsLicense, excerptAround,
  EXCERPT_MAX, VOA_HOSTS, GV_HOSTS, WIKINEWS_HOSTS, GUARDIAN_HOSTS, MYMEMORY_HOSTS,
} from '../lib/news-press.mjs';

let DatabaseSync = null;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* Node cũ */ }
const skip = DatabaseSync ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;

const KEY = 'gggg3333-gia-guardian-khoa';
const DAY = 86400000;
const S = 'The company sent the customer an invoice within thirty days of the delivery.';
const reply = (body, status = 200, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });

/** fetch giả theo máy chủ: routes { host: (URL) → Response }; ghi lại URL và header. */
function fake(routes) {
  const f = async (url, init = {}) => {
    const u = new URL(url);
    f.calls.push(u);
    f.headers.push(init.headers || {});
    if (f.down) throw new Error(`ENOTFOUND ${url}`);
    const r = routes[u.hostname];
    return r ? r(u) : reply('không có', 404);
  };
  return Object.assign(f, { calls: [], headers: [], down: false });
}
function memDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE dict_cache (word TEXT NOT NULL, pos TEXT NOT NULL, json TEXT NOT NULL, fetched_at TEXT NOT NULL, PRIMARY KEY (word, pos))');
  return db;
}
const keys = (db) => db.prepare('SELECT word FROM dict_cache ORDER BY word').all().map((r) => r.word);
function withDir(files, run) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-bao-'));
  for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), t);
  const rm = () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  return Promise.resolve().then(() => run(dir)).finally(rm);
}

// ---------- Dữ liệu giả ----------
const voaPage = (title, body) => `<html><head><meta content="${title}" property="og:title"></meta><script type="application/ld+json">{"author":{"@type":"Person","name":"VOA Learning English"}}</script></head><body>
<nav>Photo: AP</nav><time pubdate="pubdate" datetime="2024-11-03T22:05:00&#x2B;00:00">November 03, 2024</time>
<div id="article-content" class="x"><div class="wsw"><p>No media source currently available</p>${body}<h2 class="wsw__h2">Words in This Story</h2><p>invoice – n. a bill</p></div><div class="footer-toolbar">AP</div></body></html>`;
const voaItem = (id, title, link = `https://learningenglish.voanews.com/a/${id}.html`) => `<item><title>${title}</title><description>Tóm tắt</description><link>${link}</link><pubDate>Sun, 03 Nov 2024 22:05:00 +0000</pubDate></item>`;
function voa(pages, extra = '') {
  const feed = `<rss><channel>${Object.keys(pages).map((id) => voaItem(id, `Bài ${id}`)).join('')}${extra}</channel></rss>`;
  return { 'learningenglish.voanews.com': (u) => {
    if (u.pathname.startsWith('/api/')) return reply(feed);
    const p = pages[u.pathname.replace(/^\/a\/|\.html$/g, '')];
    return p === undefined ? reply('', 404) : reply(p);
  } };
}
const gvItem = (title, link, content, more = '') => `<item><title>${title}</title><link>${link}</link><dc:creator><![CDATA[Lan Tran]]></dc:creator><pubDate>Mon, 02 Mar 2026 08:00:00 +0000</pubDate>${more}<content:encoded><![CDATA[${content}]]></content:encoded></item>`;
const gv = (...items) => ({ 'globalvoices.org': () => reply(`<?xml version="1.0"?><rss version="2.0"><channel>${items.join('')}</channel></rss>`) });
const wikinews = (pages) => ({ 'en.wikinews.org': (u) => {
  const q = u.searchParams;
  if (q.get('list') === 'search') return reply({ query: { search: Object.keys(pages).map((title) => ({ title })) } });
  return reply({ query: { pages: [{ title: q.get('titles'), fullurl: `https://en.wikinews.org/wiki/${encodeURIComponent(q.get('titles'))}`, ...pages[q.get('titles')] }] } });
} });
const guardian = () => ({ 'content.guardianapis.com': (u) => (u.searchParams.get('api-key') === KEY
  ? reply({ response: { status: 'ok', results: [{ webTitle: 'Firms pay late', webPublicationDate: '2026-04-05T06:00:00Z', webUrl: 'https://www.theguardian.com/business/late', fields: { byline: 'A Writer', bodyText: S } }] } })
  : reply({ message: `Invalid key ${u.searchParams.get('api-key')}` }, 401)) });
const opts = (f, more = {}) => ({ fetch: f, minIntervalMs: 0, ...more });

// ---------- VOA ----------
test('Hãng tin: AP, AFP theo ranh giới từ; Reuters, Associated Press, Agence France-Presse; kể cả thẻ chen giữa', () => {
  for (const t of ['From the Associated Press.', 'Associated <b>Press</b>', 'Associated&nbsp;Press', '(AP Photo/X)', 'AP reported', 'The A.P. said', 'by Reuters', 'REUTERS', 'Agence France-Presse',
    'Agence France Presse', 'AFP', '<p>story</p><p>AP</p><p>more</p>', 'end<br>AFP<br>x']) assert.equal(isWireCopy(t), true, t);
  for (const t of ['The APPLE store', 'an app, maps and capital', 'Press freedom', 'wrap AFPX', 'associated with the press']) assert.equal(isWireCopy(t), false, t);
});

test('VOA: chỉ giữ bài không có chữ của hãng tin; lọc thân bài, tác giả và RSS; cắt phần từ vựng cuối bài', async () => {
  const wires = { ap: '<p>AP reported this.</p>', assoc: '<p>The Associated Press reported.</p>', reuters: '<figcaption>Photo: Reuters</figcaption>' };
  const pages = { ok: voaPage('Paying Bills', `<p>${S}</p>`), ...Object.fromEntries(Object.entries(wires).map(([k, v]) => [k, voaPage(k, `<p>${S}</p>${v}`)])) };
  const f = fake(voa(pages, voaItem('afp', 'AFP: a story about an invoice')));
  const r = await fetchNews('invoice', opts(f, { src: 'voa' }));
  assert.deepEqual(r.items, [{
    source: 'voa', title: 'Paying Bills', outlet: 'VOA Learning English', date: '2024-11-03', author: 'VOA Learning English',
    license: 'Public Domain (VOA Learning English)', url: 'https://learningenglish.voanews.com/a/ok.html', excerpt: S,
  }]);
  assert.ok(!f.calls.some((u) => u.pathname === '/a/afp.html'), 'bài bị loại ngay từ RSS');
  assert.ok(!f.calls.some((u) => u.pathname === '/s'), 'không dùng trang tìm kiếm (robots.txt)');
  assert.equal(parseVoaArticle('<html><p>invoice</p></html>'), null, 'không nhận ra thân bài thì bỏ');
  assert.equal(parseVoaArticle(voaPage('From Agence France-Presse', `<p>${S}</p>`)), null);
});

test('VOA: tra lại đọc tiếp bài chưa đọc, không đệm kết quả rỗng khi còn bài; không tải lại bài đã đọc', { skip }, async () => {
  const pages = Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`p${i}`, voaPage(`Bài ${i}`, i === 6 ? `<p>${S}</p>` : '<p>Nothing useful is written here today.</p>')]));
  const f = fake(voa(pages));
  const db = memDb();
  try {
    assert.deepEqual((await fetchNews('invoice', opts(f, { src: 'voa', db }))).items, []);
    assert.ok(!keys(db).includes('~news:voa:invoice'));
    const before = f.calls.length;
    const r = await fetchNews('invoice', opts(f, { src: 'voa', db }));
    assert.equal(r.items.length, 1);
    assert.deepEqual(f.calls.slice(before).map((u) => u.pathname), ['/a/p5.html', '/a/p6.html']);
    assert.ok(keys(db).includes('~news:voa:invoice'));
  } finally { db.close(); }
});

test('VOA: soi JSON-LD (đối tượng, mảng, xuống dòng, @graph, khối hỏng) và dòng tác giả ngoài thân bài', () => {
  const page = (ld, { head = '', tail = '' } = {}) => `<html><head><script type="application/ld+json">${ld}</script></head><body><nav>AP</nav>${head}<div id="article-content"><p>${S}</p></div><div class="footer-toolbar"></div>${tail}</body></html>`;
  const ok = { '@type': 'Person', name: 'VOA Learning English' };
  assert.equal(parseVoaArticle(page(JSON.stringify({ author: ok }, null, 2))).author, 'VOA Learning English');
  assert.equal(parseVoaArticle(page(JSON.stringify([{ '@graph': [{ author: [{ name: 'Jill Robbins' }, 'Dan Novak'] }] }]))).author, 'Jill Robbins, Dan Novak');
  for (const ld of [{ author: { name: 'Associated Press' } }, { author: [ok, { name: 'AP' }] }, { author: 'Reuters' }, [{ '@graph': [{ author: [{ name: 'AFP' }] }] }]]) {
    for (const text of [JSON.stringify(ld), JSON.stringify(ld, null, 4)]) assert.equal(parseVoaArticle(page(text)), null, text);
  }
  assert.equal(parseVoaArticle(page('{"author": {"name": "Associated Press",}}')), null, 'JSON hỏng vẫn soi');
  assert.equal(parseVoaArticle(page('{"author":{"name":"\\u0041P"}}')), null, 'ký tự thoát');
  const good = JSON.stringify({ author: ok });
  for (const by of ['<div class="publishing-details"><div><span>November 3</span></div><div>Associated Press</div></div>', '<ul class="links byline"><li><a href="/x">AP</a></li></ul>', "<a rel='author'>Reuters</a>", '<h1>T</h1><p>By AFP</p>']) {
    assert.equal(parseVoaArticle(page(good, { head: by })), null, by);
  }
  assert.equal(parseVoaArticle(page(good, { tail: '<div class="c-author">Agence France-Presse</div>' })), null);
  assert.ok(parseVoaArticle(page(good, { head: '<h1>T</h1><div class="publishing-details">By Jill</div>', tail: '<p>Photo: AP</p>' })), 'chữ ngoài vùng tác giả không loại bài');
});

test('VOA: một chuyên mục lỗi vẫn có kết quả và không đệm là trọn vẹn; mọi chuyên mục lỗi mới báo lỗi', { skip }, async () => {
  const base = voa({ ok: voaPage('V', `<p>${S}</p>`) })['learningenglish.voanews.com'];
  let broken = (u) => u.pathname.includes('zkm-');
  const f = fake({ 'learningenglish.voanews.com': (u) => (u.pathname.startsWith('/api/') && broken(u) ? reply('', 500) : base(u)) });
  const db = memDb();
  try {
    assert.equal((await fetchNews('invoice', opts(f, { src: 'voa', db }))).items.length, 1);
    assert.ok(!keys(db).includes('~news:voa:invoice'));
    broken = () => false;
    const n = f.calls.length;
    await fetchNews('invoice', opts(f, { src: 'voa', db }));
    assert.deepEqual(f.calls.slice(n).map((u) => u.pathname), ['/api/zkm-ql-vomx-tpej-rqi'], 'chỉ tải lại chuyên mục lỗi');
    broken = () => true;
    await assert.rejects(fetchNews('invoice', opts(f, { src: 'voa' })), { code: 'http' });
  } finally { db.close(); }
});

test('Hạn tổng mỗi nguồn: VOA treo không chặn nguồn khác; treo giữa chừng vẫn trả phần đã đọc; quá hạn không gửi thêm', { timeout: 10000 }, async () => {
  const hang = () => new Promise(() => {});
  const g = gv(gvItem('GV', 'https://globalvoices.org/a', `<p>${S}</p>`));
  const f = fake({ ...g, 'learningenglish.voanews.com': hang });
  const t0 = Date.now();
  const r = await fetchNews('invoice', opts(f, { deadlineMs: 300 }));
  assert.ok(Date.now() - t0 < 3000);
  assert.deepEqual([r.items.map((x) => x.outlet), r.sources[0].status], [['Global Voices'], 'error']);
  assert.equal(f.calls.filter((u) => u.hostname === 'learningenglish.voanews.com').length, 1);
  const base = voa({ a: voaPage('A', `<p>${S}</p>`), b: '' })['learningenglish.voanews.com'];
  const half = fake({ 'learningenglish.voanews.com': (u) => (u.pathname === '/a/b.html' ? hang() : base(u)) });
  assert.equal((await fetchNews('invoice', opts(half, { src: 'voa', deadlineMs: 300 }))).items.length, 1);
});

test('parseRss: thẻ <item> không đóng thì tuyến tính và không lẫn sang bài sau', () => {
  const t0 = performance.now();
  assert.deepEqual(parseRss('<item>'.repeat(400000)), []);
  assert.equal(parseRss(`${'<item><title>'.repeat(100000)}</item>`).length, 1);
  assert.ok(performance.now() - t0 < 2000);
  const [x, ...rest] = parseRss('<items><item><link>https://a/1</link><item rdf:about="2"><title>B &amp;amp; C</title><link> https://a/2 </link></item><item><title>dở');
  assert.deepEqual([x.title, x.link, x.content, rest.length], ['B &amp; C', 'https://a/2', '', 0]);
});

// ---------- Global Voices ----------
test('Global Voices: nhận mọi kiểu lời báo đăng lại, kể cả sau dấu chấm; không thấy trọn bài thì bỏ', async () => {
  for (const note of ['Reprinted from The Daily.', 'This story is used with permission.', 'Used with the author’s permission', 'as part of a media partnership with X', 'This article originally appeared on Example.org.',
    'It was originally published by Foo Inc. last week.', 'under a partnership agreement', 'Republished from Example.org', 'republished by Foo Inc. and Example.org on Global Voices with permission', 'content-sharing agreement',
    'content <em>partnership</em>', '<p>This was first</p><p>published elsewhere</p>', 'An edited version is re-published here under an agreement.', 'All rights reserved']) {
    assert.equal(isPartnerCopy({ content: `<p>${S}</p><p>${note}</p>` }), true, note);
  }
  for (const text of [S, 'The printer and the partner signed an agreement.', 'They asked for permission to travel.', 'The report was published on Monday.']) assert.equal(isPartnerCopy({ content: `<p>${text}</p>` }), false, text);
  const body = `<p>${S}</p>`;
  assert.equal(isPartnerCopy({ title: 'Reprinted: bills', content: body }), true);
  assert.equal(isPartnerCopy({ author: 'Republished from Example.org', content: body }), true);
  for (const content of ['', '<p></p>', `<p>${S} [&#8230;]</p>`, `<p>${S} [...]</p>`]) assert.equal(isPartnerCopy({ summary: S, content }), true, content);
  const item = `<item><title>T</title><link>https://globalvoices.org/a</link><description>${S}</description></item>`;
  assert.deepEqual((await fetchNews('invoice', opts(fake(gv(item)), { src: 'globalvoices' }))).items, []);
});

test('Global Voices: CC BY 3.0, tác giả, ngày, link; không HTML, không chú thích ảnh; bỏ bài của đối tác và link lạ', async () => {
  const f = fake(gv(
    gvItem('Small firms &amp; <b>bills</b>', 'https://globalvoices.org/2026/03/02/bills/', `<figure><img src="x"><figcaption>invoice photo by Someone</figcaption></figure><p class="wp-caption-text">invoice photo</p><p>${S} <script>alert("invoice")</script><a href="javascript:x">It&#8217;s &lt;img src=x onerror=y&gt; paid.</a></p>`),
    gvItem('Partner', 'https://globalvoices.org/2026/03/03/p/', `<p>${S} It is republished here as part of a content-sharing agreement.</p>`),
    gvItem('Lạ', 'https://evil.example/x', `<p>${S}</p>`),
    gvItem('Http', 'http://globalvoices.org/x', `<p>${S}</p>`),
  ));
  const r = await fetchNews('invoice', opts(f, { src: 'globalvoices' }));
  assert.deepEqual(r.items, [{
    source: 'globalvoices', title: 'Small firms & bills', outlet: 'Global Voices', date: '2026-03-02', author: 'Lan Tran', license: 'CC BY 3.0 (Global Voices)',
    url: 'https://globalvoices.org/2026/03/02/bills/', excerpt: `${S} It’s paid.`,
  }]);
  assert.deepEqual([f.calls[0].searchParams.get('s'), f.calls[0].searchParams.get('feed')], ['invoice', 'rss2']);
});

// ---------- Wikinews ----------
test('Wikinews: CC BY 2.5 trước 2024-12-16, CC BY 4.0 từ ngày đó; Api-User-Agent; không biết ngày thì bỏ', async () => {
  assert.deepEqual(['2024-12-15', '2024-12-16', '2025-01-01'].map(wikinewsLicense), ['CC BY 2.5 (Wikinews)', 'CC BY 4.0 (Wikinews)', 'CC BY 4.0 (Wikinews)']);
  const tail = '\n\n== Related news ==\ninvoice elsewhere\n\n== Sources ==\ninvoice source';
  const f = fake(wikinews({
    Before: { extract: `Sunday, December 15, 2024\n \n\n${S}${tail}` },
    After: { extract: `Monday, December 16, 2024\n\n${S}${tail}` },
    Undated: { extract: S },
    Revision: { extract: S, revisions: [{ timestamp: '2025-02-03T00:00:00Z' }] },
  }));
  const { items } = await fetchNews('invoice', opts(f, { src: 'wikinews' }));
  assert.deepEqual(items.map((x) => [x.title, x.date, x.license, x.excerpt]), [
    ['Before', '2024-12-15', 'CC BY 2.5 (Wikinews)', S], ['After', '2024-12-16', 'CC BY 4.0 (Wikinews)', S], ['Revision', '2025-02-03', 'CC BY 4.0 (Wikinews)', S],
  ]);
  assert.ok(items.every((x) => x.source === 'wikinews' && !('ephemeral' in x)));
  assert.ok(f.headers.every((h) => h['Api-User-Agent'] === USER_AGENT && h['User-Agent'] === USER_AGENT));
});

test('Wikinews: bỏ bài trước 2005-09-25 (chưa dùng CC BY 2.5)', async () => {
  const f = fake(wikinews({ Old: { extract: `Saturday, September 24, 2005\n${S}` }, First: { extract: `Sunday, September 25, 2005\n${S}` } }));
  const { items } = await fetchNews('invoice', opts(f, { src: 'wikinews' }));
  assert.deepEqual(items.map((x) => [x.title, x.date, x.license]), [['First', '2005-09-25', 'CC BY 2.5 (Wikinews)']]);
});

// ---------- Guardian ----------
test('Khoá Guardian: .guardian-key hoặc .txt, BOM, ghi chú, dòng sai dạng; trạng thái chỉ nói có hay không', async () => {
  assert.equal(readGuardianKey(''), '');
  await withDir({}, (d) => {
    assert.equal(readGuardianKey(d), '');
    fs.writeFileSync(path.join(d, '.guardian-key.txt'), `\uFEFF# ghi chú\r\nguardian=có dấu cách\r\nguardian = ${KEY}\r\n`);
    assert.equal(readGuardianKey(d), KEY);
    fs.writeFileSync(path.join(d, '.guardian-key'), 'khoa-thu-hai-0000\n');
    assert.equal(readGuardianKey(d), 'khoa-thu-hai-0000', 'nhận dòng chỉ có khoá');
    const st = newsStatus({ dataDir: d, online: true });
    assert.deepEqual([st.online, st.guardianKey, st.sources.map((s) => s.enabled)], [true, true, [true, true, true, true]]);
    assert.ok(!JSON.stringify(st).includes('khoa-thu-hai'));
  });
});

test('Guardian: không khoá thì 0 yêu cầu; có khoá thì chỉ giữ RAM ≤ 24 giờ; khoá không lộ ở kết quả, lỗi, SQLite', { skip }, async () => {
  const f = fake(guardian()), db = memDb();
  let clock = Date.parse('2027-01-02T00:00:00Z');
  const now = () => clock;
  try {
    await withDir({}, async (dataDir) => {
      const o = opts(f, { src: 'guardian', db, dataDir, now });
      assert.deepEqual((await fetchNews('invoice', o)).sources, [{ id: 'guardian', status: 'no-key', cached: false, count: 0 }]);
      assert.equal(f.calls.length, 0);
      fs.writeFileSync(path.join(dataDir, '.guardian-key'), `guardian=${KEY}\n`);
      const r = await fetchNews('invoice', o);
      assert.deepEqual(r.items, [{ source: 'guardian', ephemeral: true, title: 'Firms pay late', outlet: 'The Guardian', date: '2026-04-05', author: 'A Writer', license: 'Powered by the Guardian (API cá nhân)', url: 'https://www.theguardian.com/business/late', excerpt: S }]);
      assert.equal((await fetchNews('invoice', o)).cached, true);
      assert.equal(f.calls.length, 1);
      assert.deepEqual(keys(db), [], 'không ghi nội dung Guardian xuống đĩa');
      clock += DAY;
      assert.equal((await fetchNews('invoice', o)).cached, false, 'quá 24 giờ thì tra lại');
      const seen = [JSON.stringify(r)];
      fs.writeFileSync(path.join(dataDir, '.guardian-key'), 'guardian=sai-khoa-00000\n');
      await assert.rejects(fetchNews('budget', o), (e) => { seen.push(`${e.message}${e.stack}`); return e.status === 502 && /Khoá Guardian không hợp lệ/.test(e.message); });
      f.down = true;
      await assert.rejects(fetchNews('budget', o), (e) => { seen.push(`${e.message}${e.stack}`); return e.status === 502; });
      for (const k of [KEY, 'sai-khoa-00000']) assert.ok(!seen.join('\n').includes(k));
    });
  } finally { db.close(); }
});

// ---------- Chung ----------
test('all: xen kẽ nguồn, lỗi một phần ghi ở sources, mọi nguồn lỗi thì ném; nguồn lạ 400; từ lạ 0 yêu cầu', async () => {
  const f = fake({ ...gv(gvItem('GV', 'https://globalvoices.org/a', `<p>${S}</p>`)), ...voa({ ok: voaPage('V', `<p>${S}</p>`) }), 'en.wikinews.org': () => reply('', 500) });
  const r = await fetchNews('invoice', opts(f));
  assert.deepEqual(r.items.map((x) => x.outlet), ['VOA Learning English', 'Global Voices']);
  assert.deepEqual(r.sources.map((x) => [x.id, x.status, x.count]), [['voa', 'ok', 1], ['globalvoices', 'ok', 1], ['wikinews', 'error', 0], ['guardian', 'no-key', 0]]);
  const n = f.calls.length;
  for (const w of ['<x>', '"a" OR b', '../x']) assert.deepEqual((await fetchNews(w, opts(f))).items, []);
  await assert.rejects(fetchNews('invoice', opts(f, { src: 'bbc' })), { status: 400 });
  assert.equal(f.calls.length, n);
  f.down = true;
  await assert.rejects(fetchNews('agenda', opts(f)), { code: 'network' });
});

test('Đệm SQLite: trúng đệm 0 yêu cầu, quá 7 ngày tra lại, mất mạng dùng bản cũ', { skip }, async () => {
  const f = fake(gv(gvItem('GV', 'https://globalvoices.org/a', `<p>${S}</p>`))), db = memDb();
  let clock = Date.parse('2027-01-02T00:00:00Z');
  const o = opts(f, { src: 'globalvoices', db, now: () => clock });
  try {
    const first = await fetchNews('invoice', o);
    assert.deepEqual([first.cached, keys(db)], [false, ['~news:globalvoices:invoice']]);
    const again = await fetchNews('Invoice', o);
    assert.deepEqual([again.cached, again.items, f.calls.length], [true, first.items, 1]);
    clock += 7 * DAY;
    assert.equal((await fetchNews('invoice', o)).cached, false);
    clock += 7 * DAY;
    f.down = true;
    assert.deepEqual(await fetchNews('invoice', o).then((r) => [r.cached, r.items.length]), [true, 1]);
  } finally { db.close(); }
});

test('Dọn đệm: ghi mới thì xoá dòng "~news:", "~mt:" quá hạn, không đụng dòng còn hạn hay của từ điển', { skip }, async () => {
  const db = memDb(), t = Date.parse('2027-01-02T00:00:00Z');
  const put = (word, pos, days) => db.prepare('INSERT INTO dict_cache VALUES (?, ?, ?, ?)').run(word, pos, '{}', new Date(t - days * DAY).toISOString());
  try {
    for (const [word, old, fresh] of [['~news:voa:a', 8, 6], ['~news:voa-rss:a', 8, 6], ['~news:voa-doc:a', 181, 179], ['~mt:a', 181, 179]]) { put(word, '', old); put(`${word}-con`, '', fresh); }
    put('record', 'n', 900); put('invoice', '~govuk', 900);
    await translateHint('hello', opts(mm(okMm('chào')), { db, now: () => t }));
    assert.deepEqual(keys(db), ['invoice', 'record', '~mt:a-con', '~mt:hello', '~news:voa-doc:a-con', '~news:voa-rss:a-con', '~news:voa:a-con']);
  } finally { db.close(); }
});

test('SSRF: mỗi nguồn một danh sách máy chủ, chuyển hướng ra ngoài bị chặn, ALLOWED_HOSTS không đổi', async () => {
  assert.deepEqual([VOA_HOSTS, GV_HOSTS, WIKINEWS_HOSTS, GUARDIAN_HOSTS, MYMEMORY_HOSTS],
    [['learningenglish.voanews.com'], ['globalvoices.org'], ['en.wikinews.org'], ['content.guardianapis.com'], ['api.mymemory.translated.net']]);
  for (const h of [VOA_HOSTS, GV_HOSTS, WIKINEWS_HOSTS, GUARDIAN_HOSTS, MYMEMORY_HOSTS]) assert.ok(!ALLOWED_HOSTS.includes(h[0]));
  const away = (to) => () => reply(null, 302, { location: to });
  for (const to of ['http://127.0.0.1:5180/api/state', 'http://globalvoices.org/x', 'https://en.wikinews.org/x', 'https://globalvoices.org:8443/x']) {
    const f = fake({ 'globalvoices.org': away(to), 'api.mymemory.translated.net': away(to) });
    await assert.rejects(fetchNews('invoice', opts(f, { src: 'globalvoices' })), { code: 'url' }, to);
    await assert.rejects(translateHint('hello', opts(f)), { status: 502 });
    assert.equal(f.calls.length, 2, to);
  }
  const f = fake(voa({}, voaItem('x', 'invoice', 'https://evil.example/a') + voaItem('y', 'invoice', 'http://127.0.0.1/a')));
  assert.deepEqual((await fetchNews('invoice', opts(f, { src: 'voa' }))).items, []);
  assert.ok(f.calls.every((u) => u.hostname === 'learningenglish.voanews.com'));
});

test('Đoạn trích: ≤ 1200 ký tự, trọn câu quanh từ đích, nhận dạng biến đổi, không nhận từ con', () => {
  const filler = Array.from({ length: 40 }, (_, i) => `The manager wrote another long line of notes about room ${i} today.`);
  const text = excerptAround([[...filler, S, ...filler].join(' ')], 'invoice');
  assert.ok(text.length <= EXCERPT_MAX && text.includes(S) && text.indexOf(S) > 50 && /^The manager.*today\.$/.test(text));
  const long = excerptAround([`${'word '.repeat(600)}invoice ${'word '.repeat(600)}`], 'invoice');
  assert.ok(long.length <= EXCERPT_MAX && long.includes('invoice') && Math.abs(long.indexOf('invoice') - 600) < 20);
  assert.ok(excerptAround(['They planned it.'], 'plan') && excerptAround(['Two policies apply.'], 'policy'));
  assert.equal(excerptAround(['They started a partial chart.'], 'art'), '');
});

// ---------- MyMemory ----------
const mm = (body) => fake({ 'api.mymemory.translated.net': () => reply(body) });
const okMm = (t) => ({ responseData: { translatedText: t }, quotaFinished: false, responseStatus: 200 });

test('MyMemory: đúng hình, NFC, chỉ gửi q và langpair (không email), đệm "~mt:"', { skip }, async () => {
  const f = mm(okMm('Hóa đơn &#39;mới&#39;'.normalize('NFD'))), db = memDb();
  try {
    const want = { q: 'New invoice', vi: "Hóa đơn 'mới'".normalize('NFC'), machineHint: true, source: 'MyMemory', label: 'Gợi ý dịch máy (MyMemory)' };
    assert.deepEqual(await translateHint('  New \n invoice ', opts(f, { db })), want);
    assert.deepEqual([...f.calls[0].searchParams], [['q', 'New invoice'], ['langpair', 'en|vi']]);
    assert.ok(!/@|[?&]de=/.test(decodeURIComponent(f.calls[0].href)));
    assert.deepEqual(await translateHint('New invoice', opts(f, { db })), want);
    assert.deepEqual([f.calls.length, keys(db)], [1, ['~mt:New invoice']]);
  } finally { db.close(); }
});

test('MyMemory: trần 500 byte UTF-8 (không phải ký tự), rỗng → 400, 0 yêu cầu', async () => {
  const f = mm(okMm('được'));
  for (const q of ['', '  \n ', null, 'x'.repeat(501), 'é'.repeat(251)]) await assert.rejects(translateHint(q, opts(f)), { status: 400 });
  assert.equal(f.calls.length, 0);
  assert.equal((await translateHint('é'.repeat(250), opts(f))).vi, 'được');
});

test('MyMemory: hết lượt → 429, lỗi ghi trong ô bản dịch → 502; không đệm lỗi', { skip }, async () => {
  const db = memDb();
  try {
    for (const [body, status] of [[okMm('MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY'), 429], [{ ...okMm('x'), responseStatus: '429' }, 429],
      [{ ...okMm('QUERY LENGTH LIMIT EXCEEDED'), responseStatus: '403' }, 502], [okMm(''), 502], ['<html>', 502]]) {
      await assert.rejects(translateHint('hello', opts(mm(body), { db })), { status });
    }
    assert.deepEqual(keys(db), []);
  } finally { db.close(); }
});
