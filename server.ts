import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// 로컬 백업용 한국 초등학교 데이터베이스 (공공 데이터 기반 오프라인/지연 방지용 덤프)
interface MockSchool {
  SCHUL_NM: string;
  JU_ORG_NM: string;
  ORG_RDNMA: string;
}

const LOCAL_PRIMARY_SCHOOL_DB: MockSchool[] = [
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

const filterLocal = (query: string) =>
  LOCAL_PRIMARY_SCHOOL_DB.filter(s =>
    s.SCHUL_NM.includes(query) || query.includes(s.SCHUL_NM.replace("초등학교", ""))
  ).map(s => ({ ...s }));

// 동일 검색어 반복 호출 방지용 메모리 캐시 (6시간)
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const NEIS_TIMEOUT_MS = 5000;
const searchCache = new Map<string, { at: number; rows: any[] }>();

app.get("/api/school-search", async (req, res) => {
  const schoolNameParam = req.query.schoolName;
  if (!schoolNameParam || typeof schoolNameParam !== "string") {
    res.status(400).json({ error: "schoolName parameter is required and must be a string." });
    return;
  }

  const cleanQueryName = schoolNameParam.trim().slice(0, 50).replace(/(초등학교|초교|초|학교)$/, "");
  if (!cleanQueryName) {
    res.json({ row: [] });
    return;
  }

  const cached = searchCache.get(cleanQueryName);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    res.json({ row: cached.rows, cached: true });
    return;
  }

  const localFiltered = filterLocal(cleanQueryName);

  try {
    const neisKey = process.env.NEIS_API_KEY || "";
    const params = new URLSearchParams({ Type: "json", pIndex: "1", pSize: "100", SCHUL_NM: cleanQueryName });
    if (neisKey) params.set("KEY", neisKey);
    // 초등학교 이름으로 검색한 경우 학교종류를 초등학교로 한정 (동명 중·고등학교 혼입 방지)
    if (/(초등학교|초교|초)$/.test(schoolNameParam.trim())) params.set("SCHUL_KND_SC_NM", "초등학교");

    // API 키가 로그에 남지 않도록 검색어만 기록
    console.log(`[NEIS FETCH] Query: ${cleanQueryName}`);
    const fetchResponse = await fetch(`https://open.neis.go.kr/hub/schoolInfo?${params}`, {
      signal: AbortSignal.timeout(NEIS_TIMEOUT_MS),
    });
    if (!fetchResponse.ok) {
      throw new Error(`NEIS API responded with status ${fetchResponse.status}`);
    }

    const data: any = await fetchResponse.json();
    const rows: any[] = data?.schoolInfo?.[1]?.row ?? [];

    // 로컬 백업 병합 (학교명+주소가 같은 항목만 중복으로 간주 — 동명이교는 모두 유지)
    const combined = [...rows];
    for (const localItem of localFiltered) {
      const dup = combined.some(r => r.SCHUL_NM === localItem.SCHUL_NM &&
        (r.ORG_RDNMA === localItem.ORG_RDNMA || r.JU_ORG_NM === localItem.JU_ORG_NM));
      if (!dup) combined.push({ ...localItem, LCTN_SC_NM: "" });
    }

    searchCache.set(cleanQueryName, { at: Date.now(), rows: combined });
    res.json({ row: combined });
  } catch (error: any) {
    console.error(`[NEIS API ERROR] Fallback to local DB for: ${cleanQueryName}`, error?.message || error);
    // 장애 응답은 캐시하지 않음 (다음 요청에서 재시도)
    res.json({ row: localFiltered, warning: "Offline backup database is used." });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server is running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
