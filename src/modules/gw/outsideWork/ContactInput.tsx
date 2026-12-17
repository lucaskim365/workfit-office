import { formatPhone, isPrivateContact } from '@/domain/user/publicContact';
import { useEmployeeProfiles } from '@/features/employeeProfile/useEmployeeProfiles';
import { Button } from '@/shared/ui/Button';
import { TextField } from '@/shared/ui/form/TextField';

/**
 * 외근·출장 연락처 칸 — 인사정보에 적힌 일정 주인의 번호를 눌러 채운다(업무계획·캘린더 창 공용).
 * 번호가 없거나 비공개인 사람이면 버튼이 없다.
 */
export function ContactInput({
  value,
  onChange,
  ownerId,
  ownerName,
  isMine,
  disabled = false,
}: {
  value: string;
  onChange: (next: string) => void;
  ownerId: string;
  ownerName: string;
  isMine: boolean;
  disabled?: boolean;
}) {
  const { data: profiles = [] } = useEmployeeProfiles();
  const phone = isMine || !isPrivateContact({ id: ownerId }) ? formatPhone(profiles.find((p) => p.userId === ownerId)?.phone) : '';
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <TextField
        aria-label="연락처"
        value={value}
        maxLength={50}
        placeholder="연락처"
        disabled={disabled}
        className="w-full max-w-[15rem]"
        onChange={(e) => onChange(e.target.value)}
      />
      {!disabled && phone && value.trim() !== phone && (
        <Button size="sm" onClick={() => onChange(phone)}>
          {isMine ? '내 연락처 넣기' : `${ownerName} 연락처 넣기`}
        </Button>
      )}
    </div>
  );
}
