import { useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { TextField } from '@/shared/ui/form/TextField';
import { SelectField } from '@/shared/ui/form/SelectField';
import { useAuth } from '@/app/auth/AuthProvider';
import { useAuthz } from '@/features/authz/useAuthz';
import { useBizCategories, useCompanies } from '@/features/company/useCompanies';
import { masterOptions } from '@/domain/company/masters';
import { useBuildSchedules, useRemoveBuildSchedule, useSaveBuildSchedule } from '@/features/buildSchedule/useBuildSchedules';
import {
  BUILD_STATUSES,
  BUILD_STATUS_LABEL,
  buildScheduleSchema,
  defaultDisplayFrom,
  isOverdue,
  nameOf,
  newBuildScheduleId,
  datesReversed,
  sortSchedules,
  visibleSchedules,
  type BuildSchedule,
} from '@/domain/buildSchedule/schema';
import { BizEmptyRow, BizFilter, BizHead, BizListCard, bizTd, bizTh } from '../_biz';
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
 * [줄 추가]는 빈 줄을 바로 저장해 맨 아래에 다음 순번으로 붙이고, 칸을 고칠 때마다 저장된다.
 * 고치는 동안 줄 순서는 그대로 둔다(거르기를 바꾸면 다시 정렬).
 */
export default function BizBuildScreen() {
  const { user } = useAuth();
  const { canManage } = useAuthz();
  const canEdit = canManage('biz.build.manage');
  const { data: rows = [], isLoading, isError } = useBuildSchedules();
  const { data: rawCategories } = useBizCategories();
  // 두 단계 사업구분 — 펼친 순서로, 하위는 '부처협업 › K방산'
  const categories = useMemo(() => masterOptions(rawCategories ?? []), [rawCategories]);
  const catParent = useMemo(() => new Map(categories.map((c) => [c.id, c.parentId])), [categories]);
  const { data: companies = [] } = useCompanies();
  const saveM = useSaveBuildSchedule();
  const removeM = useRemoveBuildSchedule();
  const actorId = user?.id ?? '';

  const today = localToday();
  const [from, setFromState] = useState(() => readFrom(today));
  const [cat, setCat] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [q, setQ] = useState('');
  /** 이번에 추가한 줄 — 거르기 조건에 안 맞아도 보인다(추가하자마자 사라지지 않게) */
  const [added, setAdded] = useState<Set<string>>(() => new Set());
  /** 종료일이 시작일보다 앞서 저장을 미룬 값 */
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
    const visible = new Set(visibleSchedules(rows, from).map((r) => r.id));
    const filtered = rows.filter(
      (r) =>
        added.has(r.id) ||
        (visible.has(r.id) &&
          (cat === ALL || r.bizCategoryId === cat || catParent.get(r.bizCategoryId) === cat) &&
          (status === ALL || r.status === status) &&
          (!kw || [nameOf(coName, r.clientCompanyId), nameOf(coName, r.vendorCompanyId), r.content, r.note].some((s) => s.toLowerCase().includes(kw)))),
    );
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
  }, [rows, from, cat, status, q, coName, catOrder, canEdit, filterKey, added]);

  /** 빈 줄을 바로 저장 — 거르기에서 고른 사업구분·상태가 있으면 그 값으로 시작한다. */
  const addRow = () => {
    const item = buildScheduleSchema.parse({
      id: newBuildScheduleId(),
      bizCategoryId: cat === ALL ? '' : cat,
      status: status === ALL ? 'plan' : status,
    });
    setAdded((s) => new Set(s).add(item.id));
    saveM.mutate({ item, isNew: true, actorId });
  };

  const changeRow = (next: BuildSchedule) => {
    if (datesReversed(next)) {
      setHeld((h) => ({ ...h, [next.id]: next }));
      return;
    }
    setHeld(({ [next.id]: _, ...rest }) => rest);
    saveM.mutate({ item: next, isNew: false, actorId });
  };

  const removeSaved = (r: BuildSchedule) => {
    if (!window.confirm('이 일정을 삭제할까요?')) return;
    setHeld(({ [r.id]: _, ...rest }) => rest);
    removeM.mutate(r.id);
  };

  const heads = ['순번', '사업구분', '도입기업', '발주처', '구축 내용', '시작일', '종료일', '상태', '비고', ...(canEdit ? [''] : [])];
  const empty = !isLoading && shown.length === 0;

  return (
    <div className="flex min-w-0 flex-col">
      <BizHead group="사업 관리" title="구축 일정관리" desc="스마트공장 구축 일정과 진행 상태를 봅니다." />

      {(isError || saveM.isError || removeM.isError) && (
        <p className="mb-3 rounded-md border border-danger/30 bg-danger/10 px-4 py-2.5 text-[0.75rem] font-semibold text-danger">
          구축 일정을 불러오거나 저장하지 못했습니다. 잠시 뒤 새로 고쳐 주세요.
        </p>
      )}

      <BizListCard
        title="구축 일정"
        count={`총 ${shown.length}건`}
        toolbar={
          <>
            <BizFilter label="표시 시작일" width="w-40">
              <TextField type="date" className="w-full" value={from} onChange={(e) => setFrom(e.target.value)} />
            </BizFilter>
            <BizFilter label="사업구분" width="w-36">
              <SelectField value={cat} onChange={(e) => setCat(e.target.value)} options={[{ value: ALL, label: '전체' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} />
            </BizFilter>
            <BizFilter label="상태" width="w-28">
              <SelectField value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: ALL, label: '전체' }, ...BUILD_STATUSES.map((s) => ({ value: s, label: BUILD_STATUS_LABEL[s] }))]} />
            </BizFilter>
            <BizFilter label="검색" width="w-64">
              <TextField value={q} onChange={(e) => setQ(e.target.value)} placeholder="도입기업, 발주처, 구축 내용, 비고" className="w-full" />
            </BizFilter>
          </>
        }
        actions={canEdit && <Button size="sm" variant="primary" onClick={addRow}><Plus size={13} /> 줄 추가</Button>}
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
                    onChange={changeRow}
                    onRemove={() => removeSaved(r)}
                  />
                ))
              : shown.map((r, i) => (
                  <tr key={r.id}>
                    <td className={`${cell} text-center text-ink3`}>{i + 1}</td>
                    <td className={`${cell} text-center text-ink2`}>{nameOf(catName, r.bizCategoryId)}</td>
                    <td className={`${cell} text-center font-medium text-ink`}>{nameOf(coName, r.clientCompanyId)}</td>
                    <td className={`${cell} text-center text-ink2`}>{nameOf(coName, r.vendorCompanyId)}</td>
                    <td className={`${cell} text-center text-ink`}><div className="min-w-[10rem] whitespace-pre-wrap">{r.content}</div></td>
                    <td className={`${cell} text-center tabular-nums !whitespace-nowrap text-ink2`}>{r.startDate}</td>
                    <td className={`${cell} text-center tabular-nums !whitespace-nowrap ${isOverdue(r, today) ? 'font-semibold text-danger' : 'text-ink2'}`}>{r.endDate}</td>
                    <td className={`${cell} text-center !whitespace-nowrap ${STATUS_CELL[r.status]}`}>{BUILD_STATUS_LABEL[r.status]}</td>
                    <td className={`${cell} text-ink2`}><div className="min-w-[6.25rem] whitespace-pre-wrap">{r.note}</div></td>
                  </tr>
                ))}
          </tbody>
        </table>
      </BizListCard>
    </div>
  );
}
