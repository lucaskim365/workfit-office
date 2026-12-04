import { useMemo, useState } from 'react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { Field } from '@/shared/ui/form/Field';
import { TextField } from '@/shared/ui/form/TextField';
import { SelectField } from '@/shared/ui/form/SelectField';
import {
  BUILD_STATUSES,
  BUILD_STATUS_LABEL,
  validateBuildSchedule,
  type BuildSchedule,
  type BuildStatus,
} from '@/domain/buildSchedule/schema';

interface Opt { id: string; name: string; use: boolean }

const area = 'w-full resize-y rounded-md border border-border-hi bg-panel px-3 py-2 text-[13px] text-ink outline-none transition-colors placeholder:text-ink3 focus:border-teal';

/** 고르기 목록 — 사용 중인 것 + (사용 안 함이어도) 지금 고른 값. */
const pickable = (xs: Opt[], current: string) => xs.filter((x) => x.use || x.id === current);

/** 회사 검색 고르기 — 이름을 적거나 목록에서 고르면 ID로 바꾼다. */
function CompanyPicker({ listId, value, companies, onChange, invalid }: {
  listId: string;
  value: string;
  companies: Opt[];
  onChange: (id: string) => void;
  invalid?: boolean;
}) {
  const options = pickable(companies, value);
  const [textValue, setText] = useState(() => companies.find((c) => c.id === value)?.name ?? '');
  return (
    <>
      <TextField
        list={listId}
        value={textValue}
        invalid={invalid}
        placeholder="기업 이름을 입력해 고르세요"
        className="w-full"
        onChange={(e) => {
          const t = e.target.value;
          setText(t);
          const hit = options.find((c) => c.name === t.trim());
          onChange(hit ? hit.id : '');
        }}
      />
      <datalist id={listId}>
        {options.map((c) => <option key={c.id} value={c.name} />)}
      </datalist>
    </>
  );
}

export function BuildScheduleFormModal({ initial, isNew, categories, companies, onSave, onRemove, onClose }: {
  initial: BuildSchedule;
  isNew: boolean;
  categories: Opt[];
  companies: Opt[];
  onSave: (s: BuildSchedule) => Promise<unknown>;
  onRemove: (id: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [form, setForm] = useState(initial);
  const [errs, setErrs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof BuildSchedule>(k: K, v: BuildSchedule[K]) => setForm((f) => ({ ...f, [k]: v }));
  const catOptions = useMemo(
    () => [{ value: '', label: '사업구분 선택' }, ...pickable(categories, initial.bizCategoryId).map((c) => ({ value: c.id, label: c.name }))],
    [categories, initial.bizCategoryId],
  );

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      onClose();
    } catch {
      setErrs(['저장하지 못했습니다. 잠시 뒤 다시 해 주세요.']);
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    const e = validateBuildSchedule(form);
    setErrs(e);
    if (e.length === 0) void run(() => onSave(form));
  };
  const remove = () => {
    if (window.confirm('이 일정을 삭제할까요?')) void run(() => onRemove(form.id));
  };
  const bad = (msg: string) => errs.includes(msg);

  return (
    <Modal
      open
      onClose={onClose}
      width={640}
      title={isNew ? '구축 일정 추가' : '구축 일정 수정'}
      footer={(
        <div className="flex w-full items-center gap-2">
          {!isNew && <Button onClick={remove} disabled={busy}>삭제</Button>}
          <span className="flex-1 text-right text-[12px] font-bold text-danger" role="alert">{errs[0]}</span>
          <Button onClick={onClose}>취소</Button>
          <Button variant="primary" onClick={save} disabled={busy}>저장</Button>
        </div>
      )}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="사업구분">
          <SelectField value={form.bizCategoryId} options={catOptions} invalid={bad('사업구분을 고르세요.')} onChange={(e) => set('bizCategoryId', e.target.value)} />
        </Field>
        <Field label="상태">
          <SelectField
            value={form.status}
            options={BUILD_STATUSES.map((s) => ({ value: s, label: BUILD_STATUS_LABEL[s] }))}
            onChange={(e) => set('status', e.target.value as BuildStatus)}
          />
        </Field>
        <Field label="도입기업">
          <CompanyPicker listId="build-client" value={form.clientCompanyId} companies={companies} invalid={bad('도입기업을 고르세요.')} onChange={(id) => set('clientCompanyId', id)} />
        </Field>
        <Field label="발주처">
          <CompanyPicker listId="build-vendor" value={form.vendorCompanyId} companies={companies} invalid={bad('발주처를 고르세요.')} onChange={(id) => set('vendorCompanyId', id)} />
        </Field>
        <Field label="시작일">
          <TextField type="date" className="w-full" value={form.startDate} invalid={bad('시작일을 입력하세요.')} onChange={(e) => set('startDate', e.target.value)} />
        </Field>
        <Field label="종료일">
          <TextField type="date" className="w-full" value={form.endDate} invalid={bad('종료일을 입력하세요.') || bad('종료일이 시작일보다 앞섭니다.')} onChange={(e) => set('endDate', e.target.value)} />
        </Field>
        <div className="col-span-2">
          <Field label="구축 내용">
            <textarea value={form.content} rows={4} maxLength={2000} className={area} placeholder="구축할 설비·장비와 작업 내용" onChange={(e) => set('content', e.target.value)} />
          </Field>
        </div>
        <div className="col-span-2">
          <Field label="비고">
            <textarea value={form.note} rows={2} maxLength={1000} className={area} onChange={(e) => set('note', e.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
