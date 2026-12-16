import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { RichMessageBody } from './RichMessageBody';

const doc = (content: unknown[]) => JSON.stringify({ type: 'doc', content });
const p = (...content: unknown[]) => ({ type: 'paragraph', content });
const t = (text: string) => ({ type: 'text', text });
const br = { type: 'hardBreak' };
/** 글자를 감싼 span 은 빼고 문단·줄바꿈만 본다 */
const shape = (html: string) => html.replace(/<\/?span[^>]*>/g, '');

test('문단 끝 줄바꿈(Shift+Enter)은 빈 줄로 보인다 — 편집 창에서 본 단락 나눔이 메시지에도 남게', () => {
  const html = shape(renderToStaticMarkup(<RichMessageBody body={doc([p(t('제목'), br), p(t('1. 숙소'))])} mine={false} />));
  assert.match(html, /<p>제목<br\/><br\/><\/p><p>1\. 숙소<\/p>/);
});

test('줄 가운데 줄바꿈은 그대로 하나', () => {
  const html = shape(renderToStaticMarkup(<RichMessageBody body={doc([p(t('가'), br, t('나'))])} mine={false} />));
  assert.match(html, /<p>가<br\/>나<\/p>/);
});
