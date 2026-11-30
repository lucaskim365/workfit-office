/**
 * 연도별 공휴일 동기화 — 네트워크·DB는 주입받는다(시험 가능하게).
 * 설계: docs/superpowers/specs/2026-11-30-holiday-kasi-sync-design.md §5
 *
 * 규칙
 * - 한 연도의 12개월 중 하나라도 실패하면 그 연도는 아무것도 쓰거나 지우지 않는다(반쪽 반영 금지).
 * - 12개월 모두 0건이면 "아직 공개되지 않은 연도"로 count 0만 기록하고 기존 문서는 그대로 둔다.
 * - 성공하면 받은 공휴일을 쓰고, 그 연도 문서 중 응답에 없는 것만 지운 뒤 연도 상태를 남긴다.
 */
import { mergeByDate, parseKasiResponse, planYearSync } from './kasi.js';

async function fetchYear(year, fetchText) {
  const all = [];
  for (let month = 1; month <= 12; month++) {
    all.push(...parseKasiResponse(await fetchText(year, month)));
  }
  return mergeByDate(all);
}

export async function runSync({ years, fetchText, listIds, upsert, remove, writeYear, now = new Date() }) {
  const syncedAt = now.toISOString();
  const results = [];
  for (const year of years) {
    let fetched;
    try {
      fetched = await fetchYear(year, fetchText);
    } catch (e) {
      results.push({ year, count: 0, ok: false, error: String(e?.message ?? e) });
      continue;
    }
    try {
      if (fetched.length > 0) {
        const plan = planYearSync(year, fetched, await listIds(year));
        for (const doc of plan.upserts) await upsert(doc);
        for (const id of plan.deletes) await remove(id);
      }
      await writeYear({ year, count: fetched.length, syncedAt });
      results.push({ year, count: fetched.length, ok: true });
    } catch (e) {
      results.push({ year, count: 0, ok: false, error: String(e?.message ?? e) });
    }
  }
  return { ok: results.every((r) => r.ok), years: results };
}
