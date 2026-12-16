import { useState, type ReactNode } from 'react';
import { Button } from '@/shared/ui/Button';
import { Tag } from '../wbs/parts';
import { CardHead } from './parts';
import { Card } from './SiteCards';
import { FLOW_SEC_TITLE, flowView, type FlowCardM, type FlowDate, type FlowLine, type FlowPart, type FlowPick } from './flowCardModel';

/**
 * 사업별 화면 '사업 흐름 (2026 기준 · MES 계열)' 카드 (설계 8장) — 틀 59줄을 사업 날짜로 보여 주기만.
 * 처리 버튼은 새로 만들지 않는다: 관문 줄(govId)은 SiteView 가 기한 목록의 `ctl` 을 그려 넘김 (renderCtl).
 */

/** 글 조각 — Tag 는 Tag 로, 사이 글은 그대로 */
function Parts({ L }: { L: FlowPart[] }) {
  return <>{L.map((p, i) => (p.tag ? <Tag key={i} tone={p.tag} title={p.title}>{p.text}</Tag> : <span key={i}>{p.text}</span>)).reduce<ReactNode[]>((a, x, i) => (i ? [...a, ' ', x] : [x]), [])}</>;
}
function DateText({ d }: { d: FlowDate }) {
  return (
    <span className="whitespace-nowrap" title={d.due}>
      {d.tone === 'dim' ? <span className="text-ink3">{d.text}</span> : <b className="text-ink">{d.text}</b>}
      {d.dd && <span className={`ml-1 text-[0.6875rem] font-bold ${d.tone === 'late' ? 'text-danger' : 'text-ink3'}`}>{d.dd}</span>}
    </span>
  );
}

const CodeNoteTag = () => <Tag tone="warn" title="지금 기한 목록의 계산이 틀 문서와 다르게 셈 — 틀과 다르다는 것만 표시 (설계 8.0-9)">지금 계산과 틀이 다름</Tag>;

const TD = 'px-2 py-1.5 align-top';
function Row({ l, renderCtl }: { l: FlowLine; renderCtl: (govId: string) => ReactNode }) {
  return (
    <>
      <tr className={l.prereq ? '' : 'border-b border-border'}>
        <td className={`${TD} whitespace-nowrap font-bold text-ink`}>{l.no}{l.milestone && <span className="ml-0.5 text-navy" title="예전 WBS 의 마일스톤">◆</span>}</td>
        <td className={TD}>
          {l.stage && <div className="text-[0.6875rem] text-ink3">{l.stage}</div>}
          <div className="text-ink">{l.task}</div>
          {l.docs && <div className="mt-0.5 text-[0.6875rem] text-ink3">서류 · 산출물: {l.docs}</div>}
        </td>
        <td className={TD}>
          {l.dueText && <div className="text-[0.6875rem] text-ink3">{l.dueText}</div>}
          {l.date ? <DateText d={l.date} /> : l.missing ? <span className="text-ink3">{l.missing}</span> : null}
          {l.extras.map((x) => (
            <div key={x.label} className="mt-0.5 text-[0.6875rem] text-ink2">
              {x.label} {x.date ? <DateText d={x.date} /> : <span className="text-ink3">미입력</span>}
              {x.codeNote && <div className="mt-0.5 leading-snug text-ink3"><CodeNoteTag /> {x.codeNote}</div>}
            </div>
          ))}
          {l.codeNote && (
            <div className="mt-1 text-[0.6875rem] leading-snug text-ink3"><CodeNoteTag /> {l.codeNote}</div>
          )}
        </td>
        <td className={`${TD} text-ink2`}>
          {l.owner.length > 0 && <div><Parts L={l.owner} /></div>}
          {l.party && <div className="mt-0.5 text-[0.6875rem] text-ink3">상대 {l.party}</div>}
        </td>
        <td className={`${TD} leading-relaxed text-ink3`}><Parts L={l.basis} /></td>
        <td className={TD}>
          {l.state && (
            <div className="flex flex-wrap items-center gap-1">
              <Tag tone={l.state.tone} title={l.state.note}>{l.state.text}</Tag>
              {l.state.note && <span className="text-[0.6875rem] text-ink3">{l.state.note}</span>}
            </div>
          )}
          {l.govId && l.state && l.state.text !== '해당 없음' && <div className="mt-1 [&>span]:flex-wrap [&>span]:whitespace-normal">{renderCtl(l.govId)}</div>}
          {l.extras.filter((x) => x.govId).map((x) => (
            <div key={x.govId} className="mt-1.5 border-t border-border pt-1">
              <div className="flex flex-wrap items-center gap-1 text-[0.6875rem] text-ink2">{x.label}{x.state && <Tag tone={x.state.tone} title={x.state.note}>{x.state.text}</Tag>}{x.state?.note && <span className="text-ink3">{x.state.note}</span>}</div>
              {x.state && x.state.text !== '해당 없음' && <div className="mt-1 [&>span]:flex-wrap [&>span]:whitespace-normal">{renderCtl(x.govId!)}</div>}
            </div>
          ))}
        </td>
      </tr>
      {l.prereq && (
        <tr className="border-b border-border">
          <td />
          <td colSpan={5} className="px-2 pb-2 text-[0.6875rem] text-ink2">
            <span className="rounded bg-panel-alt px-2 py-1 leading-relaxed">
              <b>{l.prereq.gate}</b> 까지 끝나 있어야 하는 것 — {l.prereq.text} <Parts L={l.prereq.basis} />
            </span>
          </td>
        </tr>
      )}
    </>
  );
}

const COLS = ['번호', '단계 · 태스크 · 서류', '기한 (틀) → 이 사업 날짜', '담당 · 상대', '근거', '상태 · 처리'] as const;
const COL_W = ['w-[3.25rem]', '', 'w-[9.375rem]', 'w-[6.25rem]', 'w-[6.875rem]', 'w-[11.875rem]'];

export function FlowTplCard({ m, renderCtl }: { m: FlowCardM; renderCtl: (govId: string) => ReactNode }) {
  const [pick, setPick] = useState<FlowPick>('now');
  const view = m.apply === 'ok' ? flowView(m, pick) : [];
  return (
    <Card>
      <CardHead title="사업 흐름 (2026 기준 · MES 계열)">
        {m.apply === 'ok' && <span className="text-[0.71875rem] text-ink3">협약 이전부터 사후관리까지 틀 문서 그대로 · 날짜는 '기한' 목록과 같은 계산 · 관문 줄의 처리 버튼은 '기한' 목록 것과 같음</span>}
      </CardHead>
      {m.apply !== 'ok' ? (
        <p className="px-4 py-4 text-[0.75rem] text-ink2">{m.notice}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-2 text-[0.71875rem]">
            <b className="text-ink2">기준 사건</b>
            {m.events.map((e) => (
              <span key={e.code} className="whitespace-nowrap" title={`${e.code} · ${e.date ? e.src : e.text}`}>
                <span className="text-ink3">{e.code}</span> <span className="text-ink2">{e.name}</span>{' '}
                {e.date ? <b className="text-ink">{e.text}</b> : <span className="text-ink3">{e.text}</span>}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 px-4 py-2">
            <Button size="sm" variant={pick === 'now' ? 'primary' : 'secondary'} onClick={() => setPick('now')} title="사업 단계에 맞는 줄 + 기간 내내 도는 일 + 묶음 밖이지만 지난 관문">{m.nowLabel}</Button>
            {m.sections.map((s) => (
              <Button key={s.sec} size="sm" variant={pick === s.sec ? 'primary' : 'secondary'} onClick={() => setPick(s.sec)} title={`${s.title} 묶음 전체 보기`}>{s.title} {s.lines.length}줄</Button>
            ))}
          </div>
          <div className="overflow-x-auto px-2 pb-1">
            <table className="w-full table-fixed border-collapse text-left text-[0.71875rem] [word-break:keep-all] [overflow-wrap:anywhere]">
              <colgroup>{COL_W.map((w, i) => <col key={i} className={w} />)}</colgroup>
              <thead>
                <tr className="border-b border-border-hi text-[0.6875rem] text-ink3">{COLS.map((h) => <th key={h} className="px-2 py-1.5 font-bold">{h}</th>)}</tr>
              </thead>
              <tbody>
                {view.map((s) => {
                  const all = m.sections.find((x) => x.sec === s.sec)!.lines.length;
                  return [
                    <tr key={`h${s.sec}`} className="border-b border-border bg-panel-alt">
                      <td colSpan={6} className="px-2 py-1.5 text-[0.75rem] font-bold text-ink">
                        {FLOW_SEC_TITLE[s.sec]}
                        <span className="ml-2 text-[0.6875rem] font-normal text-ink3">{s.head}</span>
                        {s.lines.length < all && <span className="ml-2"><Button size="sm" variant="secondary" onClick={() => setPick(s.sec)}>이 묶음 전체 {all}줄 보기</Button></span>}
                      </td>
                    </tr>,
                    ...s.lines.map((l) => <Row key={l.no} l={l} renderCtl={renderCtl} />),
                  ];
                })}
              </tbody>
            </table>
          </div>
          <div className="border-t border-border px-4 py-2.5 text-[0.71875rem]">
            <div className="font-bold text-ink2">지금 기한 목록에만 있는 것 (틀에 없음)</div>
            {m.codeOnly.length ? m.codeOnly.map((x) => (
              <div key={x.id} className="flex flex-wrap items-center gap-2 border-b border-border py-1.5 last:border-b-0">
                {x.date ? <DateText d={x.date} /> : <span className="text-ink3">미입력</span>}
                <span className="text-ink">{x.t}</span>
                <span className="text-[0.6875rem] text-ink3">{x.dueTxt}</span>
                <span className="flex-1" />
                {renderCtl(x.id)}
              </div>
            )) : <p className="py-1.5 text-ink3">틀과 짝이 없는 기한 목록 항목이 없습니다 (협약 시작 · 종료일이 들어오면 기한 목록이 만들어집니다)</p>}
            <p className="pt-1 text-[0.6875rem] text-ink3">※ {m.innerRule}</p>
          </div>
        </>
      )}
    </Card>
  );
}
