import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, PlayCircle } from 'lucide-react';
import { Modal } from '@/shared/ui/Modal';

interface HelpStep {
  /** 영상 파일 이름 — public/help/workplan/<key>.mp4 */
  key: string;
  title: string;
  lines: string[];
}

/** 업무계획 사용법 — 순서대로 넘겨 보는 7단계. 영상은 소리 없이 반복 재생된다 */
export const WORK_PLAN_HELP_STEPS: HelpStep[] = [
  {
    key: 'create',
    title: '내 일정 등록하기',
    lines: [
      '내 칸의 + 를 누르면 일정 창이 열립니다.',
      '종류(업무·회의·외근·출장)와 태그를 고르고, 종일 또는 오른쪽 시간표에서 시간을 고릅니다.',
      '끝나는 시각은 비워 둬도 됩니다. 저장하면 칸에 바로 보입니다.',
    ],
  },
  {
    key: 'move-copy',
    title: '옮기기 · 복사하기',
    lines: [
      '내 업무를 다른 날로 끌어 놓으면 옮겨집니다.',
      'Ctrl 을 누른 채 끌어 놓으면 복사됩니다.',
      '일정의 복사 버튼을 누른 뒤 내 칸을 누르면 붙여넣어집니다. 그만하려면 Esc.',
    ],
  },
  {
    key: 'routine',
    title: '반복 업무(루틴)',
    lines: [
      '새 업무 창에서 반복을 켜고 요일과 끝 날짜를 고르면 한꺼번에 만들어집니다.',
      '공휴일은 저절로 빠집니다.',
      '고치거나 지울 때 ‘이 일정만’ 또는 ‘이 일정과 이후 모두’를 고릅니다.',
    ],
  },
  {
    key: 'meeting',
    title: '회의 잡기',
    lines: [
      '종류에서 회의를 고르고 참석자와 회의실을 고릅니다.',
      '참석자들의 칸에도 회의가 함께 보입니다.',
      '회의실은 승인 전엔 ‘승인 대기’, 거절되면 ‘회의실 반려’로 표시됩니다.',
    ],
  },
  {
    key: 'outside',
    title: '외근 · 출장',
    lines: [
      '종류에서 외근 또는 출장을 고르고 장소와 기간을 넣습니다.',
      '직접 등록 권한이 없으면 신청서 쓰기 안내가 나오고, 결재가 끝나면 저절로 표시됩니다.',
      '여러 날 출장은 칸을 가로지르는 띠로 보입니다.',
    ],
  },
  {
    key: 'memo',
    title: '칸 메모',
    lines: [
      '칸 맨 아래를 누르면 그 자리에서 메모를 씁니다.',
      '굵게·체크 목록 같은 서식을 쓸 수 있습니다.',
      '체크 항목은 누르면 완료로 바뀝니다.',
    ],
  },
  {
    key: 'others',
    title: '다른 사람 일정 보기',
    lines: [
      '칸을 누르면 그날 일정을 자세히 봅니다. 다른 사람 일정은 고칠 수 없습니다.',
      '이름을 누르면 그 사람의 한 주가 열립니다.',
      '주황색 이름은 이번 주 평일에 계획이 하나도 없는 사람입니다.',
    ],
  },
];

const videoSrc = (key: string) => `${import.meta.env.BASE_URL}help/workplan/${key}.mp4`;

interface WorkPlanHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function WorkPlanHelpModal({ open, onClose }: WorkPlanHelpModalProps) {
  const [index, setIndex] = useState(0);
  const [missing, setMissing] = useState<Record<string, boolean>>({});
  const last = WORK_PLAN_HELP_STEPS.length - 1;
  const step = WORK_PLAN_HELP_STEPS[index];

  // 열 때마다 처음부터 — 지난번에 못 불러온 영상도 다시 시도
  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setMissing({});
  }, [open]);

  // ← → 로 넘기기
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(last, i + 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, last]);

  const arrow = 'grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink3 transition-colors hover:bg-panel-alt hover:text-ink disabled:pointer-events-none disabled:opacity-25';

  return (
    <Modal open={open} onClose={onClose} title="업무계획 사용법" width={640} flush>
      <div className="flex flex-col items-center gap-3 px-3 pb-4 pt-4">
        <h3 className="text-[1.0625rem] font-bold text-ink">{step.title}</h3>

        <div className="flex w-full items-center gap-3">
          <button type="button" onClick={() => setIndex((i) => i - 1)} disabled={index === 0} aria-label="이전 도움말" className={arrow}>
            <ChevronLeft size={28} />
          </button>
          <div className="relative mx-auto aspect-[1360/820] w-full max-w-[calc((88vh-19rem)*1.66)] min-w-0 overflow-hidden rounded-xl border border-border-hi bg-panel-alt">
            {missing[step.key] ? (
              <div className="grid h-full place-items-center text-ink3/40">
                <PlayCircle size={56} strokeWidth={1.25} />
              </div>
            ) : (
              <video
                key={step.key}
                src={videoSrc(step.key)}
                autoPlay
                muted
                loop
                playsInline
                onError={() => setMissing((m) => ({ ...m, [step.key]: true }))}
                // 영상은 흰 화면이 대부분이라 창 안에서 번쩍여 보인다 — 밝기를 조금 낮춘다
                className="h-full w-full object-contain brightness-[0.86] contrast-[1.04]"
              />
            )}
          </div>
          <button type="button" onClick={() => setIndex((i) => i + 1)} disabled={index === last} aria-label="다음 도움말" className={arrow}>
            <ChevronRight size={28} />
          </button>
        </div>

        {/* 한 줄씩 — 줄바꿈하지 않는다 */}
        <ul className="min-h-[4.75rem] space-y-0.5 whitespace-nowrap text-[0.8125rem] leading-relaxed text-ink2">
          {step.lines.map((line) => (
            <li key={line} className="flex gap-2">
              <span className="mt-[0.55rem] h-1 w-1 shrink-0 rounded-full bg-ink3" />
              <span>{line}</span>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-2" role="tablist" aria-label="도움말 순서">
          {WORK_PLAN_HELP_STEPS.map((s, i) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={s.title}
              title={s.title}
              onClick={() => setIndex(i)}
              className={`h-2 rounded-full transition-all ${i === index ? 'w-6 bg-teal' : 'w-2 bg-border-hi hover:bg-ink3'}`}
            />
          ))}
        </div>
      </div>
    </Modal>
  );
}
