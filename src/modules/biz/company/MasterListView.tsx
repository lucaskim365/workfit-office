import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Plus } from 'lucide-react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { Pill } from '@/shared/ui/Pill';
import { Field } from '@/shared/ui/form/Field';
import { TextField } from '@/shared/ui/form/TextField';
import { SelectField } from '@/shared/ui/form/SelectField';
import { SHORT_NAME_MAX, bizShortName, masterTree, moveMaster, nextOrder, siblingsOf, sortMasters, validateMasterName, validateShortName } from '@/domain/company/masters';
import { BizEmptyRow, BizListCard, bizTd, bizTh } from '../_biz';

export interface MasterRow {
  id: string;
  name: string;
  order: number;
  use: boolean;
  note: string;
  singlePerProject?: boolean;
  parentId?: string;
  shortName?: string;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/**
 * 기준정보 목록(기업분류·사업구분 공용) — 목록 + 추가·수정 창. 지우지 않고 '사용 안 함'.
 * 순서는 숫자를 직접 적지 않고 목록의 ▲▼ 로 옮긴다(10, 20, 30… 으로 다시 매김 — 겹치거나 틀린 값이 생기지 않게).
 * `withSingle` 이면 '프로젝트당' 칸(한 곳만 / 여러 곳)을 함께 다룬다(기업분류).
 * `withShort` 이면 '짧은 이름' 칸(4글자까지, 좁은 자리에 쓰는 이름)을 함께 다룬다(사업구분).
 * `withChildren` 이면 두 단계로 다룬다(사업구분 — 부처협업 아래 K방산처럼). 맨 위 줄에 [하위 추가], 순서는 같은 상위 안에서 옮긴다.
 */
export function MasterListView<T extends MasterRow>({
  head,
  label,
  rows,
  isLoading,
  canEdit,
  withSingle = false,
  withChildren = false,
  withShort = false,
  newRow,
  onSave,
}: {
  head: ReactNode;
  label: string;
  rows: T[];
  isLoading: boolean;
  canEdit: boolean;
  withSingle?: boolean;
  withChildren?: boolean;
  withShort?: boolean;
  newRow: (order: number, parentId: string) => T;
  onSave: (input: { item: T; isNew: boolean }) => Promise<unknown>;
}) {
  const [editing, setEditing] = useState<{ item: T; isNew: boolean } | null>(null);
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState('');
  const list = withChildren ? masterTree(rows) : sortMasters(rows);
  /** 순서 옮기기·새 순서 번호는 같은 상위 안에서 */
  const peers = (r: Pick<T, 'parentId'>) => (withChildren ? siblingsOf(rows, r.parentId ?? '') : rows);
  const cols = ['No.', `${label} 이름`, ...(withShort ? ['짧은 이름'] : []), ...(withSingle ? ['프로젝트당'] : []), ...(canEdit ? ['순서'] : []), '메모', '사용', ...(canEdit ? ['관리'] : [])];

  /** ▲▼ — 이웃과 자리를 바꾸고 순서가 바뀐 항목만 저장 */
  const move = async (id: string, dir: -1 | 1) => {
    const me = rows.find((r) => r.id === id);
    const changes = me ? moveMaster(peers(me), id, dir) : [];
    if (!changes.length) return;
    setMoving(true);
    setMoveError('');
    try {
      for (const c of changes) {
        const item = rows.find((r) => r.id === c.id);
        if (item) await onSave({ item: { ...item, order: c.order }, isNew: false });
      }
    } catch {
      setMoveError('순서를 저장하지 못했습니다. 잠시 뒤 다시 시도하세요.');
    } finally {
      setMoving(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {head}
      <BizListCard
        title={`${label} 목록`}
        count={`사용 ${rows.filter((r) => r.use).length} · 사용 안 함 ${rows.filter((r) => !r.use).length}`}
        actions={canEdit && <Button size="sm" variant="accent" onClick={() => setEditing({ item: newRow(nextOrder(peers({ parentId: '' } as Pick<T, 'parentId'>)), ''), isNew: true })}><Plus size={12} /> {label} 추가</Button>}
      >
        {moveError && <p className="border-t border-border bg-danger/10 px-3 py-2 text-[0.75rem] font-semibold text-danger">{moveError}</p>}
        <table className="w-full border-collapse text-left">
          <thead>
            <tr>{cols.map((h, i) => <th key={h} className={`${bizTh} ${i === 0 || ['프로젝트당', '순서', '사용', '관리'].includes(h) ? 'text-center' : ''}`}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {isLoading && <BizEmptyRow colSpan={cols.length}>불러오는 중…</BizEmptyRow>}
            {!isLoading && list.length === 0 && <BizEmptyRow colSpan={cols.length}>등록된 {label}이 없습니다.</BizEmptyRow>}
            {list.map((r, i) => (
              <tr key={r.id} className={r.use ? '' : '[&_td]:opacity-60'}>
                <td className={`${bizTd} text-center text-ink3`}>{i + 1}</td>
                <td className={`${bizTd} font-medium text-ink`}>
                  {withChildren && r.parentId ? <span className="pl-5 font-normal text-ink2"><span className="mr-1.5 text-ink3" aria-hidden>└</span>{r.name}</span> : r.name}
                </td>
                {/* 짧은 이름 — 따로 적지 않은 것은 이름 앞 4글자(옅게) */}
                {withShort && <td className={`${bizTd} ${r.shortName ? 'text-ink' : 'text-ink3'}`}>{bizShortName(r)}</td>}
                {withSingle && (
                  <td className={`${bizTd} text-center`}>
                    <Pill tone={r.singlePerProject ? 'info' : 'mute'}>{r.singlePerProject ? '한 곳만' : '여러 곳'}</Pill>
                  </td>
                )}
                {canEdit && (
                  <td className={`${bizTd} text-center`}>
                    <span className="inline-flex gap-0.5">
                      <button type="button" title="위로" aria-label={`${r.name} 위로`} disabled={moving || !moveMaster(peers(r), r.id, -1).length} onClick={() => move(r.id, -1)} className="grid h-6 w-6 place-items-center rounded border border-border text-ink2 hover:bg-panel-alt disabled:opacity-30">
                        <ChevronUp size={13} />
                      </button>
                      <button type="button" title="아래로" aria-label={`${r.name} 아래로`} disabled={moving || !moveMaster(peers(r), r.id, 1).length} onClick={() => move(r.id, 1)} className="grid h-6 w-6 place-items-center rounded border border-border text-ink2 hover:bg-panel-alt disabled:opacity-30">
                        <ChevronDown size={13} />
                      </button>
                    </span>
                  </td>
                )}
                <td className={`${bizTd} text-ink3`}>{r.note || '-'}</td>
                <td className={`${bizTd} text-center`}><Pill tone={r.use ? 'ok' : 'mute'}>{r.use ? '사용' : '사용 안 함'}</Pill></td>
                {canEdit && (
                  <td className={`${bizTd} text-center`}>
                    <span className="inline-flex gap-1">
                      <Button size="sm" onClick={() => setEditing({ item: r, isNew: false })}>수정</Button>
                      {withChildren && !r.parentId && (
                        <Button size="sm" title={`${r.name} 아래에 하위 ${label} 추가`} onClick={() => setEditing({ item: newRow(nextOrder(siblingsOf(rows, r.id)), r.id), isNew: true })}>
                          <Plus size={12} /> 하위
                        </Button>
                      )}
                    </span>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </BizListCard>

      {editing && (
        <MasterForm
          key={editing.item.id}
          label={label}
          initial={editing.item}
          isNew={editing.isNew}
          all={rows}
          withSingle={withSingle}
          withShort={withShort}
          onClose={() => setEditing(null)}
          onSave={async (item) => { await onSave({ item, isNew: editing.isNew }); setEditing(null); }}
        />
      )}
    </div>
  );
}

function MasterForm<T extends MasterRow>({
  label,
  initial,
  isNew,
  all,
  withSingle,
  withShort,
  onClose,
  onSave,
}: {
  label: string;
  initial: T;
  isNew: boolean;
  all: T[];
  withSingle: boolean;
  withShort: boolean;
  onClose: () => void;
  onSave: (item: T) => Promise<void>;
}) {
  const [form, setForm] = useState<T>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof T>(k: K, v: T[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    const errs = validateMasterName(form.name, all, label, isNew ? undefined : form.id);
    if (!errs.length && withShort) errs.push(...validateShortName(form, all, form.id));
    setErrors(errs);
    if (errs.length) return;
    setSaving(true);
    try {
      await onSave({ ...form, note: form.note.trim(), ...(withShort ? { shortName: (form.shortName ?? '').trim() } : {}) });
    } catch {
      setErrors(['저장하지 못했습니다. 잠시 뒤 다시 시도하세요.']);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`${form.parentId ? '하위 ' : ''}${label} ${isNew ? '추가' : '수정'}`}
      width={520}
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button variant="primary" onClick={submit} disabled={saving}>{saving ? '저장 중…' : '저장'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <div className="col-span-2">
          <Field label={`${label} 이름`} required>
            <TextField value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={64} className="w-full" autoFocus />
          </Field>
        </div>
        {withShort && (
          <div className="col-span-2">
            <Field label="짧은 이름">
              <TextField value={form.shortName ?? ''} onChange={(e) => set('shortName', e.target.value as T['shortName'])} maxLength={SHORT_NAME_MAX} placeholder={form.name.trim() ? `비우면 ${bizShortName({ name: form.name })}` : `${SHORT_NAME_MAX}글자까지`} className="w-full" />
            </Field>
            <p className="mt-1 text-[0.6875rem] text-ink3">메신저 과제방 이름 앞 표식처럼 좁은 자리에 쓰는 이름입니다. {SHORT_NAME_MAX}글자까지, 비우면 이름 앞 {SHORT_NAME_MAX}글자를 씁니다.</p>
          </div>
        )}
        {withSingle && (
          <div className="col-span-2">
            <Field label="프로젝트당">
              <SelectField
                value={form.singlePerProject ? 'one' : 'many'}
                onChange={(e) => set('singlePerProject', (e.target.value === 'one') as T['singlePerProject'])}
                options={[{ value: 'one', label: '한 곳만' }, { value: 'many', label: '여러 곳' }]}
              />
            </Field>
          </div>
        )}
        {form.parentId && (
          <div className="col-span-2">
            <Field label={`상위 ${label}`}>
              <TextField value={all.find((r) => r.id === form.parentId)?.name ?? ''} readOnly className="w-full" />
            </Field>
          </div>
        )}
        <Field label="사용 여부">
          <SelectField value={form.use ? 'Y' : 'N'} onChange={(e) => set('use', e.target.value === 'Y')} options={[{ value: 'Y', label: '사용' }, { value: 'N', label: '사용 안 함' }]} />
        </Field>
        <div className="col-span-2">
          <Field label="메모">
            <TextField value={form.note} onChange={(e) => set('note', e.target.value)} maxLength={200} className="w-full" />
          </Field>
        </div>
      </div>
      {errors.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1 rounded-lg bg-danger/10 px-3 py-2 text-[0.71875rem] font-semibold text-danger">
          {errors.map((m) => <li key={m}>{m}</li>)}
        </ul>
      )}
    </Modal>
  );
}
