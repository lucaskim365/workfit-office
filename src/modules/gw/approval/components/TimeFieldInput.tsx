import { useMemo } from 'react';
import { clockOf } from '@/domain/commute/overtimeDraft';
import { DEFAULT_COMMUTE_POLICY } from '@/domain/commutePolicy/schema';
import { parseTimeInput, startTimeOptions, toHHmm, toMinutes } from '@/domain/workPlan/timeGrid';
import { useCommutePolicy } from '@/features/commute/useCommutePolicy';
import { TimeCombo } from '@/modules/gw/task/event/TimeCombo';

/** 값(글자)에서 시각을 읽는다 — 'HH:mm' 이 아니게 적힌 예전 값('9시 반' 등)도 읽을 수 있으면 읽는다 */
function minuteOf(value: string): number | null {
  const clock = clockOf(value);
  return clock ? toMinutes(clock) : parseTimeInput(value);
}

/**
 * 결재서식 '시각' 칸 — 칸을 누르면 10분 간격 목록이 열리고 직접 쳐도 된다. 값은 'HH:mm' 글자로 저장한다.
 * 고르는 목록은 작성 화면에만 있고, 결재·인쇄에는 저장된 글자만 나온다.
 */
export function TimeFieldInput({
  label,
  value,
  onChange,
  placeholder,
  inputClassName,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  inputClassName?: string;
}) {
  const { policy = DEFAULT_COMMUTE_POLICY } = useCommutePolicy();
  const minute = value ? minuteOf(value) : null;
  const options = useMemo(() => startTimeOptions(minute).map((m) => ({ minute: m, label: toHHmm(m) })), [minute]);
  const work = { start: toMinutes(policy.workStartTime), end: toMinutes(policy.workEndTime) };
  return (
    <TimeCombo
      aria-label={label}
      value={minute}
      options={options}
      anchor={work.start}
      work={work}
      // 읽을 수 없는 예전 값은 지우지 않고 흐리게 보여 준다(새로 고르면 바뀐다)
      placeholder={minute === null && value ? value : placeholder}
      onChange={(m) => onChange(toHHmm(m))}
      // 칸을 비우면 값도 비운다(종일이라 시각을 안 적는 경우)
      onClear={() => onChange('')}
      inputClassName={inputClassName}
    />
  );
}
