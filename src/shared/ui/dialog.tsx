import { useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

/**
 * 묻는 창·알리는 창 — 브라우저 기본 창(주소가 붙은 회색 창) 대신 우리 화면 모양으로 띄운다.
 *
 *   if (!(await confirmDialog('이 방에서 나가시겠어요?'))) return;
 *   await alertDialog('저장하지 못했습니다.');
 *
 * 화면 맨 위에 DialogHost 를 한 번 둔다(main.tsx). 여러 개가 겹쳐 불리면 차례로 하나씩 보인다.
 * DialogHost 가 없는 곳(테스트 등)에서는 브라우저 기본 창으로 묻는다.
 * window.alert 는 installAlertBridge 가 이 창으로 돌린다 — 기본 창과 달리 뒤 코드를 멈추지 않고 바로 다음으로 넘어간다.
 * window.confirm 은 값을 바로 돌려줘야 해서 돌릴 수 없다 — 쓰는 곳에서 confirmDialog 로 바꾼다.
 */

interface DialogItem {
  id: number;
  kind: 'confirm' | 'alert';
  message: string;
  okLabel: string;
  cancelLabel: string;
  /** 지우기처럼 되돌리기 어려운 일 — 확인 단추를 빨갛게 */
  danger: boolean;
  resolve: (ok: boolean) => void;
}
export interface DialogOptions {
  okLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

let queue: DialogItem[] = [];
let nextId = 1;
let hosts = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const nativeAlert = typeof window !== 'undefined' ? window.alert.bind(window) : () => {};
const nativeConfirm = typeof window !== 'undefined' ? window.confirm.bind(window) : () => false;

function open(kind: DialogItem['kind'], message: string, opts: DialogOptions): Promise<boolean> {
  // 같은 알림이 이미 기다리고 있으면 한 장만 — 알림은 뒤 코드를 멈추지 않아, 되풀이해 부르는 곳에서 여러 장 쌓일 수 있다
  if (kind === 'alert' && queue.some((q) => q.kind === 'alert' && q.message === message)) return Promise.resolve(true);
  return new Promise((resolve) => {
    queue = [...queue, { id: nextId++, kind, message, okLabel: opts.okLabel ?? '확인', cancelLabel: opts.cancelLabel ?? '취소', danger: !!opts.danger, resolve }];
    emit();
  });
}

/** 묻는 창 — [확인]이면 true. Esc·바깥 누르기·[취소]는 false */
export function confirmDialog(message: string, opts: DialogOptions = {}): Promise<boolean> {
  if (hosts === 0) return Promise.resolve(nativeConfirm(message));
  return open('confirm', message, opts);
}

/** 알리는 창 — 닫으면 끝난다 */
export async function alertDialog(message: string, opts: Pick<DialogOptions, 'okLabel'> = {}): Promise<void> {
  if (hosts === 0) {
    nativeAlert(message);
    return;
  }
  await open('alert', message, opts);
}

/** window.alert 를 이 창으로 — 앱을 시작할 때 한 번(main.tsx) */
export function installAlertBridge(): void {
  window.alert = (message?: unknown) => {
    void alertDialog(message === undefined ? '' : String(message));
  };
}

/**
 * 창이 뜬 바로 뒤에는 누름을 받지 않는다 — 브라우저 기본 창도 그랬다.
 * Enter 를 눌러 뜬 창이 그 Enter 로 바로 닫히거나(초점이 [확인]으로 옮겨 가서), 두 번 누르기의 둘째 누름이 창에 떨어지는 것을 막는다
 */
const SETTLE_MS = 350;
let shownAt = 0;
const settling = () => performance.now() - shownAt < SETTLE_MS;

function close(item: DialogItem, ok: boolean) {
  if (settling()) return;
  queue = queue.filter((q) => q.id !== item.id);
  item.resolve(ok);
  emit();
}

/** 창을 그리는 자리 — 앱에 한 번만 둔다 */
export function DialogHost() {
  const item = useSyncExternalStore(subscribe, () => queue[0] ?? null);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    hosts++;
    return () => {
      hosts--;
    };
  }, []);
  const id = item?.id;
  useEffect(() => {
    if (id === undefined) return;
    const before = document.activeElement as HTMLElement | null;
    shownAt = performance.now();
    okRef.current?.focus();
    // 이 창이 떠 있는 동안 Esc·Enter 는 이 창의 것 — 뒤에 깔린 창(방 정보 등)이 같이 닫히지 않게 먼저 받아 멈춘다
    const onKey = (e: KeyboardEvent) => {
      const top = queue[0];
      if (!top || e.isComposing) return;
      // 창을 띄운 키를 누른 채 있는 동안(키 되풀이)·뜬 바로 뒤의 Enter·스페이스는 단추로 가지 않게
      if ((e.key === 'Enter' || e.key === ' ') && (e.repeat || settling())) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(top, false);
      } else if (e.key === 'Tab') {
        // 창 밖으로 초점이 나가지 않게 — 단추 사이만 오간다
        const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-app-dialog] button')];
        if (!buttons.length) return;
        e.preventDefault();
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
      } else if (e.key !== 'Enter' && e.key !== ' ') {
        // 뒤 화면의 단축키·입력으로 새지 않게(Enter·스페이스는 초점이 있는 단추가 받는다)
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      before?.focus?.();
    };
  }, [id]);
  if (!item) return null;
  const mobile = window.location.pathname.startsWith('/m');
  const button = `rounded-lg font-bold outline-none focus-visible:ring-2 focus-visible:ring-teal/40 ${mobile ? 'flex-1 py-2.5 text-[0.875rem]' : 'min-w-[4.5rem] px-4 py-2 text-[0.75rem]'}`;
  return createPortal(
    <div
      className="fixed inset-0 z-[2000000] flex items-center justify-center bg-navy-deep/45 p-5 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close(item, false);
      }}
    >
      <div
        data-app-dialog
        role={item.kind === 'alert' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-describedby="app-dialog-message"
        className={`w-full rounded-xl border border-border bg-panel shadow-[0_1.25rem_3.75rem_rgba(16,24,48,0.32)] ${mobile ? 'max-w-[20rem]' : 'max-w-[23rem]'}`}
      >
        <p id="app-dialog-message" className={`whitespace-pre-line break-words px-5 pb-4 pt-5 leading-relaxed text-ink ${mobile ? 'text-[0.9375rem]' : 'text-[0.8125rem]'}`}>
          {item.message}
        </p>
        <div className={`flex justify-end gap-2 px-5 pb-4 ${mobile ? '' : 'pt-0.5'}`}>
          {item.kind === 'confirm' && (
            <button type="button" onClick={() => close(item, false)} className={`${button} border border-border text-ink2 hover:bg-ink3/8`}>
              {item.cancelLabel}
            </button>
          )}
          <button ref={okRef} type="button" onClick={() => close(item, true)} className={`${button} text-white hover:opacity-90 ${item.danger ? 'bg-danger' : 'bg-teal'}`}>
            {item.okLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
