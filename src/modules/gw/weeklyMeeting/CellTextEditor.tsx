import { useImperativeHandle, useLayoutEffect, useRef, type ClipboardEvent, type KeyboardEvent, type Ref } from 'react';
import { marksOfRuns, normalizeMarks, textRuns, type TextMark, type TextRun } from '@/lib/sheet';
import type { CellText } from '@/domain/weeklyMeeting/cellEdit';

/** 글자 꾸밈 — 굵게·기울임·취소선 */
export type Flags = Pick<TextRun, 'b' | 'i' | 'x'>;
export const PLAIN: Flags = { b: false, i: false, x: false };
/** 브라우저의 꾸밈 명령 이름 */
const COMMANDS = { b: 'bold', i: 'italic', x: 'strikeThrough' } as const;

const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 글과 꾸밈 구간 → 글상자에 넣을 HTML(줄바꿈은 br, 꾸밈은 b·i·s) */
function toHtml(text: string, marks: readonly TextMark[]): string {
  return textRuns(text, marks)
    .map((run) => {
      let html = escapeHtml(run.text).replace(/\n/g, '<br>');
      if (run.b) html = `<b>${html}</b>`;
      if (run.i) html = `<i>${html}</i>`;
      if (run.x) html = `<s>${html}</s>`;
      return html;
    })
    .join('');
}

/** 글상자 내용 → 꾸밈이 같은 글 조각들. 글상자에는 글자·br·꾸밈 태그만 생기게 해 두지만(Enter·붙여넣기·끌어다 놓기를 직접 처리), 문단 상자가 생겨도 줄은 지킨다 */
function readRuns(root: HTMLElement): TextRun[] {
  const runs: TextRun[] = [];
  const walk = (node: Node, f: Flags) => {
    if (node.nodeType === Node.TEXT_NODE) {
      runs.push({ text: node.nodeValue ?? '', ...f });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === 'BR') {
      runs.push({ text: '\n', ...f });
      return;
    }
    // 브라우저가 문단 상자(div·p·li)를 만들었으면 새 줄로 읽는다 — 줄바꿈이 조용히 사라지지 않게
    if (node !== root && /^(DIV|P|LI)$/.test(node.tagName)) {
      const last = runs[runs.length - 1];
      if (last && !last.text.endsWith('\n')) runs.push({ text: '\n', ...PLAIN });
    }
    const st = node.style;
    const next: Flags = {
      b: f.b || /^(B|STRONG)$/.test(node.tagName) || st.fontWeight === 'bold' || Number(st.fontWeight) >= 600,
      i: f.i || /^(I|EM)$/.test(node.tagName) || st.fontStyle === 'italic',
      x: f.x || /^(S|STRIKE|DEL)$/.test(node.tagName) || st.textDecoration.includes('line-through'),
    };
    node.childNodes.forEach((child) => walk(child, node === root ? PLAIN : next));
  };
  walk(root, PLAIN);
  return runs;
}

/** 줄을 바꾼다 — 브라우저가 문단(div)을 만들지 않게 br 로 */
const lineBreak = () => document.execCommand('insertLineBreak');

export interface CellTextEditorHandle {
  /** 고른 글자(또는 이제부터 쓸 글자)의 꾸밈을 켜고 끈다 */
  toggle: (flag: keyof Flags) => void;
  /** 쓴 글로 마친다(단추로 마칠 때 — 휴대폰) */
  commit: () => void;
  /** 쓴 글을 버린다 */
  cancel: () => void;
}

/**
 * 시트 칸 안에서 바로 글을 고치는 상자 — 구글 시트의 칸 편집처럼 그 칸 자리에서 쓴다.
 * Enter·Alt+Enter 줄바꿈, Ctrl+Enter·Tab·칸 밖 누르기로 마침(onCommit), Esc 로 버림(onCancel).
 * initial 은 처음 한 번만 읽는다(상자 내용은 브라우저가 직접 고치므로 다시 그리지 않는다).
 */
export function CellTextEditor({
  ref,
  initial,
  label,
  onCommit,
  onCancel,
  onDirty,
  onActive,
}: {
  ref?: Ref<CellTextEditorHandle>;
  initial: CellText;
  label: string;
  /** 마침 — how 'tab' 이면 옆 칸으로 넘어가려던 것 */
  onCommit: (next: CellText, how: 'blur' | 'key' | 'tab') => void;
  onCancel: () => void;
  /** 처음 고쳤을 때 */
  onDirty: () => void;
  /** 커서 자리의 꾸밈(도구 단추 눌림 표시용) */
  onActive: (flags: Flags) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // 마치거나 버린 뒤 뒤따라 오는 blur 를 한 번 더 마침으로 보지 않게
  const done = useRef(false);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.innerHTML = toHtml(initial.text, initial.marks);
    el.focus();
    // 커서를 글 끝에
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    // 문단 나누기(Enter 가 keydown 을 거치지 않고 들어오는 경우 — 조합 확정 등)는 줄바꿈으로 바꾼다
    const noParagraph = (e: InputEvent) => {
      if (e.inputType !== 'insertParagraph') return;
      e.preventDefault();
      lineBreak();
    };
    el.addEventListener('beforeinput', noParagraph);
    return () => el.removeEventListener('beforeinput', noParagraph);
    // 처음 한 번만 — 그 뒤 상자 내용은 브라우저가 가진 것이 기준이다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const syncActive = () => onActive({ b: document.queryCommandState(COMMANDS.b), i: document.queryCommandState(COMMANDS.i), x: document.queryCommandState(COMMANDS.x) });

  const read = (): CellText => {
    const { text, marks } = marksOfRuns(box.current ? readRuns(box.current) : []);
    // 끝의 빈 줄·빈칸은 뗀다(브라우저가 줄 끝에 넣는 자리 표시 br 포함)
    const trimmed = text.replace(/\s+$/, '');
    return { text: trimmed, marks: normalizeMarks(marks, trimmed.length) };
  };

  const commit = (how: 'blur' | 'key' | 'tab') => {
    if (done.current) return;
    done.current = true;
    onCommit(read(), how);
  };

  const toggle = (flag: keyof Flags) => {
    document.execCommand(COMMANDS[flag]);
    onDirty();
    syncActive();
  };
  const cancel = () => {
    if (done.current) return;
    done.current = true;
    onCancel();
  };
  useImperativeHandle(ref, () => ({ toggle, commit: () => commit('key'), cancel }));

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // 칸 선택용 단축키(바깥 상자)로 새지 않게
    e.stopPropagation();
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Enter' && mod) {
      e.preventDefault();
      commit('key');
    } else if (e.key === 'Enter') {
      // 한글 조합 중의 Enter 는 브라우저에 맡긴다(조합 확정)
      if (e.nativeEvent.isComposing) return;
      e.preventDefault();
      lineBreak();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      commit('tab');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    } else if (mod && e.shiftKey && e.key.toLowerCase() === 'x') {
      e.preventDefault();
      toggle('x');
    } else if (mod && e.key.toLowerCase() === 'u') {
      // 밑줄은 쓰지 않는다
      e.preventDefault();
    }
  };

  // 붙여넣기는 글자만 — 다른 곳의 글꼴·색·표가 따라오지 않게
  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const lines = e.clipboardData.getData('text/plain').replace(/\r/g, '').split('\n');
    lines.forEach((line, k) => {
      if (k) lineBreak();
      if (line) document.execCommand('insertText', false, line);
    });
  };

  return (
    <div
      ref={box}
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      contentEditable
      suppressContentEditableWarning
      onInput={() => {
        onDirty();
        syncActive();
      }}
      onKeyDown={onKeyDown}
      onKeyUp={syncActive}
      onMouseUp={syncActive}
      onFocus={syncActive}
      onBlur={() => commit('blur')}
      onPaste={onPaste}
      // 끌어다 놓기는 받지 않는다(서식 있는 글이 그대로 들어오므로) — 붙여넣기를 쓴다
      onDrop={(e) => e.preventDefault()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="min-h-[7rem] cursor-text whitespace-pre-wrap break-words outline-none [overflow-wrap:anywhere]"
    />
  );
}
