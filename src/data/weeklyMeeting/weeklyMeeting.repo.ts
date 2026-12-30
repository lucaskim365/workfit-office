import { createCrudBackend, Query } from '@/data/_backend/crudBackend';
import { approvalDocRepo } from '@/data/approvalDoc/approvalDoc.repo';
import { notificationRepo } from '@/data/notification/notification.repo';
import type { ApprovalStep } from '@/domain/approvalDoc/schema';
import { SHEET_GENERATED_KEY, SHEET_OWN_KEY } from '@/domain/approvalForm/sheet/ownSheet';
import { SHEET_VALUES_KEY, SHEET_VERSION_KEY } from '@/domain/approvalForm/sheet/approvalSheet';
import { versionKey } from '@/domain/approvalForm/sheetVersion';
import { serializeSheet, type Sheet } from '@/lib/sheet/core';
import {
  weekRangeText,
  weeklyLogSchema,
  weeklyReportId,
  weeklyReportSchema,
  weeklyTeamSchema,
  weeklySheetId,
  weeklySheetSchema,
  type WeeklyLog,
  type WeeklyReport,
  type WeeklyTeam,
  type WeeklySheet,
} from '@/domain/weeklyMeeting/engine';
import { nowLocalIso } from '@/shared/lib/datetime';

/**
 * 주간 회의 저장소.
 * - weeklyMeetingSheets: 주 × 부서마다 문서 하나(`WM-YYYYMMDD-부서`) — 팀 표를 따로 저장해 서로 덮어쓰지 않는다
 * - weeklyMeetingReports: 주마다 문서 하나(`WR-YYYYMMDD`) — 그 주를 올린 결재 문서
 * - weeklyMeetingLogs: 팀 표를 저장할 때마다 한 줄 — 누가·언제·무엇을 저장했는지(화면에는 없고 DB 에서만 본다)
 * - weeklyMeetingTeams: 팀 설정(회의에서 부르는 이름·순서·발표자) — 부서마다 문서 하나($id = 부서 id)
 * 결재 문서는 새로 만들기만 한다(기존 결재 문서·서식은 건드리지 않는다).
 */
const sheets = createCrudBackend<WeeklySheet>({
  coll: 'weeklyMeetingSheets',
  parse: (raw) => {
    const p = weeklySheetSchema.safeParse(raw);
    return p.success ? p.data : null;
  },
  idOf: (x) => x.id,
  seed: [],
  // 문서 번호는 $id 로만 둔다(읽을 때 $id 가 id 로 채워진다)
  stripFields: ['id'],
});

const reports = createCrudBackend<WeeklyReport>({
  coll: 'weeklyMeetingReports',
  parse: (raw) => {
    const p = weeklyReportSchema.safeParse(raw);
    return p.success ? p.data : null;
  },
  idOf: (x) => x.id,
  seed: [],
  // 문서 번호는 $id 로만 둔다(읽을 때 $id 가 id 로 채워진다)
  stripFields: ['id'],
});

const logs = createCrudBackend<WeeklyLog>({
  coll: 'weeklyMeetingLogs',
  parse: (raw) => {
    const p = weeklyLogSchema.safeParse(raw);
    return p.success ? p.data : null;
  },
  idOf: (x) => x.id,
  seed: [],
  stripFields: ['id'],
});

const teams = createCrudBackend<WeeklyTeam>({
  coll: 'weeklyMeetingTeams',
  parse: (raw) => {
    const p = weeklyTeamSchema.safeParse(raw);
    return p.success ? p.data : null;
  },
  idOf: (x) => x.id,
  seed: [],
  stripFields: ['id'],
});

/** 저장 기록의 문서 번호 — 시각 + 임의 글자(같은 순간의 저장끼리 겹치지 않게) */
const logId = () => `WL-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** 결재 문서의 문서 종류 — 문서 머리의 큰 제목으로도 보인다(같은 코드의 서식은 없다. 문서가 자기 시트를 들고 있어 서식 없이 그려진다) */
export const WEEKLY_REPORT_DOC_TYPE = '주간업무보고';

/** 다른 사람이 그사이 같은 표를 저장했다 — 화면이 덮어쓸지 묻는다 */
export class WeeklySheetConflictError extends Error {
  constructor(readonly latest: WeeklySheet) {
    super(`${latest.updatedByName || '다른 사람'} 님이 그사이 이 표를 저장했습니다.`);
  }
}

/**
 * 결재 올리기가 도중에 멈췄다 — 문서는 이미 만들어져 있다.
 * stage: 'submit' 상신 실패(임시저장함에 남음) · 'approve' 승인 실패(결재 대기함에 남음) · 'record' 문서는 결재 완료, 주간 회의 화면의 기록만 실패
 */
export class WeeklyReportPartialError extends Error {
  constructor(
    readonly docId: string,
    readonly stage: 'submit' | 'approve' | 'record',
    cause: unknown,
  ) {
    super((cause as Error)?.message || String(cause));
  }
}

export interface Actor {
  id: string;
  name: string;
}

const step = (seq: number, kind: ApprovalStep['kind'], approverId: string): ApprovalStep => ({
  seq,
  parallelGroup: null,
  executionType: 'sequential',
  kind,
  approverId,
  delegatedFromId: null,
  decision: '대기',
  decidedAt: null,
  comment: '',
});

export const weeklyMeetingRepo = {
  /** 팀 설정(정해 둔 팀만) */
  async listTeams(): Promise<WeeklyTeam[]> {
    return teams.loadAll();
  },

  /** 팀 설정을 한꺼번에 저장한다 */
  async saveTeams(rows: readonly Pick<WeeklyTeam, 'deptId' | 'label' | 'order' | 'reporterId'>[], actor: Actor): Promise<void> {
    const at = nowLocalIso();
    for (const r of rows) await teams.save({ id: r.deptId, deptId: r.deptId, label: r.label.trim(), order: r.order ?? null, reporterId: r.reporterId, updatedBy: actor.id, updatedAt: at });
  },

  /** 그 주의 팀 표들 */
  async listSheets(weekStart: string): Promise<WeeklySheet[]> {
    return (await sheets.loadWithQueries([Query.equal('weekStart', weekStart)])).filter((s) => s.weekStart === weekStart);
  },

  /**
   * 팀 표 저장. baseUpdatedAt: 고치기 시작할 때 본 저장 시각(처음 쓰는 표면 '').
   * 그사이 다른 사람이 저장했으면 WeeklySheetConflictError — force 면 그대로 덮어쓴다.
   */
  async saveSheet(
    input: { weekStart: string; deptId: string; deptName: string; sheet: Sheet; baseUpdatedAt: string; force?: boolean },
    actor: Actor,
  ): Promise<WeeklySheet> {
    const id = weeklySheetId(input.weekStart, input.deptId);
    if (!input.force) {
      // 부서로 찾는다 — 문서 번호가 길거나 한글이면 저장소가 다른 번호로 바꿔 저장해 id 로는 못 찾는다
      const latest = (await this.listSheets(input.weekStart)).find((s) => s.deptId === input.deptId);
      if (latest && latest.updatedAt !== input.baseUpdatedAt) throw new WeeklySheetConflictError(latest);
    }
    const next: WeeklySheet = {
      id,
      weekStart: input.weekStart,
      deptId: input.deptId,
      deptName: input.deptName,
      sheet: serializeSheet(input.sheet),
      updatedBy: actor.id,
      updatedByName: actor.name,
      updatedAt: nowLocalIso(),
    };
    await sheets.save(next);
    // 저장 기록 — 못 남겨도 저장은 끝난 것이다
    await logs
      .insert({ id: logId(), weekStart: next.weekStart, deptId: next.deptId, deptName: next.deptName, sheet: next.sheet, savedBy: actor.id, savedByName: actor.name, savedAt: next.updatedAt })
      .catch((e) => console.warn('[weeklyMeeting] 저장 기록을 남기지 못했습니다', e));
    return next;
  },

  /** 그 주의 저장 기록(오래된 것부터) — 화면에서는 쓰지 않는다 */
  async listLogs(weekStart: string): Promise<WeeklyLog[]> {
    const rows = (await logs.loadWithQueries([Query.equal('weekStart', weekStart)])).filter((l) => l.weekStart === weekStart);
    return rows.sort((a, b) => a.savedAt.localeCompare(b.savedAt));
  },

  /** 그 주를 올린 기록 — 없으면 null */
  async getReport(weekStart: string): Promise<WeeklyReport | null> {
    return (await reports.loadWithQueries([Query.equal('weekStart', weekStart)])).find((r) => r.weekStart === weekStart) ?? null;
  },

  /**
   * 결재에 올리기 — 이어 붙인 표를 담은 결재 문서를 새로 만들어 상신하고, 올리는 사람 본인의 결재 칸을 바로 승인한다(자가결재).
   * referenceId: 참조로 넣을 사람(대표이사 등) — 없으면 참조 없이.
   * 문서는 그 순간의 표 사본을 들고 있으므로 뒤에 팀 표를 고쳐도 바뀌지 않는다.
   * 공개 범위는 비공개 — 팀장급만 보는 내용이라 올린 사람 부서의 부서 문서함에 나오면 안 된다(결재선의 사람만 본다).
   * 문서를 만든 뒤 멈추면 WeeklyReportPartialError(문서 번호·멈춘 단계)를 던진다.
   */
  async submitReport(input: { weekStart: string; sheet: Sheet; referenceId: string | null; drafterDept: string }, actor: Actor): Promise<WeeklyReport> {
    const steps = [step(1, '결재', actor.id), ...(input.referenceId ? [step(2, '참조', input.referenceId)] : [])];
    const draft = await approvalDocRepo.createDraft({
      docType: WEEKLY_REPORT_DOC_TYPE,
      title: `주간업무보고 (${weekRangeText(input.weekStart)})`,
      drafterId: actor.id,
      drafterDept: input.drafterDept,
      steps,
      visibility: '비공개',
      fieldValues: {
        [SHEET_VERSION_KEY]: versionKey(WEEKLY_REPORT_DOC_TYPE, 1),
        [SHEET_OWN_KEY]: serializeSheet(input.sheet),
        [SHEET_VALUES_KEY]: '{}',
        [SHEET_GENERATED_KEY]: true,
      },
    });
    const stage = async (name: 'submit' | 'approve' | 'record', run: () => Promise<unknown>) => {
      try {
        await run();
      } catch (e) {
        throw new WeeklyReportPartialError(draft.id, name, e);
      }
    };
    await stage('submit', () => approvalDocRepo.submit(draft.id, actor.id));
    await stage('approve', () => approvalDocRepo.approve(draft.id, 1, actor.id));
    // 상신 때 본인에게 간 '결재 요청' 알림 — 자가결재라 필요 없다(못 지워도 올리기는 끝난 것)
    await notificationRepo.removePendingRequests(draft.id).catch(() => undefined);
    const report: WeeklyReport = {
      id: weeklyReportId(input.weekStart),
      weekStart: input.weekStart,
      docId: draft.id,
      submittedBy: actor.id,
      submittedByName: actor.name,
      submittedAt: nowLocalIso(),
    };
    await stage('record', () => reports.save(report));
    return report;
  },
};
