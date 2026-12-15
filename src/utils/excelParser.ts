import * as XLSX from 'xlsx';
import { RawAppointmentRecord } from '../types';

/**
 * 나이스(NEIS) 임용발령(전체) 엑셀 파일 파서
 * - 업로드된 이진 데이터를 SheetJS를 통해 스캔 시트에 구애받지 않고 오름차순 데이터로 정렬 적재합니다.
 * - 행 번호가 비정상적이거나 제목 셀 등으로 인한 쉬프트가 생기더라도 지능적으로 헤더("발령일자", "발령종류", "임용사항" 등)를 탐색하여 완벽 추출합니다.
 */
export function parseNeisExcel(arrayBuffer: ArrayBuffer): RawAppointmentRecord[] {
  const data = new Uint8Array(arrayBuffer);
  // cellDates를 쓰지 않고 엑셀 일련번호를 직접 변환 (브라우저 시간대에 따른 하루 밀림 방지)
  const workbook = XLSX.read(data, { type: 'array' });

  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];

  // 2차원 배열 형태로 데이터를 파싱하여 유연하게 데이터 관측
  const rawRows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 });
  return parseNeisRows(rawRows);
}

/**
 * 2차원 표(행 × 열) → 발령 기록
 * - 엑셀 시트뿐 아니라, 크롬 확장 프로그램이 나이스 조회 화면의 표에서 읽어 온 문자열 표도 그대로 처리합니다.
 */
export function parseNeisRows(rawRows: unknown[][]): RawAppointmentRecord[] {
  if (!rawRows || rawRows.length === 0) {
    throw new Error("표에서 유효한 행을 발견할 수 없습니다.");
  }

  let headerRowIdx = -1;
  let seqCol = -1;
  let dateCol = -1;
  let typeCol = -1;
  let detailsCol = -1;
  let positionCol = -1;
  let basisCol = -1;

  // 첫 30행 안에서 헤더 행 자동 판별
  // (기존: 열 번호를 행마다 초기화하지 않아, 제목 행의 '기간' 등이 실제 헤더 판별을 방해하던 오류 수정)
  for (let r = 0; r < Math.min(rawRows.length, 30); r++) {
    const row = rawRows[r] as unknown[];
    if (!row || !Array.isArray(row)) continue;

    let rSeq = -1, rDate = -1, rDateAlt = -1, rType = -1, rDetails = -1, rDetailsAlt = -1, rPos = -1, rBasis = -1;

    for (let c = 0; c < row.length; c++) {
      const val = String(row[c] ?? "").replace(/\s+/g, "");
      if (!val || val.length > 20) continue; // 긴 문장(제목·안내문)은 헤더 후보 아님

      if (val.includes("기간")) rDate = c;
      else if (/발령일|임용일/.test(val)) rDateAlt = c;

      if (/임용구분|발령구분|구분|임용종류|종류|발령종류/.test(val)) rType = c;

      if (val.includes("부서")) rDetails = c;
      else if (/임용사항|발령사항|소속|발령기관|내용|근무지/.test(val)) rDetailsAlt = c;

      if (/직급|직위/.test(val)) rPos = c;
      if (/^(순번|No\.?|번호)$/i.test(val)) rSeq = c;
      if (/발령청|발령근거|임용근거|근거/.test(val)) rBasis = c;
    }

    const d = rDate !== -1 ? rDate : rDateAlt;
    const det = rDetails !== -1 ? rDetails : rDetailsAlt;
    if (d !== -1 && (rType !== -1 || det !== -1)) {
      headerRowIdx = r;
      seqCol = rSeq; dateCol = d; typeCol = rType; detailsCol = det; positionCol = rPos; basisCol = rBasis;
      break;
    }
  }

  // 헤더를 못 찾으면 일반 나이스 서식: 순번(0), 발령일자(1), 발령종류(2), 임용사항(3), 근거(4)
  if (headerRowIdx === -1) {
    seqCol = 0;
    dateCol = 1;
    typeCol = 2;
    detailsCol = 3;
    basisCol = 4;
    headerRowIdx = -1; // 첫 행부터 데이터로 간주 (날짜가 아닌 행은 아래에서 자동 건너뜀)
  }

  const records: RawAppointmentRecord[] = [];
  let fallbackSeq = 1;
  
  const DATE_RE = /(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/g;
  const ymd = (y: number, m: number, d: number) =>
    `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  /** 셀 → [시작일, 종료일?] (엑셀 일련번호, 'YYYY.MM.DD', 'YYYY-MM-DD ~ YYYY-MM-DD', 'YYYY.MM.DD - YYYY.MM.DD' 등) */
  const parseDateCell = (cell: unknown): [string, string | undefined] => {
    if (typeof cell === 'number' && cell > 0) {
      const dc = XLSX.SSF.parse_date_code(cell);
      return dc ? [ymd(dc.y, dc.m, dc.d), undefined] : ["", undefined];
    }
    if (cell instanceof Date) {
      return [ymd(cell.getFullYear(), cell.getMonth() + 1, cell.getDate()), undefined];
    }
    const text = String(cell ?? "");
    const found = [...text.matchAll(DATE_RE)].map(m => ymd(+m[1], +m[2], +m[3]));
    if (found.length === 0) {
      const compact = text.match(/(?<!\d)(\d{4})(\d{2})(\d{2})(?!\d)/); // 20200301
      return compact ? [ymd(+compact[1], +compact[2], +compact[3]), undefined] : ["", undefined];
    }
    return [found[0], found[1]];
  };

  const isValidDate = (s: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  };

  for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
    const row = rawRows[r] as unknown[];
    if (!row || !Array.isArray(row)) continue;
    
    const rawDateCell = row[dateCol];
    const rawTypeCell = typeCol !== -1 ? row[typeCol] : undefined;
    const rawDetailsCell = detailsCol !== -1 ? row[detailsCol] : undefined;
    const rawPositionCell = positionCol !== -1 ? row[positionCol] : undefined;
    
    // 최소한의 데이터도 없으면 무시
    if (rawDateCell === undefined && rawTypeCell === undefined && rawDetailsCell === undefined) {
      continue;
    }
    
    const [startDateStr, parsedEnd] = rawDateCell !== undefined ? parseDateCell(rawDateCell) : ["", undefined];
    if (!isValidDate(startDateStr)) {
      continue; // 시작 날짜가 부정확하면 계산에 차질이 생기므로 생략
    }
    const endDateStr = parsedEnd && isValidDate(parsedEnd) && parsedEnd >= startDateStr ? parsedEnd : undefined;

    const typeStr = String(rawTypeCell || "일반발령").trim();
    
    // 부서명(details)과 직급/직위(position)를 함께 아름답게 포매팅
    let detailsStr = "";
    const deptStr = rawDetailsCell ? String(rawDetailsCell).trim() : "";
    const posStr = rawPositionCell ? String(rawPositionCell).trim() : "";
    
    if (deptStr && posStr) {
      detailsStr = `${deptStr} (${posStr})`;
    } else {
      detailsStr = deptStr || posStr || "내용 미상";
    }
    
    const basisStr = basisCol !== -1 && row[basisCol] ? String(row[basisCol]).trim() : "";
    const seqNum = seqCol !== -1 ? Number(row[seqCol]) : NaN;

    records.push({
      id: `xls_r_${r}_${startDateStr}`,
      seq: Number.isFinite(seqNum) && seqNum > 0 ? seqNum : fallbackSeq++,
      appointmentDate: startDateStr,
      appointmentType: typeStr,
      appointmentDetails: detailsStr,
      legalBasis: basisStr,
      endDate: endDateStr
    });
  }
  
  // 날짜 역정렬된 경우 발생 가능 고질병 수정을 위해 최종적으로 한 차례 더 오름차순 재확인
  return records.sort((a, b) => a.appointmentDate.localeCompare(b.appointmentDate) || a.seq - b.seq);
}
