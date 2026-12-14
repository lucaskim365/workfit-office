import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { Attachment } from '@/domain/chatMessage/schema';
import { saveBlob } from '@/mobile/chatFileStore';
import { bundleTooBig, bundleZipName, fetchBundle, shareBundle, zipBundle, type BundleKind, type BundleSaveTarget } from './imageBundleSave';

type SaveState =
  | { kind: 'idle' }
  | { kind: 'loading'; done: number; total: number }
  /** 휴대폰: 다 받았는데 공유 창을 못 띄움(받는 사이 누른 지 오래됨) — 한 번 더 누르면 바로 띄운다 */
  | { kind: 'ready'; files: File[]; failed: number }
  /** how — 실제로 저장한 길(공유 창이 없어 ZIP 으로 넘어갔으면 zip) */
  | { kind: 'done'; saved: number; failed: number; how: BundleSaveTarget }
  | { kind: 'error' }
  /** 한꺼번에 받기엔 너무 큼(MAX_BUNDLE_BYTES) */
  | { kind: 'tooBig' };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 안드로이드에서 한 장씩 받을 때 사이 간격 — 한꺼번에 누르면 브라우저가 일부를 버린다 */
const EACH_GAP_MS = 350;

function useBundleSave(attachments: Attachment[], target: BundleSaveTarget, bundleKind: BundleKind, onSaved?: () => void) {
  const [state, setState] = useState<SaveState>({ kind: 'idle' });
  const busy = useRef(false);
  // 화면에서 사라졌으면(파일함 [취소]·탭 바꿈·닫기) 받던 것을 저장하지 않는다
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // 고른 것이 바뀌면 '다시 눌러 저장'(받아 둔 옛 묶음)은 버린다
  const attKey = attachments.map((a) => a.url).join('|');
  useEffect(() => {
    setState((s) => (s.kind === 'ready' ? { kind: 'idle' } : s));
  }, [attKey]);

  // 끝난 안내는 잠깐 보이고 처음으로
  useEffect(() => {
    if (state.kind !== 'done' && state.kind !== 'error' && state.kind !== 'tooBig') return;
    const t = setTimeout(() => setState({ kind: 'idle' }), 4000);
    return () => clearTimeout(t);
  }, [state]);

  /** 다 받았을 때만 알린다 — 못 받은 것이 있으면 고른 것을 그대로 두어 다시 받을 수 있게 */
  const saved = (failed: number) => {
    if (failed === 0) onSaved?.();
  };

  const finish = async (files: File[], failed: number, how: BundleSaveTarget) => {
    if (!alive.current) return;
    if (how === 'share') {
      const r = await shareBundle(files);
      if (r === 'shared') {
        setState({ kind: 'done', saved: files.length, failed, how });
        return saved(failed);
      }
      if (r === 'expired') return setState({ kind: 'ready', files, failed });
      if (r === 'cancelled') return setState({ kind: 'idle' }); // 사용자가 공유 창을 닫음 — 처음으로
      how = 'zip'; // 공유 창이 없거나 못 넘기는 종류(엑셀·한글 등)면 ZIP 으로
    }
    if (how === 'each') {
      for (const [i, f] of files.entries()) {
        if (i > 0) await sleep(EACH_GAP_MS);
        if (!alive.current) return;
        saveBlob(f, f.name);
      }
    } else {
      const now = new Date();
      saveBlob(await zipBundle(files, now), bundleZipName(files.length, now, bundleKind));
    }
    setState({ kind: 'done', saved: files.length, failed, how });
    saved(failed);
  };

  const run = async () => {
    if (busy.current) return;
    if (state.kind !== 'ready' && attachments.length === 0) return;
    if (state.kind !== 'ready' && bundleTooBig(attachments)) return setState({ kind: 'tooBig' });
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

function labelOf(state: SaveState, count: number, bundleKind: BundleKind, idleLabel: string): string {
  const unit = bundleKind === 'file' ? '개' : '장';
  switch (state.kind) {
    case 'loading':
      return `받는 중 ${state.done}/${state.total}`;
    case 'ready':
      return bundleKind === 'file' ? '눌러서 저장' : '눌러서 사진첩에 저장';
    case 'done':
      return state.failed
        ? `${state.saved}${unit} 저장 · ${state.failed}${unit} 못 받음`
        : state.how === 'zip'
          ? '압축 파일로 저장했어요'
          : '저장했어요';
    case 'error':
      return bundleKind === 'file' ? '파일을 받지 못했어요' : '사진을 받지 못했어요';
    case 'tooBig':
      return '300MB를 넘어요';
    default:
      return `${idleLabel} (${count}${unit})`;
  }
}

/**
 * 사진·파일 묶음 전체 저장 단추.
 * variant — viewer: 크게 보기 창 위쪽 줄(어두운 바탕), bubble: 사진 묶음 위에 얹는 작은 단추,
 * row: 말풍선 안 맨 아래 줄(늘 보임 — 글·파일 줄을 덮지 않게 사진 위가 아닌 곳에 둘 때),
 * bar: 파일함에서 고른 것 저장(파란 단추).
 * bubble 은 묶음(부모의 group/bundle)에 마우스를 올렸을 때만 보이고(숨은 동안은 눌리지도 않음),
 * 받는 중·결과 안내 중에는 계속 보인다.
 * label — 처음 글자(뒤에 '(3장)'·'(3개)'가 붙는다). onSaved — 저장을 마쳤을 때(파일함: 고른 것 비우기).
 */
export function BundleSaveButton({
  attachments,
  target,
  variant,
  kind = 'photo',
  label: idleLabel = '전체 저장',
  onSaved,
  onBusyChange,
  className = '',
}: {
  attachments: Attachment[];
  target: BundleSaveTarget;
  variant: 'viewer' | 'bubble' | 'row' | 'bar';
  kind?: BundleKind;
  label?: string;
  onSaved?: () => void;
  /** 받는 중인지 — 파일함은 받는 동안 고르기를 막는다 */
  onBusyChange?: (busy: boolean) => void;
  className?: string;
}) {
  const { state, run } = useBundleSave(attachments, target, kind, onSaved);
  const working = state.kind === 'loading';
  useEffect(() => {
    onBusyChange?.(working);
  }, [working, onBusyChange]);
  const label = labelOf(state, attachments.length, kind, idleLabel);
  const loading = state.kind === 'loading';
  const empty = state.kind === 'idle' && attachments.length === 0;
  const look =
    variant === 'viewer'
      ? 'h-8 rounded-lg bg-white/15 px-2.5 text-[0.75rem] text-white hover:bg-white/25 active:bg-white/25'
      : variant === 'row'
        ? 'h-6 rounded-full bg-black/[0.06] px-2.5 text-[0.6875rem] text-ink2 hover:bg-black/[0.12]'
        : variant === 'bar'
          ? 'h-9 justify-center rounded-lg bg-[#1890ff] px-3.5 text-[0.78125rem] text-white hover:bg-[#1677d9] disabled:bg-black/15'
          : `h-7 rounded-full bg-black/60 px-2.5 text-[0.6875rem] text-white shadow-sm backdrop-blur-sm hover:bg-black/75 ${
              state.kind === 'idle'
                ? 'pointer-events-none opacity-0 transition-opacity group-hover/bundle:pointer-events-auto group-hover/bundle:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100'
                : ''
            }`;
  const what = kind === 'file' ? '파일' : '사진';
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void run();
      }}
      disabled={loading || empty}
      aria-live="polite"
      title={target === 'zip' ? `${what}을 압축 파일(ZIP) 하나로 받습니다` : `${what}을 모두 휴대폰에 저장합니다`}
      className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 font-bold whitespace-nowrap disabled:cursor-default ${look} ${className}`}
    >
      <Download size={variant === 'viewer' ? 14 : variant === 'bar' ? 15 : 12} className={loading ? 'animate-pulse' : ''} />
      {label}
    </button>
  );
}
