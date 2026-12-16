/**
 * 중요 일정 칸 글 — 엔터로 나눈 줄 하나가 일정 하나.
 * 일정마다 앞에 점(•)을 붙이고, 칸이 좁아 다음 줄로 넘어간 글은 점 뒤 글자 자리에 맞춰 들여 쓴다(내어쓰기).
 * 일정 사이는 4px 띄워 서로 구분되게 한다. 한글은 낱말 중간이 아니라 띄어쓰기에서 줄을 바꾼다. 저장 모양(글 하나)은 그대로다.
 */
export function ImportantScheduleText({ text }: { text: string }) {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return (
    <ul className="space-y-[4px]">
      {lines.map((line, i) => (
        <li key={i} className="flex gap-1 leading-snug">
          <span aria-hidden className="shrink-0">•</span>
          <span className="min-w-0 flex-1 break-keep [overflow-wrap:anywhere]">{line}</span>
        </li>
      ))}
    </ul>
  );
}
