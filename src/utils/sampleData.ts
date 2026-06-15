import { RawAppointmentRecord } from '../types';

export interface SampleCase {
  title: string;
  description: string;
  referenceDate: string;
  records: RawAppointmentRecord[];
}

export const SAMPLE_CASES: SampleCase[] = [
  {
    title: "사례 A: 통합 마산·창원·진해 종횡무진 근무 교사 (핵심 알고리즘 전체 발동)",
    description: "관공서 역산법 올림, 2010.09.01 통합 고시 분할, 미조회 학교인 '교동초등학교' 구역 동기화 구제, 종료일 자동연장이 복합적으로 작용하는 완성형 검증 세트입니다.",
    referenceDate: "2026-02-28",
    records: [
      {
        id: "rec_1_1",
        seq: 1,
        appointmentDate: "2002-03-01",
        appointmentType: "신규임용",
        appointmentDetails: "마산초등학교 교사 임함",
        legalBasis: "교육공무원법 제11조"
        // 종료일 없음 -> 2007.03.01 전날인 2007.02.28까지 스마트 연장
      },
      {
        id: "rec_1_2",
        seq: 2,
        appointmentDate: "2007-03-01",
        appointmentType: "관내전보",
        appointmentDetails: "교동초등학교 교사 인사에 따름",
        legalBasis: "교육공무원 임용령 제13조"
        // 종료일 없음 -> 다음 발령인 2012.03.01의 전날인 2012.02.29까지 자동 연장
        // 이 기간은 2010.09.01을 관통하므로 Algorithm 4에 의해 전/후로 자동 분할되어 계산됩니다!
        // 또한 교동초등학교는 임의로 검색 누락된다고 가정하지만, 동일 Phase 내에 마산초가 묶여있어 '마산'으로 자동 구제됩니다!
      },
      {
        id: "rec_1_3",
        seq: 3,
        appointmentDate: "2012-03-01",
        appointmentType: "교육청간 전보",
        appointmentDetails: "진해초등학교 교사 인사에 따름",
        legalBasis: "교육공무원 임용령 제13조"
        // 종료일 없음 -> 2018.03.01 전날인 2018.02.28까지 연장
      },
      {
        id: "rec_1_4",
        seq: 4,
        appointmentDate: "2018-03-01",
        appointmentType: "관내전보",
        appointmentDetails: "경상남도창원교육지원청 상남초등학교 근무를 명함",
        legalBasis: "교육공무원 임용령 제13조"
        // 종료일 없음 -> 최종이므로 입력 기준일인 2026-02-28까지 스마트 가득 채움 연장
      }
    ]
  },
  {
    title: "사례 B: 휴직 및 복직 복합 경력 교사 (실근무경력 제외 연산)",
    description: "업무 수행 중 육아휴직 및 동반휴직 등이 배치되어 있어 전체 기간 중 '실제 교과 근무 기간'만 한치의 오차 없이 골라내는 실근무 전용 연산 세트입니다.",
    referenceDate: "2026-02-28",
    records: [
      {
        id: "rec_2_1",
        seq: 1,
        appointmentDate: "2015-03-01",
        appointmentType: "신규임용",
        appointmentDetails: "대방초등학교 교사 근무를 명함",
        legalBasis: "교육공무원법 제11조"
      },
      {
        id: "rec_2_2",
        seq: 2,
        appointmentDate: "2018-03-01",
        appointmentType: "휴직(육아)",
        appointmentDetails: "대방초등학교 육아휴직에 임함 (3개년)",
        legalBasis: "교육공무원법 제44조"
        // 휴직으로 처리 -> 실근무 계산 시 이 기간은 통째로 총 근무 경력 합계에서 필터링 보정 제외됩니다.
      },
      {
        id: "rec_2_3",
        seq: 3,
        appointmentDate: "2021-03-01",
        appointmentType: "복직",
        appointmentDetails: "대방초등학교 교사 복직을 명함",
        legalBasis: "교육공무원법 제45조"
        // 복직 후 현재(기준일 2026-02-28)까지 계속 근무
      }
    ]
  },
  {
    title: "사례 C: 시·도간 전입 및 타교육청 전보 이동 교사 (관내 구역 재탐색 집중)",
    description: "서울 및 타지역에서 경상남도로 전입하여 지역 근무 경력을 누적 전환하는 케이스입니다. '교육청간 전보' 마커 기준으로 Zone이 나뉘고 관내 경력을 깔끔하게 산출해 줍니다.",
    referenceDate: "2026-06-01",
    records: [
      {
        id: "rec_3_1",
        seq: 1,
        appointmentDate: "2011-03-01",
        appointmentType: "신규채용",
        appointmentDetails: "서울특별시 서울신상초등학교 교사 인사에 따름",
        legalBasis: "교육공무원법 제11조"
      },
      {
        id: "rec_3_2",
        seq: 2,
        appointmentDate: "2016-03-01",
        appointmentType: "시도간 교류 전입",
        appointmentDetails: "경상남도창원교육지원청 웅천초등학교 교사(진해 관내) 근무를 명함",
        legalBasis: "교육공무원 임용령 제13조"
      },
      {
        id: "rec_3_3",
        seq: 3,
        appointmentDate: "2021-03-01",
        appointmentType: "관내전보",
        appointmentDetails: "용지초등학교 교사 인사에 따름",
        legalBasis: "교육공무원 임용령 제13조"
      }
    ]
  }
];
