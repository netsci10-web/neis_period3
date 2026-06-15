import { 
  RawAppointmentRecord, 
  ProcessedPeriod, 
  DateDiffResult, 
  SchoolApiInfo, 
  DistrictType, 
  PhaseGroup 
} from '../types';

/**
 * 1. 완벽한 관공서 역산법 로직 (민법 제160조 연동, 엑셀 DATEDIF와 100% 일치)
 * 
 * - 종료일 다음 날(0시)을 기준으로 시작일을 뺍니다.
 * - 일수가 모자라 앞 달에서 빌려올 때, 무조건 30일이 아닌 이전 달의 실제 일수(28, 29, 30, 31)를 빌려옵니다.
 * - [나비효과 방지]: 달력에서 일수를 빌려왔음에도 음수가 되는 경우(예: 30일에 시작해 28일에 끝나는 경우),
 *   이를 꽉 찬 1개월로 간주하여 일수를 0으로 보정(if (d < 0) d = 0;)하여 "+1일" 오차 버그를 완벽히 차단합니다.
 */
export function calculatePeriodDiff(startDateStr: string, endDateStr: string): DateDiffResult {
  const sParts = startDateStr.split('-').map(Number);
  const eParts = endDateStr.split('-').map(Number);
  
  const y1 = sParts[0];
  const m1 = sParts[1];
  const d1 = sParts[2];
  
  // 종료일 다음 날(0시)을 계산
  const endDate = new Date(eParts[0], eParts[1] - 1, eParts[2]);
  const endPlus = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() + 1);
  
  const y2 = endPlus.getFullYear();
  const m2 = endPlus.getMonth() + 1;
  const d2 = endPlus.getDate();
  
  let d = d2 - d1;
  let m = m2 - m1;
  let y = y2 - y1;
  
  let borrowExplanation = "";
  
  if (d < 0) {
    // 이전 달 구하기
    let prevY = y2;
    let prevM = m2 - 1;
    if (prevM === 0) {
      prevM = 12;
      prevY -= 1;
    }
    
    // 이전 달의 실제 날짜 수 구하기 (예: 2월은 28/29일, 3월은 31일)
    const prevDays = new Date(prevY, prevM, 0).getDate();
    borrowExplanation = `[일수 보정: 종료년월(${y2}년 ${m2}월)의 전달인 ${prevY}년 ${prevM}월 실제 일수 ${prevDays}일을 빌려옴] `;
    
    d += prevDays;
    m -= 1;
    
    // [나비효과 방지 보정식]
    if (d < 0) {
      borrowExplanation += `└─ [나비효과 방지] 일수를 빌려왔음에도 여전히 음수(${d})가 되므로 꽉 찬 1개월로 보정하여 일수차를 0일로 변경(d = 0)합니다. `;
      d = 0;
    }
  }
  
  if (m < 0) {
    m += 12;
    y -= 1;
  }
  
  const mathExplanation = `종료일 다음날인 (${y2}년 ${m2}월 ${d2}일) - 시작일 (${y1}년 ${m1}월 ${d1}일).\n${borrowExplanation}▶ 결과: ${y}년 ${m}월 ${d}일`;
  
  return {
    years: y,
    months: m,
    days: d,
    mathExplanation
  };
}

/**
 * 지역명 추출 시 보존 규칙 적용
 * - 엑셀 및 API 데이터에서 도/광역시 이름을 제거할 때(예: 경상남도사천교육지원청 -> 사천교육지원청),
 * - 지역명이 방위(강북, 강남, 동부, 서부 등)인 경우 소속을 알 수 없게 되므로 시/도 이름을 스마트하게 보존합니다 (예: 울산광역시강북교육청).
 */
export function cleanJurisdiction(name: string): string {
  if (!name) return "";
  let cleaned = name.trim();
  
  const provinces = [
    "경상남도", "경상북도", "전라남도", "전라북도", "충청남도", "충청북도", 
    "강원특별자치도", "강원도", "경기도", "제주특별자치도", 
    "서울특별시", "부산광역시", "대구광역시", "인천광역시", 
    "광주광역시", "대전광역시", "울산광역시", "세종특별자치시"
  ];
  
  let detectedProvince = "";
  for (const p of provinces) {
    if (cleaned.startsWith(p)) {
      detectedProvince = p;
      cleaned = cleaned.replace(p, "").trim();
      break;
    }
  }
  
  const directions = ["강북", "강남", "동부", "서부", "남부", "북부", "중부", "동래", "해운대"];
  const isAmbiguous = directions.some(dir => cleaned.startsWith(dir));
  
  if (isAmbiguous && detectedProvince) {
    // 방위만 남으면 모호하므로 시/도 명칭을 유지/복원하여 복합 이름 보존
    return `${detectedProvince}${cleaned}`;
  }
  
  return cleaned;
}

/**
 * 2. 명시적 종료일이 없는 발령의 '스마트 기간 연장' 및 정렬
 * 
 * - 종료일이 없는 경우, 미래 직전 발령일자의 '하루 전날'까지 근무한 것으로 판단하여 기간을 자동 산정합니다.
 * - 이후 발령이 더 이상 존재하지 않는 최신 발령의 경우 사용자가 입력한 '기준일'을 종료일자로 자동 채워 계산합니다.
 */
/**
 * 교육공무원 승진규정 제11조 및 관련 지침에 따른 휴직 유형별 경력 산입 비율 판별 함수
 */
export function parseLeaveType(type: string, details: string): { name: string; creditRate: number; basis: string } | null {
  const norm = (type + " " + details).replace(/\s+/g, "");
  
  if (norm.includes("자율연수")) {
    return { name: "자율연수휴직", creditRate: 0, basis: "교육공무원 승진규정 제11조 제1항 제1호" };
  }
  if (norm.includes("연수")) { // 자율연수를 제외한 일반 연수휴직
    return { name: "연수휴직", creditRate: 0.5, basis: "교육공무원 승진규정 제11조 제1항 제2호" };
  }
  if (norm.includes("공무상질병") || norm.includes("공상")) {
    return { name: "공무상질병휴직", creditRate: 1.0, basis: "공무상 질병 휴직 경력평정 산입" };
  }
  if (norm.includes("질병")) {
    return { name: "질병휴직", creditRate: 0, basis: "일반 질병 휴직 경력평정 미산입" };
  }
  if (norm.includes("병역") || norm.includes("군휴직") || norm.includes("의무복무") || norm.includes("군복무")) {
    return { name: "병역휴직", creditRate: 1.0, basis: "교육공무원 승진규정 제11조 제1항 제1호" };
  }
  if (norm.includes("행방불명") || norm.includes("실종")) {
    return { name: "행방불명휴직", creditRate: 0, basis: "행방불명 휴직 경력평정 미산입" };
  }
  if (norm.includes("법정의무") || norm.includes("의무수행")) {
    return { name: "법정의무수행휴직", creditRate: 1.0, basis: "교육공무원 승진규정 제11조 제1항 제1호" };
  }
  if (norm.includes("유학")) {
    return { name: "유학휴직", creditRate: 0.5, basis: "교육공무원 승진규정 제11조 제1항 제2호" };
  }
  if (norm.includes("고용")) {
    if (norm.includes("비상근")) {
      return { name: "고용휴직 (비상근)", creditRate: 0.5, basis: "교육공무원 승진규정 제11조 제1항 제2호" };
    }
    return { name: "고용휴직", creditRate: 1.0, basis: "교육공무원 승진규정 제11조 제1항 제1호" };
  }
  if (norm.includes("육아")) {
    return { name: "육아휴직", creditRate: 1.0, basis: "교육공무원 승진규정 제11조 제1항 제1호" };
  }
  if (norm.includes("입양")) {
    return { name: "입양휴직", creditRate: 1.0, basis: "입양휴직 경력평정 산입" };
  }
  if (norm.includes("불임") || norm.includes("난임")) {
    return { name: "불임ㆍ난임휴직", creditRate: 0, basis: "불임ㆍ난임휴직 경력평정 미산입" };
  }
  if (norm.includes("가족돌봄") || norm.includes("가사") || norm.includes("돌봄")) {
    return { name: "가족돌봄휴직", creditRate: 0, basis: "가족돌봄휴직 경력평정 미산입" };
  }
  if (norm.includes("동반")) {
    return { name: "동반휴직", creditRate: 0, basis: "동반휴직 경력평정 미산입" };
  }
  if (norm.includes("노조") || norm.includes("노동조합")) {
    return { name: "노조전임자휴직", creditRate: 1.0, basis: "교육공무원 승진규정 제11조 제1항 제1호" };
  }
  
  // 기본 휴직 매칭이 없는 경우 0% 처리
  return { name: "일반휴직", creditRate: 0, basis: "일반 휴직 경력평정 미산입" };
}

/**
 * 2. 명시적 종료일이 없는 발령의 '스마트 기간 연장' 및 정렬
 * 
 * - 종료일이 없는 경우, 미래 직전 발령일자의 '하루 전날'까지 근무한 것으로 판단하여 기간을 자동 산정합니다.
 * - 이후 발령이 더 이상 존재하지 않는 최신 발령의 경우 사용자가 입력한 '기준일'을 종료일자로 자동 채워 계산합니다.
 */
export function extendAndProcessPeriods(
  rawRecords: RawAppointmentRecord[], 
  referenceDate: string,
  options?: { excludeLeave?: boolean; excludeDispatch?: boolean }
): Omit<ProcessedPeriod, 'district' | 'phaseId'>[] {
  // 발령일자 기준 오름차순 정렬
  const sorted = [...rawRecords].sort((a, b) => {
    return a.appointmentDate.localeCompare(b.appointmentDate);
  });
  
  const processed: Omit<ProcessedPeriod, 'district' | 'phaseId'>[] = [];
  
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    const startDate = cur.appointmentDate;
    let endDate = cur.endDate || "";
    let isExtended = false;
    
    // 명시적 종료일자가 없는 경우 스마트 look-ahead 적용
    if (!endDate) {
      let nextMajorIndex = -1;
      for (let j = i + 1; j < sorted.length; j++) {
        const next = sorted[j];
        const nextType = next.appointmentType.replace(/\s+/g, "");
        const nextDetails = next.appointmentDetails.replace(/\s+/g, "");
        
        // 메인 계약/전보/신규/복직/휴직/파견 전보 여부 탐지
        const isMajorChange = 
          nextType.includes("전보") ||
          nextType.includes("신규") ||
          nextType.includes("채용") ||
          nextType.includes("임용") ||
          nextType.includes("복직") ||
          nextType.includes("휴직") ||
          nextType.includes("파견") ||
          nextDetails.includes("교사임함") ||
          nextDetails.includes("근무를명함") ||
          nextDetails.includes("전입");
          
        if (isMajorChange) {
          nextMajorIndex = j;
          break;
        }
      }

      if (nextMajorIndex !== -1) {
        // 후속 주요 발령 기록의 전날까지 연장
        const nextStartDate = sorted[nextMajorIndex].appointmentDate;
        const nextParts = nextStartDate.split('-').map(Number);
        const nextDateObj = new Date(nextParts[0], nextParts[1] - 1, nextParts[2]);
        
        // 하루 전날 계산
        nextDateObj.setDate(nextDateObj.getDate() - 1);
        const y = nextDateObj.getFullYear();
        const m = String(nextDateObj.getMonth() + 1).padStart(2, '0');
        const d = String(nextDateObj.getDate()).padStart(2, '0');
        
        endDate = `${y}-${m}-${d}`;
        isExtended = true;
      } else {
        // 가장 최근의 기간이거나 후속 주요 발령이 없는 최신 발령의 경우 사용자가 입력한 '기준점(기준일자)'까지 가득 채움
        endDate = referenceDate;
        isExtended = true;
      }
    }
    
    // 만약 시작일이 종료일보다 늦다면 보정
    if (startDate > endDate) {
      endDate = startDate;
    }
    
    // 학교명/기관명 파싱 추출
    let schoolName = "기타기관";
    const details = cur.appointmentDetails;
    const schoolRegex = /([가-힣]+초등학교|[가-힣]+초교|[가-힣]+중학교|[가-힣]+고등학교|[가-힣]+유치원)/;
    const match = details.match(schoolRegex);
    if (match) {
      schoolName = match[1];
    } else if (details.includes("교육청") || details.includes("교육지원청")) {
      const officeRegex = /([가-힣\s]+교육지원청|[가-힣\s]+교육청)/;
      const officeMatch = details.match(officeRegex);
      if (officeMatch) {
         schoolName = officeMatch[1].trim();
      }
    } else {
      const spaced = details.split(/\s+/);
      if (spaced.length > 0 && spaced[0].length >= 2) {
        schoolName = spaced[0].replace(/[목교원]$/, "");
      }
    }
    
    const diff = calculatePeriodDiff(startDate, endDate);
    
    const typeNormalized = cur.appointmentType.replace(/\s+/g, "");
    const detailsNormalized = cur.appointmentDetails.replace(/\s+/g, "");
    
    // 휴직 연장 판단: 휴직연장, 휴직 연장 등이 포함되거나, 연장이 있으면서 이미 휴직 혹은 휴직복직이 언급된 가상 상태
    const isLeaveExtension = 
      typeNormalized.includes("휴직연장") || 
      detailsNormalized.includes("휴직연장") ||
      cur.appointmentType.includes("휴직 연장") ||
      cur.appointmentDetails.includes("휴직 연장") ||
      (typeNormalized.includes("연장") && (typeNormalized.includes("휴직") || detailsNormalized.includes("휴직"))) ||
      (detailsNormalized.includes("연장") && (typeNormalized.includes("휴직") || detailsNormalized.includes("휴직")));

    // 휴직복직은 휴직과 관련 있음
    const isLeave = 
      typeNormalized.includes("휴직") || 
      detailsNormalized.includes("휴직") ||
      typeNormalized.includes("휴직복직") || 
      detailsNormalized.includes("휴직복직") ||
      isLeaveExtension;
      
    const isDispatch = typeNormalized.includes("파견") || detailsNormalized.includes("파견");
    
    let isExcluded = false;
    let finalYears = diff.years;
    let finalMonths = diff.months;
    let finalDays = diff.days;
    let leaveLogOnMathBacklog = "";
    let creditRate: number | undefined = undefined;
    let leaveName: string | undefined = undefined;
    let leaveBasis: string | undefined = undefined;
    
    if (isLeave) {
      if (options?.excludeLeave !== false) {
        // 휴직제외 활성일 때는 모두 제외
        isExcluded = true;
        leaveLogOnMathBacklog = `\n▶ [휴직 제외 활성] 휴직제외 옵션이 켜져 있어 본 휴직 기간 전체가 산정에서 미산입 제외됩니다.`;
        creditRate = 0;
      } else {
        // 휴직제외 해제일 때는 승진규정 제11조 평정 비율에 따라 산입
        let leaveInfo = parseLeaveType(cur.appointmentType, cur.appointmentDetails);
        
        // 휴직 연장일 경우: 직전 기간의 실제 휴직을 연장하는 것으로 판단하여 동일한 경력 평정 비율 상속
        if (isLeaveExtension) {
          let precedingLeave: any = null;
          // 거꾸로 탐색하여 직전 휴직(연장 표기가 없는 최초의 휴직 또는 유효한 휴직)의 정보를 찾음
          for (let j = processed.length - 1; j >= 0; j--) {
            if (processed[j].isLeave && processed[j].leaveName && !processed[j].leaveName.includes("연장")) {
              precedingLeave = processed[j];
              break;
            }
          }
          if (!precedingLeave) {
            // 차선책으로 임의의 이전 휴직 기록
            for (let j = processed.length - 1; j >= 0; j--) {
              if (processed[j].isLeave && processed[j].leaveName) {
                precedingLeave = processed[j];
                break;
              }
            }
          }
          
          if (precedingLeave) {
            leaveInfo = {
              name: precedingLeave.leaveName.endsWith("(연장)") ? precedingLeave.leaveName : `${precedingLeave.leaveName} (연장)`,
              creditRate: precedingLeave.creditRate !== undefined ? precedingLeave.creditRate : 0,
              basis: precedingLeave.leaveBasis || "직전 휴직 연장 반영"
            };
          } else {
            // 직전 휴직이 확인되지 않으면 일반 휴직으로 안전 처리
            leaveInfo = {
              name: "휴직연장 (직전 휴직 미조회)",
              creditRate: 0,
              basis: "직전 휴직정보 부재로 인한 제외"
            };
          }
        }

        if (leaveInfo) {
          creditRate = leaveInfo.creditRate;
          leaveName = leaveInfo.name;
          leaveBasis = leaveInfo.basis;
          
          if (leaveInfo.creditRate === 0) {
            isExcluded = true;
            leaveLogOnMathBacklog = `\n▶ [${leaveInfo.name}] ${leaveInfo.basis}에 근거하여 본 휴직 기간은 경력 산정에서 미산입(0%)됩니다.`;
          } else if (leaveInfo.creditRate === 0.5) {
            isExcluded = false;
            // 50% 산입 계산
            const totalDaysCount = diff.years * 360 + diff.months * 30 + diff.days;
            const halvedDays = Math.floor(totalDaysCount * 0.5);
            finalYears = Math.floor(halvedDays / 360);
            finalMonths = Math.floor((halvedDays % 360) / 30);
            finalDays = halvedDays % 30;
            leaveLogOnMathBacklog = `\n▶ [${leaveInfo.name}] ${leaveInfo.basis}에 의거하여 50%가 승진 경력에 가산 산입됩니다. (원래 ${diff.years}년 ${diff.months}월 ${diff.days}일 → 조정 ${finalYears}년 ${finalMonths}월 ${finalDays}일)`;
          } else {
            isExcluded = false;
            leaveLogOnMathBacklog = `\n▶ [${leaveInfo.name}] ${leaveInfo.basis}에 따라 경력 평정에 100% 전액 가산 산입됩니다.`;
          }
        } else {
          isExcluded = true;
          leaveLogOnMathBacklog = `\n▶ [일반휴직] 일반 휴직 규정에 따라 경력에서 미산입 제외 처리됩니다.`;
        }
      }
    } else if (isDispatch) {
      isExcluded = options?.excludeDispatch !== false;
      if (isExcluded) {
        leaveLogOnMathBacklog = `\n▶ [파견 제외 활성] 파견제외 옵션이 켜져 있어 전체 파견 복무 기간이 산정에서 제외됩니다.`;
      } else {
        leaveLogOnMathBacklog = `\n▶ [파견 복무 산입] 파견제외 옵션이 꺼져 있어 파견 복무 기간 전체가 100% 임용 근무 경력에 포함 산입됩니다.`;
      }
    } else {
      isExcluded = typeNormalized.includes("교육청내") ||
                   typeNormalized.includes("부처내") ||
                   typeNormalized.includes("교육청간") ||
                   typeNormalized.includes("부처간") ||
                   typeNormalized.includes("보직") ||
                   typeNormalized.includes("담임") ||
                   detailsNormalized.includes("보직교사") ||
                   detailsNormalized.includes("보직임면") ||
                   detailsNormalized.includes("보직교임") ||
                   detailsNormalized.includes("담임교사") ||
                   detailsNormalized.includes("담임임면") ||
                   detailsNormalized.includes("담임교임");
    }
    
    let baseLog = diff.mathExplanation + leaveLogOnMathBacklog;
    if (
      typeNormalized.includes("보직") ||
      detailsNormalized.includes("보직교사") ||
      detailsNormalized.includes("보직임면") ||
      detailsNormalized.includes("보직교임") ||
      typeNormalized.includes("담임") ||
      detailsNormalized.includes("담임교사") ||
      detailsNormalized.includes("담임임면") ||
      detailsNormalized.includes("담임교임")
    ) {
      baseLog += `\n▶ [보직·담임교사 제외] 보직교사/담임교사 발령은 실제 실근무 본 경력이 아닌 부가 보직/담임(마일스톤)으로 분류되거나 제외 지침에 따라 총 실근무 경력 산정에서 감급 제외됩니다.`;
    }
    
    processed.push({
      id: cur.id,
      seq: cur.seq,
      appointmentType: cur.appointmentType,
      appointmentDetails: cur.appointmentDetails,
      schoolName,
      startDate,
      endDate,
      isExtended,
      years: finalYears,
      months: finalMonths,
      days: finalDays,
      creditRate,
      leaveName,
      leaveBasis,
      jurisdiction: (() => {
        // 데이터의 발령청(legalBasis)은 사용하지 않고 부서(appointmentDetails)를 기준으로 확인
        let ju = "";
        const officeRegex = /([가-힣\s]*교육지원청|[가-힣\s]*교육청)/;
        const officeMatch = cur.appointmentDetails.match(officeRegex);
        if (officeMatch) {
          ju = officeMatch[1].trim();
        }
        return ju;
      })(),
      isExcluded,
      mathBacklog: baseLog,
      isLeave,
      isDispatch
    });
  }
  
  // [보정 단계] 교육청내/간 전보에서 학교명이 없고 교육청으로만 되어 있으면, 그 날짜(startDate)가 다른 학교의 근무기간과 겹치는 경우 해당 학교명으로 수정
  const isOfficeOrMisc = (name: string) => {
    return name.includes("교육청") || name.includes("교육지원청") || name.endsWith("청") || name === "기타기관";
  };

  const isNewAppointment = (type: string, details: string) => {
    const normType = type.replace(/\s+/g, "");
    const normDetails = details.replace(/\s+/g, "");
    return (
      normType.includes("신규") ||
      normType.includes("공채") ||
      normType.includes("채용") ||
      normDetails.includes("신규임용") ||
      normDetails.includes("신규채용") ||
      normDetails.includes("일반공채") ||
      normDetails.includes("시보임용") ||
      normDetails.includes("임용후보자")
    );
  };

  // [보정 단계 0] 일반공채를 비롯한 신규발령 관련 내용은 첫 임용의 기점이 되는 첫 실제 학교명으로 귀속 보정함
  const chronological = [...processed].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const firstRealSchoolRecord = chronological.find(p => !isOfficeOrMisc(p.schoolName));
  const firstRealSchoolName = firstRealSchoolRecord ? firstRealSchoolRecord.schoolName : null;

  if (firstRealSchoolName) {
    for (let i = 0; i < processed.length; i++) {
      const p1 = processed[i];
      if (isNewAppointment(p1.appointmentType, p1.appointmentDetails)) {
        const oldName = p1.schoolName;
        if (oldName !== firstRealSchoolName) {
          p1.schoolName = firstRealSchoolName;
          p1.mathBacklog = `${p1.mathBacklog}\n▶ [신규발령 학교명 기점 보정] 일반공채/신규임용 발령을 첫 근무지인 '${firstRealSchoolName}'(으)로 일치 가산 귀속시켰습니다. (기존: ${oldName})`;
          p1.isExcluded = false;
        }
      }
    }
  }

  for (let i = 0; i < processed.length; i++) {
    const p1 = processed[i];
    const typeNormalized = p1.appointmentType.replace(/\s+/g, "");
    const isTargetTransfer = typeNormalized.includes("교육청내") ||
                             typeNormalized.includes("부처내") ||
                             typeNormalized.includes("교육청간") ||
                             typeNormalized.includes("부처간") ||
                             typeNormalized.includes("전보");

    if (isTargetTransfer && isOfficeOrMisc(p1.schoolName)) {
      // 그 날짜(p1.startDate)와 겹치는 실제 학교 찾기
      const overlappingSchool = processed.find(p2 => {
        if (p2.id === p1.id) return false;
        if (isOfficeOrMisc(p2.schoolName)) return false;
        
        // p1.startDate가 p2.startDate ~ p2.endDate 안에 포함되는지 검사
        return p2.startDate <= p1.startDate && p1.startDate <= p2.endDate;
      });

      if (overlappingSchool) {
        p1.schoolName = overlappingSchool.schoolName;
        p1.mathBacklog = `${p1.mathBacklog}\n▶ [근무학교명 기점 보정] 교육청내/간 전보 발령 시점 날짜(${p1.startDate})에 겹치는 실제 근무교 '${overlappingSchool.schoolName}'(으)로 근무학교명이 자동 보정되었습니다.`;
      }
    }
  }

  // [보정 단계 2] 전보 발령의 실근무 경력 제외(isExcluded) 세부 규칙 적용 (Rule 5)
  // - 1일(startDate === endDate)이고 같은 날짜의 다른 근무 기간이 겹치는 경우 -> 기점이므로 경력에서 제외 (isExcluded = true)
  // - 학교명이 지정되어 있고 1일을 초과하는 경우 (startDate !== endDate) -> 실근무 경력이므로 경력에 포함 (isExcluded = false)
  for (let i = 0; i < processed.length; i++) {
    const p1 = processed[i];
    const typeNormalized = p1.appointmentType.replace(/\s+/g, "");
    const isTargetTransfer = typeNormalized.includes("교육청내") ||
                             typeNormalized.includes("부처내") ||
                             typeNormalized.includes("교육청간") ||
                             typeNormalized.includes("부처간") ||
                             typeNormalized.includes("전보");

    if (isTargetTransfer) {
      const isOneDay = p1.startDate === p1.endDate;
      const hasRealSchool = !isOfficeOrMisc(p1.schoolName);

      if (isOneDay) {
        // 같은 날짜의 다른 근무 기간이 있는지 확인 (자기 자신 제외, 또 다른 교가 겹치는 경우)
        const hasOverlappingWork = processed.some(p2 => {
          if (p2.id === p1.id) return false;
          return p2.startDate <= p1.startDate && p1.startDate <= p2.endDate;
        });

        if (hasOverlappingWork) {
          p1.isExcluded = true;
          p1.mathBacklog = `${p1.mathBacklog}\n▶ [경력 산정 보정] 1일간의 ${p1.appointmentType} 발령이며, 동일 일자에 다른 실제 근무 이력이 기재되어 있으므로 행정 기점(마일스톤)으로 판단하여 산정 경력에서 제외됩니다.`;
        }
      } else {
        // 학교명이 있고 1일을 초과하는 경우 경력에 포함
        if (hasRealSchool) {
          p1.isExcluded = false;
          p1.mathBacklog = `${p1.mathBacklog}\n▶ [경력 산정 보정] 실근무 학교(${p1.schoolName})가 지정되어 있고 기간이 1일을 초과하는 전보 발령이므로 실제 재직 경력으로 인정되어 산정 기준에 포함됩니다.`;
        }
      }
    }
  }

  // [보정 단계 3] 복귀, 연장 등의 발령 중 기간이 1일(startDate === endDate)이면서, 동일 일자에 중복되는 1일 초과의 다른 근무 기간이 존재하는 경우 제외처리 (Rule 6)
  for (let i = 0; i < processed.length; i++) {
    const p1 = processed[i];
    const typeNormalized = p1.appointmentType.replace(/\s+/g, "");
    const detailsNormalized = p1.appointmentDetails.replace(/\s+/g, "");
    const isReturnOrExtension = typeNormalized.includes("복귀") || 
                                typeNormalized.includes("연장") ||
                                typeNormalized.includes("복직") ||
                                detailsNormalized.includes("복귀") ||
                                detailsNormalized.includes("연장") ||
                                detailsNormalized.includes("복직");

    if (isReturnOrExtension) {
      const isOneDay = p1.startDate === p1.endDate;
      if (isOneDay) {
        // 중복되는 1일 초과의 기간이 있는지 확인 (자기 자신 제외, p2.startDate !== p2.endDate)
        const hasOverlappingLongerRange = processed.some(p2 => {
          if (p2.id === p1.id) return false;
          const isP2LongerThanOneDay = p2.startDate !== p2.endDate;
          const isOverlapping = p2.startDate <= p1.startDate && p1.startDate <= p2.endDate;
          return isP2LongerThanOneDay && isOverlapping;
        });

        if (hasOverlappingLongerRange) {
          p1.isExcluded = true;
          p1.mathBacklog = `${p1.mathBacklog}\n▶ [복귀/연장 제외] 1일간의 복귀/연장성 발령이며, 동일 일자에 겹치고 1일을 초과하는 실제 근무 기간이 존재하므로 실근무 경력에서 중복 방지를 위해 제외됩니다.`;
        }
      }
    }
  }
  
  return processed;
}

/**
 * 4. 창원/마산/진해 구간 2010.09.01 명칭 통합 기준 발령 자동 분할 분리 로직
 * 
 * - 2010년 9월 1일(지역교육청 -> 교육지원청 통합변경일)을 관통해서 계속 근무한 발령은
 * - 2010.08.31 이전 분량과 2010.09.01 이후 분량의 2개 행으로 알아서 완벽하게 두 동강을 냅니다.
 * - 각각의 쪼개진 역산 일수는 완벽히 독립적으로 재계산됩니다.
 */
export function splitSpanningPeriods(
  periods: Omit<ProcessedPeriod, 'district' | 'phaseId'>[]
): Omit<ProcessedPeriod, 'district' | 'phaseId'>[] {
  const boundaryDate = "2010-09-01";
  const result: Omit<ProcessedPeriod, 'district' | 'phaseId'>[] = [];
  
  for (const p of periods) {
    if (p.startDate < boundaryDate && p.endDate >= boundaryDate) {
      // 2010.09.01 기준 전후 통합 분기 분할
      const endA = "2010-08-31";
      const startB = "2010-09-01";
      
      const diffA = calculatePeriodDiff(p.startDate, endA);
      const diffB = calculatePeriodDiff(startB, p.endDate);
      
      let yearsA = diffA.years;
      let monthsA = diffA.months;
      let daysA = diffA.days;
      let backlogA = `[2010.09.01 행정 통합 전 분리 적용] ${diffA.mathExplanation}`;
      
      let yearsB = diffB.years;
      let monthsB = diffB.months;
      let daysB = diffB.days;
      let backlogB = `[2010.09.01 행정 통합 후 분리 적용] ${diffB.mathExplanation}`;
      
      if (p.creditRate === 0.5) {
        const totalA = diffA.years * 360 + diffA.months * 30 + diffA.days;
        const halvedA = Math.floor(totalA * 0.5);
        yearsA = Math.floor(halvedA / 360);
        monthsA = Math.floor((halvedA % 360) / 30);
        daysA = halvedA % 30;
        backlogA = `[2010.09.01 행정 통합 전 분리 적용 & 50% 감급산입] ${diffA.mathExplanation}\n▶ [휴직 50% 감평] 원래 ${diffA.years}년 ${diffA.months}월 ${diffA.days}일 → 조정 ${yearsA}년 ${monthsA}월 ${daysA}일`;
        
        const totalB = diffB.years * 360 + diffB.months * 30 + diffB.days;
        const halvedB = Math.floor(totalB * 0.5);
        yearsB = Math.floor(halvedB / 360);
        monthsB = Math.floor((halvedB % 360) / 30);
        daysB = halvedB % 30;
        backlogB = `[2010.09.01 행정 통합 후 분리 적용 & 50% 감급산입] ${diffB.mathExplanation}\n▶ [휴직 50% 감평] 원래 ${diffB.years}년 ${diffB.months}월 ${diffB.days}일 → 조정 ${yearsB}년 ${monthsB}월 ${daysB}일`;
      }
      
      // 전반부 (마산/창원/진해 통합 전 행정구역명 보존)
      result.push({
        ...p,
        id: `${p.id}_split_pre`,
        endDate: endA,
        years: yearsA,
        months: monthsA,
        days: daysA,
        mathBacklog: backlogA,
        originalStartDate: p.startDate,
        originalEndDate: p.endDate,
        splitReason: "2010.09.01 구 창원·마산·진해 교육 지원청 통합 통합 전 기간"
      });
      
      // 후반부 (통합 창원시 성립 후 교육지원청 시대 적용)
      result.push({
        ...p,
        id: `${p.id}_split_post`,
        startDate: startB,
        years: yearsB,
        months: monthsB,
        days: daysB,
        mathBacklog: backlogB,
        originalStartDate: p.startDate,
        originalEndDate: p.endDate,
        splitReason: "2010.09.01 구 창원·마산·진해 교육 지원청 통합 통합 후 기간"
      });
    } else {
      result.push(p);
    }
  }
  
  return result;
}

/**
 * 2010년 9월 1일 이후 창원교육지원청 관내 학교의 도로명주소 및 상세주소 기반 구청별 분류 알고리즘
 * - 마산회원구, 마산합포구 -> 창원(마산) (창원교육지원청(마산))
 * - 의창구, 성산구 -> 창원(창원) (창원교육지원청(창원))
 * - 진해구 -> 창원(진해) (창원교육지원청(진해))
 */
export function classifyChangwonPost2010(address: string, schoolName: string = ""): '창원(마산)' | '창원(창원)' | '창원(진해)' | null {
  const addr = address || "";
  const name = schoolName || "";
  
  if (addr.includes("마산회원구") || addr.includes("마산합포구")) {
    return '창원(마산)';
  }
  if (addr.includes("의창구") || addr.includes("성산구")) {
    return '창원(창원)';
  }
  if (addr.includes("진해구")) {
    return '창원(진해)';
  }
  
  // 학교명에 명시적인 진해, 마산, 창원 관련 힌트가 있을 시 백업 매핑
  if (name.includes("마산")) return '창원(마산)';
  if (name.includes("진해")) return '창원(진해)';
  if (name.includes("창원") || addr.includes("창원")) return '창원(창원)';
  
  return null;
}

/**
 * 도로명 주소 및 명칭 기반 구 창원/마산/진해 및 타 시군 분류 알고리즘
 * - 마산합포구, 마산회원구 -> 마산
 * - 진해구 -> 진해
 * - 의창구, 성산구 -> 창원
 * - 범용 주소/관서명 -> 의령, 함안, 사천 등 교육청 소속 지역명 자동화 추출
 */
export function classifyDistrictByAddress(address: string, schoolName: string = ""): string {
  const addr = address || "";
  const name = schoolName || "";
  
  if (addr.includes("마산합포구") || addr.includes("마산회원구") || addr.includes("마산시") || name.includes("마산")) {
    return '마산';
  }
  if (addr.includes("진해구") || addr.includes("진해시") || name.includes("진해")) {
    return '진해';
  }
  if (addr.includes("의창구") || addr.includes("성산구") || addr.includes("창원시") || name.includes("창원") || addr.includes("성산") || addr.includes("의창")) {
    // 울산창원 등 중복 가능성이 있는 타시도 예외 제거를 위해 주소 확인 동반 가미
    if (addr.includes("경상남도") || addr.includes("창원시") || (!addr.includes("서울") && !addr.includes("울산"))) {
      return '창원';
    }
  }

  // 범용지명 (시/군 구) 추출 파서 (예: 경상남도의령교육지원청 -> 의령, 함안군 -> 함안)
  const matchAndCleanStr = (str: string) => {
    // 교육청, 학교, 지원 등의 키워드를 피하고 시/군/구명 추출
    const m = str.match(/([가-힣]+시|[가-힣]+군|[가-힣]+구|의령|함안|사천|진주|김해)/);
    if (m) {
      const matched = m[1].replace(/[시군구]$/, "");
      if (
        matched && 
        matched !== "교육" && 
        matched !== "학교" && 
        matched !== "지원" && 
        matched !== "지방" &&
        matched !== "특별" &&
        matched !== "초등" &&
        matched !== "중등" &&
        matched !== "고등" &&
        matched !== "유치"
      ) {
        return matched;
      }
    }
    return null;
  };

  const addrMatch = matchAndCleanStr(addr);
  if (addrMatch) return addrMatch;

  const nameMatch = matchAndCleanStr(name);
  if (nameMatch) return nameMatch;

  return '기타';
}

/**
 * 5. 관내 이동 구간 '지역 동기화' 알고리즘 (동기화 구역 개선)
 * 
 * - Rule 1: 날짜는 가장 오래된 날짜부터 역순으로 정렬하여 구분 (extendAndProcessPeriods 단계 장착 완료)
 * - Rule 2: 교육청간(부처간) 전보시 그 날짜와 같은 날짜의 초등학교에 발령기점으로 넣으며 지역 구분의 기준이 됨
 * - Rule 3: 교육청간(부처간) 전보와 그다음 교육청간(부처간) 전보는 같은 지역으로 묶임 (마지막은 기준일까지)
 * - Rule 4: 2010년 9월 1일 조직명 변경 고시 대응 (마산회원/마산합포구 -> 창원교육지원청(마산), 성산/의창구 -> 창원교육지원청(창원), 진해구 -> 창원교육지원청(진해) 분과로 관할 전환 기재)
 * - Rule 5: 교육청내(부처내) 전보는 그 날짜와 같은 날짜의 초등학교의 발령기점으로 넣으며 개별 학교 구분 기준이 됨
 */
export function synchronizePhases(
  periods: Omit<ProcessedPeriod, 'district' | 'phaseId'>[],
  schoolApiMap: Record<string, SchoolApiInfo>
): ProcessedPeriod[] {
  // 1. 발령일자 오름차순(가장 오래된 순서대로) 정렬 - Rule 1
  const sortedPeriods = [...periods].sort((a, b) => a.startDate.localeCompare(b.startDate));

  // 기초 지역 매핑 정보 채워놓기
  const processedWithRawDistrict = sortedPeriods.map(p => {
    const schoolInfo = schoolApiMap[p.schoolName];
    let initialDistrict: DistrictType = '미지정';
    
    if (schoolInfo) {
      if (schoolInfo.districtClassification === '조회실패') {
        initialDistrict = '조회실패';
      } else {
        initialDistrict = schoolInfo.districtClassification;
      }
    } else {
      // API 조회 전일 경우 유치/초교명 및 발령 세부내역/기본관할에서 지역 유추
      initialDistrict = classifyDistrictByAddress(p.jurisdiction || p.appointmentDetails, p.schoolName);
      if (initialDistrict === '기타') {
        initialDistrict = '미지정';
      }
    }
    
    // 2010-09-01 이후 창원교육지원청 관할 구 분과 정밀분석 기둥 보강
    const isPost2010 = p.startDate >= "2010-09-01";
    const isChangwonJurisdiction = 
      initialDistrict === '창원' || 
      initialDistrict === '마산' || 
      initialDistrict === '진해' || 
      initialDistrict === '창원(창원)' || 
      initialDistrict === '창원(마산)' || 
      initialDistrict === '창원(진해)' ||
      p.jurisdiction.includes("창원") || 
      p.appointmentDetails.includes("창원") ||
      p.schoolName.includes("창원") ||
      p.schoolName.includes("마산") ||
      p.schoolName.includes("진해") ||
      (schoolInfo && (
        schoolInfo.jurisdiction.includes("창원") ||
        schoolInfo.roadAddress.includes("창원시") ||
        schoolInfo.roadAddress.includes("마산") ||
        schoolInfo.roadAddress.includes("진해")
      ));

    if (isChangwonJurisdiction) {
      if (isPost2010) {
        const roadAddr = schoolInfo ? schoolInfo.roadAddress : (p.jurisdiction || p.appointmentDetails);
        const subOffice = classifyChangwonPost2010(roadAddr, p.schoolName);
        if (subOffice) {
          initialDistrict = subOffice;
        } else {
          initialDistrict = '창원(창원)';
        }
      } else {
        // 2010-09-01 이전인 경우: 단독 지명(창원, 마산, 진해) 사용
        const roadAddr = schoolInfo ? schoolInfo.roadAddress : (p.jurisdiction || p.appointmentDetails);
        const pre2010District = classifyDistrictByAddress(roadAddr, p.schoolName);
        if (pre2010District === '마산' || pre2010District === '진해' || pre2010District === '창원') {
          initialDistrict = pre2010District;
        } else {
          if (p.schoolName.includes("마산")) initialDistrict = '마산';
          else if (p.schoolName.includes("진해")) initialDistrict = '진해';
          else initialDistrict = '창원';
        }
      }
    }
    
    // 이중 합산 방지 보호장치 (Rule 5 연계): 보직교사/담임교사/승진/명칭변경 등 '학내 부가발령'이 동일일자에 메인 전보와 겹치는 경우
    const isAuxiliaryType = p.appointmentType.includes("보직") || 
                            p.appointmentType.includes("담임") || 
                            p.appointmentType.includes("명칭변경") || 
                            p.appointmentType.includes("승진") || 
                            p.appointmentType.includes("호봉");

    let isExcluded = p.isExcluded;
    let mathBacklog = p.mathBacklog;
    
    if (isAuxiliaryType && !p.isExcluded) {
      const hasCoreSchoolOverlap = sortedPeriods.some(other => 
        other.id !== p.id && 
        (other.appointmentType.includes("전보") || other.appointmentType.includes("채용") || other.appointmentType.includes("임용") || other.appointmentType.includes("복직")) &&
        (other.startDate <= p.startDate && other.endDate >= p.endDate)
      );
      if (hasCoreSchoolOverlap) {
        isExcluded = true;
        mathBacklog = `[중복 정산 방지] 이 발령행은 동일 기간(${p.startDate} ~ ${p.endDate}) 내 메인 전보근무가 부하 합산 중이므로, 경력의 이중 가산을 예방하기 위해 계산에서 제했습니다.`;
      }
    }

    return {
      ...p,
      isExcluded,
      mathBacklog,
      district: initialDistrict,
      phaseId: 1
    };
  });
  
  // 2. "교육청간(부처간) 전보" 단절점을 기준점으로 구역(Segment) 정의 - Rule 2 & Rule 3
  let currentGroupIndex = 1;
  for (let i = 0; i < processedWithRawDistrict.length; i++) {
    const p = processedWithRawDistrict[i];
    
    // 교육청간(부처간) 전보 또는 신규 채용/임용 발생 시 새로운 행정 권역 그룹 시작
    const isRegionDivider = p.appointmentType.includes("교육청간") || p.appointmentType.includes("부처간");
    
    if (isRegionDivider && i > 0) {
      currentGroupIndex++;
    }
    
    p.phaseId = currentGroupIndex;
  }
  
  // 3. 각 교육청간 권역별 연대 지역 동기화 전개 - Rule 3
  const maxGroupId = currentGroupIndex;
  for (let g = 1; g <= maxGroupId; g++) {
    const groupPeriods = processedWithRawDistrict.filter(p => p.phaseId === g);
    
    // 이 권역 안에서 성공적으로 매칭된 성상/마산/진해/기타 시군 지역이 있는지 스캔
    let resolvedRegion: DistrictType = '미지정';
    let sourceDetail = "";

    // A) 명시적으로 매칭 성공한 학교 정보부터 차용 (미지정, 조회실패, 기타 외 구체 지명)
    for (const p of groupPeriods) {
      if (p.district && p.district !== '미지정' && p.district !== '조회실패' && p.district !== '기타') {
        resolvedRegion = p.district;
        sourceDetail = `관내 학교(${p.schoolName}) 분석 성공 정보`;
        break;
      }
    }

    // B) 해결되지 않은 경우 해당 권역의 기점 발령 기록의 문맥 정보 사용
    if (resolvedRegion === '미지정') {
      const startP = groupPeriods[0];
      if (startP) {
        const fallbackInf = classifyDistrictByAddress(startP.jurisdiction || startP.appointmentDetails, startP.schoolName);
        if (fallbackInf !== '기타') {
          resolvedRegion = fallbackInf;
          sourceDetail = `기점발령 상세기록 주소지 유추`;
        }
      }
    }

    // 권역 내의 모든 근무 기록에 균등하게 마산/창원/진해 및 타 시군 분류 동기화 적용 - Rule 3
    if (resolvedRegion !== '미지정') {
      for (const p of processedWithRawDistrict) {
        if (p.phaseId === g) {
          let finalDistrict = resolvedRegion;
          const pSchoolInfo = schoolApiMap[p.schoolName];
          const isPost2010 = p.startDate >= "2010-09-01";
          
          if (pSchoolInfo && pSchoolInfo.matchedFromApi && pSchoolInfo.roadAddress && pSchoolInfo.roadAddress !== "도로명주소가 등록되지 않았습니다." && pSchoolInfo.roadAddress !== "주소지 탐지에 실패했습니다.") {
            const subOffice = classifyChangwonPost2010(pSchoolInfo.roadAddress, p.schoolName);
            if (subOffice) {
              if (isPost2010) {
                finalDistrict = subOffice;
              } else {
                if (subOffice === '창원(마산)') finalDistrict = '마산';
                else if (subOffice === '창원(진해)') finalDistrict = '진해';
                else finalDistrict = '창원';
              }
            }
          } else {
            // 주소가 없거나 조회 실패한 경우 기존 resolvedRegion을 기반으로 pre/post 2010 지명 조율
            if (isPost2010) {
              if (resolvedRegion === '창원' || resolvedRegion === '창원(창원)') finalDistrict = '창원(창원)';
              else if (resolvedRegion === '마산' || resolvedRegion === '창원(마산)') finalDistrict = '창원(마산)';
              else if (resolvedRegion === '진해' || resolvedRegion === '창원(진해)') finalDistrict = '창원(진해)';
            } else {
              if (resolvedRegion === '창원(창원)' || resolvedRegion === '창원') finalDistrict = '창원';
              else if (resolvedRegion === '창원(마산)' || resolvedRegion === '마산') finalDistrict = '마산';
              else if (resolvedRegion === '창원(진해)' || resolvedRegion === '진해') finalDistrict = '진해';
            }
          }
          
          p.district = finalDistrict;
          
          let specificOffice = "";
          if (isPost2010) {
            if (finalDistrict === '창원(마산)') specificOffice = "경상남도창원교육지원청(마산)";
            else if (finalDistrict === '창원(창원)') specificOffice = "경상남도창원교육지원청(창원)";
            else if (finalDistrict === '창원(진해)') specificOffice = "경상남도창원교육지원청(진해)";
            else {
              specificOffice = `경상남도${finalDistrict}교육지원청`;
            }
          } else {
            if (finalDistrict === '마산') specificOffice = "경상남도마산교육청";
            else if (finalDistrict === '진해') specificOffice = "경상남도진해교육청";
            else if (finalDistrict === '창원') specificOffice = "경상남도창원교육청";
            else {
              specificOffice = `경상남도${finalDistrict}교육청`;
            }
          }
          
          p.jurisdiction = specificOffice;
          
          let notes = `\n▶ [행정구역 동기화] 교육청간(부처간) 권역 동기화(Rule 2, 3)로 [${finalDistrict}] 근무기간으로 정식 산정되었습니다. (${sourceDetail})`;
          if (finalDistrict === '창원(마산)' || finalDistrict === '창원(창원)' || finalDistrict === '창원(진해)') {
            notes += `\n▶ [통합 교육지원청 분과 분류] 2010-09-01 창원·마산·진해 교육 지원청 대통합에 의거하여, 마산/창원/진해 자치구역에 맞춘 세부조직인 '${specificOffice}' 관할로 자동 편입되었습니다. (Rule 4)`;
          }
          
          p.mathBacklog = `${p.mathBacklog}${notes}`;
          
          // 실주소 검색 정보에 동기화 피드백
          const apiInfo = schoolApiMap[p.schoolName];
          if (apiInfo) {
            apiInfo.jurisdiction = specificOffice;
            apiInfo.districtClassification = finalDistrict;
          }
        }
      }
    }
  }

  // 4. 교육청내(부처내) 전보 건에 대해 학교 구분의 정식 기준 안내 삽입 - Rule 5
  processedWithRawDistrict.forEach(p => {
    if (p.appointmentType.includes("교육청내") || p.appointmentType.includes("부처내")) {
      p.mathBacklog = `${p.mathBacklog}\n▶ [학교 구분점] 관내 학교 이동을 지시하는 교육청내(부처내) 전보 발령(Rule 5)으로 신규 관내 근무 학교의 계산 기점이 됩니다.`;
    }
  });
  
  return processedWithRawDistrict;
}

/**
 * 실근무 기간의 종합 카운트 및 총합 연산
 * - 여러 개의 개별 근무 구간들을 들고 와 연(Years), 월(Months), 일(Days)을 각각 전체 합산하고,
 * - 30일차는 1개월로 캐리(Math.floor(sumDays/30)), 12개월차는 1년으로 캐리하여 최종 교사 실근무 경력 산출
 */
export function calculateCombinedService(periods: ProcessedPeriod[]): { years: number; months: number; days: number } {
  // 1. Group active, non-excluded periods by their credit rate
  const normalIntervals: { start: string; end: string }[] = [];
  const halfIntervals: { start: string; end: string }[] = [];
  
  for (const p of periods) {
    if (p.isExcluded) continue;
    
    if (p.creditRate === 0.5) {
      halfIntervals.push({ start: p.startDate, end: p.endDate });
    } else {
      normalIntervals.push({ start: p.startDate, end: p.endDate });
    }
  }
  
  // Helper to merge intervals
  const mergeIntervals = (list: { start: string; end: string }[]): { start: string; end: string }[] => {
    if (list.length === 0) return [];
    
    // Sort by start date, then end date
    const sorted = [...list].sort((a, b) => {
      if (a.start !== b.start) return a.start.localeCompare(b.start);
      return a.end.localeCompare(b.end);
    });
    
    const getNextDay = (dateStr: string): string => {
      const parts = dateStr.split('-').map(Number);
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      d.setDate(d.getDate() + 1);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };
    
    const merged: { start: string; end: string }[] = [];
    let current = { ...sorted[0] };
    
    for (let i = 1; i < sorted.length; i++) {
      const next = sorted[i];
      const nextDayOfCurrentEnd = getNextDay(current.end);
      
      // If next start overlaps or is contiguous with current end, merge them
      if (next.start <= current.end || next.start === nextDayOfCurrentEnd) {
        current.end = current.end.localeCompare(next.end) > 0 ? current.end : next.end;
      } else {
        merged.push(current);
        current = { ...next };
      }
    }
    merged.push(current);
    return merged;
  };

  const disjointNormal = mergeIntervals(normalIntervals);
  const disjointHalf = mergeIntervals(halfIntervals);
  
  let totalYears = 0;
  let totalMonths = 0;
  let totalDays = 0;
  
  // A) Sum up normal (1.0) disjoint intervals
  for (const interval of disjointNormal) {
    const diff = calculatePeriodDiff(interval.start, interval.end);
    totalYears += diff.years;
    totalMonths += diff.months;
    totalDays += diff.days;
  }
  
  // B) Sum up half (0.5) disjoint intervals
  let halfYears = 0;
  let halfMonths = 0;
  let halfDays = 0;
  for (const interval of disjointHalf) {
    const diff = calculatePeriodDiff(interval.start, interval.end);
    halfYears += diff.years;
    halfMonths += diff.months;
    halfDays += diff.days;
  }
  
  if (halfYears > 0 || halfMonths > 0 || halfDays > 0) {
    // Apply 50% scale
    const totalDaysCount = halfYears * 360 + halfMonths * 30 + halfDays;
    const halvedDays = Math.floor(totalDaysCount * 0.5);
    const scaledYears = Math.floor(halvedDays / 360);
    const scaledMonths = Math.floor((halvedDays % 360) / 30);
    const scaledDays = halvedDays % 30;
    
    totalYears += scaledYears;
    totalMonths += scaledMonths;
    totalDays += scaledDays;
  }
  
  // 3. Final Carry Calculation from standard formula
  // 일 -> 월 올림 (30일 = 1개월)
  const carryMonths = Math.floor(totalDays / 30);
  const remainingDays = totalDays % 30;
  
  const finalMonthsSum = totalMonths + carryMonths;
  
  // 월 -> 년 올림 (12개월 = 1년)
  const carryYears = Math.floor(finalMonthsSum / 12);
  const remainingMonths = finalMonthsSum % 12;
  
  const finalYears = totalYears + carryYears;
  
  return {
    years: finalYears,
    months: remainingMonths,
    days: remainingDays
  };
}
