export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sum = (arr, fn = (x) => x) => arr.reduce((s, x) => s + fn(x), 0);
export const unique = (arr) => [...new Set(arr)];
export const range = (n) => Array.from({ length: n }, (_, i) => i);

export function shuffleInPlace(arr, rand = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** 안전한 깊은 복제 (structuredClone 폴백 포함) */
export function deepClone(obj) {
  if (typeof structuredClone === 'function') return structuredClone(obj);
  return JSON.parse(JSON.stringify(obj));
}

/** 천 단위 쉼표 */
export function fmtNum(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString('ko-KR');
}

/** 큰 숫자를 "1만 2,300" 형태로 */
export function fmtMan(n) {
  const v = Math.round(Number(n) || 0);
  if (Math.abs(v) < 10000) return fmtNum(v);
  const man = Math.floor(v / 10000);
  const rest = v % 10000;
  return rest === 0 ? `${man}만` : `${man}만 ${fmtNum(rest)}`;
}

/** 양수/음수 부호 붙인 문자열 */
export function fmtSigned(n) {
  const v = Math.round(n);
  return (v > 0 ? '+' : '') + fmtNum(v);
}

export function pct(v, digits = 0) {
  return `${(v * 100).toFixed(digits)}%`;
}

/** 날짜 표기: 645년 4월 */
export function fmtDate(turn) {
  return `${turn.year}년 ${turn.month}월`;
}

export function pickRandom(arr, rand = Math.random) {
  return arr[Math.floor(rand() * arr.length)];
}

export function groupBy(arr, fn) {
  const m = new Map();
  for (const x of arr) {
    const k = fn(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}

const isHangul = (ch) => ch >= '\uac00' && ch <= '\ud7a3';

/**
 * "연개소문이(가)"처럼 두 가지를 적어 둔 조사를 앞말의 받침에 맞게 하나로 골라 준다.
 * 바로 앞에 한자 표기 "이름(漢字)"가 있으면 괄호 안을 건너뛰고 이름의 마지막 글자를 본다.
 */
export function resolveJosa(text) {
  return String(text ?? '').replace(
    /(이|을|은|과)\((가|를|는|와)\)|\((이|을|은|과)\)(가|를|는|와)|\((으로|으)\)로/g,
    (m, a1, b1, a2, b2, euro, offset, s) => {
      const a = a1 || a2;
      const b = b1 || b2;
      let i = offset - 1;
      if (s[i] === ')') {
        const open = s.lastIndexOf('(', i);
        if (open >= 0) i = open - 1;
      }
      while (i >= 0 && !isHangul(s[i])) i--;
      if (i < 0) return b || '로';
      const batchim = (s.charCodeAt(i) - 0xac00) % 28;
      if (euro) return batchim === 0 || batchim === 8 ? '로' : '으로';
      return batchim ? a : b;
    },
  );
}

/** SVG/HTML에 넣기 전 이스케이프. 조사 자리표시자도 함께 정리한다 */
export function esc(s) {
  return resolveJosa(
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;'),
  );
}

/** 클래스 합성 */
export function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

/** 게임 상수 비율(0~1) → 단계 텍스트 */
export function gradeText(v, table) {
  for (const [min, label] of table) if (v >= min) return label;
  return table[table.length - 1][1];
}

/**
 * 한국어 조사 선택. kind: '이가' | '을를' | '은는' | '으로로' | '아야' | '과와'
 * 받침 유무에 따라 올바른 조사를 돌려준다.
 */
export function josa(word, kind) {
  const w = String(word ?? '');
  const code = w.charCodeAt(w.length - 1);
  if (!(code >= 0xac00 && code <= 0xd7a3)) {
    // 한글이 아니면 받침 없음으로 간주 (숫자는 발음 규칙이 복잡하지만 게임 텍스트에는 드물다)
    return kind === '으로로' ? '로' : kind[1];
  }
  const has = (code - 0xac00) % 28 > 0;
  switch (kind) {
    case '이가': return has ? '이' : '가';
    case '을를': return has ? '을' : '를';
    case '은는': return has ? '은' : '는';
    case '으로로': return has ? '으로' : '로';
    case '아야': return has ? '아' : '야';
    case '과와': return has ? '과' : '와';
    default: return '';
  }
}
export const withJosa = (word, kind) => String(word ?? '') + josa(word, kind);
