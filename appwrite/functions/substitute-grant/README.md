# substitute-grant

휴일근무 **사전 신청서**(결재 완료)를 근무 다음 날 아침에 근태의 실제 근로시간으로 대체휴무 지급합니다.

- 매일 07:00(한국) = `0 22 * * *`(UTC) 스케줄로만 실행 — 다른 호출은 403
- 지급 분 = min(실제 근로 분, 480) × 1.5 (버림). 8시간을 넘긴 분은 주지 않습니다.
- 실제 근로 분 = `attendance.totalMin`(CAPS, 휴게시간 뺀 값). 출근·퇴근이 모두 있어야 합니다.
- 근태 찾기: 기안자 `users.name` = `employees.name` → `empId` → `attendance/{empId}_{YYYYMMDD}`
- 근태가 없으면 넣지 않고 다음 날 다시 봅니다. 관리자 콘솔 › 근태·휴가 › 연차 관리의 '대체휴무 지급 대기'에서 직접 지급할 수 있습니다.
- 같은 사람·같은 근무일에 사후 신청서로 이미 지급됐으면 건너뜁니다.
- 예전 규칙(결재 완료 때 예정 시간으로 지급, 비고 `사전 신청(예정 근무 시간)`)으로 들어간 줄은 지우지 않고 차이만 조정 줄(`SHL-A-{문서}`, kind `ADJUST`)로 넣습니다.
- 원장에 줄이 들어가면 그 사람에게 알림(`notifications`, 제목 `대체휴무 지급`)을 만듭니다 → push-notifications 가 휴대폰으로도 보냅니다. 앱은 처음 접속할 때 창으로 한 번 보여 줍니다.
- 결재 문서(`approvalDocs`)는 읽기만 합니다.

규칙은 앱의 `src/domain/leave/substituteLedger.ts` 와 같아야 합니다(`src/grant.js`). 바꿀 때 두 곳 다 고칩니다.

## 먼저 할 일

원장 `kind` 에 `ADJUST` 가 있어야 합니다 — `node scripts/add-substitute-adjust-kind.mjs [--prod]`(개발 → 운영 순).

## 환경 변수

| 이름 | 설명 |
|---|---|
| `APPWRITE_API_KEY` | 없으면 실행 키 헤더(`x-appwrite-key`)를 씁니다 |
| `APPWRITE_DATABASE_ID` | 기본 `workfit` |

## 시험

```
node --test "appwrite/functions/substitute-grant/src/*.test.mjs"
```
