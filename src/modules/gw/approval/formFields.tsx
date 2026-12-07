import { useState } from 'react';
import type { FormField, FieldValue } from '@/domain/approvalForm/schema';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { SelectorDialog } from './components/DraftRecipientSection';
import { User, X, Building2 } from 'lucide-react';
import {
  END_SUFFIX,
  DAYS_SUFFIX,
  type OrgLite,
} from './formFields/utils';
import { CalendarRangePicker } from './formFields/CalendarRangePicker';
import { AutoResizeTextarea } from './formFields/AutoResizeTextarea';
import { TableFieldEditor } from './formFields/TableFieldEditor';
import { SelectFieldEditor } from './formFields/SelectFieldEditor';
import { calculateLeaveDays } from '@/domain/leave/policy';
import { acceptsDecimal, isHolidayWorkLocked, isRestDayDateKey, numberFieldInput, restDayDateRange } from '@/domain/commute/overtimeDraft';
import { nowLocalIso } from '@/shared/lib/datetime';
import { splitUserIds } from '@/domain/approvalDoc/scheduleEngine';

// Re-export utility functions and types for backward compatibility
export { CalendarRangePicker } from './formFields/CalendarRangePicker';
export {
  END_SUFFIX,
  DAYS_SUFFIX,
  daysBetween,
  businessDaysBetween,
  getCellMergeInfo,
  fieldText,
  type CellMerge,
  type OrgLite,
} from './formFields/utils';
import { DateInput } from '@/shared/ui/form/DateInput';
import { TimeFieldInput } from './components/TimeFieldInput';

const inp = 'w-full rounded-lg border border-border-hi bg-panel-alt px-3 py-2 text-[0.78125rem] text-ink outline-none focus:border-teal';

/** 조직도 기반 단일 사용자 선택 필드 위젯 */
function UserFieldEditor({
  field,
  value,
  onChange,
  org,
}: {
  field: FormField;
  value: string;
  onChange: (val: string) => void;
  org?: any;
}) {
  const fullOrg = useOrgTree();
  const effectiveOrg = org && (org as any).roots ? org : fullOrg;
  const [showModal, setShowModal] = useState(false);

  const selectedUser = effectiveOrg.users?.find((u: any) => u.id === value);

  return (
    <div className="flex items-center gap-2">
      <div
        onClick={() => setShowModal(true)}
        className={`flex-1 flex items-center justify-between rounded-lg border border-border-hi bg-panel-alt px-3 py-2 text-[0.78125rem] cursor-pointer hover:border-teal transition-all ${
          selectedUser ? 'text-ink font-semibold' : 'text-ink3'
        }`}
      >
        {selectedUser ? (
          <div className="flex items-center gap-2 truncate">
            <User size={13} className="text-teal shrink-0" />
            <span className="truncate">{selectedUser.name}</span>
            <span className="text-[0.6875rem] text-ink3 font-normal truncate">
              {selectedUser.position || ''} · {selectedUser.dept || ''}
            </span>
          </div>
        ) : (
          <span className="text-ink3 truncate">
            {field.placeholder || '업무대행자(대결자) 선택 (조직도 검색)'}
          </span>
        )}

        {selectedUser && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            className="p-0.5 text-ink3 hover:text-rose-500 rounded hover:bg-panel transition-colors ml-1"
            title="선택 해제"
          >
            <X size={13} />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => setShowModal(true)}
        className="flex items-center gap-1 rounded-lg border border-teal/40 bg-teal-soft/60 px-3 py-2 text-[0.75rem] font-bold text-teal hover:bg-teal hover:text-white transition-all shrink-0 cursor-pointer shadow-2xs"
      >
        <Building2 size={13} />
        <span>조직도</span>
      </button>

      {showModal && (
        <SelectorDialog
          title={`${field.label || '사용자'} 선택`}
          org={effectiveOrg}
          singleSelect={true}
          deptOnly={false}
          onConfirm={(items) => {
            if (items[0]) {
              onChange(items[0].id);
            }
            setShowModal(false);
          }}
          onClose={() => setShowModal(false)}
        />
      )}
    </div>
  );
}

/** 조직도에서 고른 것(사람·부서) → 사용자 id. 부서를 고르면 그 부서원 전원 */
export function pickedUserIds(items: { id: string; type: 'user' | 'dept' }[], org: any): string[] {
  const ids: string[] = [];
  for (const it of items) {
    if (it.type === 'user') ids.push(it.id);
    else {
      const dept = (org?.depts ?? []).find((d: any) => d.id === it.id);
      if (dept) ids.push(...(org?.users ?? []).filter((u: any) => u.dept === dept.name).map((u: any) => u.id));
    }
  }
  return ids;
}

/** 조직도 기반 여러 사람 선택 필드 위젯 — 값은 사용자 id 콤마 결합 */
function MultiUserFieldEditor({ field, value, onChange, org }: { field: FormField; value: string; onChange: (val: string) => void; org?: any }) {
  const fullOrg = useOrgTree();
  const effectiveOrg = org && (org as any).roots ? org : fullOrg;
  const [showModal, setShowModal] = useState(false);
  const ids = splitUserIds(value);
  const userOf = (id: string) => effectiveOrg.users?.find((u: any) => u.id === id);
  return (
    <div className="flex items-start gap-2">
      <div
        onClick={() => setShowModal(true)}
        className="flex min-h-[2.375rem] flex-1 cursor-pointer flex-wrap items-center gap-1.5 rounded-lg border border-border-hi bg-panel-alt px-2.5 py-1.5 text-[0.78125rem] hover:border-teal"
      >
        {ids.length === 0 && <span className="px-0.5 text-ink3">{field.placeholder || '조직도에서 임직원 선택'}</span>}
        {ids.map((id) => {
          const u = userOf(id);
          return (
            <span key={id} className="flex items-center gap-1 rounded-md border border-border bg-panel px-1.5 py-0.5 text-[0.75rem] font-semibold text-ink">
              {u?.name ?? id}
              {u?.dept && <span className="text-[0.65625rem] font-normal text-ink3">{u.dept}</span>}
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onChange(ids.filter((x) => x !== id).join(',')); }}
                className="text-ink3 hover:text-rose-500"
                aria-label={`${u?.name ?? id} 빼기`}
              >
                <X size={12} />
              </button>
            </span>
          );
        })}
      </div>
      <button
        type="button"
        onClick={() => setShowModal(true)}
        className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-teal/40 bg-teal-soft/60 px-3 py-2 text-[0.75rem] font-bold text-teal shadow-2xs transition-all hover:bg-teal hover:text-white"
      >
        <Building2 size={13} />
        <span>조직도</span>
      </button>
      {showModal && (
        <SelectorDialog
          title={`${field.label || '임직원'} 선택`}
          org={effectiveOrg}
          excludeIds={new Set(ids)}
          deptOnly={false}
          onConfirm={(items) => {
            onChange([...new Set([...ids, ...pickedUserIds(items, effectiveOrg)])].join(','));
            setShowModal(false);
          }}
          onClose={() => setShowModal(false)}
        />
      )}
    </div>
  );
}

/** 단일 동적 필드 입력 위젯. values/set 로 상태를 주고받는다(기간은 다중 키). */
export function DynamicField({
  field, values, set, org,
}: {
  field: FormField;
  values: Record<string, FieldValue>;
  set: (patch: Record<string, FieldValue>) => void;
  org?: OrgLite;
}) {
  const v = values[field.key];
  const sv = typeof v === 'string' ? v : v == null ? '' : String(v);

  // 휴일근로 신청서 — 출근·퇴근 시각·근무 시간은 근태 기록에서만(고칠 수 없음, 사후 신청)
  if (isHolidayWorkLocked(field.key)) {
    return <div className={`${inp} bg-panel-alt text-ink2`}>{sv || '근태 기록에서 불러옵니다'}</div>;
  }

  switch (field.type) {
    case '안내문':
      return <div className="rounded-lg bg-panel-alt px-3 py-2 text-[0.71875rem] text-ink3">{field.placeholder || field.label}</div>;

    case '문서제목':
      return <div className={`${inp} text-ink3`}>위 제목 칸에 쓴 제목이 이 자리에 들어갑니다</div>;

    case '회사정보':
      return <div className={`${inp} text-ink3`}>회사 정보(주소·연락처)가 자동으로 들어갑니다</div>;

    case '자동번호':
      return (
        <div className={`${inp} bg-panel-alt ${sv ? 'font-semibold text-ink' : 'text-ink3'}`}>
          {sv || '상신하면 자동으로 매겨집니다'}
        </div>
      );

    case '장문':
      return (
        <AutoResizeTextarea
          value={sv}
          onChange={(val) => set({ [field.key]: val })}
          placeholder={field.placeholder}
          className={`${inp} resize-none leading-relaxed`}
        />
      );

    case '숫자':
    case '금액':
      return (
        <>
          <input value={sv} onChange={(e) => set({ [field.key]: numberFieldInput(field.key, e.target.value) })} inputMode={acceptsDecimal(field.key) ? 'decimal' : 'numeric'} placeholder={field.placeholder || (field.type === '금액' ? '예: 3000000' : '')} className={inp} />
          {field.type === '금액' && sv && <span className="mt-1 block text-[0.6875rem] text-ink3">₩{Number(sv).toLocaleString()}</span>}
        </>
      );

    case '날짜':
      return (
        <DateInput
          value={sv}
          restDaysOnly={isRestDayDateKey(field.key)}
          // 휴일근로는 사후 신청 — 오늘까지만, 사전 신청은 오늘부터
          {...restDayDateRange(field.key, nowLocalIso().slice(0, 10))}
          onChange={(e) => set({ [field.key]: e.target.value })}
          className={inp}
        />
      );

    case '시각':
      return <TimeFieldInput label={field.label} value={sv} placeholder={field.placeholder || '시각 선택'} onChange={(val) => set({ [field.key]: val })} inputClassName={inp} />;

    case '기간': {
      const start = sv;
      const end = (values[field.key + END_SUFFIX] as string) ?? '';
      return (
        <CalendarRangePicker
          start={start}
          end={end}
          onChange={(newStart, newEnd) => {
            const currentLeaveType = String(values['leaveType'] || '');
            const days = newStart && newEnd
              ? calculateLeaveDays({
                  leaveType: currentLeaveType,
                  startDate: newStart,
                  endDate: newEnd,
                })
              : 0;
            set({
              [field.key]: newStart,
              [field.key + END_SUFFIX]: newEnd,
              [field.key + DAYS_SUFFIX]: days,
            });
          }}
        />
      );
    }

    case '선택':
      return <SelectFieldEditor field={field} sv={sv} set={set} inp={inp} />;

    case '다중선택': {
      const picked = new Set(sv ? sv.split(',').filter(Boolean) : []);
      const toggle = (o: string) => {
        picked.has(o) ? picked.delete(o) : picked.add(o);
        set({ [field.key]: [...picked].join(',') });
      };
      return (
        <div className="flex flex-wrap gap-1.5">
          {field.options.map((o) => (
            <button key={o} type="button" onClick={() => toggle(o)} className={`rounded-lg border px-2.5 py-1 text-[0.71875rem] ${picked.has(o) ? 'border-teal bg-teal-soft text-teal' : 'border-border bg-panel-alt text-ink2'}`}>{o}</button>
          ))}
        </div>
      );
    }

    case '체크':
      return (
        <label className="flex items-center gap-2 text-[0.78125rem] text-ink">
          <input type="checkbox" checked={v === true} onChange={(e) => set({ [field.key]: e.target.checked })} />
          {field.placeholder || '예'}
        </label>
      );

    case '사용자':
      return (
        <UserFieldEditor
          field={field}
          value={sv}
          onChange={(val) => set({ [field.key]: val })}
          org={org}
        />
      );

    case '다중사용자':
      return <MultiUserFieldEditor field={field} value={sv} onChange={(val) => set({ [field.key]: val })} org={org} />;

    case '부서':
      return (
        <select value={sv} onChange={(e) => set({ [field.key]: e.target.value })} className={inp}>
          <option value="">선택</option>
          {(org?.depts ?? []).map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
        </select>
      );

    case '표': {
      return <TableFieldEditor field={field} v={v} set={set} allFormValues={values} />;
    }

    case '텍스트':
    default: {
      const isDaysField = field.key.endsWith('__days');
      if (isDaysField) {
        const daysVal = sv ? `${sv}일` : '—';
        return <input disabled value={daysVal} className={`${inp} opacity-70 bg-panel-alt`} />;
      }
      return (
        <AutoResizeTextarea
          value={sv}
          onChange={(val) => set({ [field.key]: val })}
          placeholder={field.placeholder}
          className={`${inp} resize-none leading-relaxed`}
          rows={1}
        />
      );
    }
  }
}
