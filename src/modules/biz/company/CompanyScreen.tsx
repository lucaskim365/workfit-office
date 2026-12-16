import { useMemo, useState } from 'react';
import { Plus, RotateCcw, Search } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { Pill } from '@/shared/ui/Pill';
import { TextField } from '@/shared/ui/form/TextField';
import { SelectField } from '@/shared/ui/form/SelectField';
import { useAuth } from '@/app/auth/AuthProvider';
import { usePermission } from '@/features/auth/usePermission';
import { bizNoDigits, formatBizNo, type Company } from '@/domain/company/schema';
import { useBankNames, useCompanies, useCompanyAccounts } from '@/features/company/useCompanies';
import { BizEmptyRow, BizFilter, BizHead, BizListCard, BizPager, bizTd, bizTh } from '../_biz';
import { CompanyFormModal } from './CompanyFormModal';
import { CompanyDetailModal } from './CompanyDetailModal';

const EMPTY = { use: '', q: '' };

/** 사업관리 › 기업 정보 — 도입·매입을 가리지 않는 기업 목록·등록·수정, 기업별 계좌. */
export default function CompanyScreen() {
  const { canAction } = usePermission();
  const canCreate = canAction('S_BIZ_VENDOR', 'create');
  const canUpdate = canAction('S_BIZ_VENDOR', 'update');
  const { user } = useAuth();

  const { data: companies = [], isLoading } = useCompanies();
  const { data: accounts = [] } = useCompanyAccounts();
  const bankNames = useBankNames();

  const [draft, setDraft] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const accountsOf = useMemo(() => {
    const m = new Map<string, typeof accounts>();
    for (const a of accounts) m.set(a.companyId, [...(m.get(a.companyId) ?? []), a]);
    return m;
  }, [accounts]);

  const rows = useMemo(() => {
    const kw = applied.q.trim().toLowerCase();
    const kwDigits = bizNoDigits(applied.q);
    return companies
      .filter((c) => !applied.use || (applied.use === 'Y') === c.use)
      .filter((c) => !kw || c.name.toLowerCase().includes(kw) || (kwDigits.length >= 3 && c.bizNo.includes(kwDigits)))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [companies, applied]);

  const pageRows = rows.slice((page - 1) * pageSize, page * pageSize);
  const search = () => { setApplied(draft); setPage(1); };
  const reset = () => { setDraft(EMPTY); setApplied(EMPTY); setPage(1); };

  const [detailId, setDetailId] = useState<string | null>(null);
  const [form, setForm] = useState<{ company: Company | null } | null>(null);
  const detail = companies.find((c) => c.id === detailId) ?? null;

  const defaultAccount = (id: string) => {
    const a = accountsOf.get(id)?.find((x) => x.use && x.isDefault);
    if (!a) return <span className="text-ink3">-</span>;
    const more = (accountsOf.get(id) ?? []).filter((x) => x.use).length - 1;
    return (
      <div className="flex items-center gap-2">
        <span className="rounded bg-panel-alt px-1.5 py-0.5 text-[0.6875rem] font-medium text-ink2">{bankNames.get(a.bankCode) ?? '-'}</span>
        <span className="font-mono text-ink">{a.accountNo}</span>
        {more > 0 && <span className="text-[0.6875rem] text-ink3">외 {more}개</span>}
      </div>
    );
  };
  const inUse = companies.filter((c) => c.use).length;

  return (
    <div className="flex min-w-0 flex-col">
      <BizHead group="기업" title="기업 정보" desc="도입기업·매입기업 등 거래하는 기업의 사업자 정보와 계좌를 관리합니다." />

      <BizListCard
        title="기업 목록"
        count={
          <span className="flex items-center gap-3">
            <span>총 {rows.length}개 기업</span>
            <span className="text-ink3">사용 {inUse} · 사용 안 함 {companies.length - inUse}</span>
          </span>
        }
        toolbar={
          <>
            <BizFilter label="사용 여부" width="w-28">
              <SelectField value={draft.use} onChange={(e) => setDraft({ ...draft, use: e.target.value })} options={[{ value: '', label: '전체' }, { value: 'Y', label: '사용' }, { value: 'N', label: '사용 안 함' }]} />
            </BizFilter>
            <BizFilter label="검색" width="w-64">
              <TextField
                value={draft.q}
                onChange={(e) => setDraft({ ...draft, q: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && search()}
                placeholder="기업명 또는 사업자등록번호"
                className="w-full"
              />
            </BizFilter>
            <Button size="sm" variant="primary" onClick={search}><Search size={13} /> 검색</Button>
            <Button size="sm" onClick={reset}><RotateCcw size={13} /> 초기화</Button>
          </>
        }
        actions={canCreate && <Button size="sm" variant="accent" onClick={() => setForm({ company: null })}><Plus size={13} /> 신규 등록</Button>}
        footer={<BizPager total={rows.length} page={page} pageSize={pageSize} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} />}
      >
        <table className="w-full border-collapse text-left">
          <thead>
            <tr>
              {['No.', '기업명', '사업자등록번호', '대표자', '대표번호', '기본 계좌', '사용', '관리'].map((h, i) => (
                <th key={h} className={`${bizTh} ${i === 0 || i >= 6 ? 'text-center' : ''}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading && <BizEmptyRow colSpan={8}>불러오는 중…</BizEmptyRow>}
            {!isLoading && rows.length === 0 && <BizEmptyRow colSpan={8}>{companies.length ? '검색 조건에 맞는 기업이 없습니다.' : '등록된 기업이 없습니다.'}</BizEmptyRow>}
            {pageRows.map((c, i) => (
              <tr key={c.id} onClick={() => setDetailId(c.id)} className={`cursor-pointer transition-colors hover:bg-panel-alt/60 ${c.use ? '' : 'text-ink3 [&_td]:opacity-60'}`}>
                <td className={`${bizTd} text-center text-ink3`}>{(page - 1) * pageSize + i + 1}</td>
                <td className={`${bizTd} font-medium text-ink`}>{c.name}</td>
                <td className={`${bizTd} font-mono text-ink2`}>{formatBizNo(c.bizNo) || '-'}</td>
                <td className={`${bizTd} text-ink2`}>{c.ceoName || '-'}</td>
                <td className={`${bizTd} text-ink2`}>{c.phone || '-'}</td>
                <td className={bizTd}>{defaultAccount(c.id)}</td>
                <td className={`${bizTd} text-center`}><Pill tone={c.use ? 'ok' : 'mute'}>{c.use ? '사용' : '사용 안 함'}</Pill></td>
                <td className={`${bizTd} text-center`} onClick={(e) => e.stopPropagation()}>
                  {canUpdate ? (
                    <Button size="sm" onClick={() => setForm({ company: c })}>수정</Button>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setDetailId(c.id)}>보기</Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </BizListCard>

      {detail && !form && (
        <CompanyDetailModal
          company={detail}
          accounts={accountsOf.get(detail.id) ?? []}
          canEdit={canUpdate}
          onEdit={() => setForm({ company: detail })}
          onClose={() => setDetailId(null)}
        />
      )}
      {form && (
        <CompanyFormModal
          key={form.company?.id ?? 'new'}
          company={form.company}
          accounts={form.company ? (accountsOf.get(form.company.id) ?? []) : []}
          allCompanies={companies}
          actorId={user?.id ?? ''}
          onClose={() => setForm(null)}
          onSaved={(c) => { setForm(null); setDetailId(c.id); }}
          onOpenCompany={(id) => { setForm(null); setDetailId(id); }}
        />
      )}
    </div>
  );
}
