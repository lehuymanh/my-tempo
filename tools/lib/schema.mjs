/**
 * Trình kiểm tra JSON Schema tối giản (tập con draft 2020-12), không phụ thuộc thư viện.
 * Hỗ trợ: type (kể cả mảng kiểu), required, properties, additionalProperties:false,
 * enum, pattern, minLength, maxLength, minimum, maximum, items, minItems, maxItems, uniqueItems.
 * Thông báo lỗi kèm cách sửa: giá trị được phép, dạng đúng, tên trường gần giống.
 */

const SCHEMA_HINT = 'xem content/schema/session.schema.json hoặc các mẫu trong content/examples/';

const typeOf = (v) => {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (Number.isInteger(v)) return 'integer';
  return typeof v;
};

const matchesType = (v, t) => {
  const actual = typeOf(v);
  if (t === 'number') return actual === 'number' || actual === 'integer';
  return actual === t;
};

/** Mẫu hay gặp → mô tả dễ hiểu + ví dụ. */
function patternHint(pattern) {
  if (pattern.includes('\\d{4}-\\d{2}-\\d{2}')) return { hint: 'phải có dạng YYYY-MM-DD', ex: '2026-10-02' };
  if (pattern.includes(':[0-5]')) return { hint: 'phải có dạng HH:MM (24 giờ)', ex: '19:00' };
  if (pattern.includes('[A-D]')) return { hint: 'phải là một chữ in hoa A, B, C hoặc D', ex: 'A' };
  if (pattern.includes('[A-Za-z0-9_-]{11}')) return { hint: 'phải là mã video YouTube 11 ký tự (chữ, số, _ hoặc -): phần sau v= trong địa chỉ, hoặc sau youtu.be/', ex: 'abcDEF12345' };
  if (pattern.includes('[a-z0-9-]')) {
    const max = pattern.match(/\{\d+,(\d+)\}\$$/);
    return { hint: `chỉ gồm chữ thường không dấu, số và gạch nối${max ? `, tối đa ${Number(max[1]) + 1} ký tự` : ''}`, ex: 'p5-gioi-tu' };
  }
  return null;
}

/** Dạng đúng rút gọn của một schema, vd. [{ "word": "…", "meaning": "…" }, …] */
export function shape(s, depth = 0) {
  if (!s) return '…';
  if (s.enum) return s.enum.filter((x) => x !== '').map((x) => JSON.stringify(x)).join(' | ');
  const types = Array.isArray(s.type) ? s.type : [s.type];
  return types.map((t) => {
    switch (t) {
      case 'array': return depth > 1 ? '[…]' : `[${s.items ? `${shape(s.items, depth + 1)}, …` : '…'}]`;
      case 'object': {
        const req = s.required || [];
        if (depth > 1 || !req.length) return '{ … }';
        const more = Object.keys(s.properties || {}).length > req.length ? ', …' : '';
        return `{ ${req.map((k) => `"${k}": ${shape((s.properties || {})[k], depth + 1)}`).join(', ')}${more} }`;
      }
      case 'string': {
        const p = s.pattern && patternHint(s.pattern);
        return p ? JSON.stringify(p.ex) : '"…"';
      }
      case 'integer': case 'number': return String(s.minimum ?? 1);
      case 'boolean': return 'true';
      case 'null': return 'null';
      default: return '…';
    }
  }).join(' | ');
}

// Tên trường hay viết nhầm → tên đúng
const ALIASES = {
  explanation: 'explain', explain_vi: 'explain', correct: 'answer', key: 'answer', correctAnswer: 'answer', dapAn: 'answer',
  question: 'prompt', text: 'prompt', stem: 'prompt', passageId: 'passage', due: 'dueDate', deadline: 'dueDate',
  type: 'kind', choice: 'choices', option: 'options', audioUrl: 'audio', imageUrl: 'image', meaning_vi: 'meaning',
  definition: 'meaning', phonetic: 'ipa', pronunciation: 'ipa', collocation: 'collocations', link: 'url', href: 'url', name: 'label',
};

function distance(a, b) {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

function suggest(key, allowed) {
  if (ALIASES[key] && allowed.includes(ALIASES[key])) return ALIASES[key];
  const low = key.toLowerCase();
  let best = '', bestD = Infinity;
  for (const k of allowed) {
    if (k.toLowerCase() === low) return k;
    const d = distance(low, k.toLowerCase());
    if (d < bestD) { best = k; bestD = d; }
  }
  return key.length >= 3 && bestD <= 2 ? best : '';
}

export function validate(schema, value, path = '') {
  const errors = [];
  const err = (msg) => errors.push({ path: path || '/', msg });

  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchesType(value, t))) {
      err(`phải có kiểu ${types.join(' | ')}, nhận ${typeOf(value)}; dạng đúng: ${shape(schema)}`);
      return errors;
    }
  }
  if (schema.enum && !schema.enum.includes(value)) {
    err(`phải là một trong: ${schema.enum.map((x) => JSON.stringify(x)).join(', ')}; nhận ${JSON.stringify(value)}`);
  }

  if (typeof value === 'string') {
    if (schema.minLength != null && value.length < schema.minLength) err(`cần ít nhất ${schema.minLength} ký tự`);
    if (schema.maxLength != null && value.length > schema.maxLength) err(`tối đa ${schema.maxLength} ký tự (đang ${value.length})`);
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) {
      const p = patternHint(schema.pattern);
      err(p ? `${p.hint}, vd. "${p.ex}"; nhận ${JSON.stringify(value)}` : `không khớp mẫu ${schema.pattern}; nhận ${JSON.stringify(value)}`);
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum != null && value < schema.minimum) err(`tối thiểu ${schema.minimum}`);
    if (schema.maximum != null && value > schema.maximum) err(`tối đa ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems != null && value.length < schema.minItems) err(`cần ít nhất ${schema.minItems} phần tử`);
    if (schema.maxItems != null && value.length > schema.maxItems) err(`tối đa ${schema.maxItems} phần tử`);
    if (schema.uniqueItems) {
      const seen = new Set(value.map((x) => JSON.stringify(x)));
      if (seen.size !== value.length) err('các phần tử phải khác nhau');
    }
    if (schema.items) value.forEach((item, i) => errors.push(...validate(schema.items, item, `${path}/${i}`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required || []) {
      if (!(key in value)) err(`thiếu trường bắt buộc "${key}"`);
    }
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(value)) {
      if (props[k]) errors.push(...validate(props[k], v, `${path}/${k}`));
      else if (schema.additionalProperties === false) {
        const s = suggest(k, Object.keys(props));
        err(`trường không hợp lệ "${k}"${s ? ` (có phải "${s}"?)` : ''}; ${SCHEMA_HINT}`);
      }
    }
  }
  return errors;
}
