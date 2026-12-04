import { useMemo, useRef, useState } from 'react';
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
  validateBuildSchedule,
  visibleSchedules,
  type BuildSchedule,
} from '@/domain/buildSchedule/schema';
import { BizEmptyRow, BizHead, BizListCard, bizTd, bizTh } from '../_biz';
import { BuildScheduleRow, STATUS_CELL } from './BuildScheduleRow';

const FROM_KEY = 'bizBuild.displayFrom';
const ALL = 'all';
const COMPANY_LIST_ID = 'build-schedule-companies';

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

const cell = `${bizTd} !px-2 !whitespace-normal break-keep align-middle`;

/**
 * 사업관리 › 구축 일정관리 — 인프라팀이 표 칸에서 바로 고르고 적고, 임원이 진행 상태를 본다.
 * 새 줄은 필수 칸(사업구분·도입기업·발주처·구축 내용·시작일·종료일)이 다 차면 저장되고,
 * 저장된 줄은 칸을 고칠 때마다 저장된다. 고치는 동안 줄 순서는 그대로 둔다(거르기를 바꾸면 다시 정렬).
 */
export default function BizBuildScreen() {
  const { user } = useAuth();
  const { canManage } = useAuthz();
  const canEdit = canManage('biz.build.manage');
  const { data: rows = [], isLoading, isError } = useBuildSchedules();
  const { data: categories = [] } = useBizCategories();
  const { data: companies = [] } = useCompanies();
  const saveM = useSaveBuildSchedule();
  const removeM = useRemoveBuildSchedule();
  const actorId = user?.id ?? '';

  const today = localToday();
  const [from, setFromState] = useState(() => readFrom(today));
  const [cat, setCat] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [q, setQ] = useState('');
  /** 아직 저장 안 된 새 줄(필수 칸이 덜 참) */
  const [drafts, setDrafts] = useState<BuildSchedule[]>([]);
  /** 저장된 줄을 고쳤는데 필수 칸이 비었거나 날짜가 거꾸로라 저장을 미룬 값 */
  const [held, setHeld] = useState<Record<string, BuildSchedule>>({});
  const setFrom = (v: string) => {
    setFromState(v);
    writeFrom(v);
  };

  const catName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const catOrder = useMemo(() => new Map(categories.map((c) => [c.id, c.order])), [categories]);
  const coName = useMemo(() => new Map(companies.map((c) => [c.id, c.name])), [companies]);

  /** 화면 순서 — 거르기가 같은 동안은 이전 순서를 지키고 새 줄만 뒤에 붙인다(고치다 줄이 튀지 않게). */
  const order = useRef<{ key: string; ids: string[] }>({ key: '', ids: [] });
  const filterKey = [from, cat, status, q].join('|');
  const shown = useMemo(() => {
    const kw = q.trim().toLowerCase();
    const filtered = visibleSchedules(rows, from)
      .filter((r) => cat === ALL || r.bizCategoryId === cat)
      .filter((r) => status === ALL || r.status === status)
      .filter((r) => !kw || [nameOf(coName, r.clientCompanyId), nameOf(coName, r.vendorCompanyId), r.content, r.note].some((s) => s.toLowerCase().includes(kw)));
    const sorted = sortSchedules(filtered, catOrder, (id) => coName.get(id) ?? '').map((r) => r.id);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const prev = order.current;
    let ids = sorted;
    if (canEdit && prev.key === filterKey) {
      const kept = prev.ids.filter((id) => byId.has(id));
      const keptSet = new Set(kept);
      ids = [...kept, ...sorted.filter((id) => !keptSet.has(id))];
    }
    order.current = { key: filterKey, ids };
    return ids.map((id) => byId.get(id)!);
  }, [rows, from, cat, status, q, coName, catOrder, canEdit, filterKey]);

  const addRow = () =>
    setDrafts((d) => [...d, buildScheduleSchema.parse({ id: newBuildScheduleId(), status: 'plan', startDate: '', endDate: '' })]);

  const changeDraft = (next: BuildSchedule) => {
    if (validateBuildSchedule(next).length === 0) {
      setDrafts((d) => d.filter((x) => x.id !== next.id));
      saveM.mutate({ item: next, isNew: true, actorId });
    } else {
      setDrafts((d) => d.map((x) => (x.id === next.id ? next : x)));
    }
  };

  const changeSaved = (next: BuildSchedule) => {
    if (validateBuildSchedule(next).length === 0) {
      setHeld(({ [next.id]: _, ...rest }) => rest);
      saveM.mutate({ item: next, isNew: false, actorId });
    } else {
      setHeld((h) => ({ ...h, [next.id]: next }));
    }
  };

  const removeSaved = (r: BuildSchedule) => {
    if (!window.confirm('이 일정을 삭제할까요?')) return;
    setHeld(({ [r.id]: _, ...rest }) => rest);
    removeM.mutate(r.id);
  };

  const heads = ['순번', '사업구분', '도입기업', '발주처', '구축 내용', '시작일', '종료일', '상태', '비고', ...(canEdit ? [''] : [])];
  const empty = !isLoading && shown.length === 0 && drafts.length === 0;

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
            {canEdit && <Button variant="primary" onClick={addRow}><Plus size={13} /> 줄 추가</Button>}
          </span>
        )}
      >
        {canEdit && (
          <datalist id={COMPANY_LIST_ID}>
            {companies.filter((c) => c.use).map((c) => <option key={c.id} value={c.name} />)}
          </datalist>
        )}
        <table className="w-full border-collapse text-left">
          <thead>
            <tr>
              {heads.map((h, i) => (
                <th key={`${h}-${i}`} className={`${bizTh} text-center`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading && <BizEmptyRow colSpan={heads.length}>불러오는 중…</BizEmptyRow>}
            {empty && (
              <BizEmptyRow colSpan={heads.length}>{rows.length ? '조건에 맞는 일정이 없습니다.' : '등록된 구축 일정이 없습니다.'}</BizEmptyRow>
            )}
            {canEdit
              ? shown.map((r, i) => (
                  <BuildScheduleRow
                    key={r.id}
                    no={i + 1}
                    row={held[r.id] ?? r}
                    categories={categories}
                    companies={companies}
                    companyListId={COMPANY_LIST_ID}
                    today={today}
                    draft={false}
                    showErrors
                    onChange={changeSaved}
                    onRemove={() => removeSaved(r)}
                  />
                ))
              : shown.map((r, i) => (
                  <tr key={r.id}>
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
            {canEdit &&
              drafts.map((d) => (
                <BuildScheduleRow
                  key={d.id}
                  no={null}
                  row={d}
                  categories={categories}
                  companies={companies}
                  companyListId={COMPANY_LIST_ID}
                  today={today}
                  draft
                  showErrors={false}
                  onChange={changeDraft}
                  onRemove={() => setDrafts((x) => x.filter((y) => y.id !== d.id))}
                />
              ))}
          </tbody>
        </table>
      </BizListCard>
    </div>
  );
}
