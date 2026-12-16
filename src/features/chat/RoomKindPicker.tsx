/** 새 단체 대화 — 일반 대화방 / 과제방 고르기(웹·모바일 같은 모양) */
export function RoomKindPicker({ value, onChange }: { value: 'group' | 'project'; onChange: (v: 'group' | 'project') => void }) {
  const opts = [
    { key: 'group' as const, label: '일반 대화방' },
    { key: 'project' as const, label: '과제방' },
  ];
  return (
    <div role="radiogroup" aria-label="대화방 종류" className="flex gap-1.5">
      {opts.map((o) => {
        const on = value === o.key;
        return (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.key)}
            className={`flex-1 rounded-lg border py-1.5 text-[0.75rem] font-semibold transition-colors ${
              on ? 'border-[#4ea8de] bg-[#4ea8de] text-white' : 'border-border bg-white text-ink2 hover:bg-panel-alt'
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
