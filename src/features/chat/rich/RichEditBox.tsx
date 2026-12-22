import { useEffect, useMemo, useRef, useState, type ChangeEvent, type MutableRefObject } from 'react';
import { Paperclip, X } from 'lucide-react';
import { useEditMessage, useEditRich } from '@/features/chat/useChatThread';
import { ChatRichEditor, type ChatRichEditorHandle, type MentionCandidate } from '@/features/chat/rich/ChatRichEditor';
import { FileKindIcon } from '@/features/chat/FileKindIcon';
import {
  isEmptyRich,
  isPlainOnlyRich,
  isRichBodyTooLong,
  parseRichBody,
  imageIdsOfRich,
  textOfPlainOnlyRich,
  richDocOfPlainText,
} from '@/domain/chatMessage/richBody';
import { MAX_ATTACHMENT_BYTES, type Attachment, type ChatMessage } from '@/domain/chatMessage/schema';
import { fmtSize } from '@/mobile/chatUtils';
import { useAuth } from '@/app/auth/AuthProvider';
import { isOpenTicket } from '@/domain/chatTicket/rules';
import type { ChatTicket } from '@/domain/chatTicket/schema';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import { useChatRooms } from '@/features/chat/useChatRooms';
import { useEditTicket, useTicketOfMessage } from '@/features/chat/tickets/useChatTickets';
import { TicketFieldsView, useTicketFields } from '@/features/chat/tickets/TicketRegisterModal';

/** 수정 창 크기를 맞출 말풍선 크기(px) */
export interface EditBoxSize {
  width: number;
  height: number;
}

/** 짧은 말풍선이라도 수정 창은 이만큼은 넓게 */
const MIN_EDIT_WIDTH = 360;
/** 한 줄짜리 말풍선이라도 편집 영역은 세 줄쯤은 보이게 */
const MIN_EDIT_HEIGHT = 60;
/** 사진이 많은 말풍선이라도 편집 영역은 이 높이까지만 늘리고 안에서 넘겨 본다 */
const MAX_EDIT_HEIGHT = 480;
/** 휴대폰 — 말풍선 크기를 재지 않고 화면 폭을 다 쓰며, 편집 영역은 이 높이로 열어 이만큼까지 늘린다(키보드가 올라와도 보이게) */
const MOBILE_EDIT_MIN_HEIGHT = 120;
const MOBILE_EDIT_MAX_HEIGHT = 280;

/** 수정 창에 파일을 넣는 함수 — 대화 화면이 끌어놓은 파일을 수정 중인 메시지로 보낼 때 쓴다 */
export type EditAttach = (files: FileList | File[]) => void;

/** 새로 붙인 파일(사진이 아닌 것 — 사진은 본문 커서 자리에 들어간다) */
interface StagedFile {
  id: string;
  file: File;
}

/**
 * 메시지 수정 — 말풍선 자리에서 입력창과 같은 편집기를 연다. PC와 모바일이 같이 쓴다.
 * - 사진·파일은 처음 보낼 때처럼: 📎·붙여넣기·끌어놓기로 더하고, 본문 사진은 지우면 빠진다. 파일은 목록에서 뺀다.
 * - 평문 메시지도 여기서 고친다. 글만 고치면 평문 그대로 저장하고, 꾸밈·사진·파일이 생기면 서식 메시지로 바꾼다.
 * - fitTo — 수정을 누른 말풍선의 크기. 수정 창을 그 크기로 연다(너무 좁으면 MIN_EDIT_WIDTH).
 * - attachRef — 열려 있는 동안 파일 넣는 함수를 걸어 둔다. 대화 화면 어디에 끌어놓아도 입력창이 아니라 이 수정 창에 들어가게.
 */
type EditBoxProps = {
  message: ChatMessage;
  onDone: () => void;
  variant?: 'desktop' | 'mobile';
  fitTo?: EditBoxSize | null;
  /** @멘션 후보 — 입력창과 같게 */
  members?: MentionCandidate[];
  attachRef?: MutableRefObject<EditAttach | null>;
};

/**
 * 내가 보낸, 끝나지 않은 업무의 메시지면 편집기 아래에 업무 칸(받는 사람·기한·중요)을 붙여 [저장] 한 번에 같이 고친다.
 * 업무를 늦게 읽어 와도 처음 값에서 시작하도록 업무가 정해지면 한 번 다시 연다(key).
 * 고치는 중에 업무가 끝나면(받는 사람이 완료·취소) 다시 열지 않는다 — 치던 글을 지키고 업무 칸만 접는다.
 */
export function RichEditBox(props: EditBoxProps) {
  const { user } = useAuth();
  const me = user?.id ?? '';
  const found = useTicketOfMessage(props.message.id);
  const ticket = found && found.issuerId === me && isOpenTicket(found) ? found : undefined;
  const { data: rooms = [] } = useChatRooms(me || undefined);
  const room = rooms.find((r) => r.id === props.message.roomId);
  const [heldId, setHeldId] = useState('');
  if (ticket && !heldId) setHeldId(ticket.id);
  return <EditBox key={heldId || 'plain'} {...props} ticket={ticket} ticketEnded={!!heldId && !ticket} room={room} me={me} meName={user?.name ?? ''} />;
}

function EditBox({
  message,
  onDone,
  variant = 'desktop',
  fitTo,
  members,
  attachRef,
  ticket,
  ticketEnded,
  room,
  me,
  meName,
}: EditBoxProps & { ticket?: ChatTicket; /** 고치는 중에 업무가 끝났다 */ ticketEnded: boolean; room?: ChatRoom; me: string; meName: string }) {
  const editorRef = useRef<ChatRichEditorHandle>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const editRich = useEditRich(message.roomId);
  const editText = useEditMessage(message.roomId);
  const isRich = message.format === 'rich';
  const initialDoc = useMemo(
    () => (isRich ? parseRichBody(message.body) : richDocOfPlainText(message.text ?? '')),
    [isRich, message.body, message.text],
  );
  const existing = useMemo(() => message.attachments ?? [], [message.attachments]);
  /** 본문 속 사진의 첨부 id — 파일 종류(mime)가 비었거나 달라도(HEIC 등) 사진이다 */
  const inlineIds = useMemo(() => new Set(imageIdsOfRich(initialDoc)), [initialDoc]);
  const isInline = (a: Attachment) => Boolean(a.id && inlineIds.has(a.id));
  /** 이미 올라가 있는 파일(본문 밖, 사진 아닌 것) 중 남길 것 — 목록에서 X 로 뺀다. 본문 사진은 본문에서 지운다 */
  const [keptFiles, setKeptFiles] = useState<Attachment[]>(() => existing.filter((a) => !isInline(a) && !a.mime.startsWith('image/')));
  const [staged, setStaged] = useState<StagedFile[]>([]);
  const tf = useTicketFields({ ticket, room, me });
  const editTicket = useEditTicket();
  const pending = editRich.isPending || editText.isPending || editTicket.isPending;
  /** 저장 중 — Ctrl+Enter 를 연달아 눌러도 한 번만(편집기가 잠기기 전에 두 번 들어올 수 있다) */
  const saving = useRef(false);

  // PC: 열리면 바로 글 끝에서 쓰게 하고, 대화 맨 아래 메시지라도 창 전체가 보이게 내린다.
  // 휴대폰은 예전처럼 두고(키보드가 올라오며 화면이 줄어 스크롤이 어긋난다) 사용자가 눌러서 쓴다.
  useEffect(() => {
    if (variant === 'mobile') return;
    const t = requestAnimationFrame(() => {
      editorRef.current?.focus();
      boxRef.current?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(t);
  }, [variant]);

  /** 사진은 본문 커서 자리에, 그 밖의 파일은 아래 목록에 — 입력창과 같다 */
  const attachFiles = (files: FileList | File[]) => {
    const images: File[] = [];
    const others: StagedFile[] = [];
    for (const file of Array.from(files)) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        window.alert(`파일 [${file.name}]이 너무 큽니다. 최대 ${Math.floor(MAX_ATTACHMENT_BYTES / 1024 / 1024)}MB까지 전송할 수 있습니다.`);
        continue;
      }
      if (file.type.startsWith('image/')) images.push(file);
      else others.push({ id: `${file.name}-${Date.now()}-${Math.random()}`, file });
    }
    if (images.length) editorRef.current?.insertImages(images);
    if (others.length) setStaged((prev) => [...prev, ...others]);
  };
  // 열려 있는 동안만 걸어 두고, 닫히면 비운다(끌어놓기가 다시 입력창으로 가게)
  useEffect(() => {
    if (!attachRef) return;
    attachRef.current = attachFiles;
    return () => { attachRef.current = null; };
  });
  const onPickFile = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) attachFiles(e.target.files);
    e.target.value = '';
  };

  const save = async () => {
    if (saving.current) return;
    const draft = editorRef.current?.getDraft();
    if (!draft) return;
    const hasFiles = keptFiles.length > 0 || staged.length > 0;
    if (isEmptyRich(draft.doc) && !hasFiles) {
      window.alert('내용을 입력해 주세요.');
      return;
    }
    const plainEdit = !isRich && !hasFiles && isPlainOnlyRich(draft.doc);
    if (!plainEdit && isRichBodyTooLong(draft.doc)) {
      window.alert('메시지가 너무 깁니다. 나누어 보내 주세요.');
      return;
    }
    if (ticket && !tf.picked.length) {
      window.alert('받는 사람을 한 명 이상 골라 주세요.');
      return;
    }
    saving.current = true;
    try {
      if (plainEdit) {
        // 평문 메시지에서 글만 고침 — 평문 그대로. 자르지 않고(요약용 plainTextOfRich 는 4000자에서 자른다),
        // 예전 수정 칸처럼 앞뒤 공백만 걷는다. 바뀐 게 없으면 저장하지 않는다('수정됨'이 붙지 않게).
        const text = textOfPlainOnlyRich(draft.doc).trim();
        if (text !== (message.text ?? '').trim()) await editText.mutateAsync({ messageId: message.id, text });
      } else {
        // 남길 첨부 = 본문 사진(본문에서 지운 것은 저장할 때 빠진다) + 목록에 남긴 파일
        const keep = [...existing.filter((a) => isInline(a) || a.mime.startsWith('image/')), ...keptFiles];
        await editRich.mutateAsync({
          message: { ...message, attachments: keep },
          draft: { doc: draft.doc, pendingImages: draft.pendingImages, files: staged.map((s) => s.file) },
          actorName: message.senderName,
        });
      }
      // 업무 칸 — 바뀌었을 때만(메시지 글은 업무 글로 따라간다)
      if (ticket && tf.changed) {
        try {
          await editTicket.mutateAsync({ id: ticket.id, change: tf.editChange(), actor: { id: me, name: meName } });
        } catch (e) {
          // 메시지는 이미 저장됐다 — 편집기를 남기면 [저장]을 다시 눌러 파일이 한 번 더 붙는다. 닫고 다시 할 곳을 알린다
          window.alert(`메시지는 고쳤습니다. 받는 사람·기한은 고치지 못했습니다(${e instanceof Error ? e.message : e}).\n메시지 메뉴의 [업무 수정]에서 다시 해 주세요.`);
        }
      }
      onDone();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : '수정에 실패했습니다.');
    } finally {
      saving.current = false;
    }
  };

  const mobile = variant === 'mobile';
  const btn = mobile ? 'rounded px-2.5 py-1 text-[0.75rem]' : 'rounded px-1.5 py-0.5';
  // 말풍선 안쪽 여백(위아래 10px씩)을 뺀 높이를 편집 영역으로
  const editorHeight = fitTo ? Math.min(Math.max(fitTo.height - 20, MIN_EDIT_HEIGHT), MAX_EDIT_HEIGHT) : mobile ? MOBILE_EDIT_MIN_HEIGHT : 0;
  const fileChip = (key: string, name: string, size: number, onRemove: () => void) => (
    <div key={key} className="flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-border bg-white/80 py-1 pl-1.5 pr-1">
      <FileKindIcon name={name} size={18} />
      <span className="min-w-0 truncate text-[0.6875rem] font-semibold text-ink" title={name}>{name}</span>
      <span className="shrink-0 text-[0.625rem] text-ink3">{fmtSize(size)}</span>
      <button type="button" onClick={onRemove} title="첨부 빼기" aria-label={`${name} 빼기`} className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-ink3 hover:bg-black/10">
        <X size={10} />
      </button>
    </div>
  );

  return (
    <div
      ref={boxRef}
      className={`flex max-w-full flex-col gap-1 rounded-xl border border-[#bae0ff] bg-[#f8fbfe] px-2 py-1.5 ${fitTo ? '' : mobile ? 'w-full' : 'w-[min(26.25rem,100%)]'}`}
      style={fitTo ? { width: Math.max(fitTo.width, MIN_EDIT_WIDTH) } : undefined}
    >
      <ChatRichEditor
        ref={editorRef}
        expanded
        members={members}
        initialDoc={initialDoc}
        initialAttachments={existing}
        onSubmit={() => void save()}
        onFiles={attachFiles}
        disabled={pending}
        minHeight={editorHeight}
        maxHeight={mobile ? MOBILE_EDIT_MAX_HEIGHT : Math.max(240, editorHeight)}
      />
      {(keptFiles.length > 0 || staged.length > 0) && (
        <div className="flex flex-wrap gap-1 border-t border-[#bae0ff]/60 pt-1">
          {keptFiles.map((a, i) => fileChip(`k-${a.path ?? a.url}-${i}`, a.name, a.size, () => setKeptFiles((prev) => prev.filter((x) => x !== a))))}
          {staged.map((s) => fileChip(s.id, s.file.name, s.file.size, () => setStaged((prev) => prev.filter((x) => x.id !== s.id))))}
        </div>
      )}
      {ticket && (
        <div className="border-t border-[#bae0ff]/60 px-0.5 pt-1.5">
          <div className="mb-1 text-[0.6875rem] font-bold text-[#2279ac]">업무</div>
          <TicketFieldsView f={tf} compact />
        </div>
      )}
      {ticketEnded && <p className="border-t border-[#bae0ff]/60 px-0.5 pt-1.5 text-[0.6875rem] text-ink3">업무가 끝나 받는 사람·기한은 고칠 수 없습니다. 메시지 글은 그대로 고칠 수 있습니다.</p>}
      <div className="flex items-center justify-between gap-1 text-[0.59375rem]">
        <span className="flex min-w-0 items-center gap-1 text-ink3">
          <input ref={fileRef} type="file" multiple className="hidden" onChange={onPickFile} />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={pending}
            title={`파일·사진 첨부 (최대 ${Math.floor(MAX_ATTACHMENT_BYTES / 1024 / 1024)}MB)`}
            aria-label="파일·사진 첨부"
            className={`grid ${mobile ? 'h-8 w-8' : 'h-6 w-6'} shrink-0 place-items-center rounded-full text-ink3 hover:bg-[#bae0ff]/40 disabled:opacity-40`}
          >
            <Paperclip size={mobile ? 16 : 13} />
          </button>
          {!mobile && <span className="truncate">Ctrl+Enter 저장 · 사진은 붙여넣기·끌어놓기도 돼요</span>}
        </span>
        <span className="flex shrink-0 gap-1">
          <button onClick={onDone} className={`${btn} bg-[#bae0ff]/30 text-ink2 hover:bg-[#bae0ff]/50`}>취소</button>
          <button onClick={() => void save()} disabled={pending} className={`${btn} bg-amber text-white hover:bg-amber-dark disabled:opacity-50`}>
            {pending ? '...' : '저장'}
          </button>
        </span>
      </div>
    </div>
  );
}
