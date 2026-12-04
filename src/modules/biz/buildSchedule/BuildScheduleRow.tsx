import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  BUILD_STATUSES,
  BUILD_STATUS_LABEL,
  isOverdue,
  type BuildSchedule,
  type BuildStatus,
} from '@/domain/buildSchedule/schema';

export interface Opt { id: string; name: string; use: boolean }

/** 칸 안 입력 — 평소에는 칸처럼 보이고, 올리거나 누르면 테두리가 보인다. */
const box =
  'w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-[12px] text-ink outline-none transition-colors hover:border-border-hi focus:border-teal focus:bg-panel';
const bad = '!border-danger';

/** 상태 칸 색 — 엑셀처럼 칸 전체를 칠한다(계획은 칠하지 않음). */
export const STATUS_CELL: Record<BuildStatus, string> = {
  plan: 'text-ink2',
  doing: 'bg-blue text-white font-bold',
  done: 'bg-ok text-white font-bold',
  delay: 'bg-danger text-white font-bold',
};

/** 고르기 목록 — 사용 중인 것 + (사용 안 함이어도) 지금 고른 값. */
const pickable = (xs: Opt[], current: string) => xs.filter((x) => x.use || x.id === current);

/** 글 칸 — 쓰는 동안은 화면에만, 칸을 벗어날 때 한 번 저장. 줄 수만큼 늘어난다. */
function TextCell({ value, onCommit, invalid, placeholder, center }: {
  value: string;
  onCommit: (v: string) => void;
  invalid?: boolean;
  placeholder?: string;
  center?: boolean;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <textarea
      value={v}
      rows={Math.max(1, v.split('\n').length)}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== value && onCommit(v)}
      className={`${box} min-w-[160px] resize-none whitespace-pre-wrap ${center ? 'text-center' : ''} ${invalid ? bad : ''}`}
    />
  );
}

/** 회사 칸 — 이름을 쓰거나 목록에서 고르면 저장. 목록에 없는 이름으로 벗어나면 원래 이름으로 되돌린다. */
function CompanyCell({ value, companies, listId, onCommit, invalid }: {
  value: string;
  companies: Opt[];
  listId: string;
  onCommit: (id: string) => void;
  invalid?: boolean;
}) {
  const nameOfId = (id: string) => companies.find((c) => c.id === id)?.name ?? '';
  const [t, setT] = useState(() => nameOfId(value));
  useEffect(() => setT(nameOfId(value)), [value, companies]); // eslint-disable-line react-hooks/exhaustive-deps
  const options = pickable(companies, value);
  return (
    <input
      list={listId}
      value={t}
      placeholder="기업 선택"
      onChange={(e) => {
        setT(e.target.value);
        const hit = options.find((c) => c.name === e.target.value.trim());
        if (hit && hit.id !== value) onCommit(hit.id);
      }}
      onBlur={() => setT(nameOfId(value))}
      className={`${box} min-w-[110px] text-center ${invalid ? bad : ''}`}
    />
  );
}

/**
 * 고칠 수 있는 한 줄 — 칸마다 바로 고르고 입력한다.
 * 고른 칸(사업구분·회사·날짜·상태)은 바로, 글 칸(구축 내용·비고)은 칸을 벗어날 때 onChange 로 넘긴다.
 * showErrors: 빈 필수 칸을 빨간 테두리로 보일지(새 줄은 처음엔 끈다).
 */
export function BuildScheduleRow({ no, row, categories, companies, companyListId, today, draft, showErrors, onChange, onRemove }: {
  no: number | null;
  row: BuildSchedule;
  categories: Opt[];
  companies: Opt[];
  companyListId: string;
  today: string;
  draft: boolean;
  showErrors: boolean;
  onChange: (next: BuildSchedule) => void;
  onRemove: () => void;
}) {
  const set = <K extends keyof BuildSchedule>(k: K, v: BuildSchedule[K]) => onChange({ ...row, [k]: v });
  const miss = (v: string) => showErrors && !v.trim();
  const reversed = !!row.startDate && !!row.endDate && row.endDate < row.startDate;
  const cell = 'border-b border-border px-1 py-1 align-middle';
  const sel = `${box} cursor-pointer text-center`;

  return (
    <tr className={draft ? 'bg-teal-soft/40' : ''}>
      <td className={`${cell} text-center text-[12px] text-ink3`}>{no ?? '새'}</td>
      <td className={cell}>
        <select value={row.bizCategoryId} onChange={(e) => set('bizCategoryId', e.target.value)} className={`${sel} min-w-[100px] ${miss(row.bizCategoryId) ? bad : ''}`}>
          <option value="">선택</option>
          {pickable(categories, row.bizCategoryId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </td>
      <td className={cell}>
        <CompanyCell value={row.clientCompanyId} companies={companies} listId={companyListId} invalid={miss(row.clientCompanyId)} onCommit={(id) => set('clientCompanyId', id)} />
      </td>
      <td className={cell}>
        <CompanyCell value={row.vendorCompanyId} companies={companies} listId={companyListId} invalid={miss(row.vendorCompanyId)} onCommit={(id) => set('vendorCompanyId', id)} />
      </td>
      <td className={cell}>
        <TextCell value={row.content} center placeholder="구축 내용" invalid={miss(row.content)} onCommit={(v) => set('content', v)} />
      </td>
      <td className={cell}>
        <input type="date" value={row.startDate} onChange={(e) => set('startDate', e.target.value)} className={`${box} tabular-nums ${miss(row.startDate) || reversed ? bad : ''}`} />
      </td>
      <td className={cell}>
        <input
          type="date"
          value={row.endDate}
          onChange={(e) => set('endDate', e.target.value)}
          className={`${box} tabular-nums ${isOverdue(row, today) ? 'font-bold !text-danger' : ''} ${miss(row.endDate) || reversed ? bad : ''}`}
        />
      </td>
      <td className={`border-b border-border p-0 align-middle ${STATUS_CELL[row.status]}`}>
        <select
          value={row.status}
          onChange={(e) => set('status', e.target.value as BuildStatus)}
          className="h-full min-h-[34px] w-full min-w-[76px] cursor-pointer bg-transparent px-1 text-center text-[12px] outline-none [&>option]:bg-panel [&>option]:text-ink"
        >
          {BUILD_STATUSES.map((s) => <option key={s} value={s}>{BUILD_STATUS_LABEL[s]}</option>)}
        </select>
      </td>
      <td className={cell}>
        <TextCell value={row.note} onCommit={(v) => set('note', v)} />
      </td>
      <td className={`${cell} text-center`}>
        <button
          type="button"
          onClick={onRemove}
          title={draft ? '이 줄 취소' : '이 줄 삭제'}
          className="grid h-7 w-7 place-items-center rounded text-ink3 transition-colors hover:bg-danger/10 hover:text-danger"
        >
          <Trash2 size={14} />
        </button>
      </td>
    </tr>
  );
}
