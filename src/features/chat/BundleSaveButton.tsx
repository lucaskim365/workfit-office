import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { Attachment } from '@/domain/chatMessage/schema';
import { saveBlob } from '@/mobile/chatFileStore';
import { bundleZipName, fetchBundle, shareBundle, zipBundle, type BundleSaveTarget } from './imageBundleSave';

type SaveState =
  | { kind: 'idle' }
  | { kind: 'loading'; done: number; total: number }
  /** 휴대폰: 다 받았는데 공유 창을 못 띄움(받는 사이 누른 지 오래됨) — 한 번 더 누르면 바로 띄운다 */
  | { kind: 'ready'; files: File[]; failed: number }
  /** how — 실제로 저장한 길(공유 창이 없어 ZIP 으로 넘어갔으면 zip) */
  | { kind: 'done'; saved: number; failed: number; how: BundleSaveTarget }
  | { kind: 'error' };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 안드로이드에서 한 장씩 받을 때 사이 간격 — 한꺼번에 누르면 브라우저가 일부를 버린다 */
const EACH_GAP_MS = 350;

function useBundleSave(attachments: Attachment[], target: BundleSaveTarget) {
  const [state, setState] = useState<SaveState>({ kind: 'idle' });
  const busy = useRef(false);

  // 끝난 안내는 잠깐 보이고 처음으로
  useEffect(() => {
    if (state.kind !== 'done' && state.kind !== 'error') return;
    const t = setTimeout(() => setState({ kind: 'idle' }), 4000);
    return () => clearTimeout(t);
  }, [state]);

  const finish = async (files: File[], failed: number, how: BundleSaveTarget) => {
    if (how === 'share') {
      const r = await shareBundle(files);
      if (r === 'shared') return setState({ kind: 'done', saved: files.length, failed, how });
      if (r === 'expired') return setState({ kind: 'ready', files, failed });
      if (r === 'cancelled') return setState({ kind: 'idle' }); // 사용자가 공유 창을 닫음 — 처음으로
      how = 'zip'; // 공유 창이 없으면 ZIP 으로
    }
    if (how === 'each') {
      for (const [i, f] of files.entries()) {
        if (i > 0) await sleep(EACH_GAP_MS);
        saveBlob(f, f.name);
      }
    } else {
      const now = new Date();
      saveBlob(await zipBundle(files, now), bundleZipName(files.length, now));
    }
    setState({ kind: 'done', saved: files.length, failed, how });
  };

  const run = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (state.kind === 'ready') return await finish(state.files, state.failed, 'share');
      const { files, failed } = await fetchBundle(attachments, (done, total) => setState({ kind: 'loading', done, total }));
      if (files.length === 0) return setState({ kind: 'error' });
      await finish(files, failed, target);
    } catch {
      setState({ kind: 'error' });
    } finally {
      busy.current = false;
    }
  };

  return { state, run };
}

function labelOf(state: SaveState, count: number): string {
  switch (state.kind) {
    case 'loading':
      return `받는 중 ${state.done}/${state.total}`;
    case 'ready':
      return '눌러서 사진첩에 저장';
    case 'done':
      return state.failed ? `${state.saved}장 저장 · ${state.failed}장 못 받음` : state.how === 'zip' ? '압축 파일로 저장했어요' : '저장했어요';
    case 'error':
      return '사진을 받지 못했어요';
    default:
      return `전체 저장 (${count}장)`;
  }
}

/**
 * 사진 묶음 전체 저장 단추.
 * variant — viewer: 크게 보기 창 위쪽 줄(어두운 바탕), bubble: 사진 묶음 위에 얹는 작은 단추,
 * row: 말풍선 안 맨 아래 줄(늘 보임 — 글·파일 줄을 덮지 않게 사진 위가 아닌 곳에 둘 때).
 * bubble 은 묶음(부모의 group/bundle)에 마우스를 올렸을 때만 보이고(숨은 동안은 눌리지도 않음),
 * 받는 중·결과 안내 중에는 계속 보인다.
 */
export function BundleSaveButton({
  attachments,
  target,
  variant,
  className = '',
}: {
  attachments: Attachment[];
  target: BundleSaveTarget;
  variant: 'viewer' | 'bubble' | 'row';
  className?: string;
}) {
  const { state, run } = useBundleSave(attachments, target);
  const label = labelOf(state, attachments.length);
  const loading = state.kind === 'loading';
  const look =
    variant === 'viewer'
      ? 'h-8 rounded-lg bg-white/15 px-2.5 text-[0.75rem] text-white hover:bg-white/25 active:bg-white/25'
      : variant === 'row'
        ? 'h-6 rounded-full bg-black/[0.06] px-2.5 text-[0.6875rem] text-ink2 hover:bg-black/[0.12]'
        : `h-7 rounded-full bg-black/60 px-2.5 text-[0.6875rem] text-white shadow-sm backdrop-blur-sm hover:bg-black/75 ${
            state.kind === 'idle'
              ? 'pointer-events-none opacity-0 transition-opacity group-hover/bundle:pointer-events-auto group-hover/bundle:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100'
              : ''
          }`;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void run();
      }}
      disabled={loading}
      aria-live="polite"
      title={target === 'zip' ? '묶음의 사진을 압축 파일(ZIP) 하나로 받습니다' : '묶음의 사진을 모두 휴대폰에 저장합니다'}
      className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 font-bold whitespace-nowrap disabled:cursor-default ${look} ${className}`}
    >
      <Download size={variant === 'viewer' ? 14 : 12} className={loading ? 'animate-pulse' : ''} />
      {label}
    </button>
  );
}
