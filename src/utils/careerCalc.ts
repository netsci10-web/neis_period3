import {
  RawAppointmentRecord,
  ProcessedPeriod,
  DateDiffResult,
  SchoolApiInfo,
  DistrictType,
} from '../types';

type BasePeriod = Omit<ProcessedPeriod, 'district' | 'phaseId'>;
type Ymd = { years: number; months: number; days: number };

/* ────────────────────────────────────────────────────────────────────────────
 * 0. 공통 날짜 유틸
 *  - 모든 날짜 연산은 UTC 기준으로 수행합니다. (브라우저 시간대·과거 서머타임에 영향받지 않음)
 * ──────────────────────────────────────────────────────────────────────────── */

const DAY_MS = 86_400_000;
export const CHANGWON_MERGE_DATE = '2010-09-01';

const toUtcMs = (dateStr: string): number => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

const fromUtcMs = (ms: number): string => {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const addDays = (dateStr: string, n: number): string => fromUtcMs(toUtcMs(dateStr) + n * DAY_MS);

/** 양 끝 포함 일수 */
export const inclusiveDayCount = (start: string, end: string): number =>
  Math.round((toUtcMs(end) - toUtcMs(start)) / DAY_MS) + 1;

/** 공백 제거 정규화 (키워드 매칭용) */
const norm = (s: string | undefined): string => (s || '').replace(/\s+/g, '');

const hasAny = (text: string, keywords: readonly string[]): boolean => keywords.some(k => text.includes(k));

/** 연·월·일 → 30일/360일 환산 일수 */
const ymdToDays = (v: Ymd): number => v.years * 360 + v.months * 30 + v.days;

const daysToYmd = (total: number): Ymd => ({
  years: Math.floor(total / 360),
  months: Math.floor((total % 360) / 30),
  days: total % 30,
});

/** 50% 산입 환산 */
export const halveYmd = (v: Ymd): Ymd => daysToYmd(Math.floor(ymdToDays(v) * 0.5));

/* ────────────────────────────────────────────────────────────────────────────
 * 1. 관공서 역산법 (민법 제160조)
 *  - 종료일 다음 날(0시) − 시작일
 *  - 일수가 모자라면 종료일 다음 날이 속한 달의 전달 실제 일수를 빌려옴
 *  - 빌려와도 음수면 꽉 찬 1개월로 보아 일수 0 처리
 * ──────────────────────────────────────────────────────────────────────────── */
export function calculatePeriodDiff(startDateStr: string, endDateStr: string): DateDiffResult {
  const [y1, m1, d1] = startDateStr.split('-').map(Number);
  const [y2, m2, d2] = addDays(endDateStr, 1).split('-').map(Number);

  let d = d2 - d1;
  let m = m2 - m1;
  let y = y2 - y1;
  let borrowExplanation = '';

  if (d < 0) {
    const prevY = m2 === 1 ? y2 - 1 : y2;
    const prevM = m2 === 1 ? 12 : m2 - 1;
    const prevDays = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate();
    borrowExplanation = `[일수 보정: 종료년월(${y2}년 ${m2}월)의 전달인 ${prevY}년 ${prevM}월 실제 일수 ${prevDays}일을 빌려옴] `;
    d += prevDays;
    m -= 1;
    if (d < 0) {
      borrowExplanation += `└─ [나비효과 방지] 일수를 빌려왔음에도 여전히 음수(${d})가 되므로 꽉 찬 1개월로 보정하여 일수차를 0일로 변경(d = 0)합니다. `;
      d = 0;
    }
  }

  if (m < 0) {
    m += 12;
    y -= 1;
  }

  return {
    years: y,
    months: m,
    days: d,
    mathExplanation: `종료일 다음날인 (${y2}년 ${m2}월 ${d2}일) - 시작일 (${y1}년 ${m1}월 ${d1}일).\n${borrowExplanation}▶ 결과: ${y}년 ${m}월 ${d}일`,
  };
}

/* ────────────────────────────────────────────────────────────────────────────
 * 시·도 / 지역명 유틸
 * ──────────────────────────────────────────────────────────────────────────── */

const PROVINCES: { full: string; short: string; metro: boolean }[] = [
  { full: '경상남도', short: '경남', metro: false },
  { full: '경상북도', short: '경북', metro: false },
  { full: '전라남도', short: '전남', metro: false },
  { full: '전북특별자치도', short: '전북', metro: false },
  { full: '전라북도', short: '전북', metro: false },
  { full: '충청남도', short: '충남', metro: false },
  { full: '충청북도', short: '충북', metro: false },
  { full: '강원특별자치도', short: '강원', metro: false },
  { full: '강원도', short: '강원', metro: false },
  { full: '경기도', short: '경기', metro: false },
  { full: '제주특별자치도', short: '제주', metro: false },
  { full: '서울특별시', short: '서울', metro: true },
  { full: '부산광역시', short: '부산', metro: true },
  { full: '대구광역시', short: '대구', metro: true },
  { full: '인천광역시', short: '인천', metro: true },
  { full: '광주광역시', short: '광주', metro: true },
  { full: '대전광역시', short: '대전', metro: true },
  { full: '울산광역시', short: '울산', metro: true },
  { full: '세종특별자치시', short: '세종', metro: true },
];

const GYEONGNAM_CITIES = [
  '창원', '마산', '진해', '진주', '통영', '사천', '김해', '밀양', '거제', '양산',
  '의령', '함안', '창녕', '고성', '남해', '하동', '산청', '함양', '거창', '합천',
];

export function detectProvince(text: string): (typeof PROVINCES)[number] | null {
  if (!text) return null;
  return PROVINCES.find(p => text.includes(p.full)) || null;
}

/** 도/광역시 접두를 지우되 방위형 이름(강북·동부 등)은 시·도명을 보존 */
export function cleanJurisdiction(name: string): string {
  if (!name) return '';
  let cleaned = name.trim();
  const province = PROVINCES.find(p => cleaned.startsWith(p.full));
  if (province) cleaned = cleaned.slice(province.full.length).trim();

  const directions = ['강북', '강남', '동부', '서부', '남부', '북부', '중부', '동래', '해운대'];
  if (province && directions.some(dir => cleaned.startsWith(dir))) {
    return `${province.full}${cleaned}`;
  }
  return cleaned;
}

/* ────────────────────────────────────────────────────────────────────────────
 * 휴직 유형별 경력 산입 비율 (교육공무원 승진규정 제11조 등)
 * ──────────────────────────────────────────────────────────────────────────── */
export function parseLeaveType(type: string, details: string): { name: string; creditRate: number; basis: string } {
  const n = norm(type + details);

  if (n.includes('자율연수')) return { name: '자율연수휴직', creditRate: 0, basis: '교육공무원 승진규정 제11조 제1항 제1호' };
  if (n.includes('연수')) return { name: '연수휴직', creditRate: 0.5, basis: '교육공무원 승진규정 제11조 제1항 제2호' };
  if (n.includes('공무상질병') || n.includes('공상')) return { name: '공무상질병휴직', creditRate: 1.0, basis: '공무상 질병 휴직 경력평정 산입' };
  if (n.includes('질병')) return { name: '질병휴직', creditRate: 0, basis: '일반 질병 휴직 경력평정 미산입' };
  if (hasAny(n, ['병역', '군휴직', '의무복무', '군복무'])) return { name: '병역휴직', creditRate: 1.0, basis: '교육공무원 승진규정 제11조 제1항 제1호' };
  if (n.includes('행방불명') || n.includes('실종')) return { name: '행방불명휴직', creditRate: 0, basis: '행방불명 휴직 경력평정 미산입' };
  if (n.includes('법정의무') || n.includes('의무수행')) return { name: '법정의무수행휴직', creditRate: 1.0, basis: '교육공무원 승진규정 제11조 제1항 제1호' };
  if (n.includes('유학')) return { name: '유학휴직', creditRate: 0.5, basis: '교육공무원 승진규정 제11조 제1항 제2호' };
  if (n.includes('고용')) {
    return n.includes('비상근')
      ? { name: '고용휴직 (비상근)', creditRate: 0.5, basis: '교육공무원 승진규정 제11조 제1항 제2호' }
      : { name: '고용휴직', creditRate: 1.0, basis: '교육공무원 승진규정 제11조 제1항 제1호' };
  }
  if (n.includes('육아')) return { name: '육아휴직', creditRate: 1.0, basis: '교육공무원 승진규정 제11조 제1항 제1호' };
  if (n.includes('입양')) return { name: '입양휴직', creditRate: 1.0, basis: '입양휴직 경력평정 산입' };
  if (n.includes('불임') || n.includes('난임')) return { name: '불임ㆍ난임휴직', creditRate: 0, basis: '불임ㆍ난임휴직 경력평정 미산입' };
  if (hasAny(n, ['가족돌봄', '가사', '돌봄'])) return { name: '가족돌봄휴직', creditRate: 0, basis: '가족돌봄휴직 경력평정 미산입' };
  if (n.includes('동반')) return { name: '동반휴직', creditRate: 0, basis: '동반휴직 경력평정 미산입' };
  if (n.includes('노조') || n.includes('노동조합')) return { name: '노조전임자휴직', creditRate: 1.0, basis: '교육공무원 승진규정 제11조 제1항 제1호' };

  return { name: '일반휴직', creditRate: 0, basis: '일반 휴직 경력평정 미산입' };
}

/* ────────────────────────────────────────────────────────────────────────────
 * 발령 분류 키워드 (한 곳에서 관리)
 * ──────────────────────────────────────────────────────────────────────────── */
const MAJOR_TYPE_KW = ['전보', '신규', '채용', '임용', '복직', '휴직', '파견', '전입', '전출', '교류'] as const;
const MAJOR_DETAIL_KW = ['교사임함', '근무를명함', '전입'] as const;
const TRANSFER_TYPE_KW = ['교육청내', '부처내', '교육청간', '부처간', '전보'] as const;
/** 관할 교육청(권역)이 바뀌는 발령 → 지역 동기화 구역(phase) 경계 */
const REGION_DIVIDER_KW = ['교육청간', '부처간', '시도간', '시·도간', '관외', '교류', '전입', '전출'] as const;
const AUX_TYPE_KW = ['보직', '담임'] as const;
const AUX_DETAIL_KW = ['보직교사', '보직임면', '보직교임', '담임교사', '담임임면', '담임교임'] as const;
const NEW_APPT_TYPE_KW = ['신규', '공채', '채용'] as const;
const NEW_APPT_DETAIL_KW = ['신규임용', '신규채용', '일반공채', '시보임용', '임용후보자'] as const;

const isAuxiliary = (t: string, d: string) => hasAny(t, AUX_TYPE_KW) || hasAny(d, AUX_DETAIL_KW);
const isOfficeOrMisc = (name: string) =>
  name.includes('교육청') || name.includes('교육지원청') || name.endsWith('청') || name === '기타기관';

function extractSchoolName(details: string): string {
  const school = details.match(/([가-힣]+초등학교|[가-힣]+초교|[가-힣]+중학교|[가-힣]+고등학교|[가-힣]+유치원)/);
  if (school) return school[1];
  const office = details.match(/([가-힣]+교육지원청|[가-힣]+교육청)/);
  if (office) return office[1];
  const first = details.trim().split(/\s+/)[0] || '';
  return first.length >= 2 ? first.replace(/[목교원]$/, '') : '기타기관';
}

function extractJurisdiction(details: string): string {
  const m = details.match(/([가-힣]*교육지원청|[가-힣]*교육청)/);
  return m ? m[1] : '';
}

/* ────────────────────────────────────────────────────────────────────────────
 * 2. 종료일 자동 연장(look-ahead) + 휴직/파견/보직 판정 + 학교명 보정
 * ──────────────────────────────────────────────────────────────────────────── */
export function extendAndProcessPeriods(
  rawRecords: RawAppointmentRecord[],
  referenceDate: string,
  options?: { excludeLeave?: boolean; excludeDispatch?: boolean },
): BasePeriod[] {
  // 기준일 이후에 시작하는 발령은 산정 대상이 아님
  const sorted = rawRecords
    .filter(r => r.appointmentDate <= referenceDate)
    .sort((a, b) => a.appointmentDate.localeCompare(b.appointmentDate));

  // 정규화 문자열 1회 계산 (중첩 루프에서 반복 replace 방지)
  const nt = sorted.map(r => norm(r.appointmentType));
  const nd = sorted.map(r => norm(r.appointmentDetails));
  const isMajor = sorted.map((_, i) => hasAny(nt[i], MAJOR_TYPE_KW) || hasAny(nd[i], MAJOR_DETAIL_KW));

  // 각 인덱스 이후 첫 '주요 발령' 인덱스 (역방향 1회 스캔, O(n))
  const nextMajor = new Array<number>(sorted.length).fill(-1);
  for (let i = sorted.length - 2, next = -1; i >= 0; i--) {
    if (isMajor[i + 1]) next = i + 1;
    nextMajor[i] = next;
  }

  const processed: BasePeriod[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    const typeN = nt[i];
    const detailsN = nd[i];
    const startDate = cur.appointmentDate;

    let endDate = cur.endDate || '';
    let isExtended = false;
    if (!endDate) {
      endDate = nextMajor[i] !== -1 ? addDays(sorted[nextMajor[i]].appointmentDate, -1) : referenceDate;
      isExtended = true;
    }
    if (endDate > referenceDate) endDate = referenceDate; // 기준일 초과분 절단
    if (startDate > endDate) endDate = startDate;        // 같은 날 후속 발령 → 1일 기점

    const diff = calculatePeriodDiff(startDate, endDate);

    // 복직은 '근무 재개'이므로 휴직이 아님 (기존: '휴직복직'이 휴직으로 분류되어 실근무가 누락되던 오류)
    const isReturn = typeN.includes('복직') || detailsN.includes('복직');
    const isLeaveExtension =
      !isReturn && (typeN.includes('휴직연장') || detailsN.includes('휴직연장') ||
        ((typeN.includes('연장') || detailsN.includes('연장')) && (typeN.includes('휴직') || detailsN.includes('휴직'))));
    const isLeave = !isReturn && (typeN.includes('휴직') || detailsN.includes('휴직'));
    const isDispatch = !isLeave && (typeN.includes('파견') || detailsN.includes('파견'));
    const aux = isAuxiliary(typeN, detailsN);

    let isExcluded = false;
    let result: Ymd = { years: diff.years, months: diff.months, days: diff.days };
    let note = '';
    let creditRate: number | undefined;
    let leaveName: string | undefined;
    let leaveBasis: string | undefined;

    if (isLeave) {
      if (options?.excludeLeave !== false) {
        isExcluded = true;
        creditRate = 0;
        note = `\n▶ [휴직 제외 활성] 휴직제외 옵션이 켜져 있어 본 휴직 기간 전체가 산정에서 미산입 제외됩니다.`;
      } else {
        let info = parseLeaveType(cur.appointmentType, cur.appointmentDetails);
        if (isLeaveExtension) {
          const prev =
            [...processed].reverse().find(p => p.isLeave && p.leaveName && !p.leaveName.includes('연장')) ||
            [...processed].reverse().find(p => p.isLeave && p.leaveName);
          info = prev
            ? {
                name: prev.leaveName!.endsWith('(연장)') ? prev.leaveName! : `${prev.leaveName} (연장)`,
                creditRate: prev.creditRate ?? 0,
                basis: prev.leaveBasis || '직전 휴직 연장 반영',
              }
            : { name: '휴직연장 (직전 휴직 미조회)', creditRate: 0, basis: '직전 휴직정보 부재로 인한 제외' };
        }
        creditRate = info.creditRate;
        leaveName = info.name;
        leaveBasis = info.basis;

        if (info.creditRate === 0) {
          isExcluded = true;
          note = `\n▶ [${info.name}] ${info.basis}에 근거하여 본 휴직 기간은 경력 산정에서 미산입(0%)됩니다.`;
        } else if (info.creditRate === 0.5) {
          result = halveYmd(diff);
          note = `\n▶ [${info.name}] ${info.basis}에 의거하여 50%가 승진 경력에 가산 산입됩니다. (원래 ${diff.years}년 ${diff.months}월 ${diff.days}일 → 조정 ${result.years}년 ${result.months}월 ${result.days}일)`;
        } else {
          note = `\n▶ [${info.name}] ${info.basis}에 따라 경력 평정에 100% 전액 가산 산입됩니다.`;
        }
      }
    } else if (isDispatch) {
      isExcluded = options?.excludeDispatch !== false;
      note = isExcluded
        ? `\n▶ [파견 제외 활성] 파견제외 옵션이 켜져 있어 전체 파견 복무 기간이 산정에서 제외됩니다.`
        : `\n▶ [파견 복무 산입] 파견제외 옵션이 꺼져 있어 파견 복무 기간 전체가 100% 임용 근무 경력에 포함 산입됩니다.`;
    } else {
      // 교육청내/간 전보는 아래 보정 단계에서 실제 학교·기간을 보고 다시 판정
      isExcluded = hasAny(typeN, ['교육청내', '부처내', '교육청간', '부처간']) || aux;
    }

    if (aux) {
      note += `\n▶ [보직·담임교사 제외] 보직교사/담임교사 발령은 실근무 본 경력이 아닌 부가 발령이므로 총 실근무 경력 산정에서 제외됩니다.`;
    }

    processed.push({
      id: cur.id,
      seq: cur.seq,
      appointmentType: cur.appointmentType,
      appointmentDetails: cur.appointmentDetails,
      schoolName: extractSchoolName(cur.appointmentDetails),
      startDate,
      endDate,
      isExtended,
      years: result.years,
      months: result.months,
      days: result.days,
      creditRate,
      leaveName,
      leaveBasis,
      jurisdiction: extractJurisdiction(cur.appointmentDetails),
      isExcluded,
      mathBacklog: diff.mathExplanation + note,
      isLeave,
      isDispatch,
    });
  }

  // 보정용 정규화 캐시 (processed와 sorted는 같은 순서)
  const pt = nt;
  const pd = nd;
  const overlapsDate = (date: string, self: BasePeriod, pred?: (o: BasePeriod) => boolean) =>
    processed.some(o => o !== self && o.startDate <= date && date <= o.endDate && (!pred || pred(o)));

  // [보정 0] 신규발령은 첫 실제 근무교로 귀속
  const firstReal = processed.find(p => !isOfficeOrMisc(p.schoolName));
  if (firstReal) {
    processed.forEach((p, i) => {
      const isNew = hasAny(pt[i], NEW_APPT_TYPE_KW) || hasAny(pd[i], NEW_APPT_DETAIL_KW);
      if (isNew && p.schoolName !== firstReal.schoolName) {
        p.mathBacklog += `\n▶ [신규발령 학교명 기점 보정] 일반공채/신규임용 발령을 첫 근무지인 '${firstReal.schoolName}'(으)로 귀속시켰습니다. (기존: ${p.schoolName})`;
        p.schoolName = firstReal.schoolName;
        if (!p.isLeave && !p.isDispatch) p.isExcluded = false;
      }
    });
  }

  processed.forEach((p, i) => {
    const isTransfer = hasAny(pt[i], TRANSFER_TYPE_KW);

    // [보정 1] 학교명 없이 교육청만 있는 전보 → 그날 근무 중인 실제 학교명으로
    if (isTransfer && isOfficeOrMisc(p.schoolName)) {
      const school = processed.find(o => o !== p && !isOfficeOrMisc(o.schoolName) && o.startDate <= p.startDate && p.startDate <= o.endDate);
      if (school) {
        p.schoolName = school.schoolName;
        p.mathBacklog += `\n▶ [근무학교명 기점 보정] 전보 발령 시점(${p.startDate})에 겹치는 실제 근무교 '${school.schoolName}'(으)로 근무학교명이 자동 보정되었습니다.`;
      }
    }
  });

  processed.forEach((p, i) => {
    const isOneDay = p.startDate === p.endDate;

    // [보정 2] 전보: 1일 기점이면서 다른 근무와 겹치면 제외 / 실제 학교 + 1일 초과면 포함
    if (hasAny(pt[i], TRANSFER_TYPE_KW) && !p.isLeave && !p.isDispatch) {
      if (isOneDay) {
        if (overlapsDate(p.startDate, p)) {
          p.isExcluded = true;
          p.mathBacklog += `\n▶ [경력 산정 보정] 1일간의 ${p.appointmentType} 발령이며, 동일 일자에 다른 근무 이력이 있으므로 행정 기점(마일스톤)으로 판단하여 제외됩니다.`;
        }
      } else if (!isOfficeOrMisc(p.schoolName)) {
        p.isExcluded = false;
        p.mathBacklog += `\n▶ [경력 산정 보정] 실근무 학교(${p.schoolName})가 지정되어 있고 기간이 1일을 초과하는 전보 발령이므로 실제 재직 경력으로 포함됩니다.`;
      }
    }

    // [보정 3] 복귀·연장·복직 1일 기점이 1일 초과 근무와 겹치면 제외
    const isReturnOrExt = hasAny(pt[i], ['복귀', '연장', '복직']) || hasAny(pd[i], ['복귀', '연장', '복직']);
    if (isReturnOrExt && isOneDay && overlapsDate(p.startDate, p, o => o.startDate !== o.endDate)) {
      p.isExcluded = true;
      p.mathBacklog += `\n▶ [복귀/연장 제외] 1일간의 복귀/연장성 발령이며, 동일 일자에 1일을 초과하는 근무 기간이 존재하므로 중복 방지를 위해 제외됩니다.`;
    }
  });

  return processed;
}

/* ────────────────────────────────────────────────────────────────────────────
 * 4. 2010.09.01 (창원·마산·진해 교육청 통합) 관통 발령 분할
 * ──────────────────────────────────────────────────────────────────────────── */
export function splitSpanningPeriods(periods: BasePeriod[]): BasePeriod[] {
  const endA = addDays(CHANGWON_MERGE_DATE, -1);
  const result: BasePeriod[] = [];

  const makePart = (p: BasePeriod, start: string, end: string, label: string, suffix: string): BasePeriod => {
    const diff = calculatePeriodDiff(start, end);
    let v: Ymd = diff;
    let log = `[2010.09.01 행정 통합 ${label} 분리 적용] ${diff.mathExplanation}`;
    if (p.creditRate === 0.5) {
      v = halveYmd(diff);
      log += `\n▶ [휴직 50% 산입] 원래 ${diff.years}년 ${diff.months}월 ${diff.days}일 → 조정 ${v.years}년 ${v.months}월 ${v.days}일`;
    }
    return {
      ...p,
      id: `${p.id}_split_${suffix}`,
      startDate: start,
      endDate: end,
      years: v.years,
      months: v.months,
      days: v.days,
      mathBacklog: log,
      originalStartDate: p.startDate,
      originalEndDate: p.endDate,
      splitReason: `2010.09.01 구 창원·마산·진해 교육청 통합 ${label} 기간`,
    };
  };

  for (const p of periods) {
    if (p.startDate < CHANGWON_MERGE_DATE && p.endDate >= CHANGWON_MERGE_DATE) {
      result.push(makePart(p, p.startDate, endA, '전', 'pre'));
      result.push(makePart(p, CHANGWON_MERGE_DATE, p.endDate, '후', 'post'));
    } else {
      result.push(p);
    }
  }
  return result;
}

/* ────────────────────────────────────────────────────────────────────────────
 * 지역 분류
 * ──────────────────────────────────────────────────────────────────────────── */

/** 2010.09.01 이후 창원교육지원청 관내 학교의 구별 분과 */
export function classifyChangwonPost2010(address: string, schoolName = ''): '창원(마산)' | '창원(창원)' | '창원(진해)' | null {
  const addr = address || '';
  const name = schoolName || '';
  if (addr.includes('마산회원구') || addr.includes('마산합포구')) return '창원(마산)';
  if (addr.includes('의창구') || addr.includes('성산구')) return '창원(창원)';
  if (addr.includes('진해구')) return '창원(진해)';
  if (name.includes('마산')) return '창원(마산)';
  if (name.includes('진해')) return '창원(진해)';
  if (name.includes('창원') || addr.includes('창원')) return '창원(창원)';
  return null;
}

const CHANGWON_FAMILY = ['창원', '마산', '진해', '창원(창원)', '창원(마산)', '창원(진해)'];
export const isChangwonFamily = (d: string) => CHANGWON_FAMILY.includes(d);

/** 창원권 지명을 시기에 맞게 정규화 (이전: 창원/마산/진해, 이후: 창원(○○)) */
export function normalizeChangwonEra(district: string, isPost2010: boolean): string {
  const base = district.replace(/^창원\((.+)\)$/, '$1'); // '창원(마산)' → '마산'
  if (!['창원', '마산', '진해'].includes(base)) return district;
  return isPost2010 ? `창원(${base})` : base;
}

/** 도로명 주소·명칭 → 지역명 (마산/진해/창원 및 시·군, 타 시·도) */
export function classifyDistrictByAddress(address: string, schoolName = ''): string {
  const addr = address || '';
  const name = schoolName || '';
  const province = detectProvince(addr) || detectProvince(name);
  const inGyeongnam = !province || province.full === '경상남도';

  if (inGyeongnam) {
    if (/마산합포구|마산회원구|마산시/.test(addr) || name.includes('마산')) return '마산';
    if (/진해구|진해시/.test(addr) || name.includes('진해')) return '진해';
    // '성산'·'의창' 단독 매칭은 제주 성산읍·서울 성산동 등을 오분류하므로 구 단위로만 판정
    if (/의창구|성산구|창원시/.test(addr) || name.includes('창원') || addr.includes('창원')) return '창원';
  }

  // 시·도명을 제거한 뒤 시/군/구 추출 (예: '서울특별시' → '서울특별' 같은 오추출 방지)
  const strip = (s: string) => PROVINCES.reduce((acc, p) => acc.split(p.full).join(' '), s);
  const pick = (s: string): string | null => {
    const known = GYEONGNAM_CITIES.find(c => s.includes(c));
    if (known && inGyeongnam) return known;
    const m = strip(s).match(/([가-힣]{1,4})(시|군)(?![가-힣])/) || strip(s).match(/([가-힣]{1,4})(시|군)/);
    if (m && !['교육', '학교', '지원', '지방', '특별', '초등', '중등', '고등', '유치'].includes(m[1])) return m[1];
    return null;
  };

  const found = pick(addr) || pick(name);
  if (found) return found;
  if (province) return province.short; // 시·도만 확인된 경우 (예: 서울)
  return '기타';
}

/** 지역명 + 시기 → 표시용 관할 교육청 명칭 */
export function officeNameFor(district: string, isPost2010: boolean, rawJurisdiction = ''): string {
  const d = normalizeChangwonEra(district, isPost2010);
  if (d === '창원(마산)') return '경상남도창원교육지원청(마산)';
  if (d === '창원(창원)') return '경상남도창원교육지원청(창원)';
  if (d === '창원(진해)') return '경상남도창원교육지원청(진해)';
  if (d === '마산') return '경상남도마산교육청';
  if (d === '진해') return '경상남도진해교육청';
  if (d === '창원') return '경상남도창원교육청';
  if (!d || d === '미지정' || d === '조회실패' || d === '기타') return rawJurisdiction || '관할 미지정';
  if (GYEONGNAM_CITIES.includes(d)) return `경상남도${d}교육${isPost2010 ? '지원' : ''}청`;
  const metro = PROVINCES.find(p => p.short === d);
  if (metro) return `${metro.full}교육청`;
  return rawJurisdiction || `${d}교육청`;
}

/** 화면 표시용 교육청명 (지역별 탭 공통) */
export function getOfficeName(p: Pick<ProcessedPeriod, 'district' | 'startDate' | 'jurisdiction'>): string {
  return officeNameFor(p.district, p.startDate >= CHANGWON_MERGE_DATE, p.jurisdiction);
}

const hasRealAddress = (info?: SchoolApiInfo) =>
  !!info && info.matchedFromApi && !!info.roadAddress &&
  info.roadAddress !== '도로명주소가 등록되지 않았습니다.' && info.roadAddress !== '주소지 탐지에 실패했습니다.';

/* ────────────────────────────────────────────────────────────────────────────
 * 5. 관내 이동 구간 '지역 동기화'
 *  - Rule 2/3: 관할이 바뀌는 발령(교육청간·시도간·관외 전보 등)마다 구역(phase)을 나누고,
 *              구역 안의 학교들은 같은 지역으로 묶음
 *  - Rule 4  : 2010.09.01 이후 창원권은 구 주소로 창원(창원/마산/진해) 분과
 *  - schoolApiMap(React state)은 절대 변경하지 않음 (기존: useMemo 안에서 state를 직접 수정)
 * ──────────────────────────────────────────────────────────────────────────── */
export function synchronizePhases(
  periods: BasePeriod[],
  schoolApiMap: Record<string, SchoolApiInfo>,
): ProcessedPeriod[] {
  const sorted = [...periods].sort((a, b) => a.startDate.localeCompare(b.startDate));

  const withDistrict: ProcessedPeriod[] = sorted.map(p => {
    const info = schoolApiMap[p.schoolName];
    const isPost2010 = p.startDate >= CHANGWON_MERGE_DATE;
    const context = p.jurisdiction || p.appointmentDetails;

    let district: DistrictType;
    if (info) {
      district = info.districtClassification;
    } else {
      district = classifyDistrictByAddress(context, p.schoolName);
      if (district === '기타') district = '미지정';
    }

    // 창원권: 시기별 명칭으로 세분화
    if (isChangwonFamily(district)) {
      // API 실주소가 없으면 발령 상세('… (진해 관내)')까지 힌트로 사용
      const sub = hasRealAddress(info)
        ? classifyChangwonPost2010(info!.roadAddress, p.schoolName)
        : classifyChangwonPost2010(context, `${p.schoolName} ${p.appointmentDetails}`);
      district = normalizeChangwonEra(sub || '창원(창원)', isPost2010);
    }

    // 승진·명칭변경·호봉 등 부가발령이 메인 근무와 같은 기간이면 이중 합산 방지
    let { isExcluded, mathBacklog } = p;
    const t = norm(p.appointmentType);
    if (!isExcluded && hasAny(t, ['보직', '담임', '명칭변경', '승진', '호봉'])) {
      const covered = sorted.some(o =>
        o !== p && hasAny(norm(o.appointmentType), ['전보', '채용', '임용', '복직']) &&
        o.startDate <= p.startDate && o.endDate >= p.endDate);
      if (covered) {
        isExcluded = true;
        mathBacklog += `\n▶ [중복 정산 방지] 동일 기간(${p.startDate} ~ ${p.endDate}) 내 메인 근무 발령이 있어 이중 가산을 막기 위해 제외했습니다.`;
      }
    }

    return { ...p, isExcluded, mathBacklog, district, phaseId: 1 };
  });

  // 구역 나누기
  let phase = 1;
  withDistrict.forEach((p, i) => {
    if (i > 0 && hasAny(norm(p.appointmentType), REGION_DIVIDER_KW)) phase++;
    p.phaseId = phase;
  });

  const isKnown = (d: string) => !!d && d !== '미지정' && d !== '조회실패' && d !== '기타';

  for (let g = 1; g <= phase; g++) {
    const group = withDistrict.filter(p => p.phaseId === g);
    if (group.length === 0) continue;

    // 구역 대표 지역: 확인된 지역 중 '근무 일수'가 가장 긴 지역 (동점이면 먼저 나온 지역)
    // (기존: 첫 번째로 확인된 학교 하나로 결정 → 동명이교 오매칭 하나가 구역 전체를 오염)
    const weight = new Map<string, number>();
    let source = '';
    for (const p of group) {
      if (!isKnown(p.district)) continue;
      const key = isChangwonFamily(p.district) ? '창원권' : p.district;
      weight.set(key, (weight.get(key) || 0) + inclusiveDayCount(p.startDate, p.endDate));
    }
    let resolved = '';
    let best = -1;
    for (const [k, w] of weight) if (w > best) { best = w; resolved = k; }
    if (resolved) {
      source = '구역 내 학교 분석 정보(근무일수 가중)';
    } else {
      const fb = classifyDistrictByAddress(group[0].jurisdiction || group[0].appointmentDetails, group[0].schoolName);
      if (fb !== '기타') {
        resolved = isChangwonFamily(fb) ? '창원권' : fb;
        source = '기점발령 상세기록 주소지 유추';
      }
    }
    if (!resolved) continue;

    // 창원권 구역에서 기준이 되는 분과(첫 확인 학교)
    const changwonSeed = group.find(p => isChangwonFamily(p.district))?.district || '창원';

    for (const p of group) {
      const isPost2010 = p.startDate >= CHANGWON_MERGE_DATE;
      const info = schoolApiMap[p.schoolName];
      let final: string;

      if (resolved === '창원권') {
        if (hasRealAddress(info)) {
          const sub = classifyChangwonPost2010(info!.roadAddress, p.schoolName);
          final = normalizeChangwonEra(sub || changwonSeed, isPost2010);
        } else {
          final = normalizeChangwonEra(isChangwonFamily(p.district) ? p.district : changwonSeed, isPost2010);
        }
      } else {
        final = resolved;
      }

      p.district = final;
      p.jurisdiction = officeNameFor(final, isPost2010, info?.jurisdiction || p.jurisdiction);

      p.mathBacklog += `\n▶ [행정구역 동기화] 관할 구역 동기화(Rule 2, 3)로 [${final}] 근무기간으로 산정되었습니다. (${source})`;
      if (final.startsWith('창원(')) {
        p.mathBacklog += `\n▶ [통합 교육지원청 분과 분류] 2010-09-01 창원·마산·진해 교육청 통합에 따라 '${p.jurisdiction}' 관할로 편입되었습니다. (Rule 4)`;
      }
    }
  }

  // Rule 5 안내
  withDistrict.forEach(p => {
    if (p.appointmentType.includes('교육청내') || p.appointmentType.includes('부처내')) {
      p.mathBacklog += `\n▶ [학교 구분점] 교육청내(부처내) 전보 발령(Rule 5)으로 신규 관내 근무 학교의 계산 기점이 됩니다.`;
    }
  });

  return withDistrict;
}

/** 동기화 결과를 학교 정보 표시에 반영한 '파생' 맵 (원본 state는 그대로) */
export function deriveSyncedSchoolMap(
  periods: ProcessedPeriod[],
  schoolApiMap: Record<string, SchoolApiInfo>,
): Record<string, SchoolApiInfo> {
  const out: Record<string, SchoolApiInfo> = { ...schoolApiMap };
  for (const p of periods) {
    const info = out[p.schoolName];
    if (info && info.searchMethod !== '수동') {
      out[p.schoolName] = { ...info, jurisdiction: p.jurisdiction, districtClassification: p.district };
    }
  }
  return out;
}

/* ────────────────────────────────────────────────────────────────────────────
 * 구간 집합 연산
 * ──────────────────────────────────────────────────────────────────────────── */
export type Interval = { start: string; end: string };

/** 겹치거나 맞닿은 구간 병합 */
export function mergeIntervals(list: Interval[]): Interval[] {
  if (list.length === 0) return [];
  const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const merged: Interval[] = [];
  let cur = { ...sorted[0] };
  for (let i = 1; i < sorted.length; i++) {
    const nx = sorted[i];
    if (nx.start <= addDays(cur.end, 1)) {
      if (nx.end > cur.end) cur.end = nx.end;
    } else {
      merged.push(cur);
      cur = { ...nx };
    }
  }
  merged.push(cur);
  return merged;
}

/** a − b (병합된 구간 기준) */
export function subtractIntervals(a: Interval[], b: Interval[]): Interval[] {
  const A = mergeIntervals(a);
  const B = mergeIntervals(b);
  const out: Interval[] = [];
  for (const iv of A) {
    let start = iv.start;
    for (const cut of B) {
      if (cut.end < start || cut.start > iv.end) continue;
      if (cut.start > start) out.push({ start, end: addDays(cut.start, -1) });
      start = addDays(cut.end, 1);
      if (start > iv.end) break;
    }
    if (start <= iv.end) out.push({ start, end: iv.end });
  }
  return out;
}

const sumDiffs = (list: Interval[]): Ymd =>
  list.reduce<Ymd>((acc, iv) => {
    const d = calculatePeriodDiff(iv.start, iv.end);
    return { years: acc.years + d.years, months: acc.months + d.months, days: acc.days + d.days };
  }, { years: 0, months: 0, days: 0 });

const carry = (v: Ymd): Ymd => {
  const months = v.months + Math.floor(v.days / 30);
  return { years: v.years + Math.floor(months / 12), months: months % 12, days: v.days % 30 };
};

/**
 * 실근무 기간 종합
 *  - 100% 구간과 50% 구간을 각각 병합(중복 제거)
 *  - 50% 구간 중 100% 구간과 겹치는 날은 100%로만 계산 (기존: 이중 합산)
 *  - 30일 → 1개월, 12개월 → 1년 올림
 */
export function calculateCombinedService(periods: ProcessedPeriod[]): Ymd {
  const full: Interval[] = [];
  const half: Interval[] = [];
  for (const p of periods) {
    if (p.isExcluded) continue;
    (p.creditRate === 0.5 ? half : full).push({ start: p.startDate, end: p.endDate });
  }
  const fullMerged = mergeIntervals(full);
  const halfOnly = subtractIntervals(half, fullMerged);

  const total = sumDiffs(fullMerged);
  const halfSum = sumDiffs(halfOnly);
  if (ymdToDays(halfSum) > 0) {
    const h = halveYmd(halfSum);
    total.years += h.years;
    total.months += h.months;
    total.days += h.days;
  }
  return carry(total);
}

/**
 * 제외 경력 합계
 *  - 제외된 발령 중 실제 산입 기간과 겹치지 않는 날만 합산
 *    (기존: 보직·담임·1일 기점처럼 실근무와 겹치는 제외 행까지 더해져 과대 표시)
 */
export function calculateExcludedService(periods: ProcessedPeriod[]): Ymd {
  const excluded = periods.filter(p => p.isExcluded).map(p => ({ start: p.startDate, end: p.endDate }));
  const included = periods.filter(p => !p.isExcluded).map(p => ({ start: p.startDate, end: p.endDate }));
  return carry(sumDiffs(subtractIntervals(excluded, included)));
}

/** 산입 구간의 실제 일수 (중복 날짜 1회만) */
export function countUniqueDays(periods: ProcessedPeriod[]): number {
  return mergeIntervals(periods.filter(p => !p.isExcluded).map(p => ({ start: p.startDate, end: p.endDate })))
    .reduce((n, iv) => n + inclusiveDayCount(iv.start, iv.end), 0);
}
