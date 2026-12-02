# holiday-sync

한국천문연구원 특일 정보 API(공공데이터포털 `B090041/openapi/service/SpcdeInfoService/getRestDeInfo`)에서
공휴일을 받아 `publicHolidays`(문서 ID `YYYYMMDD`)·`publicHolidayYears`(문서 ID `YYYY`)에 씁니다.

- 매월 1일 03:00(UTC) 스케줄 실행 + 공휴일 관리 화면의 "지금 동기화"
- 대상: 한국 시간 기준 올해·내년 (+ 화면에서 요청한 연도)
- 한 연도의 12개월 중 하나라도 실패하면 그 연도는 손대지 않습니다.
- 12개월 모두 0건이면 "아직 공개되지 않은 연도"(count 0)로만 기록합니다.

## 환경 변수

| 이름 | 설명 |
|---|---|
| `KASI_SERVICE_KEY` | 공공데이터포털 인증키 — **Decoding(일반) 키**를 넣습니다. 함수가 주소에 넣을 때 다시 인코딩합니다. |
| `AUTH_TOKEN_SECRET` | widdy-login 토큰 서명 키(없으면 `MAIL_TOKEN_SECRET` → `WIDDY_TOKEN_SECRET`) |
| `APPWRITE_DATABASE_ID` | 기본 `workfit` |

## 시험

```
node --test "appwrite/functions/holiday-sync/src/*.test.mjs"
```
