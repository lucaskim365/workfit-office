import { addDays, monthDay } from './rules';
import type { PmProject } from './schema';
import { addMonths, GOV_INNER, govItems, govRec, warrantyEnd, type GovItem, type SiteCtx } from './site';

/**
 * 사업 흐름 틀 — 협약 이전부터 사후관리까지 (2차, [[2026-11-24-pms-port-design]] 8장).
 * 내용 기준 = 틀 문서 `프관/사업흐름_틀_2026기준_20261130.md` (2장 표 · 1장 기준 사건 · 3장 계산 · 5장 관문 전 할 일).
 * 순수 함수 — DB · 화면을 모른다.
 *
 * 계산 규칙 = 지금 코드와 같다 (8.0, 11/30 사용자): 날짜 더하기는 `addDays` · `addMonths` 그대로,
 * 관문 날짜는 `govItems` 결과를 읽는다 (같은 계산을 다시 쓰지 않음 → 기한 목록과 숫자가 같음).
 * 사후관리 3년 · 2년 · 5년은 협약 종료일부터 (8.0-6, 사용자 확인 대상).
 */

// ── 틀 데이터 (틀 문서 2장, 글자 그대로 — `**` 강조 기호만 뺌) ──────────

export type FlowSec = 'A' | 'B' | 'R' | 'C';
export interface FlowRowDef {
  /** A-01 … C-06 */
  no: string;
  /** A 협약 이전 · B 협약 이후 · R 협약 기간 내내 (주기) · C 종료 이후 */
  sec: FlowSec;
  /** 단계 칸 (R 은 '') */
  stage: string;
  task: string;
  /** 기한 / 주기 / 기간 칸 */
  dueText: string;
  /** 담당 칸 그대로 */
  owner: string;
  /** 담당에 '(가정)' 이 있음 */
  assumed: boolean;
  /** 상대 칸 (R 은 '') */
  party: string;
  /** 서류 · 산출물 칸 (C 는 '') */
  docs: string;
  /** 근거 칸 그대로 */
  basis: string;
  /** 단계 칸에 ◆ (예전 WBS 마일스톤) */
  milestone: boolean;
}

type RawRow = Omit<FlowRowDef, 'assumed' | 'milestone'>;
const RAW: readonly RawRow[] = [
  { no: 'A-01', sec: 'A', stage: '0.1 리드 발굴 · 첫 접촉', task: '잠재고객 리스트업 · 타겟팅, 첫 접촉 · 미팅 요청', dueText: '공고 전부터 수시', owner: '영업', party: '도입기업', docs: '잠재고객 목록, 접촉 이력', basis: '[우리]' },
  { no: 'A-02', sec: 'A', stage: '0.2 고객 니즈 · 현황 파악', task: '니즈 · 페인포인트 청취, 현장 · 공정 현황 청취', dueText: '수시', owner: '영업', party: '도입기업', docs: '니즈 기록, 인터뷰 기록', basis: '[우리]' },
  { no: 'A-03', sec: 'A', stage: '0.3 사전 현장 방문 · 진단', task: '현장 간이 진단, 개선 과제 도출 · 구축범위 초안', dueText: '수시', owner: '영업, PM', party: '도입기업', docs: '간이진단 체크리스트, 구축범위 초안', basis: '[우리]' },
  { no: 'A-04', sec: 'A', stage: '0.4 정부지원사업 매칭', task: '공고 · 자격요건 검토, 사업유형 · 지원규모 · 공고 일정 매칭', dueText: 'E-공고 ~ E-마감 사이, 계획', owner: '영업', party: '도입기업', docs: '자격요건 검토표, 매칭표', basis: '[우리]' },
  { no: 'A-05', sec: 'A', stage: '0.4 정부지원사업 매칭', task: '공급기업 Pool 등록 상태 · 공급기업 역량진단 확인 (미등록이면 접수 불가)', dueText: '접수 전', owner: '영업 (가정)', party: '사업관리시스템', docs: '역량진단 확인서', basis: '[공고] 조사1 · 조사2' },
  { no: 'A-06', sec: 'A', stage: '0.4 정부지원사업 매칭', task: '도입기업 자격 확인: 과거 지원 이력 · 최고 구축 수준, 동시 수행 제한, 휴폐업 · 체납 · 제한업종, 수준확인 보유 여부', dueText: '접수 전', owner: '영업 (가정)', party: '도입기업', docs: '확인 결과', basis: '[공고] 조사1' },
  { no: 'A-07', sec: 'A', stage: '0.5 ◆ 타당성 검토', task: '기술 타당성, 사업성 · ROI, 리스크 · 수행가능성', dueText: '계획', owner: 'PM, 개발', party: '내부', docs: '타당성 검토서, ROI 분석', basis: '[우리]' },
  { no: 'A-08', sec: 'A', stage: '0.5 ◆ 타당성 검토', task: '내부 원가 산정', dueText: '계획', owner: 'PM, 개발, 재무회계 (가정)', party: '내부', docs: '원가검토서', basis: '[우리] · 재무 참여는 조사2 가정' },
  { no: 'A-09', sec: 'A', stage: '0.6 ◆ 제안 · 견적', task: '개념설계 · 제안서, 제안 발표 · 범위 확정', dueText: '계획', owner: '영업, PM', party: '도입기업', docs: '제안서, 협의결과서', basis: '[우리]' },
  { no: 'A-10', sec: 'A', stage: '0.6 ◆ 제안 · 견적', task: '견적 · 총사업비 산정 (정부지원금 · 자부담 · 현물 구분), 협력사 H/W 견적 받기', dueText: '계획', owner: '영업, PM, 재무회계 (가정)', party: '도입기업, 협력사', docs: '견적서', basis: '[우리] §1-2 · 현물 한도(기업부담금의 20% 안)는 [블로그] 조사1' },
  { no: 'A-11', sec: 'A', stage: '0.7 ◆ 사업계획서 작성 · 신청', task: '계획서 작성 · 내부검토, 도입 · 공급기업 서류 취합', dueText: 'E-마감 전, 계획', owner: 'PM', party: '도입기업', docs: '사업계획서', basis: '[우리]' },
  { no: 'A-12', sec: 'A', stage: '0.7 ◆ 사업계획서 작성 · 신청', task: '온라인 신청 · 접수, \'제출완료\' 상태 확인', dueText: 'E-마감 당일 17:00 까지', owner: 'PM', party: '사업관리시스템', docs: '접수증', basis: '[우리] · 17시는 [공고] 조사1 · 조사2' },
  { no: 'A-13', sec: 'A', stage: '0.8 ◆ 선정평가 대응', task: '발표자료 · 예상질의, 발표 · 현장평가 대응, 보완 대응', dueText: 'E-마감 ~ E-선정 사이 (공고마다 다름)', owner: 'PM, 영업', party: '평가위원회', docs: '발표자료, 질의응답서', basis: '[우리]' },
  { no: 'A-14', sec: 'A', stage: '0.8 ◆ 선정평가 대응', task: '원가계산 기관의 SW 개발비 검증 대응', dueText: 'E-선정 전', owner: 'PM, 개발, 재무회계 (가정)', party: '원가계산 기관', docs: '기능요구명세서, 소명 자료', basis: '[공고] 조사1 · 조사2' },
  { no: 'A-15', sec: 'A', stage: '0.9 ◆ 수주 · 협약 준비', task: '선정결과 확인, 협약조건 협의 · 증빙', dueText: 'E-선정 뒤', owner: '영업 → PM', party: '도입기업, 운영기관', docs: '선정결과, 협약조건 검토표', basis: '[우리]' },
  { no: 'A-16', sec: 'A', stage: '0.9 ◆ 수주 · 협약 준비', task: '도입기업–우리 구축계약 체결, 계약서 · 과업지시서를 사업계획서와 품목 · 사양 대조', dueText: 'E-협약 전 (가정)', owner: '영업, PM, 재무회계 (가정)', party: '도입기업', docs: '구축계약서, 과업지시서', basis: '[블로그] 조사1 · 조사2' },
  { no: 'A-17', sec: 'A', stage: '0.9 ◆ 수주 · 협약 준비', task: '착수 인수인계 (영업 → PM) — 계획서를 PM 이 쓰므로 가벼운 단계일 수 있음(11/6)', dueText: 'E-협약 전', owner: '영업 → PM', party: '내부', docs: '착수 체크리스트', basis: '[우리]' },
  { no: 'A-18', sec: 'A', stage: '협약 체결 ◆', task: '다자 협약 체결 (안 하면 사업 포기로 봄)', dueText: 'E-선정 +30일', owner: 'PM, 영업 (가정)', party: '도입기업, 운영기관', docs: '다자 협약서', basis: '[기준 22조]' },
  { no: 'B-01', sec: 'B', stage: '1 프로젝트관리 ◆ 착수', task: '착수계 제출', dueText: 'E-협약 +14일', owner: 'PM', party: '도입기업, 운영기관', docs: '착수계', basis: '[기준 26조]' },
  { no: 'B-02', sec: 'B', stage: '1 프로젝트관리', task: '도입기업의 기업부담금 납부 · 이행보증보험 확인', dueText: 'E-협약 +14일', owner: '재무회계, PM (가정)', party: '도입기업', docs: '입금 확인, 보증보험증권', basis: '[기준 26조] · 미납 시 추가 14일 뒤 해지 가능은 [블로그]' },
  { no: 'B-03', sec: 'B', stage: '1 프로젝트관리', task: '(우리) SW 개발비 선급금 보증보험 발급 · 제출 — 보험 기간 = 협약기간 +3개월', dueText: 'E-협약 +14일', owner: '재무회계 (가정)', party: '보증보험사, 운영기관', docs: '선급금 보증보험증권', basis: '[기준 26조]' },
  { no: 'B-04', sec: 'B', stage: '1 프로젝트관리', task: '선급금 세금계산서 발행 · 수금 (계약 금액의 선급 50%)', dueText: '계약 조건', owner: '재무회계 (가정)', party: '도입기업', docs: '세금계산서, 입금 확인', basis: '[우리] §1-2' },
  { no: 'B-05', sec: 'B', stage: '1 프로젝트관리 ◆ 킥오프', task: '킥오프, 관리계획 · WBS 기준선 수립', dueText: '착수 무렵, 계획', owner: 'PM', party: '도입기업', docs: '관리계획서, 킥오프 회의록', basis: '[우리]' },
  { no: 'B-06', sec: 'B', stage: '2 분석 ◆ 요구사항 정의 ◆ 구축범위 확정', task: '현행 업무 조사, 기존 시스템 분석, 설비 · 데이터 조사, 네트워크 · 보안 진단', dueText: '계획 (B-11 전에 끝)', owner: 'PM, 개발', party: '도입기업', docs: '현행업무분석서(SF-AD1), 요구사항정의서(SF-AD2), 기능대비표(SF-AD3)', basis: '[우리]' },
  { no: 'B-07', sec: 'B', stage: '3 설계 ◆ N/W 상세설계 ◆ 프로그램 상세설계', task: '업무 프로세스 설계, 아키텍처, 보안, DB, 화면, 프로그램', dueText: '계획 (B-11 전에 끝)', owner: '개발, PM', party: '도입기업', docs: '개선업무설계서(SF-TD1), 아키텍처(TD2), 화면(TD3), 프로그램(TD4), DB(TD5)', basis: '[우리]' },
  { no: 'B-08', sec: 'B', stage: '중간점검 준비', task: '필수 교육 수료 — 공고에 적힌 교육의 수료증을 중간 · 완료보고에 첨부', dueText: 'B-10 전', owner: 'PM (가정)', party: '교육기관', docs: '수료증', basis: '[기준 28조] · 2026 공고는 사업관리교육 도입 · 공급 각 2명 [공고] 조사1' },
  { no: 'B-09', sec: 'B', stage: '중간점검 준비', task: '제조DX멘토단 구축지도 (사전기획에 참여하지 않은 기업만) — 2026 제조AI특화 공고는 4회', dueText: 'B-11 전', owner: 'PM (가정)', party: '제조DX멘토단', docs: '구축지도 확인', basis: '[공고] 조사1 · 다른 유형은 [확인 필요]' },
  { no: 'B-10', sec: 'B', stage: '중간점검 준비', task: '중간보고서 + 사업비 사용실적 등록 (제출 주체는 도입기업)', dueText: 'B-11 전', owner: 'PM, 재무회계 (가정)', party: '도입기업', docs: '중간보고서, 사업비 사용실적, 분석 · 설계 산출물', basis: '[기준 29조]' },
  { no: 'B-11', sec: 'B', stage: '중간점검 ◆', task: '중간점검 — 결과: 통과 / 보완', dueText: 'E-협약 +3개월 안', owner: 'PM, 품질 (가정)', party: '운영기관', docs: '점검 결과', basis: '[기준 29조]' },
  { no: 'B-12', sec: 'B', stage: '중간점검', task: '(보완일 때) 개선 조치 → 수정 중간보고서 → 재점검. 실제로는 1~2주 걸렸음', dueText: 'E-중간보완 +30일', owner: 'PM', party: '운영기관', docs: '수정 중간보고서', basis: '[기준 29조] · 1~2주는 [우리]' },
  { no: 'B-13', sec: 'B', stage: '4 H/W · N/W 구축 ◆ 발주 · 납기 확정 ◆ 망 시험 ◆ 현장 신호 SAT', task: '장비 규격, 견적비교 · 발주, 망 공사, 서버 · PC · 스캐너 · 현황판 설치, 설비 I/F(PLC)', dueText: '계획', owner: '개발, PM', party: '협력사, 도입기업', docs: '장비규격서, 발주서, 설치 · 검수서, SAT 결과서', basis: '[우리]' },
  { no: 'B-14', sec: 'B', stage: '4 H/W · N/W 구축', task: '협력사 매입 계약, 매입 세금계산서 받기 (우리 원가 = 협력사 H/W 매입)', dueText: '발주 · 납품 때', owner: '재무회계, PM (가정)', party: '협력사', docs: '매입계약서, 매입 세금계산서, 거래명세서, 검수서', basis: '[우리] §1-2 · 조사2' },
  { no: 'B-15', sec: 'B', stage: '5 S/W 개발', task: '사업계획서 · FP 기준 화면별 개발', dueText: '계획', owner: '개발', party: '도입기업', docs: '프로그램', basis: '[우리]' },
  { no: 'B-16', sec: 'B', stage: '6 시험 · 전환 ◆ 통합시험 ◆ 데이터 이관 · 전환 ◆ UAT ◆ 정식 가동', task: '단위시험, 통합시험, 보안 · 성능 · 복구 시험, 결함 조치, 데이터 이관, UAT', dueText: '계획 (E-종료 전)', owner: '개발, PM, 품질 (가정)', party: '도입기업', docs: '단위 · 통합 테스트(SF-CD1/TI1), 전환(TI2), UAT(TI4), 운영승인서', basis: '[우리]' },
  { no: 'B-17', sec: 'B', stage: '6 시험 · 전환', task: '감리 전에 실제로 쓰며 데이터를 쌓는 기간 확보 ("최소 수 주")', dueText: 'E-종료 전', owner: 'PM (가정)', party: '도입기업', docs: '운영 로그 · 실사용 데이터', basis: '[블로그] 조사1 — 기간 숫자 없음' },
  { no: 'B-18', sec: 'B', stage: '7 교육 · 운영 · 완료 ◆ 교육 ◆ 최종검수', task: '매뉴얼, 사용자 교육, 시범운영 · 장애 관리, KPI 초기 측정, 헬프데스크 · 하자보수 계획', dueText: 'E-종료까지', owner: 'PM, 품질, 개발 (가정)', party: '도입기업', docs: '매뉴얼(SF-TI3), 교육실시관리서, 운영현황(SF-OS2), 운영지원계획(SF-OS1)', basis: '[우리]' },
  { no: 'B-19', sec: 'B', stage: '7 교육 · 운영 · 완료', task: '기술교육 이수 (도입기업 2명) — 수료증을 완료보고에 첨부', dueText: 'B-21 전', owner: 'PM (가정)', party: '도입기업, 교육기관', docs: '수료증', basis: '[기준 28조] · 인원은 [공고] 조사1' },
  { no: 'B-20', sec: 'B', stage: '구축 완료 ◆', task: '구축완료일 = 협약 종료일 (기준 사건 E-종료)', dueText: '—', owner: '—', party: '—', docs: '—', basis: '[기준]' },
  { no: 'B-21', sec: 'B', stage: '완료보고 ◆', task: '완료보고서, 사업비 사용실적, 운영현황보고서, 로그 · 실사용 데이터, 산출물 전체 제출', dueText: 'E-종료 +14일 (지연사유서를 내면 +30일)', owner: 'PM, 품질 (가정)', party: '도입기업, 운영기관', docs: '완료보고서 외', basis: '[기준 31조①]' },
  { no: 'B-22', sec: 'B', stage: '완료보고', task: '하자보증보험 발급 · 제출 — 1년 이상, 총사업비의 10%', dueText: 'B-21 과 같이', owner: '재무회계 (가정)', party: '보증보험사', docs: '하자보증보험증권', basis: '[기준 31조①]' },
  { no: 'B-23', sec: 'B', stage: '완료보고', task: '잔금 세금계산서 발행 · 수금 (계약 금액의 잔금 50%)', dueText: '계약 조건', owner: '재무회계 (가정)', party: '도입기업', docs: '세금계산서, 입금 확인', basis: '[우리] §1-2' },
  { no: 'B-24', sec: 'B', stage: '감리 최종점검 ◆', task: '현장 점검 2일 대응 — 데이터가 입력돼 있고 기능이 정상이어야 진행, 아니면 중단', dueText: 'E-완료보고 +30일 안', owner: '품질, PM, 개발 (가정)', party: '감리기관', docs: '시연 환경, 실데이터', basis: '[기준 31조③④]' },
  { no: 'B-25', sec: 'B', stage: '감리 최종점검', task: '판정 받기: 적정 / 보완 / 부적정', dueText: 'E-점검끝 +14일', owner: '—', party: '감리기관', docs: '판정 결과', basis: '[기준 31조⑤]' },
  { no: 'B-26', sec: 'B', stage: '감리 최종점검', task: '(보완일 때) 시정조치계획서 → 조치 → 시정조치결과서 + 최종완료보고서, 현장 1일 재확인', dueText: 'E-점검통보 +30일', owner: 'PM, 품질, 개발 (가정)', party: '감리기관', docs: '시정조치계획서 · 결과서, 최종완료보고서', basis: '[기준 31조⑥⑦]' },
  { no: 'B-27', sec: 'B', stage: '최종평가 ◆', task: '최종평가 — 결과: 성공 / 보완 / 실패', dueText: 'E-점검통보 +30일 안', owner: 'PM (가정)', party: '운영기관', docs: '평가 결과', basis: '[기준 32조]' },
  { no: 'B-28', sec: 'B', stage: '인수인계 ◆', task: '시스템 인수인계, 기술임치 등록 (소스 · 매뉴얼 · 데이터)', dueText: 'E-성공 +7일', owner: 'PM, 개발 (가정)', party: '도입기업, 임치기관', docs: '시스템 인수인계서, 기술임치 계약서 · 임치증', basis: '[기준 32조④]' },
  { no: 'B-29', sec: 'B', stage: '정산', task: '사업비 정산 서류 제출 (제출 주체는 도입기업, 안 내면 제재)', dueText: 'E-종료 +1개월', owner: '재무회계, PM (가정)', party: '도입기업, 운영기관', docs: '정산 서류', basis: '[기준 35조]' },
  { no: 'B-30', sec: 'B', stage: '정산', task: '증빙 3종 대조(세금계산서 · 이체 내역 · 검수확인서의 품목 · 날짜 · 금액), 불인정 항목 확인, 지적 시 소명 · 이의신청', dueText: 'B-29 전', owner: '재무회계 (가정)', party: '도입기업', docs: '대조 결과, 소명 자료', basis: '[블로그] 조사1 · 조사2' },
  { no: 'R-01', sec: 'R', stage: '', task: '주간회의 · 이슈 · 리스크', dueText: '매주', owner: 'PM', party: '', docs: '회의록(SF-PM4)', basis: '[우리]' },
  { no: 'R-02', sec: 'R', stage: '', task: '월간 진척 · 비용 · 산출물 보고', dueText: '매월', owner: 'PM', party: '', docs: '월간보고(SF-PM3)', basis: '[우리]' },
  { no: 'R-03', sec: 'R', stage: '', task: '요구사항 · 변경 통제', dueText: '생길 때', owner: 'PM', party: '', docs: '변경관리(SF-PM5/6)', basis: '[우리]' },
  { no: 'R-04', sec: 'R', stage: '', task: '협약변경 판단 (승인 필요 / 등록만 — 4장)', dueText: '생길 때', owner: 'PM', party: '', docs: '변경신청서 등', basis: '[기준 24조]' },
  { no: 'R-05', sec: 'R', stage: '', task: '사업비 집행 · 증빙 · RCMS (집행 주체는 도입기업)', dueText: '집행 건마다', owner: '재무회계, PM (가정)', party: '', docs: '세금계산서, 이체 확인', basis: '[우리] · 조사2' },
  { no: 'C-01', sec: 'C', stage: '집중AS', task: '(최종평가 \'보완\'일 때) AS → 종료 +14일 서류 → 최종재평가(성공 / 실패)', dueText: 'E-종료 +6개월 까지', owner: '개발, 품질, PM (가정)', party: '도입기업, 운영기관', docs: '', basis: '[기준 33 · 34조]' },
  { no: 'C-02', sec: 'C', stage: '하자보수', task: '하자 접수 · 조치 (하자보증보험과 연결)', dueText: '1년 이상', owner: '개발, 품질 (가정)', party: '도입기업', docs: '', basis: '[기준 31조①]' },
  { no: 'C-03', sec: 'C', stage: '로그 API 제출', task: '시스템 로그 연동 유지 · 제출', dueText: '사업 완료 후 3년', owner: '개발 (가정)', party: '도입기업, 운영기관', docs: '', basis: '[기준 37조⑥]' },
  { no: 'C-04', sec: 'C', stage: '기술임치', task: '임치 자료(소스 · 매뉴얼 · 데이터) 유지', dueText: '사업 완료 후 2년 이상', owner: '개발, PM (가정)', party: '임치기관', docs: '', basis: '[기준 38조]' },
  { no: 'C-05', sec: 'C', stage: '증빙 보관 · 솔루션 유지', task: '사업비 증빙 보관, 솔루션 · 서버 존속', dueText: '사업 완료 후 5년 (센서 3년)', owner: 'PM, 재무회계 (가정)', party: '도입기업', docs: '', basis: '[기준 27 · 37조]' },
  { no: 'C-06', sec: 'C', stage: '운영지원 / 유지보수', task: '유상 유지보수 계약, 정기 매출 청구 (헬프데스크, 정기점검, SLA. AX 는 SaaS 구독)', dueText: '계약마다', owner: '영업, 재무회계, 개발 (가정)', party: '도입기업', docs: '', basis: '[우리] §4 — 새 매출이 될 수 있음' },
];

/** 2026 MES 계열(정부일반형 · 부처협업형) 공통 흐름 — A 18 · B 30 · R 5 · C 6줄 */
export const FLOW_MES_2026: readonly FlowRowDef[] = RAW.map((r) => ({ ...r, assumed: r.owner.includes('(가정)'), milestone: r.stage.includes('◆') }));

/** 틀 문서 5장 — 정부 관문 줄 번호 → 그때까지 끝나 있어야 하는 우리 일 (gate = 관문 칸 글자 그대로) */
export const FLOW_PREREQ: Readonly<Record<string, { gate: string; text: string; basis: string }>> = {
  'B-01': { gate: '착수 (B-01, E-협약 +14일)', text: '킥오프 · 관리계획(B-05), 선급금 보증보험(B-03), 기업부담금 납부 확인(B-02)', basis: '[우리] §3-3 · [기준 26조]' },
  'B-11': { gate: '중간점검 (B-11, E-협약 +3개월)', text: '분석 · 설계 산출물 SF-AD · TD(B-06 · B-07), 중간보고서 · 사업비 사용실적(B-10), 필수 교육 수료증(B-08), 구축지도(B-09, 대상 기업만)', basis: '[우리] §3-3 · [기준 28 · 29조] · [공고]' },
  'B-20': { gate: '구축 완료 (B-20, E-종료)', text: '개발 · 시험 · 전환 · UAT · 정식 가동(B-15 · B-16), 교육(B-18), 실가동 기간(B-17)', basis: '[우리] §3-3 · [블로그]' },
  'B-21': { gate: '완료보고 (B-21, E-종료 +14일)', text: '운영현황 · 로그 · 실사용 데이터, 산출물 전체, 하자보증보험(B-22), KPI 측정, 기술교육 수료증(B-19)', basis: '[우리] §3-3 · [기준 28 · 31조]' },
  'B-24': { gate: '감리 (B-24)', text: '시연 가능한 상태, 실데이터 입력', basis: '[기준 31조④]' },
  'B-28': { gate: '인수인계 (B-28, E-성공 +7일)', text: '인수인계서, 기술임치(소스 · 매뉴얼 · 데이터)', basis: '[기준 32조④]' },
  'B-29': { gate: '정산 (B-29, E-종료 +1개월)', text: '증빙 3종 대조(B-30)', basis: '[블로그]' },
};

// ── 적용 판정 ────────────────────────────────────────

/** 2026.3 세부관리기준 시행일 — 이 전에 협약한 사업은 협약 당시 규정 (부칙 2조) */
export const FLOW_FROM = '2026-03-03';
export type FlowApply = 'ok' | 'other-biz' | 'before-2026';
/** 이 틀을 그 사업에 쓸 수 있나 — 첫 범위 = MES 계열만 (제조AI · 자율형 · AX 는 범위 밖). 시작일이 없으면 ok (날짜만 미입력) */
export function flowApplies(p: PmProject): FlowApply {
  if (!/정부일반형|부처협업형/.test(p.biz)) return 'other-biz';
  if (p.start && p.start < FLOW_FROM) return 'before-2026';
  return 'ok';
}

// ── 기준 사건 (틀 문서 1장) ──────────────────────────

/** name = 틀 문서 1장 '기준 사건' 칸 글자 (미입력 안내에 씀). 설명 꼬리는 뺌 — E-협약 칸의 '— 협약 이후 모든 날짜의 기준점' */
export const FLOW_EVENTS = [
  { code: 'E-공고', name: '공고 게시일', who: '공고' },
  { code: 'E-마감', name: '신청 접수 마감일', who: '공고' },
  { code: 'E-선정', name: '선정 통보일', who: '운영기관' },
  { code: 'E-협약', name: '협약 체결일', who: '협약서' },
  { code: 'E-종료', name: '구축완료일 = 협약 종료일', who: '협약서(협약변경으로 바뀔 수 있음)' },
  { code: 'E-완료보고', name: '완료보고서를 실제로 제출한 날', who: '실적' },
  { code: 'E-점검끝', name: '감리 최종점검이 끝난 날', who: '감리기관' },
  { code: 'E-점검통보', name: '최종점검 결과를 통보받은 날', who: '감리기관' },
  { code: 'E-성공', name: "최종평가 '성공'을 통보받은 날", who: '운영기관' },
  { code: 'E-중간보완', name: "중간점검 '보완' 판정일", who: '운영기관' },
] as const;
export type FlowEventCode = (typeof FLOW_EVENTS)[number]['code'];
/** date = 'YYYY-MM-DD' 또는 '' · src = 어디서 왔는지 ('넣을 칸 없음' / '미입력') */
export type FlowEvents = Record<FlowEventCode, { date: string; src: string }>;
const evName = (code: FlowEventCode) => FLOW_EVENTS.find((e) => e.code === code)!.name;

/** A-18 협약 체결 기한 = 선정 통보일 +30일 (기준 22조, 틀 3장). 선정 통보일이 비면 '' — 빈 날짜에 addDays 를 부르지 않음. 수주 업무(bid.ts)도 같이 씀 */
export const flowSignDue = (sel: string) => (sel ? addDays(sel, 30) : '');

/**
 * 기준 사건 날짜 — 사업 정보 · 관리기준 기록에서. 다른 값으로 대신하지 않는다 (8.0-8).
 * E-공고 · E-선정은 11/30 9장 결정으로 사업 정보 새 칸(공고 게시일 · 선정 통보일)에서 읽음 — 선정 기록일(bidAt)로 대신하지 않음. 넣을 칸이 없는 사건은 E-점검끝뿐.
 */
export function flowEvents(c: SiteCtx): FlowEvents {
  const R = c.gov;
  const v = (id: string) => R.get(id)?.v ?? '';
  // 판정이 있는 기록의 날 — govItems 의 rd 와 같음
  const rd = (id: string) => { const r = R.get(id); return r && r.v ? r.date : ''; };
  const has = (date: string | undefined, src: string) => (date ? { date, src } : { date: '', src: '미입력' });
  const none = { date: '', src: '넣을 칸 없음' };
  const audFix = rd('g_audit_fix');
  // 성공 통보 — govItems 의 인수인계 기한과 같게: 최종평가 성공, 또는 최종평가 보완 뒤 최종재평가 성공
  const ok = v('g_eval') === '성공' ? has(rd('g_eval'), '최종평가 성공 판정일')
    : v('g_eval') === '보완' && v('g_reeval') === '성공' ? has(rd('g_reeval'), '최종재평가 성공 판정일')
      : has('', '');
  return {
    'E-공고': has(c.p.annDate, '사업 정보 · 공고 게시일'),
    'E-마감': has(c.p.annDue, '사업 정보 · 공고 마감일'),
    'E-선정': has(c.p.selDate, '사업 정보 · 선정 통보일'),
    'E-협약': has(c.p.start, '사업 정보 · 협약 시작일'),
    'E-종료': has(c.p.end, '사업 정보 · 협약 종료일'),
    'E-완료보고': has(R.get('g_done')?.date, '관리기준 기록 · 완료보고 체크일'),
    'E-점검끝': none,
    'E-점검통보': audFix ? has(audFix, '감리 보완 재확인 판정일') : has(rd('g_audit'), '감리 최종점검 판정일'),
    'E-성공': ok,
    'E-중간보완': v('g_mid') === '보완' ? has(rd('g_mid'), '중간점검 보완 판정일') : has('', ''),
  };
}

// ── 줄 계산 ──────────────────────────────────────────

export interface FlowRow {
  row: FlowRowDef;
  /** 기한 'YYYY-MM-DD' — 계산할 수 없으면 '' */
  due: string;
  /** gov = 관리기준 기한 목록(govItems) · calc = 기준 사건에서 새로 셈 · project = 사업 정보 칸 · none = 기한 없음(계획 · 주기 줄) */
  dueFrom: 'gov' | 'calc' | 'project' | 'none';
  /** 대응하는 관리기준 항목 (g_start …) */
  govId?: string;
  /** 왜 날짜가 없는지 ('선정 통보일 미입력' …) */
  missing?: string;
  /** govId 줄만: 판정 값(계속 · 보완 · 적정 …) · '완료' · '지남' · '남음' · '해당 없음' */
  state?: string;
  stateText?: string;
  /** 지금 코드가 틀과 다르게 세는 곳 (8.0-9) */
  codeNote?: string;
  /** 같은 줄의 다른 날짜 (B-03 보험 기간 끝 …). 관리기준 항목이면 govId · 상태도 (C-01 의 최종재평가) */
  extra?: FlowExtra[];
}
export interface FlowExtra { label: string; due: string; govId?: string; state?: string; stateText?: string; codeNote?: string }
type FlowCalc = Omit<FlowRow, 'row'>;

/** 틀 줄 → 관리기준 항목 (설계 8.1). C-01 집중AS 는 최종재평가(g_reeval)를 extra 로 같이 보여 줌 */
export const FLOW_GOV: Readonly<Record<string, string>> = {
  'B-01': 'g_start', 'B-02': 'g_start', 'B-03': 'g_bond', 'B-11': 'g_mid', 'B-12': 'g_mid_fix', 'B-21': 'g_done', 'B-22': 'g_done',
  'B-24': 'g_audit', 'B-26': 'g_audit_fix', 'B-27': 'g_eval', 'B-28': 'g_handover', 'B-29': 'g_settle', 'C-01': 'g_as',
};
/** 판정에 따라 생기는 후속 항목 — 없을 때 '해당 없음' 설명 */
const ONLY_WHEN: Readonly<Record<string, string>> = {
  g_mid_fix: '중간점검 보완 판정일 때만 생김',
  g_audit_fix: '감리 최종점검 보완 판정일 때만 생김',
  g_handover: '최종평가(또는 최종재평가) 성공 판정일 때만 생김',
  g_as: '최종평가 보완 판정일 때만 생김',
};

interface Env { c: SiteCtx; G: GovItem[] | null; E: FlowEvents }

function govState(c: SiteCtx, g: GovItem): Pick<FlowCalc, 'state' | 'stateText'> {
  const d = govRec(c, g);
  if (d && 'rec' in d) return d.rec.v ? { state: d.rec.v, stateText: `${d.rec.date} 판정` } : { state: '완료', stateText: `${d.rec.date} 완료 체크` };
  if (d) return { state: '완료', stateText: `연결 업무 ${d.autoCodes} 완료 → 자동 완료` };
  return { state: g.due < c.today ? '지남' : '남음' };
}
function govNote(g: GovItem): string | undefined {
  const n: string[] = [];
  if (/예상|업무 목록 일정|직접 지정한 기한/.test(g.dueTxt)) n.push(g.dueTxt);
  if (g.inner) n.push(`내부 마감 ${monthDay(g.inner)} (기한 ${GOV_INNER}일 전)`);
  return n.length ? n.join(' · ') : undefined;
}
function gov(x: Env, id: string): FlowCalc {
  if (!x.G) return { due: '', dueFrom: 'gov', govId: id, missing: !x.c.p.start || !x.c.p.end ? '협약 시작 · 종료일 미입력' : '관리기준 기한 대상 사업 아님' };
  const g = x.G.find((i) => i.id === id);
  if (!g) return { due: '', dueFrom: 'gov', govId: id, state: '해당 없음', stateText: ONLY_WHEN[id] ?? '지금 기한 목록에 없음' };
  const note = govNote(g);
  return { due: g.due, dueFrom: 'gov', govId: id, ...govState(x.c, g), ...(note ? { codeNote: note } : {}) };
}
function calc(x: Env, code: FlowEventCode, add: (d: string) => string): FlowCalc {
  const d = x.E[code].date;
  return d ? { due: add(d), dueFrom: 'calc' } : { due: '', dueFrom: 'calc', missing: `${evName(code)} 미입력` };
}
const project = (due: string, missing: string): FlowCalc => (due ? { due, dueFrom: 'project' } : { due: '', dueFrom: 'project', missing });

const RULES: Readonly<Record<string, (x: Env) => FlowCalc>> = {
  'A-12': (x) => project(x.c.p.annDue, `${evName('E-마감')} 미입력`),
  'A-13': (x) => ({ ...project(x.c.p.evalDate, '선정평가일 미입력'), codeNote: '참고 날짜 = 사업 정보의 선정평가일 (틀 기한은 E-마감 ~ E-선정 사이, 공고마다 다름)' }),
  // A-18: 선정 통보일 칸(9장)에서 셈 — 테스트 bid.test 6-3. B-25: 기준 사건 칸이 없어 이 식이 돌지 않음 — 칸이 생기면 테스트 같이 넣을 것
  'A-18': (x) => calc(x, 'E-선정', flowSignDue),
  'B-03': (x) => ({ ...gov(x, 'g_bond'), extra: [{ label: '보험 기간 끝', due: x.c.p.end ? addMonths(x.c.p.end, 3) : '' }] }),
  'B-20': (x) => project(x.c.p.end, `${evName('E-종료')} 미입력`),
  'B-25': (x) => calc(x, 'E-점검끝', (d) => addDays(d, 14)),
  'C-01': (x) => {
    const r = gov(x, 'g_as');
    if (r.state === '해당 없음') return { ...r, due: x.c.p.end ? addMonths(x.c.p.end, 6) : '', dueFrom: 'calc' };
    const re = x.G?.find((g) => g.id === 'g_reeval');
    if (!re) return r;
    // 재평가도 서류 제출 항목 — 다른 관문 줄처럼 내부 마감을 '틀과 다름'으로 (R2 사소 9)
    const note = govNote(re);
    return { ...r, extra: [{ label: '최종재평가 서류 제출', due: re.due, govId: re.id, ...govState(x.c, re), ...(note ? { codeNote: note } : {}) }] };
  },
  'C-02': (x) => {
    if (!x.c.p.end) return { due: '', dueFrom: 'calc', missing: `${evName('E-종료')} 미입력` };
    const we = warrantyEnd(x.c.p);
    return we ? { due: we, dueFrom: 'calc' } : { due: '', dueFrom: 'calc', missing: '하자보증 개월 미입력' };
  },
  'C-03': (x) => calc(x, 'E-종료', (d) => addMonths(d, 36)),
  'C-04': (x) => calc(x, 'E-종료', (d) => addMonths(d, 24)),
  'C-05': (x) => calc(x, 'E-종료', (d) => addMonths(d, 60)),
};

/**
 * 틀 줄마다 기한 · 상태 (틀 순서 그대로 59줄). 계획 · 주기 줄은 기한 없음 — 첫 범위는 보여 주기만.
 * 대상 사업인지는 화면이 flowApplies 로 먼저 본다 (제조AI 는 날짜가 계산돼도 범위 밖).
 */
export function flowRows(c: SiteCtx): FlowRow[] {
  const x: Env = { c, G: govItems(c), E: flowEvents(c) };
  return FLOW_MES_2026.map((row) => {
    const rule = RULES[row.no];
    const id = FLOW_GOV[row.no];
    const r: FlowCalc = rule ? rule(x) : id ? gov(x, id) : { due: '', dueFrom: 'none' };
    return { row, ...r };
  });
}

/** 지금 기한 목록(govItems)에만 있고 틀에 대응 줄이 없는 항목 (지금은 최종점검 준비 g_ready) */
export function flowCodeOnly(c: SiteCtx): Array<{ id: string; t: string; due: string; dueTxt: string }> {
  const mapped = new Set([...Object.values(FLOW_GOV), 'g_reeval']);
  return (govItems(c) ?? []).filter((g) => !mapped.has(g.id)).map((g) => ({ id: g.id, t: g.t, due: g.due, dueTxt: g.dueTxt }));
}

// ── 지금 묶음 ────────────────────────────────────────

const SECTION_OF: ReadonlyArray<(r: FlowRowDef) => boolean> = [
  (r) => r.sec === 'A',
  (r) => r.sec === 'B' && r.no <= 'B-05',
  (r) => r.sec === 'B' && r.no >= 'B-06' && r.no <= 'B-19',
  (r) => r.sec === 'B' && r.no >= 'B-20',
  // 사후관리: 인수인계 · 정산(B-28 ~ B-30)이 남아 있을 수 있어 같이 (R1 지적 3, 총괄 결정)
  (r) => r.sec === 'C' || (r.sec === 'B' && r.no >= 'B-28'),
];
/** 사업 단계(`siteStage(c).i`: 0 수주 · 1 착수 · 2 구축 · 3 마무리 · 4 사후관리) → 그 단계의 틀 줄 번호. R(주기 줄)은 늘 해당이라 목록에 넣지 않음 */
export function flowSectionOf(stageIndex: number): string[] {
  const f = SECTION_OF[stageIndex];
  return f ? FLOW_MES_2026.filter(f).map((r) => r.no) : [];
}
