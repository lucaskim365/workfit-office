import type { Attachment } from '@/domain/chatMessage/schema';
import { AutoLinkText } from '@/shared/ui/AutoLinkText';
import { ImageBundleGrid } from './ImageBundleGrid';
import { fmtSize, downloadAttachment } from '@/mobile/chatUtils';
import { ChatFileStatusText } from '@/mobile/ChatFileStatusText';
import { Download } from 'lucide-react';
import { FileKindIcon } from './FileKindIcon';
import { BundleSaveButton } from './BundleSaveButton';
import type { BundleSaveTarget } from './imageBundleSave';

interface CompositeMessageCardProps {
  text?: string;
  images?: Attachment[];
  files?: Attachment[];
  mine: boolean;
  onOpenImage?: (att: Attachment, list: Attachment[]) => void;
  /** 파일 줄을 누르면 — 휴대폰은 앱 안에서 열기(PDF 보기·다른 앱으로 열기), 없으면(PC) 다운로드 단추만 */
  onOpenFile?: (att: Attachment) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  /** 사진이 여러 장이면 묶음 위에 '전체 저장' 단추(마우스를 올렸을 때), 파일이 여러 개면 파일 목록 위에 '파일 전체 저장' — PC 에서만 준다 */
  saveAllTarget?: BundleSaveTarget;
  searchQuery?: string;
  isSearchActive?: boolean;
}

/**
 * Microsoft Teams 스타일의 복합 단일 메시지 카드
 * [본문 텍스트 + 사진 묶음(그리드) + 첨부파일 목록]을 단 하나의 말풍선으로 정갈하게 통합 렌더링합니다.
 */
export function CompositeMessageCard({
  text,
  images = [],
  files = [],
  mine,
  onOpenImage,
  onOpenFile,
  onContextMenu,
  saveAllTarget,
}: CompositeMessageCardProps) {
  const hasText = Boolean(text && text.trim());
  const hasImages = images.length > 0;
  const hasFiles = files.length > 0;

  return (
    <div
      onContextMenu={onContextMenu}
      className={`rounded-2xl border p-2.5 space-y-2.5 min-w-[15rem] max-w-[26.25rem] shadow-[0_1px_0.1875rem_rgba(16,24,48,0.06)] select-text ${
        mine
          ? 'bg-[#bae0ff] border-[#91caff]/60 text-[#1c2536]'
          : 'bg-white border-black/10 text-ink'
      }`}
    >
      {/* 1. 상단 본문 텍스트 */}
      {hasText && (
        <div className="chat-text-[0.78125rem] leading-relaxed break-words [word-break:break-word] whitespace-pre-wrap px-0.5 pt-0.5">
          <AutoLinkText text={text} />
        </div>
      )}

      {/* 2. 사진 묶음 (그리드 / 단일 이미지) */}
      {hasImages && (
        <div className="group/bundle relative rounded-xl overflow-hidden border border-black/5 bg-black/[0.02]">
          {images.length === 1 ? (
            <button
              type="button"
              onClick={() => onOpenImage?.(images[0], images)}
              title="크게 보기"
              className="block w-full cursor-zoom-in overflow-hidden max-h-60"
            >
              <img
                src={images[0].url}
                alt={images[0].name}
                className="w-full max-h-60 object-cover hover:scale-[1.02] transition-transform duration-200"
              />
            </button>
          ) : (
            <ImageBundleGrid attachments={images} onOpen={(att) => onOpenImage?.(att, images)} />
          )}
          {saveAllTarget && images.length > 1 && (
            <BundleSaveButton attachments={images} target={saveAllTarget} variant="bubble" className="absolute bottom-2 right-2" />
          )}
        </div>
      )}

      {/* 3. 일반 첨부파일 목록 (Teams 스타일 카드) */}
      {hasFiles && (
        <div className="space-y-1 pt-0.5">
          <div className="px-1 flex flex-wrap items-center gap-1">
            <span className="chat-text-[0.6875rem] font-bold opacity-75">📎</span>
            <span className="chat-text-[0.6875rem] font-bold opacity-75 flex-1 min-w-0 truncate">첨부파일 ({files.length}개)</span>
            {saveAllTarget && files.length > 1 && (
              <BundleSaveButton attachments={files} target={saveAllTarget} variant="row" kind="file" label="파일 전체 저장" />
            )}
          </div>

          <div className="space-y-1">
            {files.map((att, idx) => (
              <div
                key={idx}
                className={`flex items-center justify-between gap-2 p-2 rounded-xl transition-all ${
                  mine
                    ? 'bg-white/80 hover:bg-white border border-[#91caff]/60'
                    : 'bg-black/[0.03] hover:bg-black/[0.06] border border-black/5'
                }`}
              >
                <div
                  className={`flex items-center gap-2 min-w-0 flex-1 ${onOpenFile ? 'cursor-pointer' : ''}`}
                  onClick={onOpenFile ? () => onOpenFile(att) : undefined}
                >
                  <FileKindIcon name={att.name} size={28} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate chat-text-[0.75rem] font-semibold text-ink leading-tight" title={att.name}>
                      {att.name}
                    </div>
                    {onOpenFile ? (
                      <ChatFileStatusText url={att.url} name={att.name} size={att.size} className="block chat-text-[0.625rem] text-ink3 font-medium mt-0.5" />
                    ) : (
                      <div className="chat-text-[0.625rem] text-ink3 font-medium mt-0.5">
                        {fmtSize(att.size)}
                      </div>
                    )}
                  </div>
                </div>

                {/* 다운로드 단추는 PC만 — 휴대폰은 줄을 누르면 앱 안 보기 화면으로 열고 저장은 그 화면에서(RichMessageBody 와 같게) */}
                {!onOpenFile && (
                  <button
                    type="button"
                    onClick={() => downloadAttachment(att)}
                    title={`${att.name} 다운로드`}
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-black/5 hover:bg-black/10 text-ink2 active:scale-95 transition-transform"
                  >
                    <Download size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
