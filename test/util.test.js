import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveJosa, esc, withJosa, fmtMan } from '../src/core/util.js';

test('조사 자리표시자는 앞말의 받침에 맞게 정리된다', () => {
  assert.equal(resolveJosa('고구려군이 평양으로 출진했습니다.'), '고구려군이 평양으로 출전했습니다.'.replace('출전', '출진'));
  assert.equal(resolveJosa('연개소문(淵蓋蘇文)이(가) 명령을 내렸다.'), '연개소문(淵蓋蘇文)이 명령을 내렸다.');
  assert.equal(resolveJosa('보장왕이(가) 명령을 내렸다.'), '보장왕이 명령을 내렸다.');
  assert.equal(resolveJosa('영주(과)와 송악'), '영주와 송악');
  assert.equal(resolveJosa('안시성(과)와 영주'), '안시성과 영주');
  assert.equal(resolveJosa('양만춘 부대가 숲길(으로)로 진군했습니다.'), '양만춘 부대가 숲길로 진군했습니다.');
  assert.equal(resolveJosa('양만춘 부대가 가도(으로)로 진군했습니다.'), '양만춘 부대가 가도로 진군했습니다.');
  assert.equal(resolveJosa('양만춘 부대가 안시성 앞(으로)로 진군했습니다.'), '양만춘 부대가 안시성 앞으로 진군했습니다.');
  // 짧은 형태 (으)로 도 같은 규칙으로 정리된다
  assert.equal(resolveJosa('병력이 평양(으)로 돌아갔습니다.'), '병력이 평양으로 돌아갔습니다.');
  assert.equal(resolveJosa('병력이 사비(으)로 돌아갔습니다.'), '병력이 사비로 돌아갔습니다.');
  assert.equal(resolveJosa('해로(을)를 지나 진군했습니다.'), '해로를 지나 진군했습니다.');
  assert.equal(resolveJosa('영주(을)를 공격합니다.'), '영주를 공격합니다.');
});

test('수로 끝난 말은 한자음으로 읽어 조사를 고른다', () => {
  assert.equal(resolveJosa('곡식 1,087이(가) 창고에 쌓였습니다.'), '곡식 1,087이 창고에 쌓였습니다.');
  assert.equal(resolveJosa('금 450이(가) 들어왔습니다.'), '금 450이 들어왔습니다.');
  assert.equal(resolveJosa('식량 52을(를) 얻었습니다.'), '식량 52를 얻었습니다.');
  assert.equal(resolveJosa('병사 9을(를) 모았다.'), '병사 9를 모았다.');
  assert.equal(resolveJosa('52(으로)로 나누었다.'), '52로 나누었다.');
  assert.equal(resolveJosa('10(으로)로 나누었다.'), '10으로 나누었다.');
  // 수가 아니면 앞 낱말의 받침으로 정한다
  assert.equal(resolveJosa('식량 3,000명을(를) 얻었습니다.'), '식량 3,000명을 얻었습니다.');
  assert.equal(withJosa('52', '이가'), '52가');
  assert.equal(withJosa('100', '이가'), '100이');
});

test('esc는 HTML 특수문자를 막고 조사도 함께 정리한다', () => {
  assert.equal(esc('<b>보장왕</b>이(가) 온다'), '&lt;b&gt;보장왕&lt;/b&gt;이 온다');
  assert.equal(esc(null), '');
});

test('withJosa와 fmtMan', () => {
  assert.equal(withJosa('보장왕', '이가'), '보장왕이');
  assert.equal(withJosa('사비', '을를'), '사비를');
  assert.match(fmtMan(12345), /1만/);
});
