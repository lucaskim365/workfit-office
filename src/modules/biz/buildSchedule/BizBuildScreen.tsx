import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { Field } from '@/shared/ui/form/Field';
import { TextField } from '@/shared/ui/form/TextField';
import { SelectField } from '@/shared/ui/form/SelectField';
import { useAuth } from '@/app/auth/AuthProvider';
import { useAuthz } from '@/features/authz/useAuthz';
import { useBizCategories, useCompanies } from '@/features/company/useCompanies';
import { useBuildSchedules, useRemoveBuildSchedule, useSaveBuildSchedule } from '@/features/buildSchedule/useBuildSchedules';
import {
  BUILD_STATUSES,
  BUILD_STATUS_LABEL,
  buildScheduleSchema,
  defaultDisplayFrom,
  isOverdue,
  nameOf,
  newBuildScheduleId,
  sortSchedules,
  visibleSchedules,
  type BuildSchedule,
  type BuildStatus,
} from '@/domain/buildSchedule/schema';
import { BizEmptyRow, BizHead, BizListCard, bizTd, bizTh } from '../_biz';
import { BuildScheduleFormModal } from './BuildScheduleFormModal';

const FROM_KEY = 'bizBuild.displayFrom';
const ALL = 'all';

const localToday = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const readFrom = (today: string) => {
  try {
    return localStorage.getItem(FROM_KEY) ?? defaultDisplayFrom(today);
  } catch {
    return defaultDisplayFrom(today);
  }
};
const writeFrom = (v: string) => {
  try {
    localStorage.setItem(FROM_KEY, v);
  } catch {
    /* 저장이 막힌 브라우저 — 이번 화면에서만 쓴다 */
  }
};

/** 상태 칸 색 — 엑셀처럼 칸 전체를 칠한다(계획은 칠하지 않음). */
const STATUS_CELL: Record<BuildStatus, string> = {
  plan: 'text-ink2',
  doing: 'bg-blue text-white font-bold',
  done: 'bg-ok text-white font-bold',
  delay: 'bg-danger text-white font-bold',
};

const cell = `${bizTd} !px-2 !whitespace-normal break-keep align-middle`;

/** 사업관리 › 구축 일정관리 — 인프라팀이 구축 일정을 적고, 임원이 진행 상태를 본다. */
export default function BizBuildScreen() {
  const { user } = useAuth();
  const { canManage } = useAuthz();
  const canEdit = canManage('biz.build.manage');
  const { data: rows = [], isLoading, isError } = useBuildSchedules();
  const { data: categories = [] } = useBizCategories();
  const { data: companies = [] } = useCompanies();
  const saveM = useSaveBuildSchedule();
  const removeM = useRemoveBuildSchedule();

  const today = localToday();
  const [from, setFromState] = useState(() => readFrom(today));
  const [cat, setCat] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<{ item: BuildSchedule; isNew: boolean } | null>(null);
  const setFrom = (v: string) => {
    setFromState(v);
    writeFrom(v);
  };

  const catName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const catOrder = useMemo(() => new Map(categories.map((c) => [c.id, c.order])), [categories]);
  const coName = useMemo(() => new Map(companies.map((c) => [c.id, c.name])), [companies]);

  const shown = useMemo(() => {
    const kw = q.trim().toLowerCase();
    const filtered = visibleSchedules(rows, from)
      .filter((r) => cat === ALL || r.bizCategoryId === cat)
      .filter((r) => status === ALL || r.status === status)
      .filter((r) => !kw || [nameOf(coName, r.clientCompanyId), nameOf(coName, r.vendorCompanyId), r.content, r.note].some((s) => s.toLowerCase().includes(kw)));
    return sortSchedules(filtered, catOrder, (id) => coName.get(id) ?? '');
  }, [rows, from, cat, status, q, coName, catOrder]);

  const openNew = () =>
    setEditing({ isNew: true, item: buildScheduleSchema.parse({ id: newBuildScheduleId(), status: 'plan' }) });

  const heads = ['순번', '사업구분', '도입기업', '발주처', '구축 내용', '시작일', '종료일', '상태', '비고'];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <BizHead group="사업 관리" title="구축 일정관리" desc="스마트공장 구축 일정과 진행 상태를 봅니다." />

      <div className="flex flex-wrap items-end gap-3 rounded-[10px] border border-border bg-panel p-4">
        <div className="w-40">
          <Field label="표시 시작일">
            <TextField type="date" className="w-full" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
        </div>
        <div className="w-40">
          <Field label="사업구분">
            <SelectField value={cat} onChange={(e) => setCat(e.target.value)} options={[{ value: ALL, label: '전체' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} />
          </Field>
        </div>
        <div className="w-32">
          <Field label="상태">
            <SelectField value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: ALL, label: '전체' }, ...BUILD_STATUSES.map((s) => ({ value: s, label: BUILD_STATUS_LABEL[s] }))]} />
          </Field>
        </div>
        <div className="min-w-[220px] flex-1">
          <Field label="검색">
            <TextField value={q} onChange={(e) => setQ(e.target.value)} placeholder="도입기업, 발주처, 구축 내용 또는 비고" className="w-full" />
          </Field>
        </div>
      </div>

      {(isError || saveM.isError || removeM.isError) && (
        <p className="rounded-[10px] border border-danger/30 bg-danger/10 px-4 py-2.5 text-[12px] font-semibold text-danger">
          구축 일정을 불러오거나 저장하지 못했습니다. 잠시 뒤 새로 고쳐 주세요.
        </p>
      )}

      <BizListCard
        title="구축 일정"
        count={(
          <span className="flex items-center gap-3">
            총 {shown.length}건
            {canEdit && <Button variant="primary" onClick={openNew}><Plus size={13} /> 일정 추가</Button>}
          </span>
        )}
      >
        <table className="w-full border-collapse text-left">
          <thead>
            <tr>
              {heads.map((h) => (
                <th key={h} className={`${bizTh} text-center`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading && <BizEmptyRow colSpan={heads.length}>불러오는 중…</BizEmptyRow>}
            {!isLoading && shown.length === 0 && (
              <BizEmptyRow colSpan={heads.length}>{rows.length ? '조건에 맞는 일정이 없습니다.' : '등록된 구축 일정이 없습니다.'}</BizEmptyRow>
            )}
            {shown.map((r, i) => (
              <tr
                key={r.id}
                onClick={canEdit ? () => setEditing({ item: r, isNew: false }) : undefined}
                className={canEdit ? 'cursor-pointer transition-colors hover:bg-panel-alt/60' : ''}
              >
                <td className={`${cell} text-center text-ink3`}>{i + 1}</td>
                <td className={`${cell} text-center text-ink2`}>{nameOf(catName, r.bizCategoryId)}</td>
                <td className={`${cell} text-center font-semibold text-ink`}>{nameOf(coName, r.clientCompanyId)}</td>
                <td className={`${cell} text-center text-ink2`}>{nameOf(coName, r.vendorCompanyId)}</td>
                <td className={`${cell} text-center text-ink`}><div className="min-w-[160px] whitespace-pre-wrap">{r.content}</div></td>
                <td className={`${cell} text-center tabular-nums !whitespace-nowrap text-ink2`}>{r.startDate}</td>
                <td className={`${cell} text-center tabular-nums !whitespace-nowrap ${isOverdue(r, today) ? 'font-bold text-danger' : 'text-ink2'}`}>{r.endDate}</td>
                <td className={`${cell} text-center !whitespace-nowrap ${STATUS_CELL[r.status]}`}>{BUILD_STATUS_LABEL[r.status]}</td>
                <td className={`${cell} text-ink2`}><div className="min-w-[100px] whitespace-pre-wrap">{r.note}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </BizListCard>

      {editing && (
        <BuildScheduleFormModal
          key={editing.item.id}
          initial={editing.item}
          isNew={editing.isNew}
          categories={categories}
          companies={companies}
          onSave={(item) => saveM.mutateAsync({ item, isNew: editing.isNew, actorId: user?.id ?? '' })}
          onRemove={(id) => removeM.mutateAsync(id)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
