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
  { SCHUL_NM: "진해초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 진해구여좌북로 54" },
  { SCHUL_NM: "웅천초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 진해구 웅천동로 115" },
  { SCHUL_NM: "경화초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 진해구 병원로 54" },
  { SCHUL_NM: "도계초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 의창구 도계로 90" },
  { SCHUL_NM: "석동초등학교", JU_ORG_NM: "경상남도창원교육지원청", ORG_RDNMA: "경상남도 창원시 진해구 돌리로30번길 15" },

  // 전남/충남/서울 외곽 학교들
  { SCHUL_NM: "사천초등학교", JU_ORG_NM: "경상남도사천교육지원청", ORG_RDNMA: "경상남도 사천시 사천읍 평화길 45" },
  { SCHUL_NM: "삼가초등학교", JU_ORG_NM: "경상남도합천교육지원청", ORG_RDNMA: "경상남도 합천군 삼가면 삼가중앙길 26" },
  { SCHUL_NM: "서울신상초등학교", JU_ORG_NM: "서울특별시강남서초교육지원청", ORG_RDNMA: "서울특별시 강남구 신상로 15" },
  { SCHUL_NM: "강북초등학교", JU_ORG_NM: "대구광역시강북교육청", ORG_RDNMA: "대구광역시 북구 학남로 15" },
];

app.get("/api/school-search", async (req, res) => {
  const schoolNameParam = req.query.schoolName;
  if (!schoolNameParam || typeof schoolNameParam !== "string") {
    res.status(400).json({ error: "schoolName parameter is required and must be a string." });
    return;
  }

  const cleanQueryName = schoolNameParam.trim().replace(/(초등학교|초교|초|학교)$/, "");
  if (!cleanQueryName) {
    res.json({ row: [] });
    return;
  }

  try {
    const neisKey = process.env.NEIS_API_KEY || "";
    const neisUrl = `https://open.neis.go.kr/hub/schoolInfo?Type=json&pIndex=1&pSize=100&SCHUL_NM=${encodeURIComponent(cleanQueryName)}${neisKey ? `&KEY=${neisKey}` : ""}`;

    console.log(`[NEIS FETCH] Query: ${cleanQueryName}, URL: ${neisUrl}`);
    const fetchResponse = await fetch(neisUrl);

    if (!fetchResponse.ok) {
      throw new Error(`NEIS API responded with status ${fetchResponse.status}`);
    }

    const data: any = await fetchResponse.json();
    console.log(`[NEIS FETCH RESPONSE] Received data keys:`, Object.keys(data));

    let rows: any[] = [];
    if (data.schoolInfo && data.schoolInfo[1] && data.schoolInfo[1].row) {
      rows = data.schoolInfo[1].row;
    }

    // 로컬 데이터 필터링하여 매칭되는 항목 백업 병합 (전국망 호출 장애 대비 및 동명이교 기여)
    const localFiltered = LOCAL_PRIMARY_SCHOOL_DB.filter(s => 
      s.SCHUL_NM.includes(cleanQueryName) || cleanQueryName.includes(s.SCHUL_NM.replace("초등학교", ""))
    ).map(s => ({
      SCHUL_NM: s.SCHUL_NM,
      JU_ORG_NM: s.JU_ORG_NM,
      ORG_RDNMA: s.ORG_RDNMA,
    }));

    // 중복 제거 결합 (학교명과 도로명 주소 기준)
    const combined = [...rows];
    localFiltered.forEach(localItem => {
      const isAlreadyIncluded = combined.some(r => r.SCHUL_NM === localItem.SCHUL_NM || r.ORG_RDNMA === localItem.ORG_RDNMA);
      if (!isAlreadyIncluded) {
        combined.push({
          SCHUL_NM: localItem.SCHUL_NM,
          JU_ORG_NM: localItem.JU_ORG_NM,
          ORG_RDNMA: localItem.ORG_RDNMA,
          LCTN_SC_NM: "", // optional
        });
      }
    });

    res.json({ row: combined });
  } catch (error: any) {
    console.error(`[NEIS API ERROR] Fallback to local DB for: ${cleanQueryName}`, error);
    // API 장애 시 로컬 DB 필터링 결과 제공하여 안정성 극대화
    const localFiltered = LOCAL_PRIMARY_SCHOOL_DB.filter(s => 
      s.SCHUL_NM.includes(cleanQueryName) || cleanQueryName.includes(s.SCHUL_NM.replace("초등학교", ""))
    ).map(s => ({
      SCHUL_NM: s.SCHUL_NM,
      JU_ORG_NM: s.JU_ORG_NM,
      ORG_RDNMA: s.ORG_RDNMA,
    }));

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
