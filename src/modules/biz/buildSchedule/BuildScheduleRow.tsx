import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  BUILD_STATUSES,
  BUILD_STATUS_LABEL,
  datesReversed,
  isOverdue,
  type BuildSchedule,
  type BuildStatus,
} from '@/domain/buildSchedule/schema';

export interface Opt { id: string; name: string; use: boolean }

/** 칸 안 입력 — 평소에는 칸처럼 보이고, 올리거나 누르면 테두리가 보인다. */
const box =
  'w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-[0.75rem] text-ink outline-none transition-colors hover:border-border-hi focus:border-teal focus:bg-panel';
const bad = '!border-danger';

/** 상태 칸 색 — 엑셀처럼 칸 전체를 칠한다(계획은 칠하지 않음). */
export const STATUS_CELL: Record<BuildStatus, string> = {
  plan: 'text-ink2',
  doing: 'bg-blue text-white font-medium',
  done: 'bg-ok text-white font-medium',
  delay: 'bg-danger text-white font-medium',
};

/** 고르기 목록 — 사용 중인 것 + (사용 안 함이어도) 지금 고른 값. */
const pickable = (xs: Opt[], current: string) => xs.filter((x) => x.use || x.id === current);

/** 글 칸 — 쓰는 동안은 화면에만, 칸을 벗어날 때 한 번 저장. 줄 수만큼 늘어난다. */
function TextCell({ value, onCommit, placeholder, center }: {
  value: string;
  onCommit: (v: string) => void;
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
      className={`${box} min-w-[10rem] resize-none whitespace-pre-wrap ${center ? 'text-center' : ''}`}
    />
  );
}

/** 회사 칸 — 이름을 쓰거나 목록에서 고르면 저장. 목록에 없는 이름으로 벗어나면 원래 이름으로 되돌린다. */
function CompanyCell({ value, companies, listId, onCommit }: {
  value: string;
  companies: Opt[];
  listId: string;
  onCommit: (id: string) => void;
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
      className={`${box} min-w-[6.875rem] text-center`}
    />
  );
}

/**
 * 고칠 수 있는 한 줄 — 칸마다 바로 고르고 입력한다.
 * 고른 칸(사업구분·회사·날짜·상태)은 바로, 글 칸(구축 내용·비고)은 칸을 벗어날 때 onChange 로 넘긴다.
 */
export function BuildScheduleRow({ no, row, categories, companies, companyListId, today, onChange, onRemove }: {
  no: number;
  row: BuildSchedule;
  categories: Opt[];
  companies: Opt[];
  companyListId: string;
  today: string;
  onChange: (next: BuildSchedule) => void;
  onRemove: () => void;
}) {
  const set = <K extends keyof BuildSchedule>(k: K, v: BuildSchedule[K]) => onChange({ ...row, [k]: v });
  const reversed = datesReversed(row);
  const cell = 'border-b border-r border-border px-1 py-1 align-middle last:border-r-0';
  const sel = `${box} cursor-pointer text-center`;

  return (
    <tr>
      <td className={`${cell} text-center text-[0.75rem] text-ink3`}>{no}</td>
      <td className={cell}>
        <select value={row.bizCategoryId} onChange={(e) => set('bizCategoryId', e.target.value)} className={`${sel} min-w-[6.25rem]`}>
          <option value="">선택</option>
          {pickable(categories, row.bizCategoryId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </td>
      <td className={cell}>
        <CompanyCell value={row.clientCompanyId} companies={companies} listId={companyListId} onCommit={(id) => set('clientCompanyId', id)} />
      </td>
      <td className={cell}>
        <CompanyCell value={row.vendorCompanyId} companies={companies} listId={companyListId} onCommit={(id) => set('vendorCompanyId', id)} />
      </td>
      <td className={cell}>
        <TextCell value={row.content} center placeholder="구축 내용" onCommit={(v) => set('content', v)} />
      </td>
      <td className={cell}>
        <input type="date" value={row.startDate} onChange={(e) => set('startDate', e.target.value)} className={`${box} tabular-nums ${reversed ? bad : ''}`} />
      </td>
      <td className={cell}>
        <input
          type="date"
          value={row.endDate}
          onChange={(e) => set('endDate', e.target.value)}
          className={`${box} tabular-nums ${isOverdue(row, today) ? 'font-semibold !text-danger' : ''} ${reversed ? bad : ''}`}
        />
      </td>
      <td className={`border-b border-r border-border p-0 align-middle ${STATUS_CELL[row.status]}`}>
        <select
          value={row.status}
          onChange={(e) => set('status', e.target.value as BuildStatus)}
          className="h-full min-h-[2.125rem] w-full min-w-[4.75rem] cursor-pointer bg-transparent px-1 text-center text-[0.75rem] outline-none [&>option]:bg-panel [&>option]:text-ink"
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
          title="이 줄 삭제"
          className="grid h-7 w-7 place-items-center rounded text-ink3 transition-colors hover:bg-danger/10 hover:text-danger"
        >
          <Trash2 size={14} />
        </button>
      </td>
    </tr>
  );
}
