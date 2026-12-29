/**
 * Kiểm thử hồi quy cho lượt sửa UX desktop (CSS, chuyển động, khả năng ngắt, vùng bấm,
 * chống tràn chữ, tĩnh lặng phòng luyện/thi và hành vi JS lõi & Nói/Viết).
 * Chỉ đọc tệp dự án và chạy mã trong ngữ cảnh vm với DOM/đồng hồ giả, không cần trình duyệt.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

// ============================================================================
// Bộ phân tích CSS gọn (hỗ trợ lồng @media/@supports, chuỗi nháy, @keyframes)
// ============================================================================

function splitTopLevel(str, sep) {
  const out = [];
  let cur = '';
  let depthParen = 0;
  let depthBrack = 0;
  let quote = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && i + 1 < str.length) { cur += str[++i]; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
    else if (ch === '[') depthBrack++;
    else if (ch === ']') depthBrack = Math.max(0, depthBrack - 1);
    if (ch === sep && depthParen === 0 && depthBrack === 0) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function parseDecls(body) {
  const decls = new Map();
  for (const part of splitTopLevel(body, ';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (prop) decls.set(prop, val);
  }
  return decls;
}

function parseCss(src) {
  const clean = stripComments(src);
  const rules = [];
  const keyframes = new Map();

  function walk(text, atStack) {
    let i = 0;
    const n = text.length;
    while (i < n) {
      while (i < n && /\s/.test(text[i])) i++;
      if (i >= n) break;
      const start = i;
      let quote = '';
      while (i < n) {
        const ch = text[i];
        if (quote) {
          if (ch === '\\') { i += 2; continue; }
          if (ch === quote) quote = '';
          i++;
          continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; i++; continue; }
        if (ch === '{' || ch === ';') break;
        i++;
      }
      if (i >= n) break;
      const header = text.slice(start, i).trim();
      if (text[i] === ';') { i++; continue; }
      // Tìm ngoặc đóng tương ứng với '{'
      let depth = 1;
      const bodyStart = ++i;
      quote = '';
      while (i < n && depth > 0) {
        const ch = text[i];
        if (quote) {
          if (ch === '\\') { i += 2; continue; }
          if (ch === quote) quote = '';
          i++;
          continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; i++; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
        i++;
      }
      const body = text.slice(bodyStart, i - 1);
      if (!header) continue;
      if (header.startsWith('@')) {
        const kf = /^@(?:-webkit-)?keyframes\s+([\w-]+)/i.exec(header);
        if (kf) {
          keyframes.set(kf[1], body);
        } else if (/^@(?:media|supports|layer|container|starting-style)\b/i.test(header)) {
          walk(body, [...atStack, header.replace(/\s+/g, ' ').trim()]);
        }
      } else {
        const selectors = splitTopLevel(header, ',').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
        rules.push({ selector: header.replace(/\s+/g, ' ').trim(), selectors, body, decls: parseDecls(body), atRules: atStack });
      }
    }
  }

  walk(clean, []);
  return { rules, keyframes };
}

const cssParsed = (name) => parseCss(read(`css/${name}.css`));

function rulesFor(parsed, selector, { topLevelOnly = false } = {}) {
  const norm = selector.replace(/\s+/g, ' ').trim();
  return parsed.rules.filter((r) => {
    if (topLevelOnly && r.atRules.length > 0) return false;
    return r.selectors.includes(norm);
  });
}

function propOf(parsed, selector, prop, opts = {}) {
  let val = null;
  for (const r of rulesFor(parsed, selector, opts)) {
    if (r.decls.has(prop)) val = r.decls.get(prop);
  }
  return val;
}

// ============================================================================
// Token màu, thời lượng và tương phản WCAG 2.1
// ============================================================================

function rootTokens() {
  const t = read('css/tokens.css');
  const out = {};
  for (const m of t.matchAll(/^:root \{([\s\S]*?)\n\}/gm)) {
    for (const [, k, v] of m[1].matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[k] = v.trim();
  }
  return out;
}

function darkBlocks() {
  const t = stripComments(read('css/tokens.css'));
  const parseVars = (block) => {
    const out = {};
    for (const [, k, v] of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[k] = v.trim();
    return out;
  };
  const mediaAll = [...t.matchAll(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{([\s\S]*?)\n\s*\}\s*\n\}/gm)]
    .map((m) => m[1]).join('\n');
  const attrAll = [...t.matchAll(/^:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/gm)]
    .map((m) => m[1]).join('\n');
  return { bySystem: parseVars(mediaAll), byAttr: parseVars(attrAll) };
}

function rgbOf(v, tk) {
  v = String(v || '').trim();
  let m = /^var\((--[\w-]+)\)$/.exec(v);
  if (m) return rgbOf(tk[m[1]], tk);
  m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16) };
  m = /^#([0-9a-f]{3})$/i.exec(v);
  if (m) return { r: parseInt(m[1][0] + m[1][0], 16), g: parseInt(m[1][1] + m[1][1], 16), b: parseInt(m[1][2] + m[1][2], 16) };
  m = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\)$/.exec(v);
  if (m) return { r: +m[1], g: +m[2], b: +m[3] };
  throw new Error(`Không đọc được màu: ${v}`);
}

const lum = ({ r, g, b }) => {
  const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a, b) => {
  const l1 = lum(a), l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

function resolveVars(val, tk) {
  if (!val) return '';
  return String(val).replace(/var\((--[\w-]+)(?:,\s*([^)]+))?\)/g, (_, k, fb) => (k in tk ? tk[k] : (fb || '')));
}

function extractDurationsMs(val, tk) {
  const resolved = resolveVars(val, tk);
  const out = [];
  for (const m of resolved.matchAll(/(\d+(?:\.\d+)?)(ms|s)\b/g)) {
    out.push(m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1]));
  }
  return out;
}

function parsePx(val, tk) {
  const resolved = resolveVars(val, tk);
  const m = /(-?\d+(?:\.\d+)?)px/.exec(resolved);
  return m ? Number(m[1]) : NaN;
}

// ============================================================================
// 1–11. Hợp đồng CSS & chuyển động
// ============================================================================

test('1. css/base.css: [hidden] ẩn tuyệt đối, html có scrollbar-gutter: stable, .app-main có min-height, .tabular-nums đi cùng .num', () => {
  const base = cssParsed('base');
  const hiddenDisplay = propOf(base, '[hidden]', 'display', { topLevelOnly: true });
  assert.match(String(hiddenDisplay || ''), /^none\s*!important$/i, '[hidden] phải đặt display: none !important');

  const gutter = propOf(base, 'html', 'scrollbar-gutter', { topLevelOnly: true });
  assert.match(String(gutter || ''), /^stable\b/i, 'html phải có scrollbar-gutter: stable để mở panel không giật ngang');

  const mainMinH = propOf(base, '.app-main', 'min-height', { topLevelOnly: true });
  assert.ok(mainMinH && mainMinH !== '0' && mainMinH !== 'none', `.app-main cần min-height ổn định (nhận: ${mainMinH})`);

  assert.equal(propOf(base, '.num', 'font-variant-numeric'), 'tabular-nums', '.num giữ tabular-nums');
  assert.equal(propOf(base, '.tabular-nums', 'font-variant-numeric'), 'tabular-nums', '.tabular-nums phải được khai báo tabular-nums');
});

test('2. Không có transition: all trong bất kỳ tệp css/*.css nào', () => {
  const files = fs.readdirSync(path.join(ROOT, 'css')).filter((f) => f.endsWith('.css'));
  const offenders = [];
  for (const f of files) {
    const parsed = parseCss(read(`css/${f}`));
    for (const r of parsed.rules) {
      for (const prop of ['transition', 'transition-property']) {
        const val = r.decls.get(prop);
        if (val && /\ball\b/i.test(val)) offenders.push(`css/${f} -> ${r.selector} { ${prop}: ${val} }`);
      }
    }
  }
  assert.deepEqual(offenders, [], `Phát hiện transition: all:\n${offenders.join('\n')}`);
});

test('3. Đóng .panel / .overlay: cấm ease-in, có pointer-events: none, và thời lượng đóng < thời lượng mở', () => {
  const tk = rootTokens();
  const comp = cssParsed('components');

  for (const sel of ['.panel.is-closing', '.overlay.is-closing']) {
    const matched = rulesFor(comp, sel);
    assert.ok(matched.length > 0, `Thiếu quy tắc cho ${sel}`);
    const pe = propOf(comp, sel, 'pointer-events');
    assert.equal(pe, 'none', `${sel} phải có pointer-events: none để không nuốt cú bấm khi đang đóng`);
    for (const r of matched) {
      for (const prop of ['animation', 'animation-timing-function', 'transition', 'transition-timing-function']) {
        const val = r.decls.get(prop);
        assert.ok(!val || !/\bease-in\b(?!-out)/i.test(val), `${sel} không được dùng ease-in (${prop}: ${val})`);
      }
    }
  }

  const durOf = (sel) => {
    const vals = ['animation-duration', 'transition-duration', 'animation', 'transition']
      .map((p) => propOf(comp, sel, p))
      .filter(Boolean);
    const nums = vals.flatMap((v) => extractDurationsMs(v, tk));
    return nums.length ? Math.max(...nums) : NaN;
  };
  const enterPanel = durOf('.panel');
  const exitPanel = durOf('.panel.is-closing');
  assert.ok(Number.isFinite(enterPanel) && enterPanel > 0, `Không đọc được thời lượng mở .panel (${enterPanel})`);
  assert.ok(Number.isFinite(exitPanel) && exitPanel > 0, `Không đọc được thời lượng đóng .panel.is-closing (${exitPanel})`);
  assert.ok(exitPanel < enterPanel, `Đóng .panel (${exitPanel}ms) phải nhanh hơn mở (${enterPanel}ms)`);
  assert.ok(exitPanel <= 200, `Đóng .panel (${exitPanel}ms) nên ≤ 200ms`);
});

test('4. Ngân sách thời lượng ≤ 300ms cho UI thường; bỏ card-in ở .flash và bỏ vòng lặp vô hạn ở .dict-player.is-playing', () => {
  const tk = rootTokens();
  const comp = cssParsed('components');
  const pages = cssParsed('pages');
  const mw = cssParsed('mw');
  const dict = cssParsed('dictation');

  const checkMaxDur = (parsed, sel, label) => {
    for (const r of rulesFor(parsed, sel)) {
      for (const prop of ['animation', 'animation-duration', 'transition', 'transition-duration']) {
        const val = r.decls.get(prop);
        if (!val) continue;
        for (const ms of extractDurationsMs(val, tk)) {
          assert.ok(ms <= 300, `${label} (${prop}: ${val} → ${ms}ms) vượt ngưỡng 300ms`);
        }
      }
    }
  };
  checkMaxDur(pages, '.flash', 'css/pages.css .flash');
  checkMaxDur(comp, '.meter > span', 'css/components.css .meter > span');
  checkMaxDur(pages, '.bar-row__fill', 'css/pages.css .bar-row__fill');
  checkMaxDur(mw, '.mw-fab', 'css/mw.css .mw-fab');

  const flashAnim = propOf(pages, '.flash', 'animation');
  assert.ok(!flashAnim || flashAnim === 'none', `.flash không được có hoạt ảnh vào (hiện tại: ${flashAnim})`);
  assert.ok(!String(flashAnim || '').includes('card-in'), '.flash không được chạy card-in');

  for (const r of dict.rules) {
    if (r.selectors.some((s) => s.includes('.dict-player.is-playing'))) {
      const anim = r.decls.get('animation') || '';
      const iter = r.decls.get('animation-iteration-count') || '';
      assert.ok(!/\binfinite\b/i.test(anim) && !/\binfinite\b/i.test(iter), `css/dictation.css ${r.selector} không được lặp vô hạn`);
      assert.ok(!/\bdict-pulse\b/.test(anim), `css/dictation.css ${r.selector} không được dùng dict-pulse`);
    }
  }
});

test('5. .palette không có dialog-in hay xung đột translateX(-50%), có .overlay--instant, .palette__item bỏ transition, .menu đặt transform-origin: top right', () => {
  const comp = cssParsed('components');

  const palAnim = propOf(comp, '.palette', 'animation');
  assert.ok(!palAnim || palAnim === 'none', `.palette không được animate khi mở bằng phím tắt (hiện tại: ${palAnim})`);
  const palTransform = propOf(comp, '.palette', 'transform');
  assert.ok(!palTransform || !/translateX\(-50%\)/i.test(palTransform), `.palette không dùng transform: translateX(-50%) dễ xung đột (${palTransform})`);

  const instantOverlay = propOf(comp, '.overlay--instant', 'animation');
  assert.equal(instantOverlay, 'none', '.overlay--instant phải đặt animation: none');

  const itemTrans = propOf(comp, '.palette__item', 'transition');
  assert.ok(!itemTrans || itemTrans === 'none', `.palette__item không nên có transition trên di chuyển phím mũi tên (hiện tại: ${itemTrans})`);

  const menuOrigin = propOf(comp, '.menu', 'transform-origin');
  assert.match(String(menuOrigin || ''), /^(top\s+right|right\s+top|100%\s+0(?:px)?)$/i, `.menu phải đặt transform-origin: top right (hiện tại: ${menuOrigin})`);
});

test('6. Bọc mọi quy tắc :hover có đổi thị giác trong @media (hover: hover) and (pointer: fine), giữ :focus-visible và .dropzone.is-over bên ngoài', () => {
  const files = ['base', 'components', 'pages', 'sw', 'dict', 'dictation', 'mw', 'exam', 'bao-thuc', 'linh-vat'];
  const isHoverFineMedia = (atRules) => atRules.some((a) => /hover:\s*hover/i.test(a) && /pointer:\s*fine/i.test(a));
  const isAnyHoverMedia = (atRules) => atRules.some((a) => /hover:\s*hover/i.test(a));
  const isOnlyTextDecoNone = (decls) => decls.size > 0 && [...decls.entries()].every(([k, v]) => k === 'text-decoration' && v === 'none');

  const ungatedHover = [];
  const trappedFocusOrDrop = [];
  let hasMenuFocusOutside = false;
  let hasDropOverOutside = false;
  let hasDropFocusOutside = false;

  for (const f of files) {
    const parsed = cssParsed(f);
    for (const r of parsed.rules) {
      const inHoverFine = isHoverFineMedia(r.atRules);
      const inAnyHover = isAnyHoverMedia(r.atRules);

      for (const sel of r.selectors) {
        if (sel.includes(':hover')) {
          if (!inHoverFine && !isOnlyTextDecoNone(r.decls)) {
            ungatedHover.push(`css/${f}.css -> ${sel} { ${r.body.trim().replace(/\s+/g, ' ').slice(0, 80)} }`);
          }
        }
        if (sel.includes(':focus-visible')) {
          if (inAnyHover) trappedFocusOrDrop.push(`css/${f}.css -> ${sel} bị nhốt trong @media (hover: hover)`);
          if (f === 'components' && sel === '.menu__item:focus-visible' && !inAnyHover) hasMenuFocusOutside = true;
          if (f === 'pages' && sel === '.dropzone:has(input:focus-visible)' && !inAnyHover) hasDropFocusOutside = true;
        }
        if (sel.includes('.dropzone.is-over')) {
          if (inAnyHover) trappedFocusOrDrop.push(`css/${f}.css -> ${sel} bị nhốt trong @media (hover: hover)`);
          if (f === 'pages' && !inAnyHover) hasDropOverOutside = true;
        }
      }
    }
  }

  assert.deepEqual(ungatedHover, [], `Còn ${ungatedHover.length} quy tắc :hover có đổi thị giác ngoài @media (hover: hover) and (pointer: fine):\n${ungatedHover.slice(0, 10).join('\n')}`);
  assert.deepEqual(trappedFocusOrDrop, [], `Các quy tắc :focus-visible/.dropzone.is-over bị nhốt trong @media (hover: hover):\n${trappedFocusOrDrop.join('\n')}`);
  assert.ok(hasMenuFocusOutside, '.menu__item:focus-visible phải nằm ngoài @media (hover: hover)');
  assert.ok(hasDropOverOutside, '.dropzone.is-over phải nằm ngoài @media (hover: hover)');
  assert.ok(hasDropFocusOutside, '.dropzone:has(input:focus-visible) phải nằm ngoài @media (hover: hover)');
});

test('7. .skip-link chuyển động bằng transform thay vì top', () => {
  const base = cssParsed('base');
  const trans = String(propOf(base, '.skip-link', 'transition') || '');
  assert.match(trans, /\btransform\b/, `.skip-link phải transition transform (hiện tại: ${trans})`);
  assert.doesNotMatch(trans, /\btop\b/, `.skip-link không được transition top (hiện tại: ${trans})`);
  const tf = String(propOf(base, '.skip-link', 'transform') || '');
  assert.match(tf, /translateY\(/i, `.skip-link phải ẩn bằng transform: translateY(...) (hiện tại: ${tf})`);
  const tfFocus = String(propOf(base, '.skip-link:focus', 'transform') || '');
  assert.match(tfFocus, /(?:translateY\(0(?:px|%)?\)|none)/i, `.skip-link:focus phải khôi phục transform (hiện tại: ${tfFocus})`);
});

test('8. .toast > span chống tràn chuỗi dài; .toasts nâng lên ≥ 64px khi đang chạy phòng thi .exam.is-running', () => {
  const tk = rootTokens();
  const comp = cssParsed('components');
  const exam = cssParsed('exam');

  const spanMinW = propOf(comp, '.toast > span', 'min-width');
  const spanWrap = propOf(comp, '.toast > span', 'overflow-wrap');
  assert.equal(spanMinW, '0', '.toast > span phải có min-width: 0');
  assert.equal(spanWrap, 'anywhere', '.toast > span phải có overflow-wrap: anywhere');

  const lift = propOf(comp, 'body:has(.exam.is-running) .toasts', 'bottom')
    || propOf(exam, 'body:has(.exam.is-running) .toasts', 'bottom');
  assert.ok(lift, 'Thiếu quy tắc body:has(.exam.is-running) .toasts { bottom: ... }');
  const px = parsePx(lift, tk);
  assert.ok(Number.isFinite(px) && px >= 64, `body:has(.exam.is-running) .toasts bottom phải ≥ 64px (hiện tại: ${lift} → ${px}px)`);
});

test('9. --exam-warn-ink khai báo đủ ở :root và cả hai khối tối giống hệt nhau, đạt tương phản ≥ 4,5:1 trên --exam-warn; .exam-clock.is-warn b dùng token này', () => {
  const light = rootTokens();
  const { bySystem, byAttr } = darkBlocks();

  assert.ok(light['--exam-warn-ink'], 'Thiếu --exam-warn-ink trong :root (chế độ sáng)');
  assert.ok(bySystem['--exam-warn-ink'], 'Thiếu --exam-warn-ink trong @media (prefers-color-scheme: dark)');
  assert.ok(byAttr['--exam-warn-ink'], 'Thiếu --exam-warn-ink trong :root[data-theme="dark"]');
  assert.equal(bySystem['--exam-warn-ink'], byAttr['--exam-warn-ink'], 'Hai khối tối phải khai báo --exam-warn-ink giống hệt nhau');

  const dark = { ...light, ...byAttr };
  const rLight = contrast(rgbOf(light['--exam-warn-ink'], light), rgbOf(light['--exam-warn'], light));
  const rDark = contrast(rgbOf(dark['--exam-warn-ink'], dark), rgbOf(dark['--exam-warn'], dark));
  assert.ok(rLight >= 4.5, `Sáng: --exam-warn-ink trên --exam-warn chỉ ${rLight.toFixed(2)}:1 (cần ≥ 4.5)`);
  assert.ok(rDark >= 4.5, `Tối: --exam-warn-ink trên --exam-warn chỉ ${rDark.toFixed(2)}:1 (cần ≥ 4.5)`);

  const exam = cssParsed('exam');
  const warnColor = propOf(exam, '.exam-clock.is-warn b', 'color');
  assert.equal(warnColor, 'var(--exam-warn-ink)', `.exam-clock.is-warn b phải dùng var(--exam-warn-ink) (hiện tại: ${warnColor})`);
});

test('10. css/sw.css: sửa selector chết .sw-room, đóng băng chuyển động Q4, thanh mic scaleX, banner nháp, progress, nút xoá tệp, priorities và status inset', () => {
  const sw = cssParsed('sw');

  assert.equal(propOf(sw, '.page:has(> .sw-room)', 'animation'), 'none', '.page:has(> .sw-room) phải tắt animation');
  assert.equal(propOf(sw, '.sw-room', 'max-width'), '980px', '.sw-room (không chỉ .sw-room.page) phải đặt max-width: 980px');
  assert.ok(propOf(sw, '.sw-room', 'gap'), '.sw-room phải đặt gap');
  assert.equal(propOf(sw, '.sw-room--writing', 'max-width'), '1120px', '.sw-room--writing phải đặt max-width: 1120px');

  // Đóng băng animation & transition cho mọi phần tử con trong .sw-room
  assert.match(String(propOf(sw, '.sw-room *', 'animation') || ''), /^none\s*!important$/i, '.sw-room * phải đặt animation: none !important (Q4)');
  assert.match(String(propOf(sw, '.sw-room *', 'transition') || ''), /^none\s*!important$/i, '.sw-room * phải đặt transition: none !important (Q4)');

  // Thanh mức mic dùng transform scaleX, không đổi width gây reflow
  const fillOrigin = String(propOf(sw, '.sw-mic-meter__fill', 'transform-origin') || '');
  const fillTransform = String(propOf(sw, '.sw-mic-meter__fill', 'transform') || '');
  const fillWidth = String(propOf(sw, '.sw-mic-meter__fill', 'width') || '');
  assert.match(fillOrigin, /^left\b|^0(?:\s|$)/i, `.sw-mic-meter__fill phải đặt transform-origin: left (hiện tại: ${fillOrigin})`);
  assert.match(fillTransform, /scaleX\(/i, `.sw-mic-meter__fill phải dùng transform: scaleX(...) (hiện tại: ${fillTransform})`);
  assert.equal(fillWidth, '100%', `.sw-mic-meter__fill phải giữ width: 100% (hiện tại: ${fillWidth})`);

  // Banner nháp Writing có đệm, nền, align-items: center
  assert.ok(propOf(sw, '.sw-draft-banner', 'padding'), '.sw-draft-banner phải có padding');
  assert.ok(propOf(sw, '.sw-draft-banner', 'background') || propOf(sw, '.sw-draft-banner', 'background-color'), '.sw-draft-banner phải có background');
  assert.equal(propOf(sw, '.sw-draft-banner', 'align-items'), 'center', '.sw-draft-banner phải có align-items: center');

  // Thanh progress chuẩn token cho Chromium/Firefox
  const progApp = propOf(sw, '.sw-progress', 'appearance') || propOf(sw, '.sw-progress', '-webkit-appearance');
  assert.equal(progApp, 'none', '.sw-progress phải đặt appearance: none');
  const swText = stripComments(read('css/sw.css'));
  assert.match(swText, /\.sw-progress::-webkit-progress-bar\s*\{[^}]*var\(--track\)/, '.sw-progress::-webkit-progress-bar phải dùng var(--track)');
  assert.match(swText, /\.sw-progress::-webkit-progress-value\s*\{[^}]*var\(--accent\)/, '.sw-progress::-webkit-progress-value phải dùng var(--accent)');
  assert.match(swText, /\.sw-progress::-moz-progress-bar\s*\{[^}]*var\(--accent\)/, '.sw-progress::-moz-progress-bar phải dùng var(--accent)');

  // Nút xoá tệp không bị co dưới 24px
  assert.equal(propOf(sw, '.sw-file-list__item .btn--icon', 'flex-shrink'), '0', '.sw-file-list__item .btn--icon phải đặt flex-shrink: 0');

  // .sw-priorities ol mới thụt lề, không đặt padding-left trên thẻ bọc .sw-priorities
  assert.ok(!propOf(sw, '.sw-priorities', 'padding-left'), '.sw-priorities không được đặt padding-left trực tiếp lên vỏ bọc');
  assert.ok(propOf(sw, '.sw-priorities ol', 'padding-left'), '.sw-priorities ol phải có padding-left');

  // .sw-status--ready dùng box-shadow inset thay border-left để không méo góc bo tròn
  assert.ok(!propOf(sw, '.sw-status--ready', 'border-left'), '.sw-status--ready không dùng border-left');
  assert.match(String(propOf(sw, '.sw-status--ready', 'box-shadow') || ''), /\binset\b/i, '.sw-status--ready phải dùng box-shadow inset');
});

test('11. Vùng bấm ≥ 24px, chống tràn overflow-wrap: anywhere, tabular-nums cho chỉ số và min-width cho .save-state', () => {
  const tk = rootTokens();
  const base = cssParsed('base');
  const comp = cssParsed('components');
  const pages = cssParsed('pages');

  // Vùng bấm ≥ 24px
  const skillMinH = parsePx(propOf(pages, '.skill-row__label', 'min-height'), tk);
  assert.ok(Number.isFinite(skillMinH) && skillMinH >= 24, `.skill-row__label phải có min-height ≥ 24px (hiện tại: ${skillMinH})`);
  assert.match(String(propOf(pages, '.skill-row__label', 'display') || ''), /inline-flex|flex/, '.skill-row__label cần display: inline-flex để áp min-height trên <a>');

  assert.equal(propOf(pages, '.hero__meta a', 'display'), 'inline-flex', '.hero__meta a phải có display: inline-flex');
  const heroMetaAMinH = parsePx(propOf(pages, '.hero__meta a', 'min-height'), tk);
  assert.ok(Number.isFinite(heroMetaAMinH) && heroMetaAMinH >= 24, `.hero__meta a phải có min-height ≥ 24px (hiện tại: ${heroMetaAMinH})`);

  // Chống tràn chữ (break-ui)
  assert.equal(propOf(pages, '.hero__title', 'overflow-wrap'), 'anywhere', '.hero__title phải có overflow-wrap: anywhere');
  assert.equal(propOf(pages, '.word__term', 'overflow-wrap'), 'anywhere', '.word__term phải có overflow-wrap: anywhere');
  assert.equal(propOf(pages, '.day-group__head a', 'min-width'), '0', '.day-group__head a phải có min-width: 0');
  assert.equal(propOf(pages, '.day-group__head a', 'overflow-wrap'), 'anywhere', '.day-group__head a phải có overflow-wrap: anywhere');
  assert.equal(propOf(comp, '.card__title', 'min-width'), '0', '.card__title phải có min-width: 0');
  assert.equal(propOf(comp, '.card__title', 'overflow-wrap'), 'anywhere', '.card__title phải có overflow-wrap: anywhere');
  assert.equal(propOf(comp, '.prose', 'overflow-wrap'), 'anywhere', '.prose phải có overflow-wrap: anywhere');
  const tdMainWrap = propOf(comp, '.table .td-main', 'overflow-wrap') || propOf(comp, '.td-main', 'overflow-wrap');
  assert.equal(tdMainWrap, 'anywhere', '.td-main phải có overflow-wrap: anywhere');

  // tabular-nums cho số liệu & badge
  assert.equal(propOf(pages, '.score-card__value', 'font-variant-numeric'), 'tabular-nums', '.score-card__value phải có tabular-nums');
  assert.equal(propOf(comp, '.stat__value', 'font-variant-numeric'), 'tabular-nums', '.stat__value phải có tabular-nums');
  assert.equal(propOf(base, '.nav-link__badge', 'font-variant-numeric'), 'tabular-nums', '.nav-link__badge phải có tabular-nums');
  assert.equal(propOf(pages, '.big-number', 'font-variant-numeric'), 'tabular-nums', '.big-number phải có tabular-nums');

  // Ổn định bề rộng chỉ báo lưu trên thanh đầu trang
  const saveMinW = propOf(base, '.save-state', 'min-width') || propOf(base, '.save-state__label', 'min-width');
  assert.ok(saveMinW && saveMinW !== '0', `.save-state cần min-width cố định để không đẩy nút cạnh bên (hiện tại: ${saveMinW})`);
});

// ============================================================================
// Hạ tầng DOM giả & đồng hồ giả cho kiểm thử hành vi JS trong vm
// ============================================================================

function makeFakeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const setTimeoutFn = (fn, ms = 0) => {
    const id = nextId++;
    timers.set(id, { id, fn, at: now + Math.max(0, Number(ms) || 0), ms: Number(ms) || 0 });
    return id;
  };
  const clearTimeoutFn = (id) => { timers.delete(id); };
  const advance = (dt) => {
    const target = now + dt;
    while (true) {
      let earliest = null;
      for (const t of timers.values()) {
        if (t.at <= target && (!earliest || t.at < earliest.at)) earliest = t;
      }
      if (!earliest) break;
      timers.delete(earliest.id);
      now = earliest.at;
      earliest.fn();
    }
    now = target;
  };
  const pending = () => [...timers.values()];
  return { setTimeout: setTimeoutFn, clearTimeout: clearTimeoutFn, advance, pending, now: () => now };
}

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

class FakeTarget {
  constructor() { this.listeners = []; this.parentNode = null; }
  addEventListener(type, fn, opts) { this.listeners.push({ type, fn, capture: opts === true || !!(opts && opts.capture) }); }
  removeEventListener(type, fn, opts) {
    const capture = opts === true || !!(opts && opts.capture);
    this.listeners = this.listeners.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture));
  }
}

function dispatch(target, type, init = {}) {
  const ev = {
    type, target, defaultPrevented: false, cancelable: true, bubbles: true, stopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.stopped = true; },
    ...init,
  };
  const pathNodes = [];
  for (let n = target; n; n = n.parentNode) pathNodes.push(n);
  const run = (node, capture, atTarget) => {
    ev.currentTarget = node;
    for (const l of [...node.listeners]) {
      if (l.type === type && (atTarget || l.capture === capture)) l.fn(ev);
    }
  };
  for (let i = pathNodes.length - 1; i > 0 && !ev.stopped; i--) run(pathNodes[i], true, false);
  if (!ev.stopped) run(pathNodes[0], false, true);
  for (let i = 1; i < pathNodes.length && !ev.stopped; i++) run(pathNodes[i], false, false);
  return ev;
}

function matchesSimple(el, part) {
  let rest = part.trim();
  const tag = /^[a-zA-Z][\w-]*/.exec(rest);
  if (tag) {
    if (el.tagName.toLowerCase() !== tag[0].toLowerCase()) return false;
    rest = rest.slice(tag[0].length);
  }
  while (rest) {
    let m;
    if ((m = /^#([\w-]+)/.exec(rest))) {
      if (el.id !== m[1]) return false;
    } else if ((m = /^\.([\w-]+)/.exec(rest))) {
      if (!el.cls.has(m[1])) return false;
    } else if ((m = /^\[([\w-]+)(?:=(?:"([^"]*)"|([^\]]*)))?\]/.exec(rest))) {
      const v = el.attrs[m[1]];
      const want = m[2] !== undefined ? m[2] : m[3];
      if (v === undefined || (want !== undefined && v !== want)) return false;
    } else if ((m = /^:not\(([^)]+)\)/.exec(rest))) {
      if (matchesSimple(el, m[1])) return false;
    } else {
      return false;
    }
    rest = rest.slice(m[0].length);
  }
  return true;
}

class FakeEl extends FakeTarget {
  constructor(tag, doc) {
    super();
    this.doc = doc;
    this.tagName = String(tag).toUpperCase();
    this.nodeType = 1;
    this.attrs = {};
    this.children = [];
    this.cls = new Set();
    this.dataset = {};
    this.isConnected = false;
    this.style = { setProperty() {} };
    this.hidden = false;
    this.value = '';
    this.id = '';
    this._text = '';
    this._html = '';
    this.htmlSetCount = 0;
    this.focused = 0;
    this.scrolled = 0;
  }
  get className() { return [...this.cls].join(' '); }
  set className(v) { this.cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() {
    const c = this.cls;
    return {
      add: (...xs) => xs.forEach((x) => c.add(x)),
      remove: (...xs) => xs.forEach((x) => c.delete(x)),
      contains: (x) => c.has(x),
      toggle: (x, on) => (on === undefined ? (c.has(x) ? c.delete(x) : c.add(x)) : on ? c.add(x) : c.delete(x)),
    };
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === 'class') this.className = v;
    else if (k === 'hidden') this.hidden = true;
    else if (k === 'id') this.id = String(v);
    else if (k.startsWith('data-')) this.dataset[camel(k.slice(5))] = String(v);
  }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) {
    delete this.attrs[k];
    if (k === 'hidden') this.hidden = false;
    if (k.startsWith('data-')) delete this.dataset[camel(k.slice(5))];
  }
  hasAttribute(k) { return k in this.attrs; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this._text = String(v); }
  get innerHTML() { return this._html; }
  set innerHTML(v) {
    this.htmlSetCount += 1;
    this._html = String(v);
    for (const c of this.children) { c.parentNode = null; c.setConnected(false); }
    this.children = [];
    const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
    const stack = [this];
    const tokRe = /<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g;
    let m;
    while ((m = tokRe.exec(this._html))) {
      const closing = m[1] === '/';
      const tag = m[2].toLowerCase();
      const attrStr = m[3];
      if (closing) {
        for (let k = stack.length - 1; k > 0; k--) {
          if (stack[k].tagName.toLowerCase() === tag) { stack.length = k; break; }
        }
        continue;
      }
      const child = new FakeEl(tag, this.doc);
      for (const a of attrStr.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) {
        child.setAttribute(a[1], a[2] ?? '');
      }
      stack[stack.length - 1].appendChild(child);
      const selfClosing = /\/\s*$/.test(attrStr) || VOID.has(tag);
      if (!selfClosing) stack.push(child);
    }
  }
  get firstElementChild() { return this.children[0] || null; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  setConnected(on) { this.isConnected = on; for (const c of this.children) c.setConnected(on); }
  appendChild(c) {
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    this.children.push(c);
    c.setConnected(this.isConnected);
    return c;
  }
  append(...nodes) { for (const n of nodes) this.appendChild(n); }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; c.setConnected(false); return c; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  matches(sel) { return String(sel).split(',').some((p) => matchesSimple(this, p)); }
  closest(sel) { for (let x = this; x && x.matches; x = x.parentNode) if (x.matches(sel)) return x; return null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        if (c.matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  focus() { this.doc.activeElement = this; this.focused += 1; }
  scrollIntoView() { this.scrolled += 1; }
  getClientRects() { return this.isConnected ? [{ width: 10, height: 10 }] : []; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 24 }; }
}

function makeFakeDoc() {
  const doc = new FakeTarget();
  doc.nodeType = 9;
  doc.body = new FakeEl('body', doc);
  doc.body.parentNode = doc;
  doc.body.setConnected(true);
  doc.documentElement = doc.body;
  doc.activeElement = doc.body;
  doc.createElement = (tag) => new FakeEl(tag, doc);
  doc.getElementById = (id) => doc.body.querySelector(`#${id}`);
  doc.querySelector = (sel) => doc.body.querySelector(sel);
  doc.querySelectorAll = (sel) => doc.body.querySelectorAll(sel);
  return doc;
}

// ============================================================================
// 12–21. Hợp đồng hành vi & mã nguồn JS
// ============================================================================

test('12. js/features/session/dictation.js: nguồn data:audio/... hiển thị "âm thanh nhúng", không rò chuỗi base64', () => {
  const window = { addEventListener() {}, TA_CONTENT: null, location: { protocol: 'http:' } };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout,
    localStorage: { getItem: () => null, setItem() {} },
  });
  for (const f of [
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js',
    'js/core/registry.js', 'js/domain/toeic.js', 'js/domain/sessions.js',
    'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/dictation-engine.js',
  ]) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  window.TA.views = {
    meter: () => window.TA.h.raw('<div></div>'),
    empty: () => window.TA.h.raw('<div></div>'),
  };
  vm.runInContext(read('js/features/session/dictation.js'), ctx, { filename: 'js/features/session/dictation.js' });

  const sec = window.TA.registry.sessionSections().find((s) => s.id === 'dictation');
  assert.ok(sec, 'Đăng ký được tab Chép chính tả');

  const dataUri = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
  const session = { id: 'ses_1', date: '2026-10-02', title: 'Buổi nghe' };
  const state = {
    sessions: [session],
    dictations: [],
    exercises: [{
      id: 'ex_1', sessionId: 'ses_1', title: 'Nghe Part 1', scope: '1',
      questions: [{ id: 'q1', part: 1, audio: dataUri, transcript: 'The woman is reading a report.' }],
    }],
  };

  const rendered = String(sec.render({ state, session }));
  assert.match(rendered, /âm thanh nhúng/i, 'Nguồn data:audio/... phải hiển thị nhãn "âm thanh nhúng"');
  assert.doesNotMatch(rendered, /base64|UklGRiQAAAB/, 'Không được in chuỗi base64 thô ra giao diện');
});

test('13. js/features/shared/forms.js: vùng kéo thả CSV dùng class is-over, không còn class chết is-drag', () => {
  const src = read('js/features/shared/forms.js');
  assert.doesNotMatch(src, /['"]is-drag['"]/, 'Không được còn class chết is-drag trong js/features/shared/forms.js');
  assert.match(src, /csvDrop\.addEventListener\('dragover'[^)]*classList\.add\('is-over'\)/, 'dragover phải thêm class is-over');
  assert.match(src, /csvDrop\.addEventListener\('dragleave'[^)]*classList\.remove\('is-over'\)/, 'dragleave phải gỡ class is-over');
  assert.match(src, /csvDrop\.addEventListener\('drop'[\s\S]*?classList\.remove\('is-over'\)/, 'drop phải gỡ class is-over');
});

test('14. mw.js & selection-card.js: locked() trả về true ở phòng luyện Speaking/Writing và phòng Thi thật', () => {
  const clock = makeFakeClock();
  const doc = makeFakeDoc();
  const win = new FakeTarget();
  Object.assign(win, {
    innerWidth: 1280, innerHeight: 800,
    matchMedia: () => ({ matches: false }),
    getSelection: () => win._sel,
  });

  // (a) Kiểm tra TA.mw.locked()
  const ctxMw = vm.createContext({
    window: win, document: doc, console, Intl, Date, Math, JSON, URL, URLSearchParams,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    localStorage: { getItem: () => null, setItem() {} },
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js']) {
    vm.runInContext(read(f), ctxMw, { filename: f });
  }
  const exStrict = { id: 'ex1', examRun: { mode: 'that' } };
  const exPractice = { id: 'ex2', examRun: { mode: 'luyen' } };
  win.TA.store = { get: () => ({ settings: { mw: { fab: true, selection: true } }, exercises: [exStrict, exPractice] }) };
  win.TA.exercises = { get: (st, id) => st.exercises.find((e) => e.id === id) || null };
  win.TA.router = { current: { page: { id: 'vocab' }, params: {} } };
  win.TA.ui = { toast() {} };
  vm.runInContext(read('js/features/mw.js'), ctxMw, { filename: 'js/features/mw.js' });

  win.TA.router.current = { page: { id: 'vocab' }, params: {} };
  assert.equal(win.TA.mw.locked(), false, 'mw.locked() phải là false trên trang thường');
  win.TA.router.current = { page: { id: 'exam' }, params: { id: 'ex1' } };
  assert.equal(win.TA.mw.locked(), true, 'mw.locked() phải là true khi Thi thật');
  win.TA.router.current = { page: { id: 'exam' }, params: { id: 'ex2' } };
  assert.equal(win.TA.mw.locked(), false, 'mw.locked() phải là false ở chế độ Luyện');
  win.TA.router.current = { page: { id: 'sw-speaking-practice' }, params: { id: 'sp1' } };
  assert.equal(win.TA.mw.locked(), true, 'mw.locked() phải là true trong phòng luyện Speaking');
  win.TA.router.current = { page: { id: 'sw-writing-practice' }, params: { id: 'wr1' } };
  assert.equal(win.TA.mw.locked(), true, 'mw.locked() phải là true trong phòng luyện Writing');

  // (b) Kiểm tra selection-card.js độc lập (không dựa vào TA.mw) để chắc chắn isLocked() nội bộ cũng khoá Speaking/Writing
  const docSel = makeFakeDoc();
  const textHost = docSel.createElement('p');
  textHost.textContent = 'Please send the invoice today.';
  docSel.body.appendChild(textHost);
  const winSel = new FakeTarget();
  Object.assign(winSel, {
    innerWidth: 1280, innerHeight: 800,
    matchMedia: () => ({ matches: false }),
    getSelection: () => ({
      isCollapsed: false,
      rangeCount: 1,
      anchorNode: textHost,
      focusNode: textHost,
      toString: () => 'invoice',
      getRangeAt: () => ({
        startContainer: textHost,
        commonAncestorContainer: textHost,
        getClientRects: () => [{ left: 100, top: 200, right: 160, bottom: 220, width: 60, height: 20 }],
        getBoundingClientRect: () => ({ left: 100, top: 200, right: 160, bottom: 220, width: 60, height: 20 }),
      }),
    }),
  });
  const ctxSel = vm.createContext({
    window: winSel, document: docSel, console, Intl, Date, Math, JSON,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/domain/notes.js']) {
    vm.runInContext(read(f), ctxSel, { filename: f });
  }
  winSel.TA.store = { get: () => ({ exercises: [exStrict] }) };
  winSel.TA.exercises = { get: (st, id) => st.exercises.find((e) => e.id === id) || null };
  winSel.TA.router = { current: { page: { id: 'sw-speaking-practice' }, params: { id: 'sp1' } } };
  vm.runInContext(read('js/features/shared/selection-card.js'), ctxSel, { filename: 'js/features/shared/selection-card.js' });

  for (const pageId of ['sw-speaking-practice', 'sw-writing-practice']) {
    winSel.TA.router.current = { page: { id: pageId }, params: { id: 'x1' } };
    dispatch(docSel, 'selectionchange');
    clock.advance(350);
    const pill = docSel.querySelector('.sel-card-btn');
    assert.ok(!pill || pill.hidden, `selection-card không được hiện nút + Thẻ trên trang ${pageId}`);
  }
  winSel.TA.router.current = { page: { id: 'vocab' }, params: {} };
  dispatch(docSel, 'selectionchange');
  clock.advance(350);
  const visiblePill = docSel.querySelector('.sel-card-btn');
  assert.ok(visiblePill && !visiblePill.hidden, 'selection-card vẫn hiện bình thường trên trang thường');
});

test('15. js/features/palette.js: chặn khi Thi thật / phòng luyện SW, Ctrl+K lần 2 đóng lại, dùng .overlay--instant, ArrowUp/Down không dựng lại list.innerHTML', () => {
  const doc = makeFakeDoc();
  const win = new FakeTarget();
  Object.assign(win, { innerWidth: 1280, innerHeight: 800, matchMedia: () => ({ matches: false }) });
  const ctx = vm.createContext({
    window: win, document: doc, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout,
    location: { href: '' },
    localStorage: { getItem: () => null, setItem() {} },
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const exStrict = { id: 'ex1', examRun: { mode: 'that' } };
  win.TA.store = { get: () => ({ settings: { mw: { fab: false, selection: false } }, sessions: [], vocab: [], exercises: [exStrict] }) };
  win.TA.exercises = { get: (st, id) => st.exercises.find((e) => e.id === id) || null };
  win.TA.sessions = { label: () => '' };
  win.TA.exam = { examFirst: () => false, routeFor: () => null };
  win.TA.router = { current: { page: { id: 'dashboard' }, params: {} }, navigate() {} };
  win.TA.ui = { toast() {} };
  vm.runInContext(read('js/features/mw.js'), ctx, { filename: 'js/features/mw.js' });
  vm.runInContext(read('js/features/palette.js'), ctx, { filename: 'js/features/palette.js' });

  // 1) Bị chặn trên Thi thật, Speaking, Writing
  for (const cur of [
    { page: { id: 'exam' }, params: { id: 'ex1' } },
    { page: { id: 'sw-speaking-practice' }, params: { id: 'sp1' } },
    { page: { id: 'sw-writing-practice' }, params: { id: 'wr1' } },
  ]) {
    win.TA.router.current = cur;
    dispatch(doc.body, 'keydown', { key: 'k', ctrlKey: true });
    assert.equal(Boolean(doc.querySelector('.palette')), false, `Ctrl+K phải bị chặn trên ${cur.page.id}`);
    dispatch(doc.body, 'keydown', { key: '/' });
    assert.equal(Boolean(doc.querySelector('.palette')), false, `Phím / phải bị chặn trên ${cur.page.id}`);
    win.TA.palette.open();
    assert.equal(Boolean(doc.querySelector('.palette')), false, `TA.palette.open() phải bị chặn trên ${cur.page.id}`);
  }

  // 2) Trang thường: mở dùng .overlay--instant, bấm Ctrl+K lần 2 thì đóng
  win.TA.router.current = { page: { id: 'dashboard' }, params: {} };
  dispatch(doc.body, 'keydown', { key: 'k', ctrlKey: true });
  const overlay = doc.querySelector('.overlay');
  const pal = doc.querySelector('.palette');
  assert.ok(pal, 'Ctrl+K mở bảng lệnh trên trang thường');
  assert.ok(overlay && overlay.classList.contains('overlay--instant'), 'Overlay của bảng lệnh phải có class overlay--instant');

  dispatch(doc.body, 'keydown', { key: 'k', ctrlKey: true });
  assert.equal(Boolean(doc.querySelector('.palette')), false, 'Nhấn Ctrl+K khi đang mở phải đóng bảng lệnh');

  // 3) ArrowDown / ArrowUp cập nhật mục chọn mà không gán lại list.innerHTML
  win.TA.palette.open();
  const list = doc.querySelector('.palette__list');
  const input = doc.querySelector('.palette__input');
  assert.ok(list && input, 'Có list và input trong palette');
  const setsAfterOpen = list.htmlSetCount;
  assert.ok(setsAfterOpen >= 1, 'Lần mở đầu vẽ danh sách');

  dispatch(input, 'keydown', { key: 'ArrowDown' });
  assert.equal(list.htmlSetCount, setsAfterOpen, 'ArrowDown không được dựng lại list.innerHTML');
  assert.equal(input.getAttribute('aria-activedescendant'), 'pal-opt-1', 'ArrowDown phải chuyển sang pal-opt-1');
  const opts = list.querySelectorAll('.palette__item');
  assert.equal(opts[0].getAttribute('aria-selected'), 'false');
  assert.equal(opts[1].getAttribute('aria-selected'), 'true');

  dispatch(input, 'keydown', { key: 'ArrowUp' });
  assert.equal(list.htmlSetCount, setsAfterOpen, 'ArrowUp không được dựng lại list.innerHTML');
  assert.equal(input.getAttribute('aria-activedescendant'), 'pal-opt-0', 'ArrowUp phải quay lại pal-opt-0');
});

test('16. js/features/notes.js: dọn debounce applySearch ở Mục Ghi chép và giữ cờ dirty ở Trang Ghi chép', () => {
  const clock = makeFakeClock();
  const doc = makeFakeDoc();
  const win = new FakeTarget();
  const ctxVm = vm.createContext({
    window: win, document: doc, console, Intl, Date, Math, JSON,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    location: { hash: '#/notes?new=note' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/registry.js', 'js/domain/notes.js']) {
    vm.runInContext(read(f), ctxVm, { filename: f });
  }
  win.TA.views = { empty: () => win.TA.h.raw('') };
  vm.runInContext(read('js/features/notes.js'), ctxVm, { filename: 'js/features/notes.js' });

  const page = win.TA.registry.pages().find((p) => p.id === 'notes');
  assert.ok(page, 'Tìm thấy trang notes');

  // 1) Màn 1 — Mục Ghi chép (không có #note-form): đăng ký [data-filter], [data-new] và huỷ debounce applySearch qua cleanup
  const indexRoot = doc.createElement('div');
  const search = doc.createElement('input');
  search.id = 'notes-search';
  const filterBtn = doc.createElement('button');
  filterBtn.setAttribute('data-filter', 'note');
  const newBtn = doc.createElement('button');
  newBtn.setAttribute('data-new', 'note');
  indexRoot.append(search, filterBtn, newBtn);
  doc.body.appendChild(indexRoot);

  const indexCleanups = [];
  const indexQueries = [];
  const indexHandlers = [];
  page.mount(indexRoot, {
    state: { notes: [], vocab: [], sessions: [] },
    query: {},
    guard() {},
    cleanup(fn) { indexCleanups.push(fn); },
    setQuery(q) { indexQueries.push(q); },
    on(ev, sel, fn) { indexHandlers.push({ ev, sel, fn }); },
  });

  search.value = 'test';
  dispatch(search, 'input');
  assert.ok(indexCleanups.length > 0, 'Mục Ghi chép phải đăng ký ctx.cleanup để huỷ applySearch');
  for (const fn of indexCleanups) fn();
  clock.advance(500);
  assert.equal(indexQueries.length, 0, 'Sau khi gọi ctx.cleanup(), applySearch đã debounce không được gọi ctx.setQuery');

  const filterH = indexHandlers.find((h) => h.ev === 'click' && h.sel === '[data-filter]');
  const newH = indexHandlers.find((h) => h.ev === 'click' && h.sel === '[data-new]');
  assert.ok(filterH && newH, 'Mục Ghi chép có listener cho [data-filter] và [data-new]');

  // 2) Màn 2 — Trang Ghi chép (có #note-form): sau khi gõ bài, guard báo dirty và đổi chế độ xem không xoá cờ dirty sớm
  const detailRoot = doc.createElement('div');
  const form = doc.createElement('form');
  form.id = 'note-form';
  form.dataset = { noteId: '', initialMode: 'write' };
  const bodyInput = doc.createElement('textarea');
  bodyInput.name = 'body';
  form.elements = { body: bodyInput };
  form.appendChild(bodyInput);
  const viewModeBtn = doc.createElement('button');
  viewModeBtn.setAttribute('data-view-mode', 'split');
  viewModeBtn.dataset = { viewMode: 'split' };
  form.appendChild(viewModeBtn);
  detailRoot.appendChild(form);
  doc.body.appendChild(detailRoot);

  let guardFn = null;
  let guardOpts = null;
  const detailCleanups = [];
  const detailHandlers = [];
  page.mount(detailRoot, {
    state: { notes: [], vocab: [], sessions: [] },
    query: { new: 'note' },
    guard(fn, opts) { guardFn = fn; guardOpts = opts; },
    cleanup(fn) { detailCleanups.push(fn); },
    setQuery() {},
    on(ev, sel, fn) { detailHandlers.push({ ev, sel, fn }); },
  });

  dispatch(bodyInput, 'input');
  assert.ok(guardFn && guardFn(), 'Sau khi gõ bài, guard phải báo có thay đổi chưa lưu');
  assert.equal(guardOpts && guardOpts.keepDom, true, 'Guard phải giữ keepDom: true');

  const viewModeH = detailHandlers.find((h) => h.ev === 'click' && h.sel === '[data-view-mode]');
  assert.ok(viewModeH, 'Trang Ghi chép có listener cho [data-view-mode]');
  viewModeH.fn({ preventDefault() {} }, viewModeBtn);
  assert.ok(guardFn(), 'Chuyển chế độ xem không được xoá cờ dirty làm mất bảo vệ ctx.guard');

  for (const fn of detailCleanups) fn();
});

test('17. js/core/ui.js: panel.close() huỷ focusTimer và đồng bộ thời gian gỡ DOM của panel & toast với CSS (≤ 190ms)', () => {
  const tk = rootTokens();
  const comp = cssParsed('components');
  const cssExitMs = (sel) => {
    const vals = ['animation-duration', 'transition-duration', 'animation', 'transition']
      .map((p) => propOf(comp, sel, p))
      .filter(Boolean);
    const nums = vals.flatMap((v) => extractDurationsMs(v, tk));
    return nums.length ? Math.max(...nums) : NaN;
  };
  const panelCssExit = cssExitMs('.panel.is-closing');
  const toastCssExit = cssExitMs('.toast.is-leaving');
  assert.ok(panelCssExit > 0 && panelCssExit <= 180, `CSS .panel.is-closing phải có thời lượng đóng ≤ 180ms (hiện tại: ${panelCssExit}ms)`);
  assert.ok(toastCssExit > 0 && toastCssExit <= 180, `CSS .toast.is-leaving phải có thời lượng đóng ≤ 180ms (hiện tại: ${toastCssExit}ms)`);

  const clock = makeFakeClock();
  const doc = makeFakeDoc();
  const win = new FakeTarget();
  const ctx = vm.createContext({
    window: win, document: doc, console, Intl, Date, Math, JSON,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  // Bọc toElement dùng FakeEl thay template trình duyệt
  win.TA.h.toElement = (safe) => {
    const wrap = doc.createElement('div');
    wrap.innerHTML = String(safe);
    return wrap.firstElementChild || wrap;
  };
  vm.runInContext(read('js/core/ui.js'), ctx, { filename: 'js/core/ui.js' });

  // (a) Đóng panel sớm trước 60ms: focusTimer phải bị huỷ, input không bị focus sau khi đã đóng
  const api1 = win.TA.ui.panel({
    title: 'Thử',
    body: win.TA.h.html`<input data-autofocus type="text">`,
  });
  const autoInput = api1.el.querySelector('[data-autofocus]');
  assert.ok(autoInput, 'Có input [data-autofocus] trong panel');
  api1.close(true);
  clock.advance(100);
  assert.equal(autoInput.focused, 0, 'Đóng panel sớm phải huỷ focusTimer, không gọi focus() vào input đã gỡ');

  // (b) Đóng panel thường: timer gỡ DOM đồng bộ với CSS exit (≤ 190ms và ≥ CSS exit)
  const api2 = win.TA.ui.panel({ title: 'Thử 2', body: win.TA.h.html`<div>x</div>` });
  const beforeClose = new Set(clock.pending().map((t) => t.id));
  api2.close(false);
  const panelTimer = clock.pending().find((t) => !beforeClose.has(t.id));
  assert.ok(panelTimer, 'close(false) phải hẹn giờ gỡ panel khỏi DOM');
  assert.ok(panelTimer.ms <= 190 && panelTimer.ms >= panelCssExit && panelTimer.ms <= panelCssExit + 20,
    `Timer gỡ panel (${panelTimer.ms}ms) phải khớp CSS exit (${panelCssExit}ms) và ≤ 190ms`);

  // (c) Toast remove(): timer gỡ DOM đồng bộ với CSS exit (≤ 190ms và ≥ CSS exit)
  const dismiss = win.TA.ui.toast('Đã lưu', { timeout: 5000 });
  const beforeToast = new Set(clock.pending().map((t) => t.id));
  dismiss();
  const toastTimer = clock.pending().find((t) => !beforeToast.has(t.id));
  assert.ok(toastTimer, 'toast remove() phải hẹn giờ gỡ khỏi DOM');
  assert.ok(toastTimer.ms <= 190 && toastTimer.ms >= toastCssExit && toastTimer.ms <= toastCssExit + 20,
    `Timer gỡ toast (${toastTimer.ms}ms) phải khớp CSS exit (${toastCssExit}ms) và ≤ 190ms`);
});

test('18. js/core/motion.js: pulse() huỷ timer cũ trước khi hẹn timer mới khi gọi liên tiếp', () => {
  const clock = makeFakeClock();
  const win = { matchMedia: () => ({ matches: false }) };
  const ctx = vm.createContext({
    window: win, console, Date, Math,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
  });
  vm.runInContext(read('js/core/namespace.js'), ctx, { filename: 'js/core/namespace.js' });
  vm.runInContext(read('js/core/motion.js'), ctx, { filename: 'js/core/motion.js' });

  const cls = new Set();
  const el = {
    isConnected: true,
    offsetWidth: 40,
    classList: {
      add: (x) => cls.add(x),
      remove: (x) => cls.delete(x),
      contains: (x) => cls.has(x),
    },
  };

  win.TA.motion.pulse(el, 'is-pop', 260);
  assert.equal(el.classList.contains('is-pop'), true);
  clock.advance(150);
  win.TA.motion.pulse(el, 'is-pop', 260);
  assert.equal(el.classList.contains('is-pop'), true);

  // Vượt mốc 260ms của lần gọi đầu (t = 270), nhưng chưa tới 410ms của lần gọi hai: lớp is-pop phải còn!
  clock.advance(120);
  assert.equal(el.classList.contains('is-pop'), true, 'Timer của lần pulse() đầu không được cắt ngang lần pulse() sau');

  // Vượt mốc 410ms của lần gọi hai: lớp is-pop mới được gỡ
  clock.advance(150);
  assert.equal(el.classList.contains('is-pop'), false, 'Hết thời lượng lần pulse() sau thì gỡ lớp is-pop');
});

test('19. js/features/sw-marker.js: nhãn checkbox dùng class check sw-mk-custom-check và không thừa khoảng trắng đầu ở nút Phát/Dừng', () => {
  const src = read('js/features/sw-marker.js');
  assert.match(src, /<label\s+class="(?:check\s+sw-mk-custom-check|sw-mk-custom-check\s+check)">/,
    'Checkbox tuỳ chỉnh trong sw-marker.js phải có cả class check và sw-mk-custom-check (vùng bấm ≥ 24px)');
  assert.doesNotMatch(src, /<label\s+class="sw-mk-custom-check">/, 'Không còn label thiếu class check');
  assert.doesNotMatch(src, /\$\{TA\.icon\(paused\s*\?\s*'play'\s*:\s*'x'\)\}\s+\$\{paused/,
    'syncPlayButton không được thừa dấu cách giữa icon và chữ Phát/Dừng');
});

test('20. sw-speaking-practice.js & sw-writing-practice.js: mic meter dùng scaleX, thẻ card--roomy có stack, ẩn giờ Writing giữ bố cục bằng visibility', () => {
  const sp = read('js/features/sw-speaking-practice.js');
  const wr = read('js/features/sw-writing-practice.js');

  assert.doesNotMatch(sp, /meterFill\.style\.width\s*=/, 'sw-speaking-practice.js không được gán meterFill.style.width');
  assert.match(sp, /meterFill\.style\.transform\s*=\s*`scaleX\(/, 'sw-speaking-practice.js phải cập nhật meterFill.style.transform = `scaleX(...)`');

  for (const [name, src] of [['sw-speaking-practice.js', sp], ['sw-writing-practice.js', wr]]) {
    const sections = [...src.matchAll(/<section\s+class="([^"]*card--roomy[^"]*)"/g)].map((m) => m[1]);
    assert.ok(sections.length > 0, `${name} có các thẻ section.card--roomy`);
    const missingStack = sections.filter((cls) => !/\bstack\b/.test(cls));
    assert.deepEqual(missingStack, [], `${name}: mọi <section class="card card--roomy ..."> phải kèm class stack`);
  }

  const toggleBlock = /\[data-sw-wr-time-toggle\][\s\S]{0,300}\}\);/.exec(wr);
  assert.ok(toggleBlock, 'Tìm thấy xử lý [data-sw-wr-time-toggle] trong sw-writing-practice.js');
  assert.doesNotMatch(toggleBlock[0], /timerEl\.hidden\s*=/, 'Ẩn giờ Writing không được đặt timerEl.hidden làm sập bề rộng thanh công cụ');
  assert.match(toggleBlock[0], /visibility/i, 'Ẩn giờ Writing phải dùng visibility để giữ chỗ bố cục');
});

test('21. Hợp đồng v7-5 countUp có điều kiện (ctx.animate && TA.motion.isFull()) ở dashboard / sw-review / sw-writing-review; charts.js tự nới pad.r cho nhãn dài', () => {
  for (const rel of ['js/features/dashboard.js', 'js/features/sw-review.js', 'js/features/sw-writing-review.js']) {
    const src = read(rel);
    const hasCountUp = /TA\.motion\.countUp\s*\(/.test(src);
    assert.ok(hasCountUp, `${rel} phải dùng TA.motion.countUp(...) theo hợp đồng v7-5`);
    assert.match(
      src,
      /ctx\.animate[\s\S]{0,160}isFull\s*\(\)[\s\S]{0,600}TA\.motion\.countUp\s*\(|isFull\s*\(\)[\s\S]{0,160}ctx\.animate[\s\S]{0,600}TA\.motion\.countUp\s*\(/,
      `${rel} chỉ được gọi TA.motion.countUp() khi có điều kiện ctx.animate && TA.motion.isFull()`,
    );
  }

  // Biểu đồ đường trong vm: nhãn cuối chuỗi dài không bị cắt ở mép phải SVG
  const window = { addEventListener() {}, innerWidth: 1280, TA_CONTENT: null };
  const fakeSvg = () => ({ querySelector: () => ({ addEventListener() {}, setAttribute() {} }), getBoundingClientRect: () => ({ left: 0, top: 0 }) });
  const document = { createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), body: { appendChild() {} } };
  const ctx = vm.createContext({
    window, document, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout,
    localStorage: { getItem: () => null, setItem() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/charts.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const el = (width) => ({
    clientWidth: width, innerHTML: '', __tipsBound: false,
    addEventListener() {}, removeEventListener() {},
    get firstElementChild() { return fakeSvg(); },
  });

  const label = 'Tổng tích luỹ 99999';
  const W = 480;
  const box = el(W);
  window.TA.viz.line(box, {
    labels: ['01/09', '30/09'],
    series: [{ name: 'Tổng tích luỹ', color: 'var(--viz-1)', values: [120, 99999] }],
    height: 220,
  });
  const m = /<text x="([\d.]+)" y="[\d.]+" font-size="12" font-weight="600" fill="var\(--ink\)">Tổng tích luỹ 99999<\/text>/.exec(box.innerHTML);
  assert.ok(m, 'Vẽ được nhãn cuối chuỗi dài');
  const x = Number(m[1]);
  assert.ok(x + label.length * 7.0 <= W, `Nhãn "${label}" bắt đầu ở x=${x} bị tràn bề rộng SVG W=${W} (pad.r chưa tự nới)`);
});
