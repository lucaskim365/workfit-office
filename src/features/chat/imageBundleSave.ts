import type { Attachment } from '@/domain/chatMessage/schema';
import { zip } from '@/lib/sheet/zip';

/**
 * 사진·파일 묶음 전체 저장 — 화면에서 받아 저장만 한다(저장된 메시지·파일은 건드리지 않음).
 * - PC: ZIP 파일 하나
 * - 아이폰: 공유 창의 "이미지 N개 저장"으로 사진첩에 한 번에(파일은 공유 창의 "파일에 저장")
 * - 안드로이드: 한 장씩 다운로드(다운로드 폴더 사진은 갤러리에 바로 보인다 — 공유 창에는 '사진첩에 저장'이 따로 없다)
 */
export type BundleSaveTarget = 'zip' | 'share' | 'each';

/** 파일 이름으로 못 쓰는 글자(폴더 구분 / \, 윈도 금지 : * ? " < > |, 제어 문자)는 _ 로, 앞뒤 점·공백은 걷는다 */
function safeFileName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '');
}

/** 같은 이름이 겹치면 뒤의 것에 (2), (3)… 을 붙인다 — ZIP·다운로드 폴더에서 덮어쓰이지 않게. 못 쓰는 글자는 _ 로 */
export function uniqueFileNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    const name = safeFileName(raw) || '사진';
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    let candidate = name;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base} (${n})${ext}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 사진 묶음인가 파일 묶음인가 — 안내 글자·ZIP 이름만 다르다 */
export type BundleKind = 'photo' | 'file';

/** 사진_2026-12-11_5장.zip · 파일_2026-12-11_3개.zip */
export function bundleZipName(count: number, now = new Date(), kind: BundleKind = 'photo'): string {
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return kind === 'file' ? `파일_${day}_${count}개.zip` : `사진_${day}_${count}장.zip`;
}

/** 한 번에 받을 수 있는 크기 — 휴대폰·PC 메모리에 다 올려 묶으므로(첨부 하나는 10MB까지) */
export const MAX_BUNDLE_BYTES = 300 * 1024 * 1024;

/** 묶음 안에 들어갈 수 있는 크기인가 — 크기를 모르는 첨부는 0 으로 센다 */
export function bundleTooBig(attachments: readonly Attachment[]): boolean {
  return attachments.reduce((sum, a) => sum + (a.size || 0), 0) > MAX_BUNDLE_BYTES;
}

export interface BundleFetchResult {
  files: File[];
  /** 받지 못한 장수 */
  failed: number;
}

async function fetchBlob(url: string): Promise<Blob> {
  // no-store: 화면(<img>)이 먼저 받아 둔 캐시에는 CORS 허용 헤더가 없을 수 있다(download.ts 와 같은 이유)
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.blob();
}

/** 동시에 받는 장수 — 서버에 한꺼번에 몰리지 않게 */
const CONCURRENCY = 3;

/**
 * 묶음의 사진을 받는다. 순서는 묶음 그대로, 못 받은 것은 빼고 센다.
 * onProgress(받은 장수, 전체) — 실패한 것도 끝난 것으로 센다.
 */
export async function fetchBundle(
  attachments: Attachment[],
  onProgress: (done: number, total: number) => void,
  load: (url: string) => Promise<Blob> = fetchBlob,
): Promise<BundleFetchResult> {
  const total = attachments.length;
  const names = uniqueFileNames(attachments.map((a) => a.name));
  const results: (File | null)[] = new Array(total).fill(null);
  let next = 0;
  let done = 0;
  onProgress(0, total);
  const worker = async () => {
    while (next < total) {
      const i = next++;
      const att = attachments[i];
      try {
        const blob = await load(att.url);
        results[i] = new File([blob], names[i], { type: att.mime || blob.type || 'application/octet-stream' });
      } catch {
        results[i] = null;
      }
      done++;
      onProgress(done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, worker));
  const files = results.filter((f): f is File => f !== null);
  return { files, failed: total - files.length };
}

/** 받은 사진·파일 → ZIP. 사진·문서(엑셀·워드·PDF)는 대개 이미 압축돼 있어 다시 압축하지 않는다 */
export async function zipBundle(files: File[], now = new Date()): Promise<Blob> {
  const entries = await Promise.all(files.map(async (f) => [f.name, new Uint8Array(await f.arrayBuffer())] as [string, Uint8Array]));
  const bytes = await zip(entries, { store: true, modified: now });
  return new Blob([bytes as BlobPart], { type: 'application/zip' });
}

/** 휴대폰 공유 창으로 여러 장 — 'expired': 누른 지 오래돼 휴대폰이 막음(다시 누르면 됨) */
export async function shareBundle(files: File[]): Promise<'shared' | 'unsupported' | 'expired' | 'cancelled'> {
  if (typeof navigator.share !== 'function' || !navigator.canShare?.({ files })) return 'unsupported';
  try {
    await navigator.share({ files });
    return 'shared';
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === 'AbortError') return 'cancelled';
    if (name === 'NotAllowedError') return 'expired';
    return 'unsupported';
  }
}

/** 휴대폰 화면에서 어떻게 저장할지 — 아이폰은 공유 창, 안드로이드는 한 장씩, 그 밖은 ZIP */
export function mobileSaveTarget(): BundleSaveTarget {
  if (typeof navigator === 'undefined') return 'zip';
  const ua = navigator.userAgent.toLowerCase();
  const ios = /iphone|ipad|ipod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && typeof navigator.share === 'function') return 'share';
  if (/android/.test(ua)) return 'each';
  return 'zip';
}
