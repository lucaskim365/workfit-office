/**
 * 시트 계산 공개 API(화면 부품 없음) — 수식·모델·편집 동작·모양·엑셀 읽기.
 * 도메인·데이터 코드는 이것만 불러온다(React 화면 부품 SheetEditor·SheetView 를 끌어오지 않게). 화면 코드는 `@/lib/sheet`
 */
export {
  evaluateFormula,
  shiftFormula,
  translateFormula,
  parseNumber,
  valueText,
  colLetter,
  colIndex,
  FormulaError,
  FORMULA_ERROR,
  type SheetValue,
  type CellGetter,
  type ShiftAction,
} from './formula';
export {
  createSheet,
  parseSheet,
  serializeSheet,
  recalculate,
  sheetSignature,
  cellKey,
  newColKey,
  DEFAULT_COL_WIDTH,
  DEFAULT_ROW_HEIGHT,
  type Sheet,
  type CellStyle,
  type BorderW,
  type Merge,
  type MetaMap,
} from './model';
export {
  insertRow,
  deleteRow,
  insertCol,
  deleteCol,
  mergeRange,
  unmergeAt,
  unmergeRange,
  setCellValue,
  applyStyle,
  applyBorder,
  pasteTsv,
  setCellMeta,
  setRowMeta,
  setColMeta,
  type CellRange,
  type BorderPreset,
  type PasteOptions,
} from './ops';
export { RICH_NS, cellMarks, withCellMarks, textRuns, marksOfRuns, normalizeMarks, type TextMark, type TextRun } from './rich';
export { cellCss, cellBorder, renderStyle, displayValue, defaultAlign, shrinkFontSize, stretchedColWidths, SHEET_COLORS, sheetScreenScale } from './style';
export { importXlsx, xlsxSheetImages, xlsxDefinedNames, XlsxError, type XlsxImage, type XlsxImport, type XlsxNames, type XlsxOptions } from './xlsx';
export { exportXlsx, downloadXlsx, type XlsxExportOptions, type XlsxPicture, type XlsxDefinedName } from './xlsxWrite';
