/**
 * 파일 올리기 실패 사유 — 사용자가 읽고 다음에 뭘 할지 알 수 있는 문장으로.
 *
 * 올리기는 두 단계다: ① 서명 API에서 올릴 주소 받기(sign) → ② 그 주소로 파일 보내기(put).
 * 파일 서버(nginx)가 '너무 큼(413)'으로 끊을 때는 CORS 헤더가 없어 브라우저가 상태 코드를 못 읽고
 * 'Failed to fetch'만 준다(status 없음). 그래서 ①은 됐는데 ②만 응답 없이 실패한 큰 파일은
 * 크기 문제로 "추정"해 안내한다. 서버가 413을 읽을 수 있게 내주면(add_header … always) 확정 문구가 된다.
 */
export class UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UploadError';
  }
}

export interface UploadFailure {
  /** 실패한 단계 */
  step: 'sign' | 'put';
  /** 서버가 준 상태 코드 — 응답을 못 받았으면(Failed to fetch) 없음 */
  status?: number;
  /** 브라우저가 인터넷에 붙어 있는지(navigator.onLine) */
  online: boolean;
  /** 파일 크기(바이트) */
  bytes: number;
}

/** 이보다 작은 파일은 응답 없이 실패해도 크기 탓을 하지 않는다(파일 서버 제한보다 한참 작다). */
const SIZE_SUSPECT_BYTES = 5 * 1024 * 1024;

const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1) + 'MB';

export function uploadFailMessage({ step, status, online, bytes }: UploadFailure): string {
  if (!online) return '인터넷 연결이 끊겨 있어요. 연결을 확인하고 다시 시도해 주세요.';
  if (step === 'sign') {
    if (status === 401) return '로그인이 만료됐어요. 다시 로그인해 주세요.';
    if (status === undefined) return '파일 서버에 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요.';
    return `파일 서버가 올리기를 준비하지 못했어요 (코드 ${status}). 잠시 뒤 다시 시도해 주세요.`;
  }
  if (status === 413) return `파일(${mb(bytes)})이 너무 커서 파일 서버가 받지 않았어요. 더 작게 나눠서 올려 주세요.`;
  if (status !== undefined) return `파일 서버가 업로드를 거절했어요 (코드 ${status}).`;
  return bytes > SIZE_SUSPECT_BYTES
    ? `파일(${mb(bytes)})이 너무 커서 파일 서버가 받지 않은 것 같아요. 더 작게 나눠서 올려 주세요.`
    : '파일을 올리는 중에 연결이 끊겼어요. 다시 시도해 주세요.';
}
