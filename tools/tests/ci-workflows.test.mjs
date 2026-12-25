/**
 * Quy tắc của .github/workflows (không chạy được trên GitHub từ máy phát triển, nên khoá bằng chữ):
 *  - ci-2: test chạy thật trên Windows (NHIP_TEST_WINDOWS) chỉ bật ở một bước riêng của chân Windows, không ở cấp job/workflow
 *    (đặt rộng sẽ đổi hành vi của `npm run check` ở dong-goi-windows.yml);
 *  - ci-3: chân Ubuntu của kiem-tra.yml chạy ui-smoke.py và features-e2e.py sau khi chép bài mẫu và build;
 *  - ci-4: phát hành bản đóng gói chỉ chạy khi macOS đã đạt ở đúng cây tệp (hoặc người dùng chủ động bỏ qua), quyền ghi
 *    chỉ ở job phát hành, và đường "tạo bản phát hành trên trang Releases rồi workflow gắn tệp" còn nguyên.
 * Không có trình đọc YAML trong kho (không thêm dependency): tách job theo thụt lề.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Nội dung workflow bỏ dòng chú thích (chú thích được phép nhắc tên biến, quyền…). */
const wf = (n) => fs.readFileSync(path.join(ROOT, '.github', 'workflows', n), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

/** { head: phần trước `jobs:`, jobs: { tên: nội dung } } theo thụt lề 2 ô trống dưới `jobs:`. */
function split(text) {
  const i = text.search(/^jobs:\s*$/m);
  assert.ok(i >= 0, 'thiếu jobs:');
  const jobs = {};
  let cur = null;
  for (const line of text.slice(i).split('\n').slice(1)) {
    const m = line.match(/^ {2}([\w-]+):\s*$/);
    if (m) { cur = m[1]; jobs[cur] = ''; } else if (cur) jobs[cur] += line + '\n';
  }
  return { head: text.slice(0, i), jobs };
}

test('ci-2: NHIP_TEST_WINDOWS chỉ ở một bước riêng của chân Windows, chạy đủ ba tệp test', () => {
  const { head, jobs } = split(wf('kiem-tra.yml'));
  const body = jobs['kiem-tra'];
  assert.doesNotMatch(head, /NHIP_TEST_WINDOWS/, 'không đặt ở cấp workflow');
  const before = body.slice(0, body.indexOf('steps:'));
  assert.doesNotMatch(before, /NHIP_TEST_WINDOWS/, 'không đặt ở cấp job');
  const step = body.split(/\n {6}- /).find((s) => /NHIP_TEST_WINDOWS/.test(s));
  assert.ok(step, 'thiếu bước đặt NHIP_TEST_WINDOWS');
  assert.match(step, /if: runner\.os == 'Windows'/);
  assert.match(step, /NHIP_TEST_WINDOWS: '1'/);
  for (const f of ['setup-dung-windows', 'an-toan-du-lieu', 'extract']) assert.ok(step.includes(`tools/tests/${f}.test.mjs`), f);
  assert.ok(body.indexOf('npm run check') < body.indexOf('NHIP_TEST_WINDOWS'), 'sau npm run check');
});

test('ci-3: chân Ubuntu chép bài mẫu, build, rồi chạy ui-smoke.py và features-e2e.py bằng Python của engine', () => {
  const body = split(wf('kiem-tra.yml')).jobs['kiem-tra'];
  const iCheck = body.indexOf('npm run check');
  const iCopy = body.indexOf('content/examples');
  const iBuild = body.indexOf('npm run build', iCopy);
  const iSmoke = body.indexOf('tools/ui-smoke.py');
  const iE2e = body.indexOf('tools/features-e2e.py');
  assert.ok(iCheck > 0 && iCheck < iCopy && iCopy < iBuild && iBuild < iSmoke && iSmoke < iE2e, 'thứ tự: check, chép bài mẫu, build, smoke, e2e');
  assert.match(body, /mkdir -p content\/sessions/, 'bản sạch chưa có content/sessions');
  assert.match(body, /engine\/\.venv\/bin\/python tools\/ui-smoke\.py/);
  assert.match(body, /engine\/\.venv\/bin\/python tools\/features-e2e\.py/);
  for (const s of body.split(/\n {6}- /).filter((x) => /ui-smoke|features-e2e|content\/examples|playwright install/.test(x))) {
    assert.match(s, /if: (failure\(\) && )?runner\.os == 'Linux'/, 'chỉ chân Linux: ' + s.slice(0, 60));
  }
  assert.match(body, /timeout-minutes: 15/);
});

test('ci-4: phát hành chờ macOS đạt ở đúng cây tệp, quyền ghi chỉ ở job phát hành, đường Releases còn nguyên', () => {
  const text = wf('dong-goi-windows.yml');
  const { head, jobs } = split(text);
  assert.match(head, /^permissions:\s*\n\s+contents: read\s*$/m, 'quyền mặc định chỉ đọc');
  assert.deepEqual(Object.keys(jobs), ['dong-goi', 'tra-mac', 'kiem-mac', 'phat-hanh']);
  for (const [n, b] of Object.entries(jobs)) {
    if (n === 'phat-hanh') assert.match(b, /permissions:[\s\S]*contents: write/);
    else assert.doesNotMatch(b, /contents: write/, n + ' không cần quyền ghi');
  }
  assert.doesNotMatch(jobs['dong-goi'], /gh release|release-notes/, 'job đóng gói không phát hành');
  assert.match(jobs['tra-mac'], /git\/commits\/\$GITHUB_SHA/);
  assert.match(jobs['tra-mac'], /kiem-thu-cai-dat\.yml\/runs\?status=success/);
  assert.match(jobs['tra-mac'], /\.tree\.sha/, 'so theo cây tệp, không theo SHA');
  assert.match(jobs['tra-mac'], /actions: read/);
  assert.match(jobs['kiem-mac'], /runs-on: macos-15/);
  assert.match(jobs['kiem-mac'], /tools\/install-e2e\.mjs --ci/);
  assert.match(jobs['kiem-mac'], /bo-qua-mac/);
  const ph = jobs['phat-hanh'];
  assert.match(ph, /needs: \[dong-goi, tra-mac, kiem-mac\]/);
  const ifPh = ph.match(/\n {4}if: >-\n([\s\S]*?)\n {4}runs-on:/);
  assert.ok(ifPh, 'thiếu if gộp dòng của phat-hanh');
  assert.equal(
    ifPh[1].trim().replace(/\s+/g, ' '),
    "!cancelled() && startsWith(github.ref, 'refs/tags/') && needs.dong-goi.result == 'success' && " +
    "(needs.tra-mac.outputs.da-dat == 'true' || needs.kiem-mac.result == 'success' || inputs.bo-qua-mac == true)",
    'biểu thức if của phat-hanh: huỷ cả lượt thì không phát hành'
  );
  assert.doesNotMatch(ph, /always\(\)/, 'always() vẫn phát hành khi bấm Cancel cả lượt');
  const up = jobs['dong-goi'].match(/upload-artifact@[\s\S]*?\n {10}name: (\S+)/);
  const dl = ph.match(/gh run download "\$GITHUB_RUN_ID" --name (\S+) --dir dist/);
  assert.ok(up && dl, 'thiếu bước upload-artifact hoặc gh run download "$GITHUB_RUN_ID"');
  assert.equal(dl[1], up[1], 'tên artifact tải phải khớp tên đã tải lên');
  assert.ok((jobs['tra-mac'].match(/--jq \.tree\.sha/g) || []).length >= 2, '.tree.sha ở cả hai lệnh gh api');
  assert.match(ph, /needs\.dong-goi\.result == 'success'/);
  assert.match(ph, /da-dat == 'true'/);
  assert.match(ph, /needs\.kiem-mac\.result == 'success'/);
  assert.match(ph, /inputs\.bo-qua-mac/);
  assert.match(ph, /gh release view/, 'trang đã có thì chỉ gắn tệp');
  assert.match(ph, /gh release upload/);
  assert.match(ph, /gh release create/);
  assert.match(head, /bo-qua-mac:[\s\S]*type: boolean[\s\S]*default: false/);
  assert.match(head, /tags: \['v\*'\]/);
});
