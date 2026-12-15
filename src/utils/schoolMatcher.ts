import { RawAppointmentRecord, SchoolApiInfo } from '../types';
import { classifyDistrictByAddress } from './careerCalc';
import { filterLocal } from './localSchoolDb';

/** GitHub Pages 같은 정적 배포에서는 /api 서버가 없으므로 브라우저에서 직접 조회 */
const STATIC_BUILD = import.meta.env.VITE_STATIC_BUILD === 'true';

async function searchViaServer(name: string, signal?: AbortSignal): Promise<any[] | null> {
  if (STATIC_BUILD) return null;
  try {
    const res = await fetch(`/api/school-search?schoolName=${encodeURIComponent(name)}`, { signal });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return null;
    return (await res.json()).row || [];
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    return null;
  }
}

async function searchDirect(name: string, signal?: AbortSignal): Promise<any[]> {
  const raw = name.trim().slice(0, 50);
  const clean = raw.replace(/(초등학교|초교|초|학교)$/, '');
  if (!clean) return [];
  const local = filterLocal(clean);
  try {
    const params = new URLSearchParams({ Type: 'json', pIndex: '1', pSize: '100', SCHUL_NM: clean });
    if (/(초등학교|초교|초)$/.test(raw)) params.set('SCHUL_KND_SC_NM', '초등학교');
    const res = await fetch(`https://open.neis.go.kr/hub/schoolInfo?${params}`, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows: any[] = (await res.json())?.schoolInfo?.[1]?.row ?? [];
    const combined = [...rows];
    for (const l of local) {
      const dup = combined.some(r => r.SCHUL_NM === l.SCHUL_NM && (r.ORG_RDNMA === l.ORG_RDNMA || r.JU_ORG_NM === l.JU_ORG_NM));
      if (!dup) combined.push({ ...l, LCTN_SC_NM: '' });
    }
    return combined;
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    return local; // 나이스 Open API에 닿지 못하면 내장 백업 DB 사용
  }
}

const REGION_HINTS = [
  '의령', '함안', '창원', '마산', '진해', '진주', '김해', '통영', '사천', '밀양',
  '거제', '양산', '창녕', '고성', '남해', '하동', '산청', '함양', '거창', '합천',
];
const STOP_WORDS = new Set(['초등학교', '중학교', '고등학교', '유치원', '교육청', '교육지원청']);

/** 동명이교 중 발령 기록과 가장 잘 맞는 학교 선택 */
function pickBestMatch(name: string, rows: any[], records: RawAppointmentRecord[]): any {
  // 학교명이 포함된 발령 기록의 단서(지역명·2글자 이상 단어)를 한 번만 추출
  const related = records.filter(r => r.appointmentDetails.includes(name));
  const regionHits = REGION_HINTS.filter(region => related.some(r => r.appointmentDetails.includes(region)));
  const words = related.flatMap(r =>
    r.appointmentDetails.split(/[^가-힣a-zA-Z0-9]/).filter(w => w.length >= 2 && !STOP_WORDS.has(w)));

  let best = rows[0];
  let maxScore = -1;
  for (const row of rows) {
    const nm = row.SCHUL_NM || '';
    const hay = `${row.JU_ORG_NM || ''} ${row.ORG_RDNMA || row.ORG_ADRES || ''}`;
    let score = nm === name ? 50 : 0;
    for (const region of regionHits) if (hay.includes(region)) score += 100;
    for (const w of words) if (hay.includes(w)) score += 20;
    if (score > maxScore) {
      maxScore = score;
      best = row;
    }
  }
  return best;
}

const failure = (name: string, jurisdiction: string, roadAddress: string): SchoolApiInfo => ({
  schoolName: name,
  jurisdiction,
  roadAddress,
  districtClassification: '조회실패',
  matchedFromApi: false,
  searchMethod: 'API',
});

/** 학교명 1건 조회 → SchoolApiInfo (실패 시에도 항상 값을 반환) */
export async function resolveSchool(
  name: string,
  records: RawAppointmentRecord[],
  signal?: AbortSignal,
): Promise<SchoolApiInfo> {
  try {
    const rows: any[] = (await searchViaServer(name, signal)) ?? (await searchDirect(name, signal));
    if (rows.length === 0) return failure(name, '정보 없음', '도로명주소가 등록되지 않았습니다.');

    const best = pickBestMatch(name, rows, records);
    const road = best.ORG_RDNMA || best.ORG_ADRES || '주소 미상';
    const address = best.ORG_RDNDA ? `${road} ${best.ORG_RDNDA}` : road;
    return {
      schoolName: best.SCHUL_NM || name,
      jurisdiction: best.JU_ORG_NM || '관할 교육청 미상',
      roadAddress: address,
      districtClassification: classifyDistrictByAddress(address, best.SCHUL_NM),
      matchedFromApi: true,
      searchMethod: 'API',
    };
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    console.error(`학교 조회 실패: ${name}`, e);
    return failure(name, '네트워크 분석 실패', '주소지 탐지에 실패했습니다.');
  }
}

/** 동시 요청 수를 제한한 병렬 처리 (기존: 학교 수만큼 순차 대기) */
export async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
