/**
 * Dựng tiếng kêu mới bằng mã (không tải gì, không dependency): tệp WAV 16-bit đơn kênh 22,05 kHz, vài trăm mili giây.
 * Sáu kiểu: chiu (chíu chít, vài tiếng cao rất ngắn), cuc (cúc cúc, ba tiếng ngắn), meo (kêu trượt lên rồi xuống), tu (kèn,
 * như voi), gru (ủn ỉn, tiếng trầm có nhiễu), boc (ộp, bọt nước). `cao` là tần số cơ bản (Hz) trong khoảng 200–2400.
 * Thuần và tất định (nhiễu từ bộ sinh số cố định): cùng (kiểu, cao) cho ra đúng từng byte.
 */

const SR = 22050;

function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 - 0.5; }; }

/** Cộng một nốt: tần số trượt từ f0 tới f1, bao biên độ ADSR đơn giản, vài hoạ âm (h: danh sách biên độ), rung (Hz, độ sâu). */
function not(buf, t0, dur, f0, f1, o = {}) {
  const h = o.h || [1, 0.4, 0.2];
  const att = o.att ?? 0.01; const rel = o.rel ?? dur * 0.5;
  const vib = o.vib || [0, 0];
  const start = Math.floor(t0 * SR); const len = Math.floor(dur * SR);
  let ph = 0;
  for (let i = 0; i < len && start + i < buf.length; i += 1) {
    const t = i / SR; const u = t / dur;
    const f = (f0 + (f1 - f0) * (o.curve ? u ** o.curve : u)) * (1 + vib[1] * Math.sin(2 * Math.PI * vib[0] * t));
    ph += (2 * Math.PI * f) / SR;
    let v = 0;
    for (let k = 0; k < h.length; k += 1) v += h[k] * Math.sin(ph * (k + 1));
    const env = Math.min(1, t / att) * Math.min(1, Math.max(0, (dur - t) / rel)) ** 1.3;
    buf[start + i] += v * env * (o.amp ?? 1);
  }
}

export const KIEU_TIENG = Object.freeze(['chiu', 'cuc', 'meo', 'tu', 'gru', 'boc']);

export function dungTieng({ kieu, cao }) {
  const F = Math.min(2400, Math.max(200, cao));
  const buf = new Float64Array(Math.floor(SR * 0.9));
  switch (kieu) {
    case 'cuc':
      for (let i = 0; i < 3; i += 1) not(buf, 0.02 + i * 0.13, 0.09, F * 1.1, F * 0.8, { h: [1, 0.6, 0.45, 0.3, 0.2], att: 0.004, rel: 0.06 });
      break;
    case 'meo':
      not(buf, 0.02, 0.62, F * 0.75, F * 1.35, { h: [1, 0.7, 0.5, 0.35, 0.22, 0.12], att: 0.06, rel: 0.4, vib: [6, 0.012], curve: 0.6 });
      not(buf, 0.3, 0.4, F * 1.35, F * 0.7, { h: [1, 0.6, 0.4, 0.25], att: 0.02, rel: 0.3, amp: 0.6 });
      break;
    case 'tu':
      not(buf, 0.02, 0.7, F * 0.7, F, { h: [1, 0.8, 0.65, 0.5, 0.4, 0.3, 0.22, 0.16, 0.1], att: 0.09, rel: 0.4, vib: [5.5, 0.018], curve: 0.4 });
      break;
    case 'gru': {
      const r = rng(Math.round(F));
      for (let i = 0; i < 2; i += 1) {
        const t0 = 0.02 + i * 0.22;
        not(buf, t0, 0.16, F * 0.45, F * 0.32, { h: [1, 0.7, 0.55, 0.4, 0.3], att: 0.01, rel: 0.12, vib: [38, 0.05] });
        const s = Math.floor(t0 * SR);
        for (let k = 0; k < Math.floor(0.12 * SR); k += 1) buf[s + k] += r() * 0.5 * (1 - k / (0.12 * SR));
      }
      break;
    }
    case 'boc':
      for (let i = 0; i < 3; i += 1) not(buf, 0.02 + i * 0.15, 0.1, F * 1.7, F * 0.55, { h: [1, 0.2], att: 0.003, rel: 0.07, amp: 1 - i * 0.18, curve: 0.5 });
      break;
    default: // chiu
      for (let i = 0; i < 3; i += 1) not(buf, 0.02 + i * 0.12, 0.08, F, F * 1.5, { h: [1, 0.25, 0.1], att: 0.004, rel: 0.05, amp: 1 - i * 0.12 });
  }
  let end = buf.length;
  while (end > 0 && Math.abs(buf[end - 1]) < 1e-4) end -= 1;
  end = Math.min(buf.length, end + Math.floor(SR * 0.03));
  let pk = 0;
  for (let i = 0; i < end; i += 1) pk = Math.max(pk, Math.abs(buf[i]));
  const g = pk > 0 ? 0.8 / pk : 1;
  const fade = Math.floor(SR * 0.008);
  const out = Buffer.alloc(44 + end * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + end * 2, 4); out.write('WAVE', 8); out.write('fmt ', 12); out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(end * 2, 40);
  for (let i = 0; i < end; i += 1) {
    const f = Math.min(1, i / fade, (end - i) / fade);
    out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, buf[i] * g * f)) * 32767), 44 + i * 2);
  }
  return out;
}
