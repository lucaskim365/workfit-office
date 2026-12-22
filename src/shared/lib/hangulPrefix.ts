/**
 * 한글 이름 앞부분 맞추기 — 자동완성용.
 * 'ㅅ' → ㅅ으로 시작하는 이름, '신' → 신으로 시작, '시'(신을 치는 중) → 신·시로 시작, 'ㅅㅈ' → 신지웅처럼 초성끼리도.
 */
const BASE = 0xac00;
const LAST = 0xd7a3;
const INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';

const isSyllable = (c: string) => c.charCodeAt(0) >= BASE && c.charCodeAt(0) <= LAST;
const initialOf = (c: string) => INITIALS[Math.floor((c.charCodeAt(0) - BASE) / 588)];
/** 받침이 없는 글자(치는 중일 수 있다) */
const noFinal = (c: string) => (c.charCodeAt(0) - BASE) % 28 === 0;

/** 글자 하나 맞추기 — last: 친 글의 마지막 글자(아직 받침을 치는 중일 수 있다) */
function charMatches(typed: string, target: string, last: boolean): boolean {
  if (typed === target) return true;
  if (INITIALS.includes(typed)) return isSyllable(target) && initialOf(target) === typed;
  // '시'를 친 상태로 '신'을 찾는 중 — 초성·중성이 같고 받침만 아직 없다
  if (last && isSyllable(typed) && isSyllable(target) && noFinal(typed)) {
    return Math.floor((target.charCodeAt(0) - BASE) / 28) === Math.floor((typed.charCodeAt(0) - BASE) / 28);
  }
  return typed.toLowerCase() === target.toLowerCase();
}

export function hangulStartsWith(name: string, typed: string): boolean {
  const t = [...typed.trim()];
  const n = [...name];
  if (!t.length || t.length > n.length) return false;
  return t.every((c, i) => charMatches(c, n[i], i === t.length - 1));
}
