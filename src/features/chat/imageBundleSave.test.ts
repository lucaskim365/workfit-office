import assert from 'node:assert/strict';
import test from 'node:test';
import type { Attachment } from '@/domain/chatMessage/schema';
import { unzip } from '@/lib/sheet/zip';
import { bundleTooBig, bundleZipName, fetchBundle, uniqueFileNames, zipBundle } from './imageBundleSave';

const img = (name: string, url = `u/${name}`): Attachment => ({ url, name, size: 1, mime: 'image/jpeg' });
const bytes = (s: string) => new TextEncoder().encode(s);

test('이름이 겹치면 뒤의 것에 (2), (3) — 대소문자만 다른 것도 겹친 것으로', () => {
  assert.deepEqual(uniqueFileNames(['a.jpg', 'a.jpg', 'A.JPG', 'b.png', 'a (2).jpg']), [
    'a.jpg',
    'a (2).jpg',
    'A (3).JPG',
    'b.png',
    'a (2) (2).jpg',
  ]);
});

test('확장자 없는 이름·빈 이름', () => {
  assert.deepEqual(uniqueFileNames(['사진', '사진', '', ' ']), ['사진', '사진 (2)', '사진 (3)', '사진 (4)']);
  assert.deepEqual(uniqueFileNames(['.hidden', '.hidden']), ['hidden', 'hidden (2)']);
});

test('파일 이름으로 못 쓰는 글자는 _ 로 — 압축을 풀 때 폴더가 생기거나 그 사진만 안 풀리지 않게', () => {
  assert.deepEqual(uniqueFileNames(['../위/현장.jpg', 'a\\b.png', '보고:최종?.png', '..', 'x\u0001y.jpg']), [
    '_위_현장.jpg',
    'a_b.png',
    '보고_최종_.png',
    '사진',
    'x_y.jpg',
  ]);
});

test('압축 파일 이름은 날짜와 장수 — 파일 묶음은 개수', () => {
  assert.equal(bundleZipName(5, new Date(2026, 11, 9, 14, 3)), '사진_2026-12-09_5장.zip');
  assert.equal(bundleZipName(3, new Date(2026, 11, 9, 14, 3), 'file'), '파일_2026-12-09_3개.zip');
});

test('한 번에 받는 크기는 300MB까지', () => {
  const mb = (n: number): Attachment => ({ url: 'u', name: 'a.pdf', size: n * 1024 * 1024, mime: 'application/pdf' });
  assert.equal(bundleTooBig([mb(10), mb(10)]), false);
  assert.equal(bundleTooBig(Array.from({ length: 30 }, () => mb(10))), false);
  assert.equal(bundleTooBig(Array.from({ length: 31 }, () => mb(10))), true);
});

test('받기: 묶음 순서를 지키고, 못 받은 장은 빼고 세며, 진행을 끝까지 알린다', async () => {
  const atts = [img('1.jpg'), img('2.jpg', 'bad'), img('1.jpg', 'u/dup'), img('4.jpg')];
  const delays: Record<string, number> = { 'u/1.jpg': 15, 'u/dup': 1, 'u/4.jpg': 5 };
  const progress: [number, number][] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const load = async (url: string) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, delays[url] ?? 0));
    inFlight--;
    if (url === 'bad') throw new Error('404');
    return new Blob([bytes(url)]);
  };
  const { files, failed } = await fetchBundle(atts, (d, t) => progress.push([d, t]), load);
  assert.equal(failed, 1);
  assert.deepEqual(
    files.map((f) => f.name),
    ['1.jpg', '1 (2).jpg', '4.jpg'],
  );
  assert.equal(await files[1].text(), 'u/dup');
  assert.equal(files[0].type, 'image/jpeg');
  assert.deepEqual(progress[0], [0, 4]);
  assert.deepEqual(progress.at(-1), [4, 4]);
  assert.ok(maxInFlight <= 3, `동시에 ${maxInFlight}장`);
});

test('ZIP: 다시 풀면 같은 이름·내용(한글 이름 포함), 사진은 압축 없이 담는다', async () => {
  const files = [new File([bytes('AAAA')], '현장 사진.jpg'), new File([bytes('BBBBBBBB')], 'b.png')];
  const blob = await zipBundle(files, new Date(2026, 11, 9, 14, 3, 20));
  const raw = new Uint8Array(await blob.arrayBuffer());
  const out = await unzip(raw);
  assert.deepEqual([...out.keys()], ['현장 사진.jpg', 'b.png']);
  assert.equal(new TextDecoder().decode(out.get('현장 사진.jpg')), 'AAAA');
  const view = new DataView(raw.buffer);
  assert.equal(view.getUint16(8, true), 0, '첫 항목 방식 = 저장(0)');
  // 담은 시각 14:03:20 → DOS 시각, 2026-12-09 → DOS 날짜
  assert.equal(view.getUint16(10, true), (14 << 11) | (3 << 5) | 10);
  assert.equal(view.getUint16(12, true), ((2026 - 1980) << 9) | (12 << 5) | 9);
});
