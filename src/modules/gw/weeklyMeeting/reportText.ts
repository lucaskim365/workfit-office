import { WeeklyReportPartialError } from '@/data/weeklyMeeting/weeklyMeeting.repo';
import { isBlankTeam, weekRangeText } from '@/domain/weeklyMeeting/engine';
import type { Block } from './useWeeklyBlocks';

/** [결재 올리기] 확인 창의 안내 글(문서 미리 보기 위에 적는다) */
export function reportConfirmText(v: { week: string; drafterName: string; referenceText: string; blocks: readonly Block[]; earlierDocId: string | null }): string {
  const empty = v.blocks.filter((b) => isBlankTeam(b.texts)).map((b) => b.label);
  // 저장한 적 없는데 글이 있는 팀 — 지난주 '차주 업무 계획'을 옮겨 온 글이다
  const carried = v.blocks.filter((b) => !b.saved && !isBlankTeam(b.texts)).map((b) => b.label);
  const lines = [
    `${weekRangeText(v.week)} 주간업무를 아래 모양의 결재 문서로 올립니다.`,
    `결재: ${v.drafterName} (자가결재 — 올리면 바로 결재 완료)`,
    `참조: ${v.referenceText || '없음'}`,
    '올리는 순간에 저장되어 있는 내용이 문서에 담깁니다. 누가 칸을 쓰는 중이면 아직 저장하지 않은 글은 빠집니다.',
    '올린 뒤 표를 고쳐도 문서는 바뀌지 않습니다.',
  ];
  if (empty.length) lines.push(`아직 비어 있는 표: ${empty.join(', ')}`);
  if (carried.length) lines.push(`이번 주에 아직 쓰지 않은 표(지난주의 차주 업무 계획을 옮겨 온 내용이 들어갑니다): ${carried.join(', ')}`);
  if (v.earlierDocId) lines.push(`이 주는 이미 올린 문서(${v.earlierDocId})가 있습니다. 올리면 문서가 하나 더 만들어집니다.`);
  return lines.join('\n');
}

/** 결재 올리기가 안 됐을 때의 안내 — 도중에 멈춘 경우 문서가 어디에 남았는지까지 */
export function reportFailureText(e: unknown): string {
  if (!(e instanceof WeeklyReportPartialError)) return `결재에 올리지 못했습니다: ${(e as Error)?.message || e}`;
  const where = {
    submit: `문서 ${e.docId} 가 임시저장함에 남았습니다. 전자결재의 임시저장함에서 그 문서를 지운 뒤 다시 올려 주세요(편집하지 말고 지우세요).`,
    approve: `문서 ${e.docId} 가 결재 대기함에 남았습니다. 전자결재에서 그 문서를 직접 승인하면 끝납니다. 여기서 다시 올리면 문서가 하나 더 만들어집니다.`,
    record: `문서 ${e.docId} 는 결재까지 끝났습니다. 다만 이 화면에 '올렸음' 표시를 남기지 못했습니다. 다시 올리지 않아도 됩니다.`,
  }[e.stage];
  return `${e.stage === 'record' ? '결재에 올렸습니다.' : '결재 올리기가 도중에 멈췄습니다.'}\n${where}\n(${e.message})`;
}
