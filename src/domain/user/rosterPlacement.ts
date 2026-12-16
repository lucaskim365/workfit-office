/**
 * 겸직자의 줄 세우기 자리 — 업무계획 인원 순서에서 쓴다.
 *
 * 본직과 겸직 중 '가장 상위의 부서'(조직도에서 더 위 단계, 같은 단계면 부서 관리 순서가 앞)를 골라
 * 그 부서·그 부서에서의 직책으로 줄을 세운다. 화면의 부서 표기는 본직 그대로 둔다.
 */
export interface DeptPost {
  dept: string;
  jobTitle: string;
  primary: boolean;
}

export interface DeptRank {
  /** 조직도 깊이(최상위 0) */
  depth: number;
  /** 부서 관리 순서(조직도를 위에서부터 훑은 순서) */
  order: number;
}

const UNKNOWN: DeptRank = { depth: Number.MAX_SAFE_INTEGER, order: Number.MAX_SAFE_INTEGER };

/** 가장 상위의 소속 — 깊이 → 부서 관리 순서 → 본직 우선 */
export function topPost(posts: DeptPost[], rankOf: (dept: string) => DeptRank | undefined): DeptPost | undefined {
  let best: DeptPost | undefined;
  let bestRank = UNKNOWN;
  for (const post of posts) {
    const rank = rankOf(post.dept) ?? UNKNOWN;
    const better =
      !best ||
      rank.depth < bestRank.depth ||
      (rank.depth === bestRank.depth && rank.order < bestRank.order) ||
      (rank.depth === bestRank.depth && rank.order === bestRank.order && post.primary && !best.primary);
    if (better) {
      best = post;
      bestRank = rank;
    }
  }
  return best;
}
