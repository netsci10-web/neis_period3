import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// 로컬 백업용 학교 DB (브라우저 전용 배포에서도 같이 쓰도록 공용 모듈로 분리)
import { filterLocal } from "./src/utils/localSchoolDb";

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
