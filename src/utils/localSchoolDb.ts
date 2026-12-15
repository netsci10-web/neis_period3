// 로컬 백업용 한국 초등학교 데이터베이스 (공공 데이터 기반 오프라인/지연 방지용 덤프)
export interface MockSchool {
  SCHUL_NM: string;
  JU_ORG_NM: string;
  ORG_RDNMA: string;
}

export const LOCAL_PRIMARY_SCHOOL_DB: MockSchool[] = [
  { SCHUL_NM: "창원초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 의창구 사화로 70" },
  { SCHUL_NM: "상남초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 성산구 토월로 22" },
  { SCHUL_NM: "대방초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 성산구 창이대로873번길 19" },
  { SCHUL_NM: "용지초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 의창구 의창대로54번길 15" },
  { SCHUL_NM: "도계초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 의창구 도계로 90" },
  
  // 마산 지역 학교 (분류 기여용)
  { SCHUL_NM: "마산초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 마산합포구 자산동9길 12" },
  { SCHUL_NM: "교동초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 마산합포구 야양남길 6" },
  { SCHUL_NM: "완월초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 마산합포구 완월동4길 28" },
  { SCHUL_NM: "합포초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 마산합포구 합포동길 10" },
  { SCHUL_NM: "산호초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 마산합포구 용마로 22" },
  { SCHUL_NM: "회원초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 마산회원구 회원동남로 41" },

  // 진해 지역 학교 (분류 기여용)
  { SCHUL_NM: "진해초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 진해구 여좌북로 54" },
  { SCHUL_NM: "웅천초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 진해구 웅천동로 115" },
  { SCHUL_NM: "경화초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 진해구 병원로 54" },
  { SCHUL_NM: "석동초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 진해구 돌리로30번길 15" },

  // 전남/충남/서울 외곽 학교들
  { SCHUL_NM: "사천초등학교", JU_ORG_NM: "경상남도사천교육지원청", ORG_RDNMA: "경상남도 사천시 사천읍 평화길 45" },
  { SCHUL_NM: "삼가초등학교", JU_ORG_NM: "경상남도합천교육지원청", ORG_RDNMA: "경상남도 합천군 삼가면 삼가중앙길 26" },
  { SCHUL_NM: "서울신상초등학교", JU_ORG_NM: "서울특별시강남서초교육지원청", ORG_RDNMA: "서울특별시 강남구 신상로 15" },
  { SCHUL_NM: "강북초등학교", JU_ORG_NM: "대구광역시강북교육청", ORG_RDNMA: "대구광역시 북구 학남로 15" },
];

export const filterLocal = (query: string) =>
  LOCAL_PRIMARY_SCHOOL_DB.filter(s =>
    s.SCHUL_NM.includes(query) || query.includes(s.SCHUL_NM.replace("초등학교", ""))
  ).map(s => ({ ...s }));
