import { Client, Databases, Query } from 'node-appwrite';
import { surveySchema } from '@/domain/survey/schema';
import { surveyQuestionSchema } from '@/domain/surveyQuestion/schema';
import { surveyResponseSchema } from '@/domain/surveyResponse/schema';
import { surveyAnswerSchema } from '@/domain/surveyAnswer/schema';
import { surveyParticipationSchema } from '@/domain/surveyParticipation/schema';
import { userSchema } from '@/domain/user/schema';
import { departmentSchema } from '@/domain/department/schema';
import { roleGroupSchema } from '@/domain/roleGroup/schema';
import { positionSchema } from '@/domain/position/schema';
import { jobTitleSchema } from '@/domain/jobTitle/schema';
import { employeeProfileSchema } from '@/domain/employeeProfile/schema';
import { applyAffiliations } from '@/domain/employeeProfile/affiliation';
import type { Coll, DirectoryPort, SurveyStorePort } from '../../../../server/survey/port';
import { withDeadline } from '../../../../server/survey/deadline';

/** Appwrite 스칼라 속성에 못 담는 중첩 필드 — 앱의 crudBackend 와 같은 규칙으로 JSON 문자열에 담는다. */
const JSON_FIELDS: Partial<Record<string, string[]>> = {
  surveyQuestions: ['options'],
  roleGroups: ['members', 'menuPermissions'],
};
const SYSTEM_FIELDS = ['$id', '$createdAt', '$updatedAt', '$permissions', '$databaseId', '$collectionId', '$sequence'];
const PAGE = 100;

/**
 * 명부(사람·인사정보·부서·직급·직책·권한그룹) 기억 시간. 이 함수는 요청마다 명부 전체를 읽는데,
 * 화면 하나가 함수를 여러 번 동시에 부르면 서버로 요청이 수십 개 몰려 서버 전체가 몇 초씩 막혔다
 * (2026-12-15 실측: 함수 실행 4·8·12초, 그동안 다른 앱 요청도 2~4초 대기).
 * 함수가 살아 있는 동안 명부를 잠깐 기억하고, 동시에 온 요청끼리는 한 번만 읽는다.
 * 설문 응답·참여 기록은 기억하지 않는다(늘 새로 읽는다).
 */
const DIRECTORY_TTL_MS = 60_000;
const directoryCache = new Map<string, { at: number; value: Promise<unknown[]> }>();

/** 같은 열쇠는 기억 시간 안에 한 번만 읽는다. 실패한 읽기는 기억하지 않는다. */
export function rememberDirectory<T>(key: string, load: () => Promise<T[]>, now = Date.now()): Promise<T[]> {
  const hit = directoryCache.get(key);
  if (hit && now - hit.at < DIRECTORY_TTL_MS) return hit.value as Promise<T[]>;
  const value = load();
  directoryCache.set(key, { at: now, value });
  value.catch(() => {
    if (directoryCache.get(key)?.value === value) directoryCache.delete(key);
  });
  return value;
}

/** 시험용 — 기억한 명부를 비운다 */
export function forgetDirectory(): void {
  directoryCache.clear();
}

/**
 * 읽기 하나를 기다리는 시간과 다시 보내는 횟수. 보통 조회는 0.02~0.3초(연결 차례 기다림 포함)인데,
 * 드물게 응답 없이 멈추는 요청이 있어 빨리 버리고 다시 보낸다(4초 → 1.5초, 최악 6초에서 포기).
 */
const READ_TIMEOUT_MS = 1500;
const READ_ATTEMPTS = 4;

type Parser<T> = { safeParse(value: unknown): { success: boolean; data?: T } };
const isCode = (error: unknown, code: number) => (error as { code?: number })?.code === code;

/** node-appwrite 로 설문 저장소·명부 포트를 만든다. 키는 함수의 동적 키(x-appwrite-key)를 쓴다. */
export function createAppwritePorts(
  endpoint: string,
  project: string,
  key: string,
  databaseId: string,
  trace?: (message: string) => void,
  /** 요청 전체 마감(epoch ms). 이 시각이 지나면 DB 호출을 보내지 않는다. */
  until?: number,
) {
  const raw = new Databases(new Client().setEndpoint(endpoint).setProject(project).setKey(key));
  /**
   * 모든 DB 호출에 시간 제한을 건다(`server/survey/deadline.ts` 참고). 읽기는 멈추면 다시 보내고,
   * 쓰기는 다시 보내지 않는다. SURVEY_DEBUG 이면 호출마다 걸린 시간을 로그로 남긴다.
   */
  const dbs = new Proxy(raw, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function') return value;
      const read = prop === 'listDocuments' || prop === 'getDocument';
      return async (...args: unknown[]) => {
        const started = Date.now();
        const label = `${String(prop)} ${(args[0] as { collectionId?: string })?.collectionId ?? ''}`;
        trace?.(`→ ${label}`);
        try {
          return await withDeadline(
            () => (value as (...a: unknown[]) => Promise<unknown>).apply(target, args),
            read ? { timeoutMs: READ_TIMEOUT_MS, attempts: READ_ATTEMPTS, label, until } : { timeoutMs: 10000, attempts: 1, label, until },
          );
        } finally {
          trace?.(`← ${label} ${Date.now() - started}ms`);
        }
      };
    },
  });

  const decode = (coll: string, doc: Record<string, unknown>) => {
    const row: Record<string, unknown> = { ...doc };
    if (!row.id) row.id = row.$id;
    for (const field of SYSTEM_FIELDS) delete row[field];
    for (const field of JSON_FIELDS[coll] ?? []) {
      const value = row[field];
      row[field] = typeof value === 'string' && value ? JSON.parse(value) : (value ?? []);
    }
    return row;
  };
  const encode = (coll: string, item: Record<string, unknown>) => {
    const row: Record<string, unknown> = { ...item };
    for (const field of JSON_FIELDS[coll] ?? []) {
      if (field in row) row[field] = row[field] == null ? null : JSON.stringify(row[field]);
    }
    return row;
  };

  /** 커서 페이지네이션으로 전건 조회. 불량 문서는 건너뛴다(목록 전체가 죽지 않게). */
  async function listAll<T>(coll: string, schema: Parser<T>, queries: string[] = []): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await dbs.listDocuments({
        databaseId,
        collectionId: coll,
        queries: [...queries, Query.limit(PAGE), ...(cursor ? [Query.cursorAfter(cursor)] : [])],
      });
      for (const doc of page.documents as unknown as Record<string, unknown>[]) {
        const parsed = schema.safeParse(decode(coll, doc));
        if (parsed.success && parsed.data !== undefined) out.push(parsed.data);
      }
      if (page.documents.length < PAGE) return out;
      cursor = page.documents[page.documents.length - 1].$id;
    }
  }
  const bySurvey = (surveyId: string) => [Query.equal('surveyId', surveyId)];

  const store: SurveyStorePort = {
    async getSurvey(id) {
      try {
        const doc = await dbs.getDocument({ databaseId, collectionId: 'surveys', documentId: id });
        return surveySchema.parse(decode('surveys', doc as unknown as Record<string, unknown>));
      } catch (error) {
        if (isCode(error, 404)) return null;
        throw error;
      }
    },
    listSurveys: (filter) =>
      listAll('surveys', surveySchema, filter?.ownerUserId ? [Query.equal('ownerUserId', filter.ownerUserId)] : []),
    listQuestions: (surveyId) => listAll('surveyQuestions', surveyQuestionSchema, bySurvey(surveyId)),
    listResponses: (surveyId) => listAll('surveyResponses', surveyResponseSchema, bySurvey(surveyId)),
    listAnswers: (surveyId) => listAll('surveyAnswers', surveyAnswerSchema, bySurvey(surveyId)),
    async responseStats(surveyId) {
      const page = await dbs.listDocuments({
        databaseId,
        collectionId: 'surveyResponses',
        queries: [...bySurvey(surveyId), Query.orderAsc('$createdAt'), Query.limit(1)],
      });
      const first = page.documents[0] as unknown as { submittedAt?: string } | undefined;
      return { count: page.total, firstSubmittedAt: first?.submittedAt ?? null };
    },
    async hasParticipation(surveyId, userId) {
      try {
        await dbs.getDocument({ databaseId, collectionId: 'surveyParticipations', documentId: `${surveyId}__${userId}` });
        return true;
      } catch (error) {
        if (isCode(error, 404)) return false;
        throw error;
      }
    },
    async listParticipatedSurveyIds(userId) {
      const rows = await listAll('surveyParticipations', surveyParticipationSchema, [Query.equal('userId', userId)]);
      return rows.map((row) => row.surveyId);
    },
    async insert(coll: Coll, row) {
      try {
        await dbs.createDocument({ databaseId, collectionId: coll, documentId: row.id, data: encode(coll, row) });
        return 'created';
      } catch (error) {
        if (isCode(error, 409)) return 'exists';
        throw error;
      }
    },
    async save(coll: Coll, row) {
      try {
        await dbs.updateDocument({ databaseId, collectionId: coll, documentId: row.id, data: encode(coll, row) });
      } catch (error) {
        if (!isCode(error, 404)) throw error;
        await dbs.createDocument({ databaseId, collectionId: coll, documentId: row.id, data: encode(coll, row) });
      }
    },
    async update(coll: Coll, id, patch) {
      await dbs.updateDocument({ databaseId, collectionId: coll, documentId: id, data: encode(coll, patch) });
    },
    async exists(coll: Coll, id) {
      try {
        await dbs.getDocument({ databaseId, collectionId: coll, documentId: id });
        return true;
      } catch (error) {
        if (isCode(error, 404)) return false;
        throw error;
      }
    },
    async remove(coll: Coll, id) {
      try {
        await dbs.deleteDocument({ databaseId, collectionId: coll, documentId: id });
      } catch (error) {
        if (!isCode(error, 404)) throw error;
      }
    },
  };

  // 명부 — 프로젝트·DB 마다 따로 기억한다(부서·직급은 사람 소속 채우기와 같은 것을 쓴다)
  // 요청마다 목록 사본을 준다 — 한 요청이 순서를 바꿔도 기억한 명부는 그대로
  const remembered = <T>(coll: string, schema: Parser<T>) =>
    rememberDirectory(`${project}/${databaseId}/${coll}`, () => listAll(coll, schema)).then((rows) => rows.slice());
  const departments = () => remembered('departments', departmentSchema);
  const positions = () => remembered('positions', positionSchema);
  const directory: DirectoryPort = {
    // 사람 소속은 인명관리(기준정보 ID)로 채운다 — 계정의 이름 칸은 쓰지 않는다
    listUsers: async () => {
      const [users, profiles, depts, pos, jobTitles] = await Promise.all([
        remembered('users', userSchema),
        remembered('employeeProfiles', employeeProfileSchema),
        departments(),
        positions(),
        remembered('jobTitles', jobTitleSchema),
      ]);
      return applyAffiliations(users, profiles, { depts, positions: pos, jobTitles });
    },
    listDepartments: departments,
    listRoleGroups: () => remembered('roleGroups', roleGroupSchema),
    listPositions: positions,
  };

  return { store, directory };
}
