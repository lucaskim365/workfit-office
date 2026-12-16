import { useMemo, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { FilterBar, FilterField, Select, TextInput, type Option } from '@/shared/ui/FilterBar';
import { useHolidays, useHolidayYearStatuses, useSyncPublicHolidays } from '@/features/holiday/useHolidays';
import { UnpublishedYearNotice } from '@/features/holiday/UnpublishedYearNotice';
import { isCutOver } from '@/domain/holiday/publicHoliday';
import { HOLIDAY_TYPE_LABELS } from '@/domain/holiday/schema';
import { SYNC_FAILED } from '@/data/holiday/holidaySync.gateway';
import { usePermission } from '@/features/auth/usePermission';

/** 전환 전(예전 표) 연도 범위 — 예전 화면과 같다 */
const LEGACY_YEARS = ['2025', '2026', '2027'];

const TYPE_OPTIONS: Option[] = [
  { value: 'all', label: '전체 구분' },
  { value: 'legal', label: '법정 공휴일' },
  { value: 'substitute', label: '대체 공휴일' },
  { value: 'company', label: '회사 지정 휴일' },
  { value: 'special', label: '임시 공휴일' },
];

const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
const KST_MS = 9 * 60 * 60 * 1000;

/** 한국 시간 기준 올해 */
function kstYear(): string {
  return String(new Date(Date.now() + KST_MS).getUTCFullYear());
}

/** ISO 시각 → 한국 시간 YYYY-MM-DD HH:mm */
function kstStamp(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  return new Date(t + KST_MS).toISOString().slice(0, 16).replace('T', ' ');
}

export default function HolidayScreen() {
  const { canAction } = usePermission();
  const canSync = canAction('S_BASE_HOLIDAY', 'update');

  const thisYear = kstYear();
  const [year, setYear] = useState(thisYear);
  const [typeFilter, setTypeFilter] = useState('all');
  const [keyword, setKeyword] = useState('');
  const [syncError, setSyncError] = useState('');

  const { data: holidays = [], isLoading } = useHolidays(year);
  const { data: statuses = [] } = useHolidayYearStatuses();
  const syncHolidays = useSyncPublicHolidays();
  const cutOver = isCutOver(statuses);

  const yearOptions = useMemo<Option[]>(() => {
    const years = cutOver
      ? [...new Set([...statuses.map((s) => s.year), thisYear, String(Number(thisYear) + 1)])].sort()
      : LEGACY_YEARS;
    return [
      { value: 'all', label: '전체 년도' },
      ...years.map((y) => ({ value: y, label: y === thisYear ? `${y}년 (금년)` : `${y}년` })),
    ];
  }, [cutOver, statuses, thisYear]);

  const syncedAt = cutOver && year !== 'all' ? statuses.find((s) => s.year === year)?.syncedAt : undefined;

  // 필터링된 공휴일 목록
  const filtered = useMemo(() => {
    let list = holidays;
    if (typeFilter !== 'all') {
      list = list.filter((h) => h.type === typeFilter);
    }
    const q = keyword.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (h) =>
          h.name.toLowerCase().includes(q) ||
          h.date.includes(q) ||
          (h.memo && h.memo.toLowerCase().includes(q)),
      );
    }
    return list;
  }, [holidays, typeFilter, keyword]);

  const handleSync = async () => {
    setSyncError('');
    try {
      await syncHolidays.mutateAsync(year !== 'all' ? year : undefined);
    } catch {
      setSyncError(SYNC_FAILED);
    }
  };

  const handleExportCsv = () => {
    const headers = ['날짜', '요일', '휴일명', '구분', '유급여부', '비고'];
    const rows = filtered.map((h) => {
      const d = new Date(`${h.date}T00:00:00`);
      const dayName = DAY_NAMES[d.getDay()] || '';
      return [
        h.date,
        dayName,
        `"${h.name.replace(/"/g, '""')}"`,
        HOLIDAY_TYPE_LABELS[h.type],
        h.isPaid ? '유급' : '무급',
        `"${(h.memo || '').replace(/"/g, '""')}"`,
      ];
    });
    const csvContent = '﻿' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `공휴일목록_${year !== 'all' ? year : '전체'}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="flex flex-col gap-4 max-w-7xl mx-auto pb-16">
      {/* ── 화면 헤더 ── */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-ink">공휴일 관리</h1>
          <p className="mt-0.5 text-xs text-ink3">
            회사·운영 / 공휴일 관리 · 법정공휴일과 대체공휴일을 확인합니다. 근태·휴가 계산에 그대로 쓰입니다.
          </p>
        </div>

        {/* 상단 버튼 모음 */}
        <div className="flex flex-col items-end gap-1">
          <div className="flex items-center gap-2">
            {syncedAt && <span className="text-[0.71875rem] text-ink3">마지막 동기화: {kstStamp(syncedAt)}</span>}
            <Button size="sm" variant="secondary" onClick={handleExportCsv}>
              <span className="flex items-center gap-1.5"><Download size={14} /> CSV 다운로드</span>
            </Button>
            {canSync && (
              <Button size="sm" variant="secondary" onClick={handleSync} disabled={syncHolidays.isPending}>
                <span className="flex items-center gap-1.5 text-teal">
                  <RefreshCw size={14} className={syncHolidays.isPending ? 'animate-spin' : ''} />
                  {syncHolidays.isPending ? '동기화 중...' : '지금 동기화'}
                </span>
              </Button>
            )}
          </div>
          {syncError && <span className="text-[0.71875rem] text-danger">{syncError}</span>}
        </div>
      </div>

      {/* ── 검색 및 필터 툴바 ── */}
      <FilterBar onSearch={() => {}}>
        <FilterField label="조회 년도">
          <Select value={year} onChange={(v) => setYear(v)} options={yearOptions} width={130} />
        </FilterField>
        <FilterField label="휴일 구분">
          <Select
            value={typeFilter}
            onChange={(v) => setTypeFilter(v)}
            options={TYPE_OPTIONS}
            width={130}
          />
        </FilterField>
        <FilterField label="검색어">
          <TextInput
            value={keyword}
            onChange={(v) => setKeyword(v)}
            placeholder="휴일명, 메모 검색..."
            width={180}
          />
        </FilterField>
      </FilterBar>

      {year !== 'all' && <UnpublishedYearNotice years={[year]} />}

      {/* ── 공휴일 목록 테이블 ── */}
      <Card
        title={`${year !== 'all' ? year + '년 ' : ''}공휴일 목록`}
        action={
          <span className="text-xs text-ink3">
            법정공휴일: {holidays.filter((h) => h.type === 'legal').length}일 ·
            대체공휴일: {holidays.filter((h) => h.type === 'substitute').length}일
          </span>
        }
        bodyClassName="p-0"
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[0.75rem]">
            <thead>
              <tr className="border-b border-border bg-panel-alt/50 text-[0.6875rem] font-extrabold text-ink3 uppercase">
                <th className="py-3 px-4 w-36">날짜 (요일)</th>
                <th className="py-3 px-4 min-w-[9.375rem]">휴일 명칭</th>
                <th className="py-3 px-3 w-32 text-center">구분</th>
                <th className="py-3 px-3 w-24 text-center">유급 여부</th>
                <th className="py-3 px-4 min-w-[12.5rem]">비고 / 설명</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((h) => {
                const dateObj = new Date(`${h.date}T00:00:00`);
                const dayNum = dateObj.getDay();
                const dayName = DAY_NAMES[dayNum] || '';
                const isSunday = dayNum === 0;
                const isSaturday = dayNum === 6;

                return (
                  <tr key={h.id} className="hover:bg-panel-alt/30 transition-colors">
                    {/* 날짜 & 요일 */}
                    <td className="py-3 px-4 font-mono">
                      <span className="font-bold text-ink">{h.date}</span>
                      <span
                        className={`ml-1.5 font-bold text-[0.6875rem] ${
                          isSunday
                            ? 'text-rose-500'
                            : isSaturday
                            ? 'text-blue-500'
                            : 'text-ink3'
                        }`}
                      >
                        ({dayName})
                      </span>
                    </td>

                    {/* 휴일 명칭 */}
                    <td className="py-3 px-4">
                      <span className="font-bold text-ink text-[0.78125rem]">{h.name}</span>
                    </td>

                    {/* 구분 배지 */}
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[0.65625rem] font-bold ${
                          h.type === 'legal'
                            ? 'bg-rose-500/10 text-rose-600 border border-rose-500/20'
                            : h.type === 'substitute'
                            ? 'bg-amber-500/10 text-amber-600 border border-amber-500/20'
                            : h.type === 'company'
                            ? 'bg-teal-soft text-teal border border-teal/20'
                            : 'bg-blue-500/10 text-blue-600 border border-blue-500/20'
                        }`}
                      >
                        {HOLIDAY_TYPE_LABELS[h.type]}
                      </span>
                    </td>

                    {/* 유급 여부 */}
                    <td className="py-3 px-3 text-center font-bold">
                      {h.isPaid ? (
                        <span className="text-teal">유급</span>
                      ) : (
                        <span className="text-ink3">무급</span>
                      )}
                    </td>

                    {/* 비고 */}
                    <td className="py-3 px-4 text-ink3 text-[0.71875rem]">
                      {h.memo || '—'}
                    </td>
                  </tr>
                );
              })}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-ink3">
                    {isLoading ? '공휴일 데이터를 불러오는 중...' : '공휴일 정보가 없습니다.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
