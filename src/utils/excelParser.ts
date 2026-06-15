import * as XLSX from 'xlsx';
import { RawAppointmentRecord } from '../types';

/**
 * 나이스(NEIS) 임용발령(전체) 엑셀 파일 파서
 * - 업로드된 이진 데이터를 SheetJS를 통해 스캔 시트에 구애받지 않고 오름차순 데이터로 정렬 적재합니다.
 * - 행 번호가 비정상적이거나 제목 셀 등으로 인한 쉬프트가 생기더라도 지능적으로 헤더("발령일자", "발령종류", "임용사항" 등)를 탐색하여 완벽 추출합니다.
 */
export function parseNeisExcel(arrayBuffer: ArrayBuffer): RawAppointmentRecord[] {
  const data = new Uint8Array(arrayBuffer);
  const workbook = XLSX.read(data, { type: 'array', cellDates: true });
  
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  
  // 2차원 배열 형태로 데이터를 파싱하여 유연하게 데이터 관측
  const rawRows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 });
  
  if (!rawRows || rawRows.length === 0) {
    throw new Error("엑셀 파일 내 유효한 행을 발견할 수 없습니다.");
  }

  let headerRowIdx = -1;
  let seqCol = -1;
  let dateCol = -1;
  let typeCol = -1;
  let detailsCol = -1;
  let positionCol = -1;
  let basisCol = -1;
  
  // 첫 30행 안에서 헤더 열들의 위치를 자동 판별
  for (let r = 0; r < Math.min(rawRows.length, 30); r++) {
    const row = rawRows[r];
    if (!row || !Array.isArray(row)) continue;
    
    let hasDate = false;
    let hasType = false;
    let hasDetails = false;
    
    for (let c = 0; c < row.length; c++) {
      const val = String(row[c] || "").trim().replace(/\s+/g, "");
      
      if (val.includes("기간") || val.includes("기  간") || val.includes("기 간")) {
        hasDate = true;
        dateCol = c;
      } else if (val.includes("발령일자") || val.includes("발령일") || val.includes("임용일")) {
        if (dateCol === -1) {
          hasDate = true;
          dateCol = c;
        }
      }
      
      if (val.includes("임용구분") || val.includes("발령구분") || val.includes("구분") || val.includes("임용종류") || val.includes("종류") || val.includes("발령종류")) {
        hasType = true;
        typeCol = c;
      }
      
      if (val.includes("부서") || val.includes("부  서") || val.includes("부 서")) {
        hasDetails = true;
        detailsCol = c;
      } else if (val.includes("임용사항") || val.includes("발령사항") || val.includes("소속") || val.includes("발령기관") || val.includes("내용") || val.includes("근무지")) {
        if (detailsCol === -1) {
          hasDetails = true;
          detailsCol = c;
        }
      }
      
      if (val.includes("직급") || val.includes("직위") || val.includes("직급(직위)")) {
        positionCol = c;
      }
      
      if (val.includes("순번") || val.includes("No") || val.includes("번호")) {
        seqCol = c;
      }
      
      if (val.includes("발령청") || val.includes("발 령 청") || val.includes("발령근거") || val.includes("임용근거") || val.includes("근거")) {
        basisCol = c;
      }
    }
    
    if (hasDate && (hasType || hasDetails)) {
      headerRowIdx = r;
      break;
    }
  }
  
  // 만약 헤더를 끝내 못찾았다면 일반적인 나이스 서식 배열에 근거하여 순번(0), 발령일자(1), 발령종류(2), 임용사항(3), 근거(4) 순으로 주입 적용함
  if (headerRowIdx === -1) {
    seqCol = 0;
    dateCol = 1;
    typeCol = 2;
    detailsCol = 3;
    basisCol = 4;
    headerRowIdx = 0;
  }
  
  const records: RawAppointmentRecord[] = [];
  let fallbackSeq = 1;
  
  const parseDateString = (rawStr: string): string => {
    if (!rawStr) return "";
    const cleanedStr = rawStr.trim().replace(/\./g, '-').replace(/\s+/g, '');
    const match = cleanedStr.match(/(\d{4})[-/]?(\d{1,2})[-/]?(\d{1,2})/);
    if (match) {
      return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
    }
    return cleanedStr;
  };
  
  for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!row || !Array.isArray(row)) continue;
    
    const rawDateCell = row[dateCol];
    const rawTypeCell = row[typeCol];
    const rawDetailsCell = row[detailsCol];
    const rawPositionCell = positionCol !== -1 ? row[positionCol] : undefined;
    
    // 최소한의 데이터도 없으면 무시
    if (rawDateCell === undefined && rawTypeCell === undefined && rawDetailsCell === undefined) {
      continue;
    }
    
    // 날짜 및 기간 포맷팅 변환 (단일 날짜 또는 YYYY.MM.DD ~ YYYY.MM.DD 등 스마트 파싱)
    let startDateStr = "";
    let endDateStr: string | undefined = undefined;
    
    if (rawDateCell) {
      if (rawDateCell instanceof Date) {
        // 단일 날짜 객체 대응
        const y = rawDateCell.getFullYear();
        const m = String(rawDateCell.getMonth() + 1).padStart(2, '0');
        const d = String(rawDateCell.getDate()).padStart(2, '0');
        startDateStr = `${y}-${m}-${d}`;
      } else {
        const cellText = String(rawDateCell).trim();
        
        // "~" 또는 대시 등으로 구간이 구분되어 있는 경우 양개 파싱
        if (cellText.includes('~') || cellText.includes('－') || cellText.includes('—') || cellText.includes('-') && cellText.length > 10) {
          const parts = cellText.split(/~|－|—/);
          const part0 = parts[0]?.trim() || "";
          const part1 = parts[1]?.trim() || "";
          
          startDateStr = parseDateString(part0);
          if (part1 && part1.length >= 4) {
            endDateStr = parseDateString(part1);
          }
        } else {
          // 단일 날짜
          startDateStr = parseDateString(cellText);
        }
      }
    }
    
    if (!startDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(startDateStr)) {
      continue; // 시작 날짜가 부정확하면 계산에 차질이 생기므로 생략
    }
    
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
    const seqVal = seqCol !== -1 && row[seqCol] ? Number(row[seqCol]) : fallbackSeq++;
    
    records.push({
      id: `xls_r_${r}_${startDateStr}`,
      seq: isNaN(seqVal) ? fallbackSeq++ : seqVal,
      appointmentDate: startDateStr,
      appointmentType: typeStr,
      appointmentDetails: detailsStr,
      legalBasis: basisStr,
      endDate: endDateStr
    });
  }
  
  // 날짜 역정렬된 경우 발생 가능 고질병 수정을 위해 최종적으로 한 차례 더 오름차순 재확인
  return records.sort((a, b) => a.appointmentDate.localeCompare(b.appointmentDate));
}
