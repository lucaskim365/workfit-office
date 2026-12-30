import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { teamIcon, teamLabel, type TeamSettingBase } from '@/domain/weeklyMeeting/engine';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';

/**
 * 팀 설정 창의 한 줄 — 고치는 값은 label(회의에서 부르는 이름, 비면 조직도 이름에서 끝의 '팀'을 뗀 것),
 * reporterId(부서장 대신 쓰고 발표하는 사람, 비면 부서장), icon(그림 글자, 비면 이름에 맞춰 고른 것)과 줄의 순서
 */
export interface TeamSettingRow extends TeamSettingBase {
  /** 조직도의 부서 이름 */
  deptName: string;
  /** 부서장('홍길동 부장') */
  headText: string;
  /** 발표자로 고를 수 있는 그 부서 사람 */
  members: { id: string; text: string }[];
}

/**
 * 팀 설정 — 주간 회의에서 팀을 쌓는 순서, 그림 글자, 회의에서 부르는 이름, 발표자를 정한다(조직도는 바꾸지 않는다).
 * initial 은 열 때 한 번만 읽는다(쓰는 쪽이 열 때마다 새로 그린다).
 */
export function TeamSettingsModal({ initial, saving, onSave, onClose }: { initial: TeamSettingRow[]; saving: boolean; onSave: (rows: TeamSettingRow[]) => void; onClose: () => void }) {
  const [rows, setRows] = useState(initial);
  const patch = (i: number, next: Partial<TeamSettingRow>) => setRows((cur) => cur.map((r, k) => (k === i ? { ...r, ...next } : r)));
  const move = (i: number, by: -1 | 1) =>
    setRows((cur) => {
      const j = i + by;
      if (j < 0 || j >= cur.length) return cur;
      const out = [...cur];
      [out[i], out[j]] = [out[j], out[i]];
      return out;
    });
  const field = 'h-8 w-full rounded border border-border bg-panel px-2 text-xs text-ink';
  const arrow = 'grid h-4 w-6 place-items-center rounded text-ink2 hover:bg-panel-alt disabled:opacity-30';

  return (
    <Modal
      open
      onClose={onClose}
      title="팀 설정"
      width={640}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            닫기
          </Button>
          <Button variant="primary" onClick={() => onSave(rows)} disabled={saving}>
            {saving ? '저장 중…' : '저장'}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-xs text-ink2">주간 회의 화면과 결재 문서에만 쓰입니다. 조직도는 바뀌지 않습니다.</p>
      <div className="grid grid-cols-[2rem_3rem_1fr_1fr_1fr] items-center gap-x-2 gap-y-1.5 text-xs">
        <span />
        <span className="font-bold text-ink2">아이콘</span>
        <span className="font-bold text-ink2">조직도 부서</span>
        <span className="font-bold text-ink2">회의에서 부르는 이름</span>
        <span className="font-bold text-ink2">발표자</span>
        {rows.map((r, i) => (
          <div key={r.deptId} className="contents">
            <div className="flex flex-col items-center">
              <button type="button" className={arrow} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`${r.deptName} 위로`}>
                <ChevronUp size={14} />
              </button>
              <button type="button" className={arrow} onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`${r.deptName} 아래로`}>
                <ChevronDown size={14} />
              </button>
            </div>
            <input
              className={`${field} text-center`}
              value={r.icon}
              placeholder={teamIcon(r.label.trim() || teamLabel(r.deptName), r.deptName)}
              maxLength={8}
              onChange={(e) => patch(i, { icon: e.target.value })}
              aria-label={`${r.deptName} 아이콘`}
              title="그림 글자(이모지)를 넣습니다. 비워 두면 팀 이름에 맞춰 고릅니다 — Windows 는 Win + . 으로 고를 수 있습니다"
            />
            <span className="truncate text-ink">{r.deptName}</span>
            <input className={field} value={r.label} placeholder={teamLabel(r.deptName)} maxLength={50} onChange={(e) => patch(i, { label: e.target.value })} aria-label={`${r.deptName} 회의에서 부르는 이름`} />
            <select className={field} value={r.reporterId} onChange={(e) => patch(i, { reporterId: e.target.value })} aria-label={`${r.deptName} 발표자`}>
              <option value="">{r.headText ? `${r.headText} (부서장)` : '부서장 없음'}</option>
              {r.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.text}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </Modal>
  );
}
