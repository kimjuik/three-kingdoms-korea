// 결정론적 난수 생성기. 상태를 숫자 하나로 저장해 세이브/로드 후에도 같은 결과가 나온다.
export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 문자열에서 [0,1) 난수 하나. 게임 상태(난수 시드)를 건드리지 않는 한 번용 추첨에 쓴다.
 * FNV 해시는 끝 글자만 다른 두 문자열의 값을 거의 같게 내므로(차이가 소수 하나만큼) 섞어서 뿌린다
 */
export function hashUnit(str) {
  let t = hashString(str);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function mulberry32(state) {
  let a = state >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  constructor(seed = 1) {
    this.state = (typeof seed === 'string' ? hashString(seed) : seed) >>> 0 || 1;
    this._next = mulberry32(this.state);
  }
  /** 다음 [0,1) 난수. 상태를 갱신한다. */
  next() {
    const v = this._next();
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    return v;
  }
  /** 최소·최대 포함 정수 */
  int(min, max) {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }
  /** [min,max) 실수 */
  range(min, max) {
    return this.next() * (max - min) + min;
  }
  chance(p) {
    return this.next() < p;
  }
  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
  shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  weighted(items, weightFn) {
    let total = 0;
    for (const it of items) total += Math.max(0, weightFn(it));
    if (total <= 0) return items[0];
    let r = this.next() * total;
    for (const it of items) {
      r -= Math.max(0, weightFn(it));
      if (r <= 0) return it;
    }
    return items[items.length - 1];
  }
}

/** 상태(숫자)에서 새 Rng를 만든다. 복원용. */
export function rngFromState(state) {
  const r = new Rng(1);
  r.state = state >>> 0 || 1;
  r._next = mulberry32(r.state);
  return r;
}
