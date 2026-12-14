import { useCallback, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import type { Attachment } from '@/domain/chatMessage/schema';
import type { RoomFile } from '@/domain/chatMessage/roomFiles';
import { BundleSaveButton } from './BundleSaveButton';
import type { BundleKind, BundleSaveTarget } from './imageBundleSave';

/**
 * 파일함 골라 받기(웹·PWA 공용) — [선택]을 누르면 사진·파일마다 체크 표시가 생기고, 고른 것만 한 번에 저장한다.
 * 고르는 동안 사진을 누르면 크게 보기 대신 고르기, 파일 줄을 누르면 내려받기·열기 대신 고르기.
 */
export function useFileBoxSelection(items: readonly RoomFile[]) {
  const [selecting, setSelecting] = useState(false);
  const [keys, setKeys] = useState<ReadonlySet<string>>(() => new Set());
  /** 받는 중 — 고른 것을 바꾸거나 [취소]·탭 바꾸기를 막는다(받는 묶음과 화면이 어긋나지 않게) */
  const [locked, setLocked] = useState(false);
  // 목록에 없는 것(지운 메시지 등)은 세지 않는다 — 고른 순서가 아니라 목록 순서(최신순)로
  const chosen: Attachment[] = useMemo(() => items.filter((f) => keys.has(f.key)).map((f) => f.attachment), [items, keys]);
  const allChosen = items.length > 0 && chosen.length === items.length;
  const clear = useCallback(() => setKeys(new Set()), []);
  return {
    selecting,
    locked,
    setLocked,
    isChosen: (key: string) => keys.has(key),
    chosen,
    allChosen,
    toggle: (key: string) => {
      if (locked) return;
      setKeys((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    },
    toggleAll: () => {
      if (!locked) setKeys(allChosen ? new Set() : new Set(items.map((f) => f.key)));
    },
    clear,
    start: () => setSelecting(true),
    stop: () => {
      if (locked) return;
      setSelecting(false);
      setKeys(new Set());
    },
  };
}

export type FileBoxSelection = ReturnType<typeof useFileBoxSelection>;

/** 동그란 체크 표시 — 사진 위(onPhoto)는 흰 테두리 */
export function SelectMark({ on, onPhoto = false }: { on: boolean; onPhoto?: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${
        on ? 'border-[#1890ff] bg-[#1890ff] text-white' : onPhoto ? 'border-white bg-black/25 text-transparent' : 'border-black/25 bg-white text-transparent'
      }`}
    >
      <Check size={12} strokeWidth={3} />
    </span>
  );
}

/** 고르는 동안 아래에 붙는 줄 — [전체 선택] [저장 (N개)] */
export function FileBoxSelectBar({
  sel,
  kind,
  target,
}: {
  sel: FileBoxSelection;
  kind: BundleKind;
  target: BundleSaveTarget;
}) {
  if (!sel.selecting) return null;
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-black/10 bg-white px-3 py-2" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}>
      <button
        type="button"
        onClick={sel.toggleAll}
        disabled={sel.locked}
        aria-pressed={sel.allChosen}
        className="flex cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-[0.78125rem] font-bold text-ink2 hover:bg-black/5 disabled:cursor-default disabled:opacity-50"
      >
        <SelectMark on={sel.allChosen} />
        전체 선택
      </button>
      <span className="flex-1" />
      <BundleSaveButton
        attachments={sel.chosen}
        target={target}
        variant="bar"
        kind={kind}
        label="선택 저장"
        onSaved={sel.clear}
        onBusyChange={sel.setLocked}
      />
    </div>
  );
}

/** 머리줄 [선택]/[취소] 단추 */
export function FileBoxSelectToggle({ sel, disabled, className = '' }: { sel: FileBoxSelection; disabled?: boolean; className?: string }) {
  if (disabled && !sel.selecting) return null;
  return (
    <button
      type="button"
      onClick={sel.selecting ? sel.stop : sel.start}
      disabled={sel.locked}
      aria-pressed={sel.selecting}
      className={`shrink-0 cursor-pointer rounded-lg px-2.5 py-1 text-[0.78125rem] font-bold disabled:cursor-default disabled:opacity-50 ${className}`}
    >
      {sel.selecting ? '취소' : '선택'}
    </button>
  );
}
