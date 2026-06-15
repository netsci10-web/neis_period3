export interface RawAppointmentRecord {
  id: string;
  seq: number;          // 순번
  appointmentDate: string; // 발령일자 YYYY-MM-DD
  appointmentType: string; // 발령종류 (전보, 휴직, 복직, 신규채용 등)
  appointmentDetails: string; // 임용사항 (소속학교 및 직종 등)
  legalBasis: string;     // 발령근거
  endDate?: string;       // 명시적 종료일자 (있는 경우, 없으면 비어있음)
}

export interface SchoolApiInfo {
  schoolName: string;
  jurisdiction: string;      // 관할 교육지원청
  roadAddress: string;       // 도로명 주소
  districtClassification: string;
  matchedFromApi: boolean;
  searchMethod: 'API' | '수동' | '구제(구역동기화)';
}

export type DistrictType = string;

export interface ProcessedPeriod {
  id: string;
  seq: number;
  appointmentType: string;
  appointmentDetails: string;
  schoolName: string;
  startDate: string;         // YYYY-MM-DD
  endDate: string;           // YYYY-MM-DD
  isExtended: boolean;       // 종료일이 스마트 기간 연장으로 계산되었는지
  years: number;
  months: number;
  days: number;
  district: DistrictType;
  jurisdiction: string;
  isExcluded: boolean;       // 휴직 등 실근무경력 제외 여부
  phaseId: number;           // 관내 이동 Zone ID (교육청간 전보 등으로 쪼개짐)
  mathBacklog: string;       // 계산 과정 상세 (민법 160조 관공서 역산법)
  originalStartDate?: string; // 2010.09.01 기준 분할된 경우 원본 시작일
  originalEndDate?: string;   // 2010.09.01 기준 분할된 경우 원본 종료일
  splitReason?: string;      // 분할 사유
  creditRate?: number;       // 경력 인정 비율 (0 ~ 1.0)
  leaveName?: string;        // 휴직 유형 명칭
  leaveBasis?: string;       // 교육공무원 승진규정 근거조항
  isLeave?: boolean;
  isDispatch?: boolean;
}

export interface PhaseGroup {
  phaseId: number;
  records: ProcessedPeriod[];
  resolvedDistrict: DistrictType;
  description: string;
}

export interface DateDiffResult {
  years: number;
  months: number;
  days: number;
  mathExplanation: string;
}
