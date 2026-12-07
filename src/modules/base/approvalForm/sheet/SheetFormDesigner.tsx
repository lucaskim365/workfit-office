import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { suggestFormCode } from '@/domain/approvalForm/formCode';
import { ArrowLeft, Asterisk, BookOpen, ChevronRight, CircleHelp, EyeOff, Eye, FileSpreadsheet, Filter, GitBranch, History, Info, Lock, Save, Stamp, Tag, X } from 'lucide-react';
import { SheetDraftForm } from '@/modules/gw/approval/sheetForm/SheetDraftForm';
import { useSheetHolidayWork } from '@/modules/gw/approval/sheetForm/useSheetHolidayWork';
import { SheetDocView } from '@/modules/gw/approval/sheetForm/SheetDocView';
import { legacyFormToSheet } from '@/modules/gw/approval/sheetForm/fromLegacyForm';
import type { DocFields } from '@/modules/gw/approval/sheetForm/SheetDraftForm';
import { ApprovalDraftDocumentSheet } from '@/modules/gw/approval/components/ApprovalDraftDocumentSheet';
import type { User } from '@/domain/user/schema';
import { useHolidays } from '@/features/holiday/useHolidays';
import { HEADER_ITEMS, HEADER_ITEM_LABEL, withBodyHeader } from '@/domain/approvalForm/headerItems';
import { insertDocHeader, insertDocInfoBlock, isExternalHiddenRow, isFullHeaderSheet, sheetHeaderItems } from '@/domain/approvalForm/sheet/sheetHeader';
import type { ApprovalStep } from '@/domain/approvalDoc/schema';
import { autoNumberPreview } from '@/domain/approvalForm/autoNumber';
import { useAuth } from '@/app/auth/AuthProvider';
import type { ApprovalFolder, ApprovalForm } from '@/domain/approvalForm/schema';
import { useFormVersionList, useFormVersionSheet, useSaveSheetForm, useSetSheetSwitch, useSetVersionNote, useSheetFormVersions, useSheetSwitches } from '@/features/gw/useApprovalFormVersions';
import { hasLegacyFields, sheetApplied } from '@/domain/approvalForm/sheetSwitch';
import { SheetFormSettings } from './SheetFormSettings';
import { DEFAULT_COL_WIDTH, SheetEditor, createSheet, importXlsx, type CellRange, type Sheet, type SheetSelection } from '@/lib/sheet';
import {
  SHEET_PAGE_WIDTH,
  approvalCellProps,
  titleHintOf,
  bindLabel,
  mergeApprovalRange,
  mergeCoversLinks,
  mergeDropsContent,
  LINK_TYPES,
  linkIssues,
  korDateText,
  type SheetSlots,
  VISIBILITY_LABEL,
  nameLabel,
  CHECK_MARK,
  conditionSources,
  rowConditionOf,
  isStructureLocked,
  isDocFieldBind,
  setApprovalCellValue,
  validateApprovalSheet,
  hasAmountKeyCell,
} from '@/domain/approvalForm/sheet/approvalSheet';
import { Help, SheetCellPanel } from './SheetCellPanel';
import { requestSidebarCollapse } from '@/app/shell/collapseSidebar';
import { PALETTE_HELP, PART_MIME, PartRemoveButton, SheetPalette, applyPart } from './SheetPalette';
import { HINT_LOOK, InputLook } from './InputLook';
import { SheetEditorTour } from './SheetEditorTour';
import { SheetEditorGuide } from './SheetEditorGuide';
import { healRepeatSections, repeatIssues, repeatSections } from '@/domain/approvalForm/sheet/repeatRows';
import { valueRuleIssues } from '@/domain/approvalForm/sheet/valueRules';
import { missingAmountKeyIssues } from '@/domain/approvalRoute/amountRules';
import { useRouteRules } from '@/features/gw/useRouteRules';
import { deleteColsBlock, deleteRowsBlock, dropUnusedRuleNames, isLockedName, lockTitle, lockedCells, lockedNamesOf, mergeBlock, saveLockIssues, sheetChangeBlock } from '@/domain/approvalForm/sheet/linkLock';
import { canEditCellLinks } from './cellLinkGate';
import { rem, uiScale } from '@/shared/lib/uiScale';

const inp ='w-full rounded-lg border border-border-hi bg-panel px-2.5 py-1.5 text-[0.75rem] text-ink outline-none focus:border-teal disabled:bg-panel-alt disabled:text-ink3';

interface Props {
  /** 새 서식이면 id 가 빈 문자열 */
  form: ApprovalForm;
  /** 열 때의 최신 버전(새 서식이면 null) */
  version: number | null;
  /** 코드 중복 검사용 — 전체 서식 */
  forms: ApprovalForm[];
  folders: ApprovalFolder[];
  onClose: () => void;
  /** 새 서식을 이 틀로 시작 — 기존 서식에서 변환한 초안 */
  initialSheet?: Sheet;
  initialLink?: string | null;
  /** 처음 띄울 안내(변환에서 옮기지 못한 것 등) */
  initialNotice?: { text: string; list?: string[] };
  /** 기존 양식(항목 목록) 편집기로 — 기존 서식에 시트를 붙인 경우 */
  onOpenLegacy?: () => void;
  /** 편집기만 있는 새 탭(/sheet-editor) — 앱 상단바·메뉴가 없어 화면 맨 위에 붙고, 왼쪽 메뉴 접기도 안 함 */
  standalone?: boolean;
  /** 저장한 뒤(서식 코드·버전) — 새 탭이면 결재서식 관리 창에 알린다 */
  onSaved?: (formId: string, version: number) => void;
}

/**
 * 시트 서식 편집기(관리자) — 엑셀 불러오기, 틀 편집, 칸 속성, 버전 저장.
 * 서식 머리(이름·코드·폴더)는 approvalForms 에, 틀은 저장할 때마다 approvalFormVersions 에 새 버전으로 쌓는다.
 */
export function SheetFormDesigner(props: Props) {
  const { data: loaded, isLoading, error } = useFormVersionSheet(props.form.id || null, props.version);
  if (props.version !== null && isLoading) {
    return <div className="rounded-xl border border-border bg-panel p-10 text-center text-[0.78125rem] text-ink3">서식을 불러오는 중…</div>;
  }
  if (props.version !== null && (error || !loaded)) {
    return (
      <div className="space-y-3 rounded-xl border border-red-500/30 bg-red-500/5 p-6 text-[0.78125rem] text-red-600">
        <div>서식 틀(v{props.version})을 읽지 못했습니다. {error instanceof Error ? error.message : ''}</div>
        <button type="button" onClick={props.onClose} className="rounded-lg border border-border bg-panel px-3 py-1.5 font-semibold text-ink2">
          서식 목록
        </button>
      </div>
    );
  }
  return <Designer {...props} initial={loaded?.sheet ?? props.initialSheet ?? insertDocHeader(fitToPage(createSheet(12, 8)), { formTitle: true })} initialLink={loaded?.link ?? props.initialLink ?? null} />;
}

/** 새 서식 틀 — 열 너비를 A4 인쇄 폭에 맞춰 나눈다(기안 화면에서 옆으로 밀리지 않게) */
const fitToPage = (s: Sheet): Sheet => ({ ...s, colWidths: Object.fromEntries(s.cols.map((c) => [c, Math.floor(SHEET_PAGE_WIDTH / s.cols.length)])) });

/** 문서 종이의 좌우 여백 + 테두리(ApprovalDraftDocumentSheet px-8) */
const PAPER_PAD = 66;
/** 앱에서 화면 위에 붙어 있는 높이 — 상단바(58px) + 탭 막대(36px). 편집기 도구 막대·옆 패널이 그 아래에 붙는다 */
const APP_STICKY_TOP = 94;
/** 편집기 옆 막대 폭 — 부품(2열)·설정 패널 */
const PALETTE_W = 196;
const SIDE_W = 320;
const SIDE_MIN_W = 280;

function Designer({
  form: initialForm,
  version: initialVersion,
  forms,
  folders,
  onClose,
  initial,
  initialLink,
  initialNotice,
  onOpenLegacy,
  standalone = false,
  onSaved,
}: Omit<Props, 'initialLink'> & { initial: Sheet; initialLink: string | null }) {
  const { user } = useAuth();
  const save = useSaveSheetForm();
  const [form, setForm] = useState<ApprovalForm>(initialForm);
  const [sheet, setSheet] = useState<Sheet>(initial);
  const [baseVersion, setBaseVersion] = useState<number | null>(initialVersion);
  const [savedSheet, setSavedSheet] = useState<Sheet>(initial);
  const [savedForm, setSavedForm] = useState<ApprovalForm>(initialForm);
  const [selection, setSelection] = useState<SheetSelection>({ range: { r1: 0, c1: 0, r2: 0, c2: 0 }, focus: { r: 0, c: 0 } });
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err' | 'info'; text: string; list?: string[] } | null>(initialNotice ? { kind: 'info', ...initialNotice } : null);
  const [note, setNote] = useState('');
  // 연동 기능(연동 유형) — 휴가·외근·출장·휴일근무 기능과 잇기. 버전과 함께 저장된다
  const [link, setLink] = useState<string | null>(initialLink);
  const [savedLink, setSavedLink] = useState<string | null>(initialLink);
  // 칸 이름·연동 기능은 개발 담당자 몫 — 일반 편집자는 연결 칸(🔒)이 사라지는 동작과 저장을 못 한다(linkLock.ts)
  const devLinks = canEditCellLinks();
  // 잠긴 이름(🔒)은 마지막으로 저장한 판으로 정한다 — 지금 시트에 규칙을 걸어 잠금이 풀리지 않게
  const locked = useMemo(() => lockedNamesOf(savedSheet), [savedSheet]);
  /**
   * 칸 속성·부품으로 시트를 바꾼다 — 일반 편집자면 연결 칸 이름이 사라지거나 그 칸 종류가 바뀌는 변경은 막고,
   * 규칙을 풀어 아무 데도 안 쓰이게 된(규칙이 지어 붙인) 이름은 뗀다
   */
  const changeSheet = (next: Sheet) => {
    if (!devLinks) {
      const why = sheetChangeBlock(sheet, next, link, locked);
      if (why) return setMsg({ kind: 'err', text: why });
      next = dropUnusedRuleNames(sheet, next, locked);
    }
    setSheet(next);
  };
  // 행·열 지우기를 막은 까닭 — 편집기의 일반 알림('연결된 칸이 있어…') 대신 보인다
  const blockNote = useRef<string | null>(null);
  const [side, setSide] = useState<'cell' | 'settings' | 'history'>('cell');
  // 기존 서식(항목 목록이 있는 서식)에 시트를 붙인 경우 — 서식 기록·항목 목록은 그대로, 시트 틀만 버전으로 쌓는다
  const legacy = !!initialForm.id && hasLegacyFields(initialForm);
  const { switches } = useSheetSwitches();
  const setSwitch = useSetSheetSwitch();
  const applied = sheetApplied(initialForm, switches);
  // 서식별 최신 버전 — 지운 서식의 버전 기록도 남아 있다(버전은 지우지 않음)
  const { latest: versionHeads } = useSheetFormVersions();
  const [preview, setPreview] = useState<{ sheet: Sheet; title: string } | null>(null);
  // 도움말 — menu: 고르는 중 · tour: 화면 둘러보기(하나씩 비추며 설명) · guide: 가이드북(기능별 설정 순서)
  const [help, setHelp] = useState<'menu' | 'tour' | 'guide' | null>(null);
  // 둘러보기가 옆 패널 탭을 바꾸므로, 닫으면 보던 탭으로 되돌린다
  const sideBeforeTour = useRef(side);
  const startTour = () => {
    sideBeforeTour.current = side;
    setHelp('tour');
  };
  // 편집 화면 — 문서(종이 위에서 실제 문서 모양 그대로) / 격자(엑셀처럼 A·B·C 머리)
  const [view, setView] = useState<'paper' | 'grid'>(() => {
    try {
      return localStorage.getItem('sheetDesigner.view') === 'grid' ? 'grid' : 'paper';
    } catch {
      return 'paper';
    }
  });
  // 칸 표시 — 켬(못 고치는 칸은 옅은 빗금, 특별한 칸은 작은 아이콘) / 끔(엑셀처럼 깨끗하게)
  const [marksOn, setMarksOn] = useState(() => {
    try {
      return localStorage.getItem('sheetDesigner.marks') !== 'off';
    } catch {
      return true;
    }
  });
  const changeMarks = (on: boolean) => {
    setMarksOn(on);
    try {
      localStorage.setItem('sheetDesigner.marks', on ? 'on' : 'off');
    } catch {
      /* 저장 못 해도 이번 화면은 바뀐다 */
    }
  };
  const changeView = (v: 'paper' | 'grid') => {
    setView(v);
    try {
      localStorage.setItem('sheetDesigner.view', v);
    } catch {
      /* 저장 못 해도 이번 화면은 바뀐다 */
    }
  };
  const fileRef = useRef<HTMLInputElement>(null);

  const isNew = !form.id;
  const sheetWidth = sheet.cols.reduce((sum, col) => sum + (sheet.colWidths[col] ?? DEFAULT_COL_WIDTH), 0);
  // 편집기 폭 — 문서 종이(A4 세로 800px, 넓은 시트면 그 폭) + 회색 바탕 여백·행 번호 칸
  const editorWidth = Math.max(800, sheetWidth + PAPER_PAD) + 76;
  const pageScale = sheetWidth > SHEET_PAGE_WIDTH ? SHEET_PAGE_WIDTH / sheetWidth : 1;
  const dirty = sheet !== savedSheet || link !== savedLink || JSON.stringify(form) !== JSON.stringify(savedForm);
  const set = (patch: Partial<ApprovalForm>) => setForm((f) => ({ ...f, ...patch }));
  // 새 서식 코드 — 서식명에서 저절로(이미 쓰는 코드·지운 시트 서식 코드와 안 겹치게). [직접 정하기]를 누르면 직접 쓴다
  const [codeManual, setCodeManual] = useState(false);
  const autoCode = useMemo(
    () => suggestFormCode(form.name, [...forms.map((f) => f.code), ...versionHeads.keys()]),
    [form.name, forms, versionHeads]
  );
  const effectiveCode = isNew && !codeManual ? autoCode : form.code;

  const close = () => {
    if (dirty && !confirm('저장하지 않은 변경이 있습니다. 닫을까요?')) return;
    onClose();
  };
  // 저장 안 한 채 탭을 닫거나 새로고침하면 브라우저가 한 번 묻는다
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // ── 엑셀 불러오기 ──
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    // 엑셀로 바꾸면 칸 속성이 모두 지워진다 — 다른 기능에 쓰이는 칸(🔒)이 있는 서식은 일반 편집자가 바꿀 수 없다
    const firstLocked = devLinks ? undefined : [...lockedCells(sheet, locked).values()][0];
    if (firstLocked) return setMsg({ kind: 'err', text: `이 서식에는 다른 기능에 쓰이는 칸(🔒 ${lockTitle(firstLocked, link)})이 있어서 엑셀로 바꿀 수 없어요. 모양은 이 화면에서 고쳐 주세요.` });
    const hasContent = sheet.rows.some((row) => Object.values(row).some((v) => v !== ''));
    // 문서 정보 표(기안자·제목 등 칸)가 있던 시트면 불러온 엑셀 위에 다시 넣는다 — 새 서식은 이 표로 시작하므로 엑셀만 넣어도 유지
    const keepFull = isFullHeaderSheet(sheet);
    const keepInfo = sheetHeaderItems(sheet).length > 0;
    if (hasContent && !confirm(`지금 시트를 '${file.name}' 내용으로 바꿉니다. 칸 속성도 모두 지워집니다${keepInfo ? (keepFull ? '(문서 머리·맺음말은 엑셀 위·아래에 기본 모양으로 다시 넣음)' : '(문서 정보 표는 엑셀 위에 기본 모양으로 다시 넣음)') : ''}. Ctrl+Z 로 되돌릴 수 있습니다. 계속할까요?`)) return;
    try {
      const { sheet: fromXlsx, warnings } = await importXlsx(new Uint8Array(await file.arrayBuffer()));
      // 엑셀엔 보통 제목이 들어 있어 큰 제목 칸은 비운다
      const imported = keepFull ? insertDocHeader(fromXlsx, { title: '', closing: form.closing || undefined }) : keepInfo ? insertDocInfoBlock(fromXlsx) : fromXlsx;
      setSheet(imported);
      // 엑셀 양식엔 보통 제목이 들어 있다 — 문서 머리의 큰 제목과 겹치지 않게 끈다(서식 정보에서 다시 켤 수 있음).
      // 기존 서식에 붙인 시트는 끄지 않는다 — 그 설정은 기존 서식 기록이라 옛 문서 제목까지 사라진다
      if (!legacy) setForm((f) => ({ ...f, hiddenHeaderItems: [...new Set([...(f.hiddenHeaderItems ?? []), 'docTitle'])] }));
      const base = file.name.replace(/\.xlsx$/i, '');
      if (!form.name.trim()) set({ name: base });
      setNote(`엑셀에서 불러옴: ${file.name}`);
      setMsg({
        kind: warnings.length ? 'info' : 'ok',
        text: `'${file.name}'을 불러왔습니다(${fromXlsx.rows.length}행 × ${fromXlsx.cols.length}열). 기안자가 쓸 칸을 골라 부품을 넣어 주세요. ${keepFull ? '문서 머리·맺음말은 그대로 두고 큰 제목 칸만 비웠습니다.' : keepInfo ? '맨 위 문서 정보 표는 그대로 두었습니다.' : '문서 머리를 시트 안에 두려면 [문서 머리 넣기]를 누르세요.'}${!keepFull && !legacy ? ' 시트 밖 문서 머리의 큰 제목은 엑셀 제목과 겹치지 않게 껐습니다.' : ''}`,
        list: warnings,
      });
    } catch (err) {
      setMsg({ kind: 'err', text: `엑셀을 읽지 못했습니다: ${err instanceof Error ? err.message : String(err)}` });
    }
  };

  // ── 저장 ──
  // 결재선 규칙 — 저장할 때 금액 조건 규칙이 걸린 서식에 금액 키 칸이 없으면 알린다(못 읽었으면 알리지 않음)
  const { data: routeRules } = useRouteRules();
  const onSave = async () => {
    // 바뀐 것이 없으면 저장하지 않는다(새 서식은 처음 저장이라 그대로 진행)
    if (!isNew && !dirty) {
      return setMsg({ kind: 'info', text: note.trim() ? '바뀐 것이 없어 저장하지 않았습니다. 메모는 서식을 고쳐 저장할 때 남습니다.' : '바뀐 것이 없어 저장하지 않았습니다.' });
    }
    const code = effectiveCode.trim();
    const name = form.name.trim();
    if (!name) return setMsg({ kind: 'err', text: '서식명을 입력하세요.' });
    if (!code) return setMsg({ kind: 'err', text: '서식 코드를 입력하세요.' });
    if (isNew && forms.some((f) => f.code.toLowerCase() === code.toLowerCase())) {
      return setMsg({ kind: 'err', text: `서식 코드 '${code}'는 이미 쓰고 있습니다. 다른 코드를 정해 주세요.` });
    }
    // 지운 시트 서식의 코드 — 버전 기록(v1…)이 남아 있어 같은 코드로 새로 저장하면 옛 버전과 부딪힌다
    if (isNew && versionHeads.has(code)) {
      return setMsg({ kind: 'err', text: `서식 코드 '${code}'는 예전에 지운 시트 서식이 쓰던 코드입니다(버전 기록 v${versionHeads.get(code)}까지 남아 있음 — 그 코드로 쓴 문서를 보여 주려고 지우지 않음). 다른 코드를 정해 주세요.` });
    }
    // 일반 편집자 — 마지막 저장과 비교해 연결 칸·연동 기능이 틀어졌으면 막는다(붙여넣기·버전 되살리기·되돌리기 등 어느 길로 왔든)
    const lockIssues = devLinks ? [] : saveLockIssues({ sheet: savedSheet, link: savedLink }, { sheet, link });
    if (lockIssues.length) return setMsg({ kind: 'err', text: '다른 기능과 이어진 칸이 바뀌어 저장할 수 없어요.', list: lockIssues });
    const errors = [...validateApprovalSheet(sheet), ...repeatIssues(sheet), ...linkIssues(sheet, link)];
    if (errors.length) return setMsg({ kind: 'err', text: '저장할 수 없습니다. 아래를 고쳐 주세요.', list: errors });
    if (!user) return setMsg({ kind: 'err', text: '로그인 정보가 없습니다.' });
    // 저장 전에 한 번 묻는다 — 틀이 바뀌었으면 새 버전이 쌓이고 메모가 같이 남는다
    const frameChanged = isNew || sheet !== savedSheet || link !== savedLink;
    const ask = frameChanged
      ? `서식을 저장할까요? 새 버전이 만들어집니다.

메모: ${note.trim() || '(없음 — 저장 단추 왼쪽 칸에 적을 수 있습니다)'}`
      : '서식 정보를 저장할까요? 틀은 바뀌지 않아 새 버전은 만들어지지 않습니다.';
    if (!confirm(ask)) return;

    // 기존 서식은 항목 목록을 그대로 둔다(옛 문서가 그 항목으로 보임). 서식 설정을 바꿨을 때만 서식 기록에 저장
    const header: ApprovalForm = { ...form, id: code, code, name, fields: legacy ? initialForm.fields : [] };
    const headerChanged = JSON.stringify(form) !== JSON.stringify(savedForm);
    try {
      setMsg({ kind: 'info', text: '저장 중…' });
      const res = await save.mutateAsync({
        form: header,
        sheet,
        baseVersion,
        link,
        note: note.trim() || undefined,
        user: { id: user.id, name: user.name },
        saveHeader: !legacy || headerChanged,
      });
      setSavedLink(link);
      setForm(header);
      setSavedForm(header);
      setSavedSheet(sheet);
      setBaseVersion(res.version);
      setNote('');
      // 끊긴 '값에 따라 바뀌는 것'은 저장을 막지 않고 알려만 준다(기존 서식에서 온 조건이 섞여 있을 수 있다)
      // 금액 조건 규칙이 걸려 있는데 금액 키 칸이 없는 것도 — 금액이 0원으로 계산되어 결재선이 뜻과 다르게 잡힌다
      const loose = [
        ...valueRuleIssues(sheet),
        ...missingAmountKeyIssues(routeRules ?? [], { docType: code, linkType: link, hasAmountKey: hasAmountKeyCell(sheet) }),
      ];
      setMsg({
        kind: loose.length ? 'info' : 'ok',
        text:
          (res.created ? `저장했습니다 — v${res.version}` : `틀이 바뀌지 않아 서식 정보만 저장했습니다(v${res.version} 그대로).`) +
          (legacy && !applied ? " 아직 '시트로 기안'이 꺼져 있어 기안자는 기존 양식으로 씁니다 — 다 다듬으면 위에서 켜세요." : '') +
          (loose.length ? ' 다만 아래는 기안할 때 뜻대로 움직이지 않으니 확인해 주세요.' : ''),
        list: loose.length ? loose : undefined,
      });
      onSaved?.(code, res.version);
    } catch (err) {
      setMsg({ kind: 'err', text: `저장 실패: ${err instanceof Error ? err.message : String(err)}` });
    }
  };

  // 시트 안에 있어서 문서 머리에서 빠지는 항목 — 편집 화면의 머리도 실제 문서처럼 뺀 모양으로
  const covered = useMemo(() => sheetHeaderItems(sheet), [sheet]);
  // 결재란까지 시트에 있으면 문서 머리 전체가 시트 안 — 머리 설정은 필요 없다
  const fullHeader = covered.includes('stampTable');
  const docForm = useMemo(() => withBodyHeader(form, covered), [form, covered]);

  // ── 부품 넣기(부품 목록 — 누르기·끌어 놓기) ──
  const putPart = (id: string, range: CellRange, toggle = false) => {
    const res = applyPart(sheet, range, id, toggle);
    if ('notice' in res) return setMsg({ kind: 'err', text: res.notice });
    if (!devLinks) {
      const why = sheetChangeBlock(sheet, res, link, locked);
      if (why) return setMsg({ kind: 'err', text: why });
    }
    setSheet(devLinks ? res : dropUnusedRuleNames(sheet, res, locked));
    setSide('cell');
  };
  const onPartDrop = (e: React.DragEvent) => {
    const id = e.dataTransfer.getData(PART_MIME);
    if (!id) return;
    e.preventDefault();
    const at = (e.target as Element).closest?.('[data-cell]')?.getAttribute('data-cell');
    if (!at) return;
    const [r, c] = at.split(':').map(Number);
    const g = selection.range;
    // 고른 범위 안에 놓으면 범위 전체에, 아니면 놓은 칸에
    const inSel = r >= Math.min(g.r1, g.r2) && r <= Math.max(g.r1, g.r2) && c >= Math.min(g.c1, g.c2) && c <= Math.max(g.c1, g.c2);
    putPart(id, inSel ? g : { r1: r, r2: r, c1: c, c2: c });
  };

  // ── 칸 표시(편집 격자 안) ──
  const sections = useMemo(() => repeatSections(sheet), [sheet]);
  // 행 보이기 조건 표시용 — 조건 칸 이름 → 칸 왼쪽 글자(지출 항목)
  const condLabels = useMemo(() => new Map(conditionSources(sheet).map((x) => [x.name, x.label])), [sheet]);
  const badge = (r: number, c: number) => {
    if (!marksOn) return null;
    const p = approvalCellProps(sheet, r, c);
    // 반복 구간 — 첫 열 왼쪽에 보라색 띠
    const sec = c === 0 ? sections.find((x) => r >= x.first && r <= x.last) : undefined;
    // 비어 있는 입력 칸에는 기안 화면에서 뜰 입력 도구 모양을 흐리게
    const col = sheet.cols[c];
    const emptyInput = p.input && col !== undefined && !sheet.rows[r]?.[col] && sheet.formulas[`${r}:${col}`] === undefined;
    // 자동 채우기(기안 정보) 칸 — 어떤 값이 들어갈지 흐리게
    const emptyCell = col !== undefined && !sheet.rows[r]?.[col] && sheet.formulas[`${r}:${col}`] === undefined;
    const autoLook =
      p.bind === 'doc.formTitle' ? (
        <span
          aria-hidden
          title="문서 이름 — 위 '격식 문서명'(비면 서식명)이 저절로 들어갑니다"
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-1 text-sky-700/80"
        >
          <span>{form.docTitle || form.name || '문서 이름'}</span>
          <span className="mt-0.5 text-[0.625rem] font-normal tracking-normal text-sky-600/80">격식 문서명(없다면 서식명)이 자동으로 들어갑니다</span>
        </span>
      ) : p.autoNo ? (
        <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center px-1.5 text-[0.6875rem] italic text-sky-600/70">
          {`{자동번호 · 예 ${autoNumberPreview(p.autoNo)}}`}
        </span>
      ) : p.bind === 'doc.approvalLine' ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-1 flex items-center justify-center rounded border-2 border-dashed border-indigo-300 bg-indigo-50/60 text-[0.6875rem] font-semibold text-indigo-500"
        >
          결재란 — 결재선에 따라 칸 수가 바뀝니다
        </span>
      ) : p.bind === 'doc.title' && emptyCell && titleHintOf(sheet, r, c) ? (
        // 문서 제목 칸에 정한 입력 예시 — 기안 화면처럼 흐리게
        <span aria-hidden title="입력 예시 — 기안 화면에서 빈 제목 칸에 흐리게 보입니다" className={HINT_LOOK}>
          <span className="truncate">{titleHintOf(sheet, r, c)}</span>
        </span>
      ) : (p.bind?.startsWith('draft.') || p.bind?.startsWith('doc.')) && emptyCell ? (
        <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center px-1.5 text-[0.6875rem] italic text-sky-600/70">
          {`{${bindLabel(p.bind).replace(/^.+? · /, '')}}`}
        </span>
      ) : null;
    const inputLook = autoLook ?? (emptyInput && p.input ? <InputLook input={p.input} /> : null);
    // 기안자가 쓰거나 고칠 수 있는 칸 — 잠그지 않은 입력 칸, 문서 항목(제목·보존연한·공개범위)
    const writable = (!!p.input && !p.lock && !p.bind) || isDocFieldBind(p.bind);
    // 못 고치는 칸 중 내용이 있는 칸만 표시(빈 여백 칸까지 칠하면 오히려 어지럽다)
    const fixed = !writable && (!emptyCell || !!p.bind || !!p.seal || !!p.autoNo);
    return cellMarks(p, sec, inputLook, fixed);
  };

  /**
   * 행 표시 — 시트 오른쪽 바깥(행 끝)에. 칸 안에 두면 그 칸 설정인지 행 설정인지 헷갈린다.
   * 같은 설정이 이어진 행은 세로 막대 하나로 묶고, 이름표는 묶음 첫 행에 한 번만(몇~몇 행).
   * 보이기 조건(남색, 같은 조건끼리 묶음)·거래처용 숨김(회색) — 바꾸기는 그 행을 고르고 오른쪽 '이 줄'에서
   */
  const condKey = (r: number) => {
    const c = r >= 0 && r < sheet.rows.length ? rowConditionOf(sheet, r) : undefined;
    return c ? `${c.name}=${c.values.join('|')}` : '';
  };
  const extAt = (r: number) => r >= 0 && r < sheet.rows.length && isExternalHiddenRow(sheet, r);
  /** r 이 든 묶음(같은 값이 이어진 행) — 첫 행·끝 행 */
  const runOf = (r: number, same: (x: number) => boolean) => {
    let first = r;
    let last = r;
    while (same(first - 1)) first--;
    while (same(last + 1)) last++;
    return { first, last };
  };
  const rowMarks = (r: number) => {
    const ck = condKey(r);
    const ext = extAt(r);
    if (!ck && !ext) return null;
    const rowsText = (x: { first: number; last: number }) => (x.first === x.last ? `${x.first + 1}행` : `${x.first + 1}~${x.last + 1}행`);
    const track = (on: boolean, run: { first: number; last: number } | null, color: string) => (
      // 묶음을 잇는 세로 막대 — 첫 행은 위를, 끝 행은 아래를 조금 띄워 묶음 경계가 보이게
      <span className="flex w-[0.4375rem] shrink-0 justify-center">
        {on && run && <span className={`w-[0.1875rem] ${color} ${r === run.first ? 'mt-1 rounded-t-full' : ''} ${r === run.last ? 'mb-1 rounded-b-full' : ''}`} />}
      </span>
    );
    const chip = 'flex items-center gap-0.5 self-center rounded-sm px-1 text-[0.59375rem] font-bold leading-[0.9375rem]';
    const condRun = ck ? runOf(r, (x) => condKey(x) === ck) : null;
    const extRun = ext ? runOf(r, extAt) : null;
    const cond = ck ? rowConditionOf(sheet, r) : undefined;
    const condText = cond && `${condLabels.get(cond.name) ?? nameLabel(cond.name)} = ${cond.values.map((v) => (v === CHECK_MARK ? '체크' : v)).join('·')}`;
    return (
      <span className="flex items-stretch gap-0.5">
        {track(ext, extRun, 'bg-slate-400')}
        {track(!!ck, condRun, 'bg-indigo-400')}
        {extRun && r === extRun.first && (
          <span
            title={`거래처용에서 숨김(${rowsText(extRun)}) — 문서를 거래처용으로 볼 때(문서 화면 [거래처용]·발주서 PDF) 이 행들을 뺍니다`}
            className={`${chip} bg-slate-100 text-slate-600 ring-1 ring-slate-300`}
          >
            <EyeOff className="h-2.5 w-2.5 shrink-0" />
            거래처용 숨김 · {rowsText(extRun)}
          </span>
        )}
        {condRun && r === condRun.first && (
          <span
            title={`행 보이기 조건(${rowsText(condRun)}) — ${condText}일 때만 보입니다(작성·결재·인쇄 모두)`}
            className={`${chip} max-w-[13.75rem] bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200`}
          >
            <Filter className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">
              {condText} · {rowsText(condRun)}
            </span>
          </span>
        )}
      </span>
    );
  };

  /**
   * 칸 표시 — 칸 내용을 가리지 않게.
   * 기안자가 못 고치는 칸(글자·수식·자동 채우기·잠근 칸): 옅은 빗금. 쓸 수 있는 칸은 서식 색 그대로. 빈 입력 칸엔 글 아닌 종류만 흐리게(금액·날짜 등).
   * 특별한 칸(필수·잠금·비공개·직인·칸 이름·종속·작성 요령): 오른쪽 위 작은 아이콘 — 마우스를 올리면 설명.
   * 자동 채우기·문서 항목은 '{기안자}' 같은 흐린 글자로 이미 보이므로 따로 표시하지 않는다.
   * 행 표시: 반복 구간은 보라 띠, 보이기 조건·거래처용 숨김은 시트 오른쪽 바깥(rowMarks)
   */
  const cellMarks = (
    p: ReturnType<typeof approvalCellProps>,
    sec: ReturnType<typeof repeatSections>[number] | undefined,
    inputLook: React.ReactNode,
    fixed: boolean,
  ) => {
    type Mark = { key: string; icon: React.ReactNode; cls: string; title: string };
    const ic = 'h-2.5 w-2.5';
    const icons: Mark[] = [];
    if (p.required && p.input) icons.push({ key: 'req', icon: <Asterisk className={ic} />, cls: 'text-rose-500', title: '필수 입력 — 비어 있으면 상신할 수 없음' });
    // 칸 이름 — 다른 기능에 쓰이는 칸은 🔒(지우거나 종류를 못 바꿈). 금액 칸·규칙이 지어 붙인 이름은 개발 빌드에서만 이름표
    if (isLockedName(locked, p.name)) {
      icons.push({ key: 'name', icon: <span className="text-[0.5rem] leading-none">🔒</span>, cls: '', title: lockTitle(p.name, link) });
    } else if (p.name === 'amount') {
      icons.push({ key: 'name', icon: <Tag className={ic} />, cls: 'text-teal', title: devLinks ? `칸 이름: ${nameLabel(p.name)}` : '문서 금액 — 결재선 금액 조건에 쓰여요' });
    } else if (p.name && devLinks) {
      icons.push({ key: 'name', icon: <Tag className={ic} />, cls: 'text-teal', title: `칸 이름: ${nameLabel(p.name)}` });
    }
    if (p.lock) icons.push({ key: 'lock', icon: <Lock className={ic} />, cls: 'text-ink3', title: '기안자 수정 잠금' });
    if (p.secret) icons.push({ key: 'secret', icon: <EyeOff className={ic} />, cls: 'text-rose-500', title: '비공개' });
    if (p.seal) icons.push({ key: 'seal', icon: <Stamp className={ic} />, cls: 'text-red-600', title: '회사 직인 자리' });
    if (p.input?.depends) {
      const dep = p.input.depends.name;
      icons.push({ key: 'dep', icon: <GitBranch className={ic} />, cls: 'text-indigo-500', title: `종속 선택 — '${condLabels.get(dep) ?? nameLabel(dep)}' 값에 따라 고를 항목이 바뀝니다` });
    }
    if (p.guide) icons.push({ key: 'guide', icon: <Info className={ic} />, cls: 'text-ink3', title: '작성 요령 — 작성 화면에만 흐리게(결재·인쇄엔 안 나옴)' });
    const iconRow = (list: Mark[], pos: string) =>
      list.length ? (
        <span className={`pointer-events-none absolute ${pos} z-[1] flex gap-px rounded-sm bg-white/85 px-px`}>
          {list.map((m) => (
            // 아이콘에만 마우스 — 설명(title)이 뜨게. 누르면 칸 선택으로 이어진다
            <span key={m.key} title={m.title} className={`pointer-events-auto flex h-3 w-3 items-center justify-center ${m.cls}`}>
              {m.icon}
            </span>
          ))}
        </span>
      ) : null;
    return (
      <>
        {fixed && (
          // 기안자가 못 고치는 칸 — 옅은 빗금(회색 바탕은 표 제목 칸 색으로도 쓰여 구분이 안 되므로)
          <span
            aria-hidden
            title="기안자가 쓰거나 고칠 수 없는 칸"
            className="pointer-events-none absolute inset-0"
            style={{ backgroundImage: 'repeating-linear-gradient(135deg, rgba(100,116,139,0.13) 0 1.5px, transparent 1.5px 6px)' }}
          />
        )}
        {inputLook}
        {/* 반복 구간 — 보라 띠만(첫 글자를 가리지 않게 아이콘은 두지 않음). 띠에 마우스를 올리면 구간 이름 */}
        {sec && (
          <span
            title={`반복 구간: ${sec.label} (${sec.first + 1}~${sec.last + 1}행) — 기안자가 행을 추가·삭제`}
            className="absolute inset-y-0 left-0 z-[1] w-[0.25rem] bg-violet-500"
          />
        )}
        {iconRow(icons, 'right-0.5 top-0.5')}
      </>
    );
  };

  // 열 때 — 맨 위부터 보이게(서식 목록에서 내려 둔 스크롤 자리가 남으면 긴 시트의 아래쪽부터 보인다).
  // 그리고 이 화면 동안 본문 상자(main)의 넘침 설정을 푼다 — 본문 상자는 실제로는 스크롤하지 않고(창이 스크롤) 넘침 설정만 있어,
  // 화면 위에 붙는 도구 막대·열 머리·옆 패널(sticky)이 그 상자 기준이 되어 페이지를 내려도 따라오지 않았다
  const rootRef = useRef<HTMLDivElement>(null);
  // 화면 위에 붙을 자리 — 창이 스크롤하면 앱 상단바·탭 막대 아래, 본문 상자가 스크롤하면 그 상자 맨 위
  const [stickTop, setStickTop] = useState(standalone ? 0 : APP_STICKY_TOP);
  // 편집하는 동안 앱 왼쪽 메뉴를 접는다(닫으면 원래대로) — 새 탭엔 메뉴가 없다
  useEffect(() => {
    if (standalone) return;
    requestSidebarCollapse(true);
    return () => requestSidebarCollapse(false);
  }, [standalone]);
  // 화면 폭에 따라 배치 — three: 부품(왼쪽)·문서·설정(오른쪽) / two: 부품도 오른쪽 패널 안에 / stack: 위아래로
  // 쓸 수 있는 폭은 창 기준으로 잰다 — 앱 바탕이 내용 폭에 맞춰 늘어나므로(min-w-fit) 이 상자 폭을 재면 늘 '다 들어감'이 된다
  const [rootW, setRootW] = useState(0);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const scale = uiScale(); // 글자 크기 배율 — 화면 px → 디자인 단위(px 숫자)
      setRootW(Math.floor((window.innerWidth - rect.left) / (scale || 1)) - 24); // 오른쪽 여백·스크롤 막대
    };
    measure();
    // 왼쪽 메뉴가 접히는 움직임(0.2초)이 끝난 뒤 한 번 더
    const t = window.setTimeout(measure, 350);
    window.addEventListener('resize', measure);
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', measure);
      ro.disconnect();
    };
  }, []);
  useEffect(() => {
    const main = rootRef.current?.closest('main');
    window.scrollTo({ top: 0 });
    if (!main) {
      setStickTop(0); // 앱 틀 밖(새 탭) — 화면 맨 위에 붙는다
      return;
    }
    main.scrollTop = 0;
    if (main.scrollHeight > main.clientHeight + 1) {
      setStickTop(0); // 본문 상자가 정말 스크롤하는 화면이면 그대로(그 상자 맨 위에 붙는다)
      return;
    }
    const prev = main.style.overflow;
    main.style.overflow = 'visible';
    return () => {
      main.style.overflow = prev;
    };
  }, []);

  const GAP = 12;
  // 새 탭(엑셀처럼) — 편집기가 남는 폭을 다 쓰고 안에서 스크롤하므로, 편집기 최소 폭만 있으면 된다
  const needEditor = standalone ? 720 : editorWidth;
  const layout: 'three' | 'two' | 'stack' =
    rootW === 0 || rootW >= needEditor + PALETTE_W + SIDE_W + GAP * 2 ? 'three' : rootW >= needEditor + SIDE_MIN_W + GAP ? 'two' : 'stack';
  // 새 탭 — 편집기가 남는 폭을 다 쓴다(높이는 앱 안과 같이: 문서는 아래로 펼치고 페이지가 스크롤, 도구 막대·열 머리·옆 막대는 위에 붙음)
  const fill = standalone && layout !== 'stack';
  // 화면에 붙는 옆 막대(부품·설정) — 앱 상단바·탭 막대 바로 아래, 화면 높이를 넘지 않게(넘치면 안에서만 스크롤). stickTop 은 디자인 단위(px 숫자)라 rem 으로
  const stickyStyle = layout === 'stack' ? undefined : { top: rem(stickTop + 8), maxHeight: `calc(100vh - ${rem(stickTop + 16)})` };

  const msgCls =
    msg?.kind === 'err'
      ? 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'
      : msg?.kind === 'info'
        ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
        : 'border-teal/30 bg-teal-soft/70 text-teal';

  return (
    <div ref={rootRef} className={standalone ? 'space-y-2' : 'space-y-3'}>
      {/* 머리 */}
      <div className={`flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-panel shadow-xs ${standalone ? 'px-3 py-1.5' : 'px-4 py-2.5'}`}>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={close}
            className="flex shrink-0 items-center whitespace-nowrap gap-1.5 rounded-lg border border-border bg-panel-alt px-3 py-1.5 text-[0.75rem] font-bold text-ink2 hover:text-ink cursor-pointer"
          >
            {standalone ? <X className="h-3.5 w-3.5" /> : <ArrowLeft className="h-3.5 w-3.5" />}
            <span>{standalone ? '탭 닫기' : '서식 목록'}</span>
          </button>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[0.875rem] font-bold text-ink">{isNew ? '새 시트 서식' : form.name}</span>
              <span className="rounded bg-sky-500/15 px-1.5 text-[0.625rem] font-bold text-sky-600">{legacy ? '기존 양식 + 시트' : '시트'}</span>
              {baseVersion !== null && <span className="rounded bg-teal-soft px-1.5 font-mono text-[0.625rem] font-bold text-teal">v{baseVersion}</span>}
              {dirty && <span className="text-[0.65625rem] font-bold text-amber-600">저장 안 됨</span>}
            </div>
            <span className={`text-[0.65625rem] text-ink3 ${standalone ? 'hidden' : ''}`}>
              {legacy
                ? "기존 서식에 시트 틀을 붙입니다 — 서식 코드·항목 목록은 그대로라 옛 문서는 지금 모습, 결재선 규칙·권한도 그대로. '시트로 기안'을 켜면 새 기안부터 시트로"
                : "엑셀처럼 틀을 만들고, 기안자가 쓸 칸을 '입력 칸'으로 정합니다 · 사용을 켜면 기안 서식 목록에 나옵니다"}
            </span>
          </div>
        </div>
        {/* 좁은 화면에서는 단추 글자가 세로로 꺾이지 않게 한 줄로 두고 줄을 바꾼다 */}
        <div data-tour="actions" className="flex flex-wrap items-center justify-end gap-2 [&_button]:whitespace-nowrap [&_label]:whitespace-nowrap">
          <div className="relative">
            <button
              type="button"
              onClick={() => setHelp(help === 'menu' ? null : 'menu')}
              aria-expanded={help === 'menu'}
              className="flex items-center gap-1.5 rounded-lg border border-border bg-panel-alt px-3 py-1.5 text-[0.75rem] font-semibold text-ink2 hover:text-ink cursor-pointer"
            >
              <CircleHelp className="h-3.5 w-3.5 text-teal" />
              <span>도움말</span>
            </button>
            {help === 'menu' && (
              <>
                {/* 바깥을 누르면 닫힌다 */}
                <div className="fixed inset-0 z-30" onClick={() => setHelp(null)} />
                <div className="absolute left-0 top-full z-40 mt-1 w-[14.375rem] rounded-lg border border-border bg-panel p-1 shadow-lg">
                  {(
                    [
                      ['화면 둘러보기', '화면을 하나씩 짚어 가며 쓰는 법을 알려 줍니다', CircleHelp, startTour],
                      ['가이드북', '종속 선택·반복 구간 등 기능별 설정 순서', BookOpen, () => setHelp('guide')],
                    ] as const
                  ).map(([label, desc, Icon, run]) => (
                    <button key={label} type="button" onClick={run} className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-panel-alt">
                      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" />
                      <span>
                        <span className="block text-[0.75rem] font-bold text-ink">{label}</span>
                        <span className="block text-[0.65625rem] leading-snug text-ink3">{desc}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          {legacy && (
            <>
              {onOpenLegacy && (
                <button
                  type="button"
                  onClick={() => {
                    if (dirty && !confirm('저장하지 않은 변경이 있습니다. 기존 양식 편집으로 갈까요?')) return;
                    onOpenLegacy();
                  }}
                  title="시트를 켜기 전까지 기안자가 쓰는 기존 양식(항목 목록) 편집"
                  className="rounded-lg border border-border bg-panel-alt px-3 py-1.5 text-[0.75rem] font-semibold text-ink2 hover:text-ink"
                >
                  기존 양식 편집
                </button>
              )}
              {baseVersion !== null && (
                // 붙여 둔 시트를 버리고 기존 양식에서 다시 변환 — 저장해야 새 버전으로 쌓인다(옛 버전·그 버전으로 쓴 문서는 그대로)
                <button
                  type="button"
                  onClick={() => {
                    if (
                      !confirm(
                        "지금 시트를 버리고 기존 양식에서 다시 만듭니다(최신 변환 규칙). 손본 모양·수식은 사라집니다.\n저장해야 새 버전이 되고, 저장하지 않고 닫으면 지금 시트 그대로 남습니다. 계속할까요?"
                      )
                    )
                      return;
                    const res = legacyFormToSheet(initialForm);
                    // 일반 편집자 — 다시 만든 틀의 연결 칸(🔒)·연동 기능이 지금 저장된 것과 다르면 바꾸지 않는다(저장 때도 막힘)
                    const lockIssues = devLinks ? [] : saveLockIssues({ sheet: savedSheet, link: savedLink }, { sheet: res.sheet, link: res.link });
                    if (lockIssues.length) return setMsg({ kind: 'err', text: '다시 만든 틀은 다른 기능과 이어진 칸이 지금과 달라 바꿀 수 없어요.', list: lockIssues });
                    setSheet(res.sheet);
                    setLink(res.link);
                    setNote('기존 양식에서 다시 만듦');
                    setMsg({ kind: 'info', text: '기존 양식에서 다시 만들었습니다 — 모양을 다듬고 [미리보기]로 확인한 뒤 저장하세요.', list: res.warnings });
                  }}
                  title="붙여 둔 시트를 버리고 기존 양식에서 다시 변환(저장 전까지는 바뀌지 않음)"
                  className="rounded-lg border border-border bg-panel-alt px-3 py-1.5 text-[0.75rem] font-semibold text-ink2 hover:text-ink"
                >
                  기존 양식에서 다시 만들기
                </button>
              )}
              <button
                type="button"
                disabled={setSwitch.isPending || (!applied && baseVersion === null)}
                onClick={() => {
                  if (!user) return;
                  if (!applied) {
                    if (dirty) return setMsg({ kind: 'err', text: '저장하지 않은 변경이 있습니다 — 먼저 [서식 저장]을 누른 뒤 켜세요.' });
                    if (!confirm(`지금부터 '${form.name}' 새 기안은 시트(v${baseVersion})로 작성됩니다. 이미 쓴 문서는 그대로입니다. 켤까요?`)) return;
                  } else if (!confirm(`'${form.name}' 새 기안을 다시 기존 양식으로 받습니다(시트 틀은 그대로 남음). 끌까요?`)) return;
                  setSwitch.mutate(
                    { formId: form.id, applied: !applied, user: { id: user.id, name: user.name } },
                    {
                      onSuccess: () => setMsg({ kind: 'ok', text: !applied ? '시트로 기안을 켰습니다 — 새 기안부터 시트로 작성됩니다.' : '시트로 기안을 껐습니다 — 새 기안은 기존 양식으로 작성됩니다.' }),
                      onError: (e) => setMsg({ kind: 'err', text: `바꾸지 못했습니다: ${e instanceof Error ? e.message : String(e)}` }),
                    }
                  );
                }}
                title={baseVersion === null ? '시트 틀을 한 번 저장한 뒤 켤 수 있습니다' : '켜면 새 기안부터 시트로, 끄면 기존 양식으로'}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[0.75rem] font-bold disabled:opacity-50 ${
                  applied ? 'border-teal bg-teal-soft text-teal' : 'border-amber-500/40 bg-amber-500/10 text-amber-700'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${applied ? 'bg-teal' : 'bg-amber-500'}`} />
                시트로 기안 {applied ? '켜짐' : '꺼짐'}
              </button>
            </>
          )}
          <label className="mr-1 flex cursor-pointer items-center gap-1.5 text-[0.75rem] font-semibold text-ink2" title="켜면 기안 서식 목록에 나옵니다">
            <input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} className="h-3.5 w-3.5 accent-teal" />
            <span>사용</span>
          </label>
          <input ref={fileRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={onFile} />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg border border-border bg-panel-alt px-3 py-1.5 text-[0.75rem] font-semibold text-ink2 hover:text-ink cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            <span>엑셀 불러오기</span>
          </button>
          <button
            type="button"
            onClick={() => setPreview({ sheet, title: '지금 편집 중인 틀' })}
            title="지금 편집 중인 서식을 기안 화면·결재 화면 그대로 열어 봅니다(입력해 봐도 저장되지 않음)"
            className="flex items-center gap-1.5 rounded-lg border border-border bg-panel-alt px-3 py-1.5 text-[0.75rem] font-semibold text-ink2 hover:text-ink cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>미리보기</span>
          </button>
          {/* 이번 저장에 남길 메모 — 버전 기록에 같이 남는다. 엑셀 불러오기·되살리기는 저절로 채운다 */}
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void onSave()}
            placeholder="이번 저장 메모 (예: 품목 표 열 추가)"
            title="저장하면 버전 기록에 이 메모가 같이 남습니다. 편집하는 동안 미리 적어 둘 수 있습니다"
            maxLength={255}
            className="w-[14.375rem] rounded-lg border border-teal/40 bg-white px-2.5 py-1.5 text-[0.75rem] text-ink outline-none placeholder:text-ink3 focus:border-teal"
          />
          <button
            type="button"
            onClick={onSave}
            disabled={save.isPending}
            className="flex items-center gap-1.5 rounded-lg bg-teal px-4 py-1.5 text-[0.75rem] font-bold text-white shadow-xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{save.isPending ? '저장 중…' : '서식 저장'}</span>
          </button>
        </div>
      </div>

      {msg && (
        <div className={`shrink-0 rounded-lg border px-4 py-2.5 text-[0.75rem] font-bold ${msgCls}`}>
          <div className="flex items-start justify-between gap-3">
            <span>{msg.text}</span>
            <button type="button" onClick={() => setMsg(null)} className="opacity-60 hover:opacity-100" aria-label="닫기">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {msg.list && msg.list.length > 0 && (
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[0.71875rem] font-medium">
              {msg.list.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <InfoBlock collapsible={standalone} title={fullHeader ? '서식 정보' : '서식 정보 · 문서 머리 항목'} linkLabel={devLinks ? (LINK_TYPES.find((t) => t.code === link)?.feature ?? null) : undefined}>
      {/* 서식 정보 */}
      <div data-tour="info" className={`grid grid-cols-2 gap-2.5 rounded-xl border border-border bg-panel p-3 sm:grid-cols-3 ${devLinks ? 'xl:grid-cols-[4.375rem_1fr_1fr_1fr_1fr_1fr]' : 'xl:grid-cols-[4.375rem_1fr_1fr_1fr_1fr]'}`}>
        <Field label="아이콘">
          <input className={inp} value={form.icon} onChange={(e) => set({ icon: e.target.value })} placeholder="📄" />
        </Field>
        <Field label="서식명">
          <input className={inp} value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="발주서" />
        </Field>
        <Field label="서식 코드">
          {isNew && !codeManual ? (
            // 코드는 서식명에서 저절로 — 연동·결재선 규칙이 쓰는 내부 이름이라 보통은 몰라도 된다
            <div className="flex items-center gap-1.5 py-1.5 text-[0.71875rem] text-ink3">
              <span className="truncate" title="서식명에서 저절로 정합니다. 저장하면 바꿀 수 없습니다.">
                자동{form.name.trim() ? ` (${autoCode})` : ''}
              </span>
              <button
                type="button"
                onClick={() => {
                  set({ code: autoCode });
                  setCodeManual(true);
                }}
                className="shrink-0 font-semibold text-teal hover:underline"
              >
                직접 정하기
              </button>
            </div>
          ) : (
            <input
              className={inp}
              value={form.code}
              disabled={!isNew}
              onChange={(e) => set({ code: e.target.value })}
              title={isNew ? '연동·결재선 규칙이 쓰는 내부 이름 — 저장하면 바꿀 수 없습니다' : '저장 후 고정'}
            />
          )}
        </Field>
        <Field label="격식 문서명">
          <input className={inp} value={form.docTitle} onChange={(e) => set({ docTitle: e.target.value })} placeholder="발 주 서" />
        </Field>
        <Field label="소속 폴더">
          <select className={inp} value={form.folderId ?? ''} onChange={(e) => set({ folderId: e.target.value || null })}>
            <option value="">루트 (미지정)</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </Field>
        {/* 연동 기능은 개발 담당자가 정한다 — 일반 편집자에게는 보이지 않는다(연동 서식은 공급사가 정한 서식을 쓴다). 연결 칸의 🔒는 그대로 */}
        {devLinks && (
        <Field label="연동 기능">
          <select
            className={inp}
            value={link ?? ''}
            onChange={(e) => setLink(e.target.value || null)}
            title="이 서식으로 쓴 문서가 고른 기능(휴가 차감·근태·캘린더)과 이어지고, 그 기능의 결재선 규칙도 걸립니다. 고르면 칸 이름 목록에 연동 칸(휴가 기간 등)이 나옵니다."
          >
            <option value="">없음 (일반 결재 서식)</option>
            {LINK_TYPES.map((t) => (
              <option key={t.code} value={t.code}>
                {t.feature}
              </option>
            ))}
          </select>
        </Field>
        )}
      </div>

      {/* 문서 머리 항목 — 기존 서식과 같은 설정(hiddenHeaderItems). 시트 위·아래에 붙는 머리·맺음말 중 보일 것.
          결재란까지 시트 안에 있으면(새 서식·변환 서식의 기본) 문서 머리 전체가 시트 안이라 고를 것이 없다 */}
      {!fullHeader && (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-panel px-3 py-2 text-[0.71875rem]">
        <span className="font-semibold text-ink2" title="기안·결재·인쇄 화면에서 시트 위(로고·제목·문서 정보)와 아래(맺음말·서명)에 붙는 항목">
          문서 머리에 보일 항목
        </span>
        {HEADER_ITEMS.map((item) => {
          const shown = !(form.hiddenHeaderItems ?? []).includes(item);
          // 시트 안에 같은 칸(기안자·문서번호 등)이 있으면 머리에서 저절로 빠진다
          const inSheet = covered.includes(item);
          return (
            <label
              key={item}
              className={`flex items-center gap-1 ${inSheet ? 'cursor-default text-ink3 line-through decoration-ink3/50' : 'cursor-pointer text-ink2'}`}
              title={inSheet ? '시트 안에 같은 칸이 있어 문서 머리에서는 저절로 빠집니다' : undefined}
            >
              <input
                type="checkbox"
                checked={shown && !inSheet}
                disabled={inSheet}
                onChange={(e) => {
                  const hidden = new Set(form.hiddenHeaderItems ?? []);
                  if (e.target.checked) hidden.delete(item);
                  else hidden.add(item);
                  set({ hiddenHeaderItems: [...hidden] });
                }}
                className="h-3 w-3 accent-teal"
              />
              {HEADER_ITEM_LABEL[item]}
            </label>
          );
        })}
        {covered.includes('titleRow') && (
          <span className="text-ink3 line-through decoration-ink3/50" title="시트 안에 제목 칸이 있어 문서 머리의 제목 줄은 저절로 빠집니다">
            제목 줄
          </span>
        )}
      </div>
      )}
      </InfoBlock>

      {/* 편집기 + 옆 패널 */}
      {/* 편집기는 문서(A4 세로) 폭에 맞춘 폭만 — 넓은 화면에서 빈 공간이 생기지 않게 옆 패널을 바로 붙인다 */}
      <div className={`flex gap-3 ${layout === 'stack' ? 'flex-col' : fill ? 'items-start gap-2' : 'items-start'}`}>
        {layout === 'three' && (
          // 부품 — 편집기 왼쪽(끌어다 놓기 거리가 짧고, 오른쪽 설정 패널이 짧아진다)
          <div data-tour="palette" className="sticky shrink-0 overflow-y-auto rounded-xl border border-border bg-panel p-2" style={{ ...stickyStyle, width: rem(PALETTE_W) }}>
            <div className="mb-1.5 flex items-center justify-between">
              <Help text={PALETTE_HELP} size="h-3.5 w-3.5">
                <span className="text-[0.78125rem] font-extrabold text-ink">부품</span>
              </Help>
              <PartRemoveButton sheet={sheet} selection={selection} onChange={changeSheet} />
            </div>
            <SheetPalette sheet={sheet} selection={selection} onApply={putPart} variant="side" />
          </div>
        )}
        <div
          data-tour="sheet"
          className={`min-w-0 rounded-xl border border-border bg-panel p-2 ${layout === 'stack' ? 'w-full' : fill ? 'flex-1' : 'flex-none'}`}
          style={layout === 'stack' || fill ? undefined : { width: rem(editorWidth), maxWidth: '100%' }}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(PART_MIME)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={onPartDrop}
        >
          {user && view === 'grid' && !fullHeader && (
            <details open className="mb-2 rounded-lg bg-[#878d90] px-3 pb-3 pt-1.5 [&[open]>summary]:mb-2">
              <summary className="cursor-pointer select-none text-[0.6875rem] font-semibold text-white/90">
                문서 머리 — 기안·결재·인쇄 화면에서 시트 위에 붙는 부분(위 '문서 머리에 보일 항목'으로 켜고 끔)
              </summary>
              <DocFrame form={docForm} me={user} only="header" />
            </details>
          )}
          <SheetEditor
            value={sheet}
            onChange={setSheet}
            normalize={healRepeatSections}
            mode="design"
            // 왼쪽 위 칸이 기준 — 가려지는 칸의 부품(입력 칸 등)은 뺀다. 칸 이름·불러오기·직인·자동번호가 빠지면 먼저 묻는다
            mergeCells={(s, range) => {
              // 일반 편집자 — 다른 기능에 쓰이는 칸(🔒)이 가려지거나 둘이 한 칸이 되는 병합은 막는다(그 칸이 남는 칸이면 괜찮다)
              const why = devLinks ? null : mergeBlock(s, range, link, locked);
              if (why) {
                setMsg({ kind: 'err', text: why });
                return s;
              }
              if (mergeCoversLinks(s, range) && !confirm('가려지는 칸에 연결된 부품(불러오기·직인·자동번호 등)이 있습니다. 병합하면 그 연결이 빠집니다. 병합할까요?')) return s;
              if (mergeDropsContent(s, range) && !confirm('병합하면 왼쪽 위 칸만 남고 다른 칸의 글자는 지워집니다. 병합할까요?')) return s;
              return mergeApprovalRange(s, range);
            }}
            // 연결된 칸이 든 행·열은 못 지운다 — 다른 기능에 쓰이는 칸(🔒)이면 어느 기능인지, '값에 따라 바뀌는 것'의 기준 칸이면 규칙을 먼저 지우라고 알린다.
            // 일반 편집자는 그 밖의 칸 이름(규칙을 풀어 남은 이름 등 — 보이지 않음)으로는 막히지 않는다
            canDeleteRow={(s, r) => {
              blockNote.current = deleteRowsBlock(s, r, r, link, locked);
              return !blockNote.current && !isStructureLocked(s, 'row', r, { names: devLinks });
            }}
            canDeleteCol={(s, c) => {
              blockNote.current = deleteColsBlock(s, c, c, link, locked);
              return !blockNote.current && !isStructureLocked(s, 'col', c, { names: devLinks });
            }}
            setValue={setApprovalCellValue}
            renderBadge={badge}
            rowEnd={rowMarks}
            onSelect={setSelection}
            onNotice={(text) => {
              setMsg({ kind: 'err', text: blockNote.current ?? text });
              blockNote.current = null;
            }}
            guideWidth={SHEET_PAGE_WIDTH}
            // 문서는 아래로 펼치고 페이지가 스크롤 — 도구 막대·열 머리는 화면 위에 붙어 따라온다
            height="auto"
            stickyTop={stickTop}
            paper={user && view === 'paper' ? (table) => <DocFrame form={docForm} me={user} interactive body={table} paperWidth={sheetWidth + PAPER_PAD > 800 ? sheetWidth + PAPER_PAD : undefined} /> : undefined}
            toolbarExtra={
              <>
              <button
                type="button"
                onClick={() => {
                  if (covered.length > 0 && !confirm('시트에 이미 문서 머리 칸(결재란·기안자·문서번호·제목 등)이 있습니다. 그래도 문서 머리를 하나 더 넣을까요?')) return;
                  setSheet(insertDocHeader(sheet, { formTitle: true, closing: form.closing || undefined }));
                  setMsg({
                    kind: 'ok',
                    text: '문서 머리(로고·큰 제목·결재란·문서 정보)를 맨 위에, 맺음말·서명을 맨 아래에 넣었습니다. 큰 제목이 엑셀 제목과 겹치면 한쪽을 지우세요(Ctrl+Z 로 되돌리기).',
                  });
                }}
                title="문서 머리 전체를 시트 안으로 — 위: 회사 로고·큰 제목·결재란·문서 정보 표, 아래: 맺음말·기안일·기안자 서명(거래처용에서는 숨김)"
                className="h-7 rounded-md border border-border bg-white px-2 text-[0.71875rem] font-semibold text-ink2 hover:border-teal hover:text-teal"
              >
                문서 머리 넣기
              </button>
              <div className="flex rounded-md border border-border bg-white p-0.5 text-[0.6875rem] font-semibold" title="문서 보기: 실제 문서 모양 그대로 편집 · 격자 보기: 엑셀처럼 A·B·C 머리와 함께">
                {(
                  [
                    ['paper', '문서 보기'],
                    ['grid', '격자 보기'],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} type="button" onClick={() => changeView(k)} className={`rounded px-2 py-0.5 ${view === k ? 'bg-teal text-white' : 'text-ink3 hover:text-ink'}`}>
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-pressed={marksOn}
                onClick={() => changeMarks(!marksOn)}
                title="칸 표시 — 기안자가 못 고치는 칸은 옅은 빗금, 특별한 칸(필수·잠금·직인 등)은 작은 아이콘. 끄면 표시 없이 엑셀처럼"
                className={`h-7 rounded-md border px-2 text-[0.71875rem] font-semibold ${marksOn ? 'border-teal bg-teal text-white' : 'border-border bg-white text-ink3 hover:text-ink'}`}
              >
                칸 표시
              </button>
              </>
            }
          />
          {/* 쓰는 법 설명은 위 [도움말]에 — 여기는 인쇄 폭 경고만 */}
          {pageScale < 1 && (
            <div className="px-1 pt-1.5 text-[0.65625rem] font-semibold text-amber-700 dark:text-amber-400">
              A4 세로 폭보다 넓어(전체 {sheetWidth}px) 문서·인쇄에서는 약 {Math.round(pageScale * 100)}%로 줄여 한 쪽 폭에 맞춥니다 — 엑셀의 '한 페이지에 맞춤'과 같습니다. 글씨가 너무 작으면 열 너비를 줄여 주세요.
            </div>
          )}
        </div>

        {/* 화면에 붙어 있고 안에서만 스크롤 — 시트를 내려 봐도 패널은 그 자리에. 높이는 화면 높이를 넘지 않는다 */}
        <div
          data-tour="side"
          className={`rounded-xl border border-border bg-panel p-3 ${layout === 'stack' ? 'w-full' : 'sticky min-w-0 shrink overflow-y-auto'}`}
          style={layout === 'stack' ? undefined : { ...stickyStyle, width: rem(SIDE_W), minWidth: rem(SIDE_MIN_W) }}
        >
          <div className="mb-3 flex rounded-lg border border-border bg-panel-alt p-0.5 text-[0.71875rem]">
            {(
              [
                ['cell', '칸 속성'],
                ['settings', '서식 설정'],
                ['history', '버전 기록'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSide(k)}
                className={`flex-1 rounded-md py-1.5 font-bold ${side === k ? 'bg-panel text-teal shadow-xs' : 'text-ink3 hover:text-ink'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {side === 'cell' ? (
            <>
              {(layout === 'two' || layout === 'stack') && (
              <details open data-tour="palette" className="group mb-3 border-b border-border pb-3">
                <summary className="mb-1 flex cursor-pointer list-none items-center gap-2 text-[0.78125rem] font-extrabold text-ink">
                  <span className="mr-auto">부품</span>
                  <PartRemoveButton sheet={sheet} selection={selection} onChange={changeSheet} />
                  <span className="text-[0.65625rem] font-semibold text-ink3 group-open:hidden">펼치기 ▾</span>
                  <span className="hidden text-[0.65625rem] font-semibold text-ink3 group-open:inline">접기 ▴</span>
                </summary>
                <SheetPalette sheet={sheet} selection={selection} onApply={putPart} />
              </details>
              )}
              <SheetCellPanel sheet={sheet} selection={selection} onChange={changeSheet} link={link} locked={locked} />
            </>
          ) : side === 'settings' ? (
            <SheetFormSettings form={form} onChange={set} />
          ) : (
            <>
            <VersionHistory
              formId={isNew ? null : form.id}
              current={baseVersion}
              onPreview={(s, v) => setPreview({ sheet: s, title: `v${v}` })}
              onLoad={(s, v) => {
                // 일반 편집자 — 연결 칸(🔒)이 지금 저장된 것과 다른 버전은 되살리지 않는다(저장 때도 막힘)
                const lockIssues = devLinks ? [] : saveLockIssues({ sheet: savedSheet, link: savedLink }, { sheet: s, link });
                if (lockIssues.length) return setMsg({ kind: 'err', text: `v${v}은(는) 다른 기능과 이어진 칸이 지금과 달라 되살릴 수 없어요.`, list: lockIssues });
                if (!confirm(`v${v}의 틀을 편집기로 가져옵니다. 저장하면 새 버전이 됩니다(이전 버전은 그대로 남음). 계속할까요?`)) return;
                setSheet(s);
                setNote(`v${v}에서 되살림`);
                setSide('cell');
              }}
            />
            </>
          )}
        </div>
      </div>

      {help === 'guide' && <SheetEditorGuide onClose={() => setHelp(null)} onTour={startTour} />}
      {help === 'tour' && <SheetEditorTour onStep={(s) => s.side && setSide(s.side)} onClose={() => (setHelp(null), setSide(sideBeforeTour.current))} />}
      {preview && <PreviewModal form={form} sheet={preview.sheet} title={preview.title} link={link} onClose={() => setPreview(null)} />}
    </div>
  );
}

/** 서식 정보·문서 머리 항목 — 새 탭에서는 접을 수 있는 띠(처음엔 펼쳐서), 앱 안에서는 그대로 */
function InfoBlock({
  collapsible,
  title,
  linkLabel,
  children,
}: {
  collapsible: boolean;
  title: string;
  /** 접혀 있어도 보이게 — 고른 연동 기능(없으면 null). undefined 면 표시 자체를 뺀다(일반 편집자) */
  linkLabel: string | null | undefined;
  children: React.ReactNode;
}) {
  if (!collapsible) return <>{children}</>;
  return (
    <details open className="group shrink-0 rounded-xl border border-border bg-panel [&[open]>summary]:border-b [&[open]>summary]:border-border">
      <summary className="flex cursor-pointer select-none list-none items-center gap-2 px-3 py-1.5 text-[0.71875rem] font-bold text-ink2 hover:text-ink">
        {/* 접기·펼치기 화살표 — 잘 보이게 크게, 펼치면 아래를 향함 */}
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md border border-border bg-panel-alt text-ink2 transition-transform group-open:rotate-90">
          <ChevronRight size={16} strokeWidth={2.5} />
        </span>
        {title}
        {linkLabel !== undefined && (
        <span
          className={`ml-auto shrink-0 rounded-full px-2 py-px text-[0.65625rem] font-semibold ${linkLabel ? 'bg-teal-soft text-teal' : 'bg-panel-alt text-ink3'}`}
          title="이 서식으로 쓴 문서가 이어지는 기능 — 바꾸려면 펼쳐서 '연동 기능'"
        >
          연동: {linkLabel ?? '없음'}
        </span>
        )}
      </summary>
      <div className="space-y-2 p-2 [&>div]:border-0 [&>div]:shadow-none">{children}</div>
    </details>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-0.5 block truncate text-[0.65625rem] font-semibold text-ink3">{label}</span>
      {children}
    </label>
  );
}

function VersionHistory({
  formId,
  current,
  onPreview,
  onLoad,
}: {
  formId: string | null;
  current: number | null;
  onPreview: (s: Sheet, v: number) => void;
  onLoad: (s: Sheet, v: number) => void;
}) {
  const { data: versions = [], isLoading } = useFormVersionList(formId);
  // 누른 단추 — 그 버전의 틀을 읽는 대로 미리보기를 열거나 편집기로 가져온다
  const [want, setWant] = useState<{ version: number; action: 'preview' | 'load' } | null>(null);
  const { data: wanted, isError } = useFormVersionSheet(formId, want?.version ?? null);
  const [failed, setFailed] = useState<number | null>(null);
  useEffect(() => {
    if (!want) return;
    if (isError) {
      setFailed(want.version);
      setWant(null);
    } else if (wanted) {
      setWant(null);
      if (want.action === 'preview') onPreview(wanted.sheet, want.version);
      else onLoad(wanted.sheet, want.version);
    }
  }, [want, wanted, isError]); // eslint-disable-line react-hooks/exhaustive-deps
  const ask = (version: number, action: 'preview' | 'load') => {
    setFailed(null);
    setWant({ version, action });
  };
  const fmt = useMemo(() => new Intl.DateTimeFormat('ko-KR', { dateStyle: 'short', timeStyle: 'short' }), []);
  // 메모 고치기 — 내가 저장한 버전만. 틀은 그대로 두고 메모 글만 바꾼다
  const myId = useAuth().user?.id ?? null;
  const setNote = useSetVersionNote();
  const [editing, setEditing] = useState<{ version: number; text: string } | null>(null);
  const [noteErr, setNoteErr] = useState<number | null>(null);
  const saveNote = () => {
    if (!formId || !myId || !editing || setNote.isPending) return;
    const { version, text } = editing;
    setNoteErr(null);
    setNote.mutate(
      { formId, version, note: text, userId: myId! },
      { onSuccess: () => setEditing(null), onError: () => setNoteErr(version) }
    );
  };

  if (!formId) return <div className="text-[0.71875rem] text-ink3">처음 저장하면 v1 이 생깁니다. 이후 틀을 바꿔 저장할 때마다 버전이 하나씩 쌓입니다.</div>;
  if (isLoading) return <div className="text-[0.71875rem] text-ink3">불러오는 중…</div>;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 text-[0.6875rem] text-ink3">
        <History className="h-3.5 w-3.5" />
        <span>저장할 때마다 쌓이며 틀은 고치거나 지우지 않습니다(메모는 저장한 사람이 고칠 수 있음). 문서는 쓸 때의 버전 모양으로 보입니다.</span>
      </div>
      <ul className="max-h-[calc(100vh-23.75rem)] space-y-1.5 overflow-y-auto">
        {versions.map((v) => (
          <li key={v.version} className="rounded-lg border border-border px-2.5 py-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[0.75rem] font-bold text-ink">
                v{v.version}
                {v.version === current && <span className="ml-1.5 rounded bg-teal px-1 text-[0.5625rem] text-white">최신</span>}
              </span>
              <span className="text-[0.65625rem] text-ink3">{fmt.format(new Date(v.createdAt))}</span>
            </div>
            <div className="mt-0.5 truncate text-[0.6875rem] text-ink2">{v.createdByName ?? v.createdBy}</div>
            {editing?.version === v.version ? (
              <div className="mt-1 space-y-1">
                <input
                  autoFocus
                  value={editing.text}
                  maxLength={255}
                  onChange={(e) => setEditing({ version: v.version, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) saveNote();
                    if (e.key === 'Escape') setEditing(null);
                  }}
                  placeholder="메모 (비우면 메모 없음)"
                  className="w-full rounded border border-border bg-panel px-2 py-1 text-[0.6875rem] text-ink outline-none focus:border-teal"
                />
                <div className="flex gap-1.5">
                  <button type="button" onClick={saveNote} disabled={setNote.isPending} className="rounded bg-teal px-2 py-0.5 text-[0.65625rem] font-semibold text-white disabled:opacity-50">
                    {setNote.isPending ? '저장 중…' : '메모 저장'}
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className="rounded border border-border px-2 py-0.5 text-[0.65625rem] font-semibold text-ink2 hover:text-ink">
                    취소
                  </button>
                </div>
                {noteErr === v.version && <div className="text-[0.65625rem] text-rose-600">메모를 저장하지 못했습니다. 다시 눌러 주세요.</div>}
              </div>
            ) : (
              (v.note || v.createdBy === myId) && (
                <div className="mt-0.5 flex items-start gap-1.5 text-[0.6875rem] text-ink3">
                  <span className="min-w-0 flex-1 break-words">{v.note || '메모 없음'}</span>
                  {v.createdBy === myId && (
                    <button
                      type="button"
                      onClick={() => (setNoteErr(null), setEditing({ version: v.version, text: v.note ?? '' }))}
                      className="shrink-0 font-semibold text-teal hover:underline"
                      title="내가 저장한 버전의 메모를 고칩니다(틀은 바뀌지 않음)"
                    >
                      메모 고치기
                    </button>
                  )}
                </div>
              )
            )}
            <div className="mt-1.5 flex gap-1.5">
              {want?.version === v.version ? (
                <span className="py-0.5 text-[0.65625rem] text-ink3">읽는 중…</span>
              ) : (
                <>
                  <button type="button" onClick={() => ask(v.version, 'preview')} className="rounded border border-border px-2 py-0.5 text-[0.65625rem] font-semibold text-ink2 hover:text-ink">
                    미리보기
                  </button>
                  {v.version !== current && (
                    <button type="button" onClick={() => ask(v.version, 'load')} className="rounded border border-teal/40 px-2 py-0.5 text-[0.65625rem] font-semibold text-teal hover:bg-teal-soft">
                      이 버전으로 되살리기
                    </button>
                  )}
                </>
              )}
            </div>
            {failed === v.version && <div className="mt-1 text-[0.65625rem] text-rose-600">이 버전의 틀을 읽지 못했습니다. 다시 눌러 주세요.</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * 미리보기 — 편집 중인 틀을 실제 문서 그대로 연다(입력해 봐도 저장 안 함).
 * - 작성 화면: 기안 화면과 같은 부품(SheetDraftForm) — 입력 도구·숫자 칸·수식·반복 구간 행 추가
 * - 결재·인쇄 화면: 문서 보기 부품(SheetDocView) — 작성 탭에서 넣은 값이 결재자·인쇄에 어떻게 보이는지(직인·기안 정보 포함)
 * 두 탭 모두 문서 머리·첨부·맺음말까지 문서 전체(DocFrame)
 */
function PreviewModal({ form, sheet, title, link, onClose }: { form: ApprovalForm; sheet: Sheet; title: string; link: string | null; onClose: () => void }) {
  const [tab, setTab] = useState<'draft' | 'view' | 'external'>('draft');
  const [values, setValues] = useState<Record<string, string>>({});
  // 문서 항목 칸(제목·보존연한·공개범위) — 기안 화면에선 문서 머리와 같은 값
  const [docFields, setDocFields] = useState<DocFields>({ title: '', preservationPeriod: form.preservationPeriod || '5년', visibility: '부서' });
  const docForm = withBodyHeader(form, sheetHeaderItems(sheet));
  const [issues, setIssues] = useState<string[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const { data: holidays = [] } = useHolidays();
  const { user } = useAuth();
  // 열 때 한 번만 초점(Esc 로 닫기) — 그릴 때마다 초점을 가져오면 칸 입력이 끊긴다
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => boxRef.current?.focus(), []);
  const info = {
    drafter: user ? [user.name, user.position].filter(Boolean).join(' ') : '홍길동 사원',
    dept: user?.dept ?? '기획팀',
    date: korDateText(new Date()),
    formTitle: form.docTitle || form.name,
  };
  // 휴일근무 연동 — 기안 화면과 같이 근무 일자의 내 근태 기록으로 출근·퇴근 시각·근무 시간을 채우고 그 칸은 잠근다
  const holidayWork = useSheetHolidayWork({ active: link === '휴일근무', workDate: String(values.workDate ?? ''), holidays });
  const draftBody = (slots: SheetSlots) => (
    <SheetDraftForm
      slots={slots}
      formId="미리보기"
      version={1}
      template={sheet}
      link={link}
      systemValues={holidayWork.systemValues}
      lockedNames={holidayWork.lockedNames}
      systemKey={holidayWork.systemKey}
      draftInfo={{ ...info, docNo: '(작성 완료 시 자동 발번)', completedDate: '' }}
      docFields={docFields}
      onDocField={(p) => setDocFields((d) => ({ ...d, ...p }))}
      values={values}
      onFields={(f) => setValues((v) => ({ ...v, ...f }))}
      onIssues={setIssues}
      onRequired={setMissing}
    />
  );
  // 결재·인쇄 미리보기 — 문서 틀(DocFrame)이 넘기는 첨부 칸은 기안용(파일 올리기)이라 빼고, 첨부가 없는 실제 문서처럼 그 줄을 숨긴다
  const viewBody = (slots?: SheetSlots) => (
    <SheetDocView
      slots={slots && { ...slots, extras: undefined }}
      template={sheet}
      fieldValues={{ ...values, __formVersion: '미리보기@v1' }}
      masked={false}
      stamped
      external={tab === 'external'}
      docInfo={{
        ...info,
        docNo: 'AP-미리보기',
        // 결재·인쇄 화면 미리보기는 결재가 끝난 모양(직인도 찍힘)
        completedDate: korDateText(new Date()),
        title: docFields.title,
        preservation: docFields.preservationPeriod,
        visibility: VISIBILITY_LABEL[docFields.visibility] ?? docFields.visibility,
      }}
    />
  );
  const tabCls = (on: boolean) => `rounded-md px-3 py-1 text-[0.75rem] font-bold ${on ? 'bg-panel text-teal shadow-xs' : 'text-ink3 hover:text-ink'}`;
  // 창 바깥을 누르면 닫는다 — 창 안에서 누른 채 바깥으로 끌어 놓은 경우(글자 고르기)는 닫지 않게, 누른 곳과 뗀 곳이 모두 바깥일 때만
  const downOutside = useRef(false);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      onMouseDown={(e) => (downOutside.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (downOutside.current && e.target === e.currentTarget) onClose();
        downOutside.current = false;
      }}
      tabIndex={-1}
      ref={boxRef}
    >
      {/* 위 막대는 늘 보이고 문서만 창 안에서 스크롤 — 높이는 실제 화면에 맞춘다 */}
      <div className="flex max-h-[calc(100vh-3rem)] w-full max-w-[55rem] flex-col overflow-hidden rounded-xl bg-panel shadow-2xl">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <div className="text-[0.8125rem] font-bold text-ink">미리보기 — {title}</div>
            <div className="text-[0.6875rem] text-ink3">실제 문서 그대로입니다. 작성 화면에서 입력해 보고 결재·인쇄 화면으로 확인하세요(저장되지 않음).</div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-border bg-panel-alt p-0.5">
              <button type="button" className={tabCls(tab === 'draft')} onClick={() => setTab('draft')}>
                작성 화면
              </button>
              <button type="button" className={tabCls(tab === 'view')} onClick={() => setTab('view')}>
                결재·인쇄 화면
              </button>
              <button type="button" className={tabCls(tab === 'external')} onClick={() => setTab('external')} title="거래처에 보내는 모양 — 문서 화면의 [거래처용]·발주서 PDF와 같음">
                거래처용
              </button>
            </div>
            <button type="button" onClick={() => setValues({})} className="rounded-lg border border-border px-2.5 py-1 text-[0.71875rem] font-semibold text-ink2 hover:text-ink">
              입력 지우기
            </button>
            <button type="button" onClick={onClose} className="rounded p-1 text-ink3 hover:bg-panel-alt" aria-label="닫기">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 pt-3">
        {tab === 'draft' && holidayWork.banner}
        <div className="bg-[#878d90] p-4">
          {user ? (
            tab === 'external' ? (
              // 거래처용 — 문서 머리·결재란·첨부·맺음말 없이 시트만(대외 숨김 행 뺌)
              <div className="mx-auto w-full max-w-[50rem] bg-white px-8 py-7">{viewBody()}</div>
            ) : (
              <DocFrame form={docForm} me={user} interactive={tab === 'draft'} body={tab === 'draft' ? draftBody : viewBody} />
            )
          ) : (
            <div className="mx-auto w-full max-w-[50rem] bg-white px-8 py-7">{tab === 'draft' ? draftBody({}) : viewBody()}</div>
          )}
        </div>
        {tab === 'draft' && missing.length > 0 && <div className="mt-2 text-[0.71875rem] font-semibold text-rose-600">상신하면 막히는 칸: 비어 있는 필수 칸 — {missing.join(', ')}</div>}
        {tab === 'draft' && issues.length > 0 && <div className="mt-2 text-[0.71875rem] font-semibold text-rose-600">상신하면 막히는 칸: 숫자 칸에 숫자가 아닌 값 — {issues.join(', ')}</div>}
        {tab === 'view' && <div className="mt-2 text-[0.65625rem] text-ink3">결재 완료 모양(직인 칸엔 회사 직인) · 넓은 시트는 종이 폭에 맞춰 줄여 보입니다.</div>}
        </div>
      </div>
    </div>
  );
}

/**
 * 문서 틀 — 기안 화면과 같은 문서 부품(ApprovalDraftDocumentSheet)을 보기 전용으로 그린다.
 * only='header' 면 머리(로고·제목·결재란·문서 정보·제목 줄)만, 아니면 body(시트)를 끼운 문서 전체.
 */
function DocFrame({
  form,
  me,
  only,
  body,
  interactive = false,
  paperWidth,
}: {
  form: ApprovalForm;
  me: User;
  only?: 'header';
  /** 본문(시트) — 함수면 결재란·로고·기안자 서명(SheetSlots)을 받아 칸에 넣는다 */
  body?: React.ReactNode | ((slots: SheetSlots) => React.ReactNode);
  interactive?: boolean;
  /** 종이 폭 — 편집 중엔 넓은 시트가 종이 밖으로 나가지 않게 넓힌다(문서·인쇄에선 줄여 맞춤) */
  paperWidth?: number;
}) {
  const noop = () => {};
  // 결재란이 어떻게 보이는지 — 예시 결재선(나 한 명)
  const sampleSteps: ApprovalStep[] = [
    { seq: 1, parallelGroup: null, executionType: 'sequential', kind: '결재', approverId: me.id, delegatedFromId: null, decision: '대기', decidedAt: null, comment: '' },
  ];
  return (
    // 머리·첨부 등은 보기만(실제 동작 안 함). 작성 화면 미리보기는 시트 부분만 입력할 수 있게 연다
    <div className="pointer-events-none select-none">
      <ApprovalDraftDocumentSheet
        // 본문은 시트 — 기존 서식에 붙인 경우에도 기존 항목은 그리지 않는다
        form={{ ...form, fields: [] }}
        docCode={form.code || '기안'}
        me={me}
        title={form.name ? `${form.name} 제목 예시` : '문서 제목'}
        setTitle={noop}
        values={{}}
        setVals={noop}
        amount=""
        setAmount={noop}
        securityLevel={form.securityLevel || '일반'}
        setSecurityLevel={noop}
        visibility={form.visibility === '비공개' ? '비공개' : '부서'}
        setVisibility={noop}
        preservationPeriod={form.preservationPeriod || '5년'}
        setPreservationPeriod={noop}
        isPostApproval={false}
        setIsPostApproval={noop}
        isPostApprovalSystemEnabled={false}
        postApprovedBy=""
        setPostApprovedBy={noop}
        postApprovalActionTaken=""
        setPostApprovalActionTaken={noop}
        postApprovalNecessity=""
        setPostApprovalNecessity={noop}
        steps={sampleSteps}
        recipients={[]}
        attachments={[]}
        setAttachments={noop}
        attachmentRetention="5년"
        setAttachmentRetention={noop}
        relatedDocs={[]}
        setRelatedDocs={noop}
        setShowRelatedModal={noop}
        onFileUpload={async () => {}}
        uploading={false}
        editDocNo="AP-미리보기"
        isDesignMode
        only={only}
        paperWidth={paperWidth}
        sheetBody={
          typeof body === 'function'
            ? (slots: SheetSlots) => (interactive ? <div className="pointer-events-auto select-text">{body(slots)}</div> : body(slots))
            : interactive
              ? <div className="pointer-events-auto select-text">{body}</div>
              : body
        }
      />
    </div>
  );
}
