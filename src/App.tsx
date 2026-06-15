import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  FileUp, 
  Sparkles, 
  MapPin, 
  CalendarDays, 
  Info, 
  Trash2, 
  RotateCcw, 
  ChevronRight, 
  Activity,
  Award,
  AlertCircle,
  HelpCircle,
  Clock,
  ExternalLink,
  BookOpen,
  Edit2,
  CheckCircle,
  XCircle,
  Grid,
  Building,
  Ban,
  Play,
  Check,
  SlidersHorizontal
} from 'lucide-react';

import { RawAppointmentRecord, ProcessedPeriod, SchoolApiInfo } from './types';
import { 
  extendAndProcessPeriods, 
  splitSpanningPeriods, 
  synchronizePhases, 
  calculateCombinedService, 
  classifyDistrictByAddress 
} from './utils/careerCalc';
import { parseNeisExcel } from './utils/excelParser';
import { SAMPLE_CASES } from './utils/sampleData';

const getDistrictColorClass = (dist: string) => {
  if (dist.includes('마산')) {
    return 'bg-emerald-50 text-emerald-750 border border-emerald-200';
  } else if (dist.includes('진해')) {
    return 'bg-amber-50 text-amber-700 border border-amber-200';
  } else if (dist.includes('창원')) {
    return 'bg-indigo-50 text-indigo-750 border border-indigo-200';
  } else if (dist.includes('의령')) {
    return 'bg-sky-50 text-sky-700 border border-sky-200';
  } else if (dist.includes('함안')) {
    return 'bg-teal-50 text-teal-700 border border-teal-200';
  } else if (dist.includes('진주')) {
    return 'bg-orange-50 text-orange-700 border border-orange-200';
  } else if (dist.includes('김해')) {
    return 'bg-purple-50 text-purple-705 border border-purple-200';
  } else if (dist.includes('사천')) {
    return 'bg-cyan-50 text-cyan-705 border border-cyan-200';
  } else {
    return 'bg-slate-50 text-slate-700 border border-slate-200';
  }
};

const getAppointmentTypeColorClass = (type: string, isExcluded = false) => {
  if (isExcluded) {
    return 'bg-red-50 text-red-600 border border-red-200';
  }
  if (type.includes('교육청내') || type.includes('부처내') || type.includes('관내')) {
    return 'bg-orange-50 text-orange-700 border border-orange-200';
  }
  if (type.includes('교육청간') || type.includes('부처간') || type.includes('관외') || type.includes('시도간') || type.includes('교류')) {
    return 'bg-red-50 text-red-600 border border-red-200';
  }
  if (type.includes('보직') || type.includes('담임')) {
    return 'bg-yellow-50 text-yellow-800 border border-yellow-200';
  }
  if (type.includes('파견')) {
    return 'bg-blue-50 text-blue-700 border border-blue-200';
  }
  if (type.includes('휴직')) {
    return 'bg-[#F2ECE7] text-[#785C4F] border border-[#D2C5BD]';
  }
  if (type.includes('신규')) {
    return 'bg-violet-50 text-violet-700 border border-violet-200/80';
  }
  if (type.includes('전보') || type.includes('전입')) {
    return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
  }
  if (type.includes('복직')) {
    return 'bg-sky-50 text-sky-700 border border-sky-200';
  }
  if (type.includes('승진')) {
    return 'bg-fuchsia-50 text-fuchsia-700 border border-fuchsia-200';
  }
  return 'bg-slate-50 text-slate-700 border border-slate-150';
};

/**
 * Elementary School Teacher Career Analyzer (초등학교 교사 실근무경력 분석기)
 */
export default function App() {
  // 기준일: 기본값 2026-06-14 (사용자 메타데이터 시점과 대응)
  const [referenceDate, setReferenceDate] = useState('2026-06-14');
  const [records, setRecords] = useState<RawAppointmentRecord[]>([]);
  const [schoolApiMap, setSchoolApiMap] = useState<Record<string, SchoolApiInfo>>({});
  const [error, setError] = useState<string | null>(null);

  // 업로드 및 Stage 관리 상태
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [stagedSampleIndex, setStagedSampleIndex] = useState<number | null>(null);
  const [stagedFileName, setStagedFileName] = useState<string | null>(null);
  const [isAnalyzed, setIsAnalyzed] = useState(false);
  
  // UI 상태 관리
  const [isDragging, setIsDragging] = useState(false);
  const [isFetchingSchools, setIsFetchingSchools] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'regional' | 'timeline' | 'schools'>('regional');
  const [activeDetailId, setActiveDetailId] = useState<string | null>(null);
  const [caseDescription, setCaseDescription] = useState<string | null>(null);

  // 현재 활성화 및 편집용 도로명 주소/지역 임시 보존 처리
  const [editingSchoolName, setEditingSchoolName] = useState<string | null>(null);
  const [editAddress, setEditAddress] = useState('');
  const [editDistrict, setEditDistrict] = useState<SchoolApiInfo['districtClassification']>('기타');

  // 분석 시 휴직, 파견 제외 설정값
  const [excludeLeave, setExcludeLeave] = useState(false);
  const [excludeDispatch, setExcludeDispatch] = useState(true);
  const [overviewSortOrder, setOverviewSortOrder] = useState<'desc' | 'asc'>('desc');
  const [regionalSortOrder, setRegionalSortOrder] = useState<'asc' | 'desc'>('asc');

  // 1. 발령 데이터에서 고유 학교명 추출
  const uniqueSchoolNames = useMemo(() => {
    if (records.length === 0) return [];
    // extendAndProcessPeriods를 호출하여 보정된 schoolName 기반으로 고유 학교 목록 추출
    const extendedList = extendAndProcessPeriods(records, referenceDate, { excludeLeave, excludeDispatch });
    const list = new Set<string>();
    extendedList.forEach(p => {
      list.add(p.schoolName);
    });
    return Array.from(list);
  }, [records, referenceDate, excludeLeave, excludeDispatch]);

  // 2. 새로운 고유 학교명이 탐색될 시, NEIS API 서버에 동기화 요청
  useEffect(() => {
    if (uniqueSchoolNames.length === 0) return;

    const fetchUnresolvedSchools = async () => {
      const updatedMap = { ...schoolApiMap };
      let updatedAny = false;
      setIsFetchingSchools(true);

      for (const name of uniqueSchoolNames) {
        if (updatedMap[name]) continue; // 이미 분석 정보 축적됨

        try {
          console.log(`[CLIENT FETCH] Searching: ${name}`);
          const res = await fetch(`/api/school-search?schoolName=${encodeURIComponent(name)}`);
          if (!res.ok) throw new Error("API call failed");
          
          const rawData = await res.json();
          const rows = rawData.row || [];

          if (rows.length > 0) {
            // "동명이교 매칭 알고리즘" 작동
            // 임용사항 및 교육청명을 매치하기 위해 적절히 가점 계산
            let bestMatch = rows[0];
            let maxScore = -1;

            rows.forEach((apiRow: any) => {
              let score = 0;
              const apiSchulNm = apiRow.SCHUL_NM || "";
              const apiJuOrgNm = apiRow.JU_ORG_NM || "";
              const apiAddress = apiRow.ORG_RDNMA || apiRow.ORG_ADRES || "";

              // 학교명이 완벽히 일치하면 가산수치 부여
              if (apiSchulNm === name) {
                score += 50;
              }

              // 이 학교명에 매칭되는 발령 기록들을 기준으로 관할교육지원청/주소지 일치수준 평가
              const matchingRecords = records.filter(vRecord => vRecord.appointmentDetails.includes(name));
              matchingRecords.forEach(vRecord => {
                const details = vRecord.appointmentDetails;
                
                // 1. 세부 사항에 기재된 키워드가 관할청이나 주소지에 포함되는지 점검 (예: "의령", "창원", "마산", "진해", "사천")
                const regions = ["의령", "함안", "창원", "마산", "진해", "진주", "김해", "통영", "사천", "밀양", "거제", "양산", "창녕", "고성", "남해", "하동", "산청", "함양", "거창", "합천"];
                regions.forEach(region => {
                  if (details.includes(region)) {
                    if (apiJuOrgNm.includes(region) || apiAddress.includes(region)) {
                      score += 100; // 큰 점수 부여하여 지역 매칭 강제화!
                    }
                  }
                });
                
                // 2. 일반적인 2글자 이상 부분 자모 일치 검출
                const words = details.split(/[^가-힣a-zA-Z0-9]/).filter(w => w.length >= 2);
                words.forEach(word => {
                  if (word !== "초등학교" && word !== "중학교" && word !== "고등학교" && word !== "유치원" && word !== "교육청" && word !== "교육지원청") {
                    if (apiJuOrgNm.includes(word) || apiAddress.includes(word)) {
                      score += 20;
                    }
                  }
                });
              });

              if (score > maxScore) {
                maxScore = score;
                bestMatch = apiRow;
              }
            });

            const resolvedAddress = bestMatch.ORG_RDNMA || bestMatch.ORG_ADRES || "주소 미상";
            const resolvedDetail = bestMatch.ORG_RDNDA || "";
            const combinedAddress = resolvedDetail ? `${resolvedAddress} ${resolvedDetail}` : resolvedAddress;
            const resolvedOffice = bestMatch.JU_ORG_NM || "관할 교육청 미상";
            const district = classifyDistrictByAddress(combinedAddress, bestMatch.SCHUL_NM);

            updatedMap[name] = {
              schoolName: bestMatch.SCHUL_NM || name,
              jurisdiction: resolvedOffice,
              roadAddress: combinedAddress,
              districtClassification: district,
              matchedFromApi: true,
              searchMethod: 'API'
            };
          } else {
            // API 결과 부재 시 조회실패로 처리 (구역동기화 대상 등극)
            updatedMap[name] = {
              schoolName: name,
              jurisdiction: "정보 없음",
              roadAddress: "도로명주소가 등록되지 않았습니다.",
              districtClassification: '조회실패',
              matchedFromApi: false,
              searchMethod: 'API'
            };
          }
          updatedAny = true;
        } catch (e) {
          console.error(`실제 학교 조회 과정 중 백엔드 타임아웃 또는 미접속 수동 조율: ${name}`, e);
          // 오프라인/통신두절 시 조회실패 처리
          updatedMap[name] = {
            schoolName: name,
            jurisdiction: "네트워크 분석 실패",
            roadAddress: "주소지 탐지에 실패했습니다.",
            districtClassification: '조회실패',
            matchedFromApi: false,
            searchMethod: 'API'
          };
          updatedAny = true;
        }
      }

      if (updatedAny) {
        setSchoolApiMap(updatedMap);
      }
      setIsFetchingSchools(false);
    };

    fetchUnresolvedSchools();
  }, [uniqueSchoolNames, schoolApiMap, records]);

  // 3. 5대 핵심 알고리즘 체인 구동 연산 (useMemo 활용하여 최고속 실시간 반응 설계)
  const analyticChain = useMemo(() => {
    if (records.length === 0) {
      return {
        processedPeriods: [] as ProcessedPeriod[],
        totalCombined: { years: 0, months: 0, days: 0 },
        masanCombined: { years: 0, months: 0, days: 0 },
        changwonCombined: { years: 0, months: 0, days: 0 },
        jinhaeCombined: { years: 0, months: 0, days: 0 },
        excludedCombined: { years: 0, months: 0, days: 0 }
      };
    }

    // [알고리즘 2] 명시적 종료일 없는 발령의 스마트 기간 연장 & 정렬
    const extendedList = extendAndProcessPeriods(records, referenceDate, { excludeLeave, excludeDispatch });

    // [알고리즘 4] 2010.09.01 이전/이후 고시 행정구역 2분할 쪼개기
    const splitSpansList = splitSpanningPeriods(extendedList);

    // [알고리즘 3 및 5 연계] 관내 이동 구간 '지역 동기화 (연대 책임)' 분석 작동
    const finalPeriods = synchronizePhases(splitSpansList, schoolApiMap);

    // 실근무 및 각 지역별 종합 경력 연산 단행
    const totalCombined = calculateCombinedService(finalPeriods);
    
    const masanCombined = calculateCombinedService(finalPeriods.filter(p => !p.isExcluded && (p.district === '마산' || p.district === '창원(마산)')));
    const changwonCombined = calculateCombinedService(finalPeriods.filter(p => !p.isExcluded && (p.district === '창원' || p.district === '창원(창원)')));
    const jinhaeCombined = calculateCombinedService(finalPeriods.filter(p => !p.isExcluded && (p.district === '진해' || p.district === '창원(진해)')));
    
    // 제외경력(휴직 등) 합계 연산
    const excludedPeriods = finalPeriods.filter(p => p.isExcluded).map(p => ({ ...p, isExcluded: false })); // 계산을 위해 임시 false화
    const excludedCombined = calculateCombinedService(excludedPeriods);

    return {
      processedPeriods: finalPeriods,
      totalCombined,
      masanCombined,
      changwonCombined,
      jinhaeCombined,
      excludedCombined
    };
  }, [records, referenceDate, schoolApiMap, excludeLeave, excludeDispatch]);

  // 정렬 기준을 적용한 임용 리스트 가공
  const sortedDisplayPeriods = useMemo(() => {
    const list = [...analyticChain.processedPeriods];
    if (overviewSortOrder === 'desc') {
      list.sort((a, b) => b.startDate.localeCompare(a.startDate)); // 최신순 (desc)
    } else {
      list.sort((a, b) => a.startDate.localeCompare(b.startDate)); // 과거순 (asc)
    }
    return list;
  }, [analyticChain.processedPeriods, overviewSortOrder]);

  // 지역교육청이름(기간)으로 분리하는 데이터 가공용 useMemo
  const regionalGroupedPeriods = useMemo(() => {
    if (analyticChain.processedPeriods.length === 0) return [];
    
    const sorted = [...analyticChain.processedPeriods].sort((a, b) => a.startDate.localeCompare(b.startDate));
    
    interface RegionalGroup {
      district: string;
      officeName: string;
      startDate: string;
      endDate: string;
      years: number;
      months: number;
      days: number;
      schoolNames: string[];
      periods: ProcessedPeriod[];
    }
    
    const groups: RegionalGroup[] = [];
    
    sorted.forEach(p => {
      if (p.isExcluded) return;
      
      let officeName = "기타교육청";
      const isPost2010 = p.startDate >= "2010-09-01";
      const dist = p.district;
      
      if (dist === '마산' || dist === '창원(마산)') {
        officeName = !isPost2010 ? "경상남도마산교육청" : "경상남도창원교육지원청(마산)";
      } else if (dist === '창원' || dist === '창원(창원)') {
        officeName = !isPost2010 ? "경상남도창원교육청" : "경상남도창원교육지원청(창원)";
      } else if (dist === '진해' || dist === '창원(진해)') {
        officeName = !isPost2010 ? "경상남도진해교육청" : "경상남도창원교육지원청(진해)";
      } else {
        let rawJu = p.jurisdiction || "";
        if (rawJu) {
          if (!rawJu.startsWith("경상남도") && (rawJu.includes("의령") || rawJu.includes("사천") || rawJu.includes("함안") || rawJu.includes("진주"))) {
            rawJu = "경상남도" + rawJu;
          }
          officeName = rawJu;
        } else {
          officeName = `경상남도${dist}교육${isPost2010 ? '지원' : ''}청`;
        }
      }
      
      const lastGroup = groups[groups.length - 1];
      
      if (lastGroup && lastGroup.officeName === officeName) {
        if (p.endDate > lastGroup.endDate) {
          lastGroup.endDate = p.endDate;
        }
        if (p.startDate < lastGroup.startDate) {
          lastGroup.startDate = p.startDate;
        }
        if (!lastGroup.schoolNames.includes(p.schoolName)) {
          lastGroup.schoolNames.push(p.schoolName);
        }
      } else {
        groups.push({
          district: p.district,
          officeName,
          startDate: p.startDate,
          endDate: p.endDate,
          years: 0,
          months: 0,
          days: 0,
          schoolNames: [p.schoolName],
          periods: []
        });
      }
    });
    
    groups.forEach(g => {
      const matchingPeriods = sorted.filter(p => 
        !p.isExcluded &&
        p.startDate >= g.startDate &&
        p.endDate <= g.endDate && 
        p.district === g.district
      );
      const combined = calculateCombinedService(matchingPeriods);
      g.years = combined.years;
      g.months = combined.months;
      g.days = combined.days;

      // 해당 교육청 및 기간 범위에 포함되는 전체 임용사항 수집
      const matchingAll = sorted.filter(p => 
        p.startDate >= g.startDate &&
        p.endDate <= g.endDate && 
        p.district === g.district
      );
      // Sort regional details based on regionalSortOrder state (desc: latest first, asc: oldest first)
      if (regionalSortOrder === 'desc') {
        matchingAll.sort((a, b) => b.startDate.localeCompare(a.startDate));
      } else {
        matchingAll.sort((a, b) => a.startDate.localeCompare(b.startDate));
      }
      g.periods = matchingAll;
    });
    
    // Sort regional groups based on regionalSortOrder state
    if (regionalSortOrder === 'desc') {
      groups.sort((a, b) => b.startDate.localeCompare(a.startDate)); // 최신순 (최근 발령순)
    } else {
      groups.sort((a, b) => a.startDate.localeCompare(b.startDate)); // 과거순 (최초 발령순)
    }
    
    return groups;
  }, [analyticChain.processedPeriods, regionalSortOrder]);

  // 첫 발령이후 각 교육청별 근무경력을 순서대로 나타내기 위한 useMemo
  const chronologicalOffices = useMemo(() => {
    if (analyticChain.processedPeriods.length === 0) return [];
    
    // 임시로 각 period 마다 교육청 이름(officeName) 계산
    const periodsWithOffice = analyticChain.processedPeriods.map(p => {
      let officeName = "기타교육청";
      const isPost2010 = p.startDate >= "2010-09-01";
      const dist = p.district;
      
      if (dist === '마산' || dist === '창원(마산)') {
        officeName = !isPost2010 ? "경상남도마산교육청" : "경상남도창원교육지원청(마산)";
      } else if (dist === '창원' || dist === '창원(창원)') {
        officeName = !isPost2010 ? "경상남도창원교육청" : "경상남도창원교육지원청(창원)";
      } else if (dist === '진해' || dist === '창원(진해)') {
        officeName = !isPost2010 ? "경상남도진해교육청" : "경상남도창원교육지원청(진해)";
      } else {
        let rawJu = p.jurisdiction || "";
        if (rawJu) {
          if (!rawJu.startsWith("경상남도") && (rawJu.includes("의령") || rawJu.includes("사천") || rawJu.includes("함안") || rawJu.includes("진주") || rawJu.includes("김해") || rawJu.includes("창녕"))) {
            rawJu = "경상남도" + rawJu;
          }
          officeName = rawJu;
        } else {
          officeName = `경상남도${dist}교육${isPost2010 ? '지원' : ''}청`;
        }
      }
      return { ...p, officeName };
    });

    const firstDates: Record<string, string> = {};
    periodsWithOffice.forEach(p => {
      if (p.isExcluded) return;
      const office = p.officeName;
      if (!firstDates[office] || p.startDate < firstDates[office]) {
        firstDates[office] = p.startDate;
      }
    });

    const sortedOffices = Object.keys(firstDates).sort((a, b) => {
      return regionalSortOrder === 'desc'
        ? firstDates[b].localeCompare(firstDates[a])
        : firstDates[a].localeCompare(firstDates[b]);
    });

    return sortedOffices.map(office => {
      const pForOffice = periodsWithOffice.filter(p => !p.isExcluded && p.officeName === office);
      const combined = calculateCombinedService(pForOffice);
      const dates = pForOffice.map(p => p.startDate);
      const minDate = dates.length > 0 ? dates.reduce((min, d) => d < min ? d : min, dates[0]) : "";
      const schools = Array.from(new Set(pForOffice.map(p => p.schoolName)));

      return {
        officeName: office,
        combined,
        minDate,
        schools
      };
    });
  }, [analyticChain.processedPeriods, regionalSortOrder]);

  // 4. 드롭 핸들러 구축 (Staging 처리)
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    setError(null);

    const files = e.dataTransfer.files;
    if (files.length > 0) {
      const file = files[0];
      setStagedFile(file);
      setStagedSampleIndex(null);
      setStagedFileName(file.name);
      setIsAnalyzed(false); // 분석 결과 제거 (새로운 파일 업로드 시)
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      setStagedFile(file);
      setStagedSampleIndex(null);
      setStagedFileName(file.name);
      setIsAnalyzed(false); // 분석 결과 제거 (새로운 파일 업로드 시)
    }
  };

  // 내장용 샘플 데이터 스테이징 처리
  const loadSample = (index: number) => {
    setError(null);
    setStagedSampleIndex(index);
    setStagedFile(null);
    const demo = SAMPLE_CASES[index];
    setStagedFileName(`[시뮬레이션 전용] ${demo.title}`);
    setIsAnalyzed(false); // 분석 버튼 누를 때까지 미분석 상태 유지
  };

  // 나이스 데이터 실제 분석 및 적용 기점 (분석 실행 버튼 트리거)
  const handleAnalyze = async () => {
    setError(null);
    if (!stagedFile && stagedSampleIndex === null) {
      setError("분석을 시작하기 위해 먼저 나이스 임용발령 엑셀 문서를 업로드하거나 시뮬레이션 샘플을 선택해 주세요.");
      return;
    }

    setIsFetchingSchools(true);
    try {
      if (stagedFile) {
        const reader = new FileReader();
        reader.onload = (evt) => {
          try {
            if (!evt.target || !evt.target.result) {
              setIsFetchingSchools(false);
              return;
            }
            const arrayBuffer = evt.target.result as ArrayBuffer;
            const parsed = parseNeisExcel(arrayBuffer);
            
            if (parsed.length === 0) {
              setError("인사기록 카드 데이터 구조를 감지하지 못했습니다. 올바른 임용발령 전체 엑셀 파일인지 확인해 주세요.");
              setIsFetchingSchools(false);
            } else {
              setRecords(parsed);
              setIsAnalyzed(true);
              setCaseDescription(null);
              setActiveTab('regional');
              setIsFetchingSchools(false);
            }
          } catch (err: any) {
            setError(`파일 해석 중 예외 발생: ${err.message || err}`);
            setIsFetchingSchools(false);
          }
        };
        reader.readAsArrayBuffer(stagedFile);
      } else if (stagedSampleIndex !== null) {
        const demo = SAMPLE_CASES[stagedSampleIndex];
        setRecords(demo.records);
        setReferenceDate(demo.referenceDate);
        setCaseDescription(demo.description);
        setIsAnalyzed(true);
        setActiveTab('regional');
        setIsFetchingSchools(false);
      }
    } catch (e: any) {
      setError(`분석 과정 중 돌발 오류 발생: ${e.message}`);
      setIsFetchingSchools(false);
    }
  };

  // 학교 정보 수동 편집 모달 및 상태 열기
  const startEditSchool = (name: string) => {
    const existing = schoolApiMap[name];
    setEditingSchoolName(name);
    setEditAddress(existing ? existing.roadAddress : '');
    setEditDistrict(existing ? (existing.districtClassification === '조회실패' ? '기타' : existing.districtClassification) : '기타');
  };

  // 수동 편집 저장
  const saveSchoolEdit = () => {
    if (!editingSchoolName) return;
    
    setSchoolApiMap(prev => ({
      ...prev,
      [editingSchoolName]: {
        schoolName: editingSchoolName,
        jurisdiction: prev[editingSchoolName]?.jurisdiction || "수동 지정 교육청",
        roadAddress: editAddress,
        districtClassification: editDistrict,
        matchedFromApi: true,
        searchMethod: '수동'
      }
    }));
    
    setEditingSchoolName(null);
  };

  // 재확인 및 초기화
  const handleReset = () => {
    setRecords([]);
    setStagedFile(null);
    setStagedSampleIndex(null);
    setStagedFileName(null);
    setIsAnalyzed(false);
    setSchoolApiMap({});
    setError(null);
    setCaseDescription(null);
    setActiveTab('regional');
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col antialiased selection:bg-indigo-500 selection:text-white" id="main_root">
      {/* 최고수준 헤더 바 */}
      <header className="border-b border-slate-200 bg-white/75 backdrop-blur-md sticky top-0 z-40 px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4" id="header_container">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-600 rounded-xl text-white shadow-md shadow-indigo-600/10">
            <Award className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <h1 className="text-xl font-display font-semibold tracking-tight text-slate-950 flex items-center gap-2">
              초등학교 교사 실근무경력 분석기
              <span className="text-xs bg-slate-100 border border-slate-200 text-slate-500 px-2 py-0.5 rounded-full font-mono font-medium">NEIS v3.5-flash</span>
            </h1>
            <p className="text-xs text-slate-500">나이스 임용발령 엑셀 기반 역산법 경력 산출 장치 (민법 제160조 관공서 계산준칙 완벽 대응)</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-indigo-50/50 border border-indigo-100 rounded-xl px-4 py-2" id="ref_date_section">
            <CalendarDays className="w-5 h-5 text-indigo-600" />
            <label className="text-sm font-semibold text-slate-700 whitespace-nowrap">기준일자:</label>
            <input 
              type="date" 
              value={referenceDate}
              onChange={(e) => setReferenceDate(e.target.value)}
              className="bg-white text-sm border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-600 rounded px-2 py-1 text-slate-800 font-mono"
            />
          </div>
          {records.length > 0 && (
            <button 
              onClick={handleReset}
              className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition"
              title="데이터 초기화"
              id="reset_btn"
            >
              <RotateCcw className="w-5 h-5" />
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 lg:p-8 flex flex-col gap-6" id="main_content">
        {/* 통합 업로드 및 분석 허브 패널 (제목 바로 밑 지점 배치) */}
        <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-sm flex flex-col gap-2.5 animate-fadeIn" id="analysis_hub_container">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-slate-100 pb-1.5">
            <div className="flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-indigo-600 animate-pulse" />
              <h2 className="text-sm font-bold text-slate-900 font-display">나이스(NEIS) 임용발령 파일 업로드</h2>
            </div>
            <p className="text-[10px] text-slate-400 font-medium font-sans">실근무 경력 역산 분석 전, Excel 문서를 스테이징하고 정렬 및 예외 처리 옵션을 활성화하십시오.</p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5" id="hub_controls_grid">
            {/* 좌측: 파일 스테이징 슬롯 (업로드용 드래그 박스 - 콤팩트 규격) */}
            <div className="lg:col-span-4 flex flex-col" id="hub_staging_column">
              <div 
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`border border-dashed rounded-xl p-1.5 flex items-center justify-center text-center transition-all min-h-[72px] cursor-pointer bg-slate-50/50 hover:bg-slate-50 hover:border-slate-400 ${
                  isDragging ? 'border-indigo-500 bg-indigo-50/20' : 'border-slate-200'
                }`}
                onClick={() => document.getElementById('hub_file_input')?.click()}
                id="hub_dropzone"
              >
                <input 
                  type="file" 
                  id="hub_file_input"
                  accept=".xls,.xlsx" 
                  onChange={handleFileChange} 
                  className="hidden" 
                />
                
                {stagedFileName ? (
                  <div className="flex flex-col items-center gap-0.5 animate-fadeIn">
                    <div className="flex items-center gap-1">
                      <div className="p-0.5 px-1.5 bg-emerald-50 border border-emerald-150 text-emerald-600 rounded text-[9px] font-bold flex items-center gap-0.5">
                        <Check className="w-2.5 h-2.5" />
                        <span>가동가능</span>
                      </div>
                      <span className="text-[10px] font-bold text-slate-800 break-all select-all font-mono">
                        {stagedFileName}
                      </span>
                    </div>
                    <span className="text-[9px] text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded-full font-semibold mt-0.5 flex items-center gap-0.5 animate-pulse">
                      <Clock className="w-2.5 h-2.5" />
                      우측의 [분석 실행] 버튼을 클릭하세요
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 justify-center">
                    <div className="p-1 px-1.5 bg-indigo-50 text-indigo-600 rounded-lg">
                      <FileUp className="w-3.5 h-3.5 shrink-0" />
                    </div>
                    <div className="text-left">
                      <p className="text-[10px] font-bold text-slate-800 leading-tight">
                        나이스 임용발령(전체).xls 파일 선택 (드래그 가능)
                      </p>
                      <p className="text-[9px] text-slate-400 mt-0.5 leading-tight">
                        개인 발령 문서는 시스템 외부 서버로 유출되지 않으니 안심하세요.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 우측: 경력 산정 예외 설정 (시뮬레이터 샘플 제거 및 이식) */}
            <div className="lg:col-span-5 flex flex-col justify-stretch" id="hub_simulator_column">
              <div className="bg-slate-50/50 border border-slate-200/60 rounded-xl p-1.5 flex-1 flex flex-col justify-center gap-1">
                <div className="flex items-center gap-1 text-[9px] text-indigo-700 font-bold">
                  <SlidersHorizontal className="w-3 h-3 shrink-0" />
                  <span>실근무 경력 산정 및 리스트 정렬 규칙 구성</span>
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5" id="exclusions_config_grid">
                  {/* 휴직 제외 */}
                  <label className={`flex items-start gap-1 p-1 rounded-lg border cursor-pointer transition-all ${
                    excludeLeave 
                      ? 'bg-rose-50/40 border-rose-200 text-rose-950 font-medium' 
                      : 'bg-emerald-50/30 border-emerald-150 text-emerald-950'
                  }`} id="toggle_exclude_leave">
                    <input 
                      type="checkbox" 
                      checked={excludeLeave}
                      onChange={(e) => setExcludeLeave(e.target.checked)}
                      className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 w-3 h-3 shrink-0 cursor-pointer"
                    />
                    <div className="flex flex-col">
                      <span className="text-[9px] font-bold leading-tight border-none">
                        {excludeLeave ? "휴직 일괄 제외 가동" : "법정 비율 차등 적용"}
                      </span>
                      <span className="text-[8px] text-slate-500 mt-0.5 leading-tight">
                        {excludeLeave 
                          ? "모든 휴직을 100% 공제합니다." 
                          : "육아 100%, 질병 등은 차등 공제합니다."}
                      </span>
                    </div>
                  </label>

                  {/* 파견 제외 */}
                  <label className={`flex items-start gap-1 p-1 rounded-lg border cursor-pointer transition-all ${
                    excludeDispatch 
                      ? 'bg-amber-50/40 border-amber-200 text-amber-950 font-medium' 
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                  }`} id="toggle_exclude_dispatch">
                    <input 
                      type="checkbox" 
                      checked={excludeDispatch}
                      onChange={(e) => setExcludeDispatch(e.target.checked)}
                      className="mt-0.5 rounded text-amber-600 focus:ring-amber-500 border-slate-300 w-3 h-3 shrink-0 cursor-pointer"
                    />
                    <div className="flex flex-col">
                      <span className="text-[9px] font-bold leading-tight">
                        {excludeDispatch ? "파견 제외 활성화" : "파견 기간 포함인정"}
                      </span>
                      <span className="text-[8px] text-slate-500 mt-0.5 leading-tight">
                        타기관 파견 복무기간을 산정 합계에서 자동 제외합니다.
                      </span>
                    </div>
                  </label>
                </div>
              </div>
            </div>

            {/* 우측 끝: 나이스 경력 분석 실행 버튼 (설정 카드 옆 배치) */}
            <div className="lg:col-span-3 flex flex-col justify-stretch" id="hub_execute_column">
              <button
                onClick={handleAnalyze}
                disabled={isFetchingSchools}
                className={`w-full h-full min-h-[72px] bg-indigo-600 hover:bg-indigo-700 active:scale-98 text-white p-3 rounded-xl font-bold flex flex-col items-center justify-center gap-1 transition-all shadow-md shadow-indigo-600/10 ${
                  isFetchingSchools ? 'opacity-80 cursor-wait' : ''
                }`}
                id="trigger_analysis_btn"
              >
                {isFetchingSchools ? (
                  <>
                    <Clock className="w-4 h-4 animate-spin text-indigo-200 mb-0.5 shrink-0" />
                    <span className="text-[11px] font-bold">나이스 DB 정합 분석 중...</span>
                    <span className="text-[8px] text-indigo-200 font-medium leading-none">데이터 무결성을 확인하는 중입니다</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current shrink-0 text-white mb-0.5" />
                    <span className="text-[11px] font-bold">나이스 경력 분석 실행</span>
                    <span className="text-[8px] text-indigo-200 font-medium font-mono leading-none">RUN ANALYSIS</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 에러 피드백 벨트 */}
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-start gap-2.5 animate-fadeIn" id="error_banner">
              <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold block mb-0.5">분석 작업 준비 과정 오류</span>
                {error}
              </div>
            </div>
          )}
        </div>

        {/* 결과값 수역 분리 레이아웃 */}
        {!isAnalyzed ? (
          /* 미분석 상태 플레이스홀더 */
          <div className="border border-dashed border-slate-300 rounded-3xl p-12 bg-white flex flex-col items-center text-center justify-center gap-6 min-h-[380px] animate-fadeIn" id="results_placeholder">
            <div className="p-4 bg-slate-50 text-slate-400 rounded-full border border-slate-200">
              <Clock className="w-10 h-10 animate-pulse text-indigo-500" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 font-display">분석 대기 중 (결과값 및 상세 내역 미활성)</h3>
              <p className="text-sm text-slate-500 max-w-lg mt-2 mx-auto leading-relaxed">
                상단의 업로드란에 나이스 임용 Excel 파일을 가져오거나 3가지 테스트 케이스 증명 중 하나를 선택한 뒤, 우측 상단의 <strong className="text-indigo-600">[나이스 경력 분석 실행]</strong> 버튼을 마우스로 클릭해 주세요. 민법 제160조 달력 계산과 경정 소급 연장법이 반영된 결과 데이터가 즉시 렌더링됩니다.
              </p>
            </div>
            
            <div className="flex flex-wrap gap-2.5 justify-center opacity-65">
              <span className="text-[10px] bg-slate-50 text-slate-500 border border-slate-200/50 px-3 py-1.5 rounded-full font-bold font-mono">
                ✔ 1호봉단위 일수 가산역산
              </span>
              <span className="text-[10px] bg-slate-50 text-slate-500 border border-slate-200/50 px-3 py-1.5 rounded-full font-bold font-mono">
                ✔ 1980~2026 행정기관 지구 쪼개기
              </span>
              <span className="text-[10px] bg-slate-50 text-slate-500 border border-slate-200/50 px-3 py-1.5 rounded-full font-bold font-mono">
                ✔ 보직·담임경력 자동제외 필터
              </span>
            </div>
          </div>
        ) : (
          /* 분석 구동 완료 시 대화형 대시보드 로드 */
          <div className="flex flex-col gap-6 animate-fadeIn" id="dashboard_root">
            {/* 샘플 데이터 활성화 상태 노출 바 */}
            {caseDescription && (
              <div className="p-4 bg-indigo-50/60 border border-indigo-100 rounded-2xl flex items-start gap-3 text-sm text-indigo-950" id="case_hint_bar">
                <Sparkles className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-indigo-900">시뮬레이션 구동 중:</span> {caseDescription}
                </div>
              </div>
            )}

            {/* 1. 종합 실근무경력 벤토 그리드 판넬 */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6" id="bento_matrix">
              {/* 메인 총 실근무경력 카드 */}
              <div className="lg:col-span-5 bg-slate-900 text-white rounded-3xl p-6 relative overflow-hidden flex flex-col justify-between min-h-[220px] shadow-lg shadow-slate-900/10" id="main_career_card">
                <div className="absolute right-0 bottom-0 translate-x-8 translate-y-8 text-slate-800 pointer-events-none">
                  <Award className="w-40 h-40 opacity-15" />
                </div>
                
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs text-slate-400 font-medium tracking-wider uppercase mb-1">최종 합산 결과</h4>
                    <h3 className="text-xl font-display font-bold">교사 실근무 경력</h3>
                  </div>
                  <span className="bg-indigo-600/50 text-indigo-200 border border-indigo-500/30 text-xs px-2.5 py-1 rounded-full font-medium">휴직·전보·보직·담임·복귀 등 제외 완료</span>
                </div>

                <div className="my-4">
                  <div className="text-4xl md:text-5xl font-display font-semibold flex items-baseline gap-1" id="calculated_giant_text">
                    {analyticChain.totalCombined.years > 0 && (
                      <>
                        <span>{analyticChain.totalCombined.years}</span>
                        <span className="text-lg md:text-xl text-slate-400 font-normal mr-2">년</span>
                      </>
                    )}
                    {analyticChain.totalCombined.months > 0 && (
                      <>
                        <span>{analyticChain.totalCombined.months}</span>
                        <span className="text-lg md:text-xl text-slate-400 font-normal mr-2">월</span>
                      </>
                    )}
                    <span>{analyticChain.totalCombined.days}</span>
                    <span className="text-lg md:text-xl text-slate-400 font-normal">일</span>
                  </div>
                  
                  <p className="text-xs text-slate-400 mt-2 font-mono flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-indigo-400" />
                    기준 시점: {referenceDate} 기준실제 환산
                  </p>
                </div>

                <div className="border-t border-slate-800 pt-3 flex items-center justify-between text-xs text-slate-400">
                  <span>총 분석 발령 수: <strong className="text-white">{records.length}건</strong></span>
                  {analyticChain.totalCombined.years === 0 && (
                    <span className="text-amber-400">분정확한 입력 확인 요망</span>
                  )}
                  <span>관공서 역산법(DATEDIF 기준치와 100% 일칭)</span>
                </div>
              </div>

              {/* 하위 교육청별 가립 정산 카드 */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-5 flex flex-col justify-between shadow-sm" id="local_split_card">
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <h3 className="text-base font-bold font-display text-slate-900">교육청별 경력 요약</h3>
                    <span className="text-[10px] bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full font-mono font-bold">교육청별 산출</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mb-4 leading-relaxed">구역 연대책임 동기화 및 2010.09.01 발령 분할을 적용하여 개별 교육청(교육지원청)에 속한 종합 근무년수입니다.</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" id="district_sub_grid">
                  {chronologicalOffices.map((cd, index) => {
                    const isChangwon = cd.officeName.includes('창원');
                    const isMasan = cd.officeName.includes('마산');
                    const isJinhae = cd.officeName.includes('진해');

                    let cardClass = "";
                    let dotClass = "";
                    let title = cd.officeName.replace("경상남도", ""); // 경상남도 접두사는 화면이 좁으니 줄여줌
                    const desc = cd.schools.slice(0, 2).join(', ') + (cd.schools.length > 2 ? ' 외' : '');

                    if (isChangwon) {
                      cardClass = "bg-indigo-50/50 border border-indigo-100 text-indigo-950";
                      dotClass = "bg-indigo-600";
                    } else if (isMasan) {
                      cardClass = "bg-emerald-50/50 border border-emerald-100 text-emerald-950";
                      dotClass = "bg-emerald-600";
                    } else if (isJinhae) {
                      cardClass = "bg-amber-50/50 border border-amber-100 text-amber-950";
                      dotClass = "bg-amber-600";
                    } else {
                      cardClass = "bg-sky-50/50 border border-sky-100 text-sky-950";
                      dotClass = "bg-sky-600";
                    }

                    return (
                      <div key={cd.officeName} className={`p-3.5 rounded-2xl flex flex-col justify-between transition-transform duration-200 hover:scale-[1.01] hover:shadow-sm ${cardClass}`}>
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <div className="flex items-center gap-1.5 font-bold text-[11px] text-slate-850 font-display truncate max-w-[140px]" title={cd.officeName}>
                              <div className={`w-1.5 h-1.5 rounded-full ${dotClass} shrink-0`}></div>
                              <span>{title}</span>
                            </div>
                            <span className="text-[9px] bg-slate-950/5 text-slate-800 px-1.5 py-0.5 rounded font-mono font-bold shrink-0">
                              {index + 1}차 교육청
                            </span>
                          </div>
                          <div className="font-display font-bold text-slate-950 text-lg leading-none flex items-baseline gap-0.5 my-1.5">
                            {cd.combined.years > 0 && (
                              <>
                                <span className="text-xl font-bold">{cd.combined.years}</span>
                                <span className="text-[10px] text-slate-600 mr-1">년</span>
                              </>
                            )}
                            {cd.combined.months > 0 && (
                              <>
                                <span className="text-xl font-bold">{cd.combined.months}</span>
                                <span className="text-[10px] text-slate-600 mr-1">월</span>
                              </>
                            )}
                            <span className="text-xl font-bold">{cd.combined.days}</span>
                            <span className="text-[10px] text-slate-600">일</span>
                          </div>
                        </div>
                        <div className="flex flex-col gap-0.5 mt-1.5 border-t border-slate-200/50 pt-1.5">
                          <span className="text-[9px] text-slate-500 font-mono">최초일: {cd.minDate}</span>
                          <span className="text-[9px] text-slate-500 truncate" title={cd.schools.join(', ')}>{desc}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span className="flex items-center gap-1 text-slate-500 text-[11px]">
                    <Info className="w-3.5 h-3.5 text-slate-400" />
                    제외(휴직·전보·보직·담임·복귀 등) 경력 합계: 
                    <strong className="text-slate-700 font-mono">
                      {analyticChain.excludedCombined.years > 0 && `${analyticChain.excludedCombined.years}년 `}
                      {analyticChain.excludedCombined.months > 0 && `${analyticChain.excludedCombined.months}월 `}
                      {analyticChain.excludedCombined.days > 0 && `${analyticChain.excludedCombined.days}일`}
                      {analyticChain.excludedCombined.years === 0 && analyticChain.excludedCombined.months === 0 && analyticChain.excludedCombined.days === 0 && '0일'}
                    </strong>
                  </span>
                  <span className="text-[10px]">(실근무에서 감급 공제)</span>
                </div>
              </div>
            </div>

            {/* 탭 네비게이션 */}
            <div className="flex border-b border-slate-200" id="tab_navigation">
              <button
                onClick={() => setActiveTab('regional')}
                className={`px-5 py-3 text-sm font-medium border-b-2 transition-all ${
                  activeTab === 'regional'
                    ? 'border-indigo-600 text-indigo-600 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                }`}
                id="tab_regional"
              >
                지역교육청별 경력상세
              </button>
              <button
                onClick={() => setActiveTab('timeline')}
                className={`px-5 py-3 text-sm font-medium border-b-2 transition-all ${
                  activeTab === 'timeline'
                    ? 'border-indigo-600 text-indigo-600 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                }`}
                id="tab_timeline"
              >
                시간선 분석 & 관공서 계산 과정
              </button>
              <button
                onClick={() => setActiveTab('schools')}
                className={`px-5 py-3 text-sm font-medium border-b-2 transition-all flex items-center gap-2 ${
                  activeTab === 'schools'
                    ? 'border-indigo-600 text-indigo-600 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                }`}
                id="tab_schools"
              >
                소속 학교 조회 관리
                {isFetchingSchools && (
                  <span className="w-1.5 h-1.5 bg-indigo-600 rounded-full animate-ping"></span>
                )}
              </button>
              <button
                onClick={() => setActiveTab('overview')}
                className={`px-5 py-3 text-sm font-medium border-b-2 transition-all ${
                  activeTab === 'overview'
                    ? 'border-indigo-600 text-indigo-600 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                }`}
                id="tab_overview"
              >
                발령 데이터 전체 현황 ({records.length}건)
              </button>
            </div>

            {/* 탭 분기 내용물 */}
            <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm min-h-[400px]" id="tab_contents">
              <AnimatePresence mode="wait">
                {/* 탭 1: 전체 개략 리스트 */}
                {activeTab === 'overview' && (
                  <motion.div
                    key="overview"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="flex flex-col gap-4"
                  >
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6" id="overview_layout_grid">
                      {/* 좌측: 발령 데이터 전체 현황 테이블 (넓은 12컬럼 적용) */}
                      <div className="lg:col-span-12 flex flex-col gap-4" id="overview_table_column">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                          <div className="flex flex-col md:flex-row md:items-center gap-4">
                            <div>
                              <h4 className="text-base font-bold text-slate-950 font-display flex items-center gap-3">
                                <span>임용 발령 분석 데이터베이스</span>
                                <select 
                                  value={overviewSortOrder}
                                  onChange={(e) => setOverviewSortOrder(e.target.value as 'desc' | 'asc')}
                                  className="bg-slate-50 border border-slate-200 text-slate-700 text-xs rounded-lg px-2.5 py-1.5 font-bold focus:ring-indigo-500 focus:border-indigo-500 cursor-pointer shadow-sm"
                                >
                                  <option value="desc">최신순 (최근 발령 일자부터)</option>
                                  <option value="asc">과거순 (최초 발령 일자부터)</option>
                                </select>
                              </h4>
                              <p className="text-xs text-slate-500 mt-1">나이스 엑셀에서 해석하여 실경력 기간 연장 및 기획 통합을 마친 직관적 리스트입니다.</p>
                            </div>
                          </div>
                        </div>

                        <div className="overflow-x-auto border border-slate-200 rounded-2xl" id="overview_table_wrapper">
                          <table className="w-full text-sm text-left text-slate-600">
                            <thead className="text-xs bg-slate-50 text-slate-700 uppercase border-b border-slate-200 font-mono">
                              <tr>
                                <th className="px-3 py-2 text-center">순번</th>
                                <th className="px-3 py-2 text-center">지역</th>
                                <th className="px-3 py-2">발령구분</th>
                                <th className="px-3 py-2">임용사항 및 세부 사항</th>
                                <th className="px-3 py-2">근무 학교</th>
                                <th className="px-3 py-2">근무 기간</th>
                                <th className="px-3 py-2">역산 기간</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {sortedDisplayPeriods.map((p, idx) => (
                                <tr key={p.id} className="hover:bg-slate-50/50 transition">
                                  <td className="px-3 py-1.5 text-center font-mono font-medium text-slate-400">{overviewSortOrder === 'desc' ? sortedDisplayPeriods.length - idx : idx + 1}</td>
                                  <td className="px-3 py-1.5 text-center whitespace-nowrap">
                                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${getDistrictColorClass(p.district)}`}>
                                      {p.district}
                                    </span>
                                  </td>
                                  <td className="px-3 py-1.5 font-semibold text-slate-900 whitespace-nowrap">
                                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${getAppointmentTypeColorClass(p.appointmentType, p.isExcluded)}`}>
                                      {p.appointmentType}
                                    </span>
                                  </td>
                                  <td className="px-3 py-1.5 max-w-sm">
                                    <span className="font-medium text-slate-800 text-xs block truncate" title={p.appointmentDetails}>{p.appointmentDetails}</span>
                                    {p.splitReason && (
                                      <span className="text-[9px] bg-purple-50 text-purple-600 px-1.5 py-0.5 rounded font-medium mt-0.5 inline-block">
                                        {p.splitReason}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 whitespace-nowrap">
                                    <div className="flex items-center gap-1.5" title={p.schoolName}>
                                      <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                      <span className="font-semibold text-slate-950 text-xs">{p.schoolName}</span>
                                    </div>
                                  </td>
                                  <td className="px-3 py-1.5 font-mono font-medium text-slate-700 whitespace-nowrap text-xs">
                                    {p.startDate} ~ {p.endDate}
                                    {p.isExtended && (
                                      <span className="text-[9px] text-indigo-600 bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded ml-1">종료 자동연장</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 font-semibold text-slate-950 whitespace-nowrap font-mono text-xs text-indigo-600">
                                    {p.isExcluded ? (
                                      <span className="text-slate-400 line-through text-[11px]">
                                        제외 ({p.years > 0 ? `${p.years}년 ` : ''}{p.months > 0 ? `${p.months}월 ` : ''}{p.days}일)
                                      </span>
                                    ) : (
                                      <>
                                        {p.years > 0 && `${p.years}년 `}
                                        {p.months > 0 && `${p.months}월 `}
                                        {p.days}일
                                      </>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}

                {/* 신규 탭: 지역교육청별 경력상세 */}
                {activeTab === 'regional' && (
                  <motion.div
                    key="regional"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="flex flex-col gap-6"
                    id="regional_contributions_panel"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div>
                        <h4 className="text-base font-bold text-slate-950 font-display flex items-center gap-3">
                          <span>지역교육청별 경력상세</span>
                          <select 
                            value={regionalSortOrder}
                            onChange={(e) => setRegionalSortOrder(e.target.value as 'desc' | 'asc')}
                            className="bg-slate-50 border border-slate-200 text-slate-700 text-xs rounded-lg px-2.5 py-1.5 font-bold focus:ring-indigo-500 focus:border-indigo-500 cursor-pointer shadow-sm"
                          >
                            <option value="asc">과거순 (최초 발령 교육청부터)</option>
                            <option value="desc">최신순 (최근 발령 교육청부터)</option>
                          </select>
                        </h4>
                        <p className="text-xs text-slate-500 mt-1">
                          지구 관할 교육지원청별로 귀속 전보된 역사적 경력 합산 정보와, 해당 지역에 소속 근무했던 각 학교별 세부 발령 현황입니다.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col gap-8" id="regional_office_list">
                      {regionalGroupedPeriods.length === 0 ? (
                        <div className="p-12 text-center text-slate-400 text-xs bg-slate-50 border border-dashed border-slate-200 rounded-3xl">
                          매칭된 관할 지역 정보가 없습니다. 상단에서 발령 엑셀 문서를 업로드해 주세요.
                        </div>
                      ) : (
                        regionalGroupedPeriods.map((g, idx) => {
                          // 해당 교육지원청 내 수임 학교 유니크 목록 추출
                          const uniqueGroupSchools = Array.from(new Set(g.periods.map(p => p.schoolName)));

                          return (
                            <div
                              key={idx}
                              className={`p-6 md:p-8 rounded-[32px] border transition-all flex flex-col gap-6 ${
                                g.district.includes('창원') ? 'bg-indigo-50/20 border-indigo-100/70 shadow-sm shadow-indigo-500/5' :
                                g.district.includes('마산') ? 'bg-emerald-50/20 border-emerald-100/70 shadow-sm shadow-emerald-500/5' :
                                g.district.includes('진해') ? 'bg-amber-50/20 border-amber-100/70 shadow-sm shadow-amber-500/5' :
                                'bg-slate-50 border-slate-200'
                              }`}
                            >
                              {/* 상단 헤더: 교육지원청명 및 총 획득합산 기간 */}
                              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-dashed border-slate-200 pb-5">
                                <div className="flex items-start gap-2.5">
                                  {/* 순서 번호 아이콘 */}
                                  <div className="flex items-center justify-center w-8 h-8 rounded-full bg-slate-900 border-2 border-slate-700 text-white font-extrabold text-xs font-mono shrink-0 shadow-sm mt-0.5">
                                    {idx + 1}
                                  </div>
                                  <div className={`p-2 rounded-2xl ${
                                    g.district.includes('창원') ? 'bg-indigo-100/60 text-indigo-700' :
                                    g.district.includes('마산') ? 'bg-emerald-100/60 text-emerald-700' :
                                    g.district.includes('진해') ? 'bg-amber-100/60 text-amber-700' :
                                    'bg-slate-200 text-slate-700'
                                  }`}>
                                    <Building className="w-5 h-5 shrink-0" />
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-2 flex-wrap animate-fadeIn">
                                      <h5 className="font-bold text-slate-900 text-base md:text-lg font-display">
                                        {g.officeName.replace("경상남도", "").trim()}
                                      </h5>
                                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                        g.district.includes('창원') ? 'bg-indigo-100 text-indigo-800 border border-indigo-200/50' :
                                        g.district.includes('마산') ? 'bg-emerald-100 text-emerald-800 border border-emerald-200/50' :
                                        g.district.includes('진해') ? 'bg-amber-100 text-amber-800 border border-amber-200/50' :
                                        'bg-slate-200 text-slate-700 border border-slate-300/50'
                                      }`}>
                                        {g.district} 분류
                                      </span>
                                    </div>
                                    <p className="text-xs text-slate-400 font-mono mt-1 font-medium">
                                      지구 관할 통합기간: {g.startDate.replace(/-/g, '.')} ~ {g.endDate.replace(/-/g, '.')}
                                    </p>
                                  </div>
                                </div>

                                <div className="bg-white/95 shadow-sm border border-slate-200/50 px-4 py-2.5 rounded-2xl flex flex-col items-end shrink-0 min-w-[140px]">
                                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">관할 획득 실근무경력</span>
                                  <span className="font-display font-black text-slate-950 text-indigo-600 font-mono text-sm md:text-base mt-0.5">
                                    {g.years > 0 && `${g.years}년 `}
                                    {g.months > 0 && `${g.months}월 `}
                                    {g.days}일
                                  </span>
                                </div>
                              </div>

                              {/* 지역 지원청 하위 학교 세부 사항 렌더링 */}
                              <div className="flex flex-col gap-5">
                                {uniqueGroupSchools.map((schoolName, schoolIdx) => {
                                  // 해당 학교에 해당하는 데이터만 필터
                                  const schoolPeriods = g.periods.filter(p => p.schoolName === schoolName);
                                  
                                  // 보직·담임교사 관련내용 필터링
                                  const filteredSchoolPeriods = schoolPeriods.filter(p => {
                                    const isBojikOrDamim = p.appointmentType.includes("보직") || p.appointmentDetails.includes("보직") || p.appointmentType.includes("담임") || p.appointmentDetails.includes("담임");
                                    return !isBojikOrDamim;
                                  });

                                  // 보직 관련 발령 사항을 지운 채 근무한 기록이 전혀 없다면, 이 학교 카드는 노출 생략
                                  if (filteredSchoolPeriods.length === 0) return null;

                                  // 학교 총 일수 범위
                                  const schoolDates = filteredSchoolPeriods.map(p => p.startDate);
                                  const schoolEndDates = filteredSchoolPeriods.map(p => p.endDate);
                                  const minSchoolDate = schoolDates.reduce((min, d) => d < min ? d : min, schoolDates[0] || "");
                                  const maxSchoolDate = schoolEndDates.reduce((max, d) => d > max ? d : max, schoolEndDates[0] || "");

                                  // 실근무기간 계산 (나이스 역산법)
                                  const schoolCombined = calculateCombinedService(filteredSchoolPeriods);

                                  // 실제 일수 구산
                                  const activeSchoolPeriods = filteredSchoolPeriods.filter(p => !p.isExcluded);
                                  const exactDays = activeSchoolPeriods.reduce((total, p) => {
                                    const start = new Date(p.startDate);
                                    const end = new Date(p.endDate);
                                    const diff = Math.abs(end.getTime() - start.getTime());
                                    const days = Math.ceil(diff / (1000 * 60 * 60 * 24)) + 1;
                                    return total + days;
                                  }, 0);

                                  return (
                                    <div 
                                      key={schoolName} 
                                      className="bg-white border border-slate-200/80 rounded-3xl p-5 md:p-6 shadow-sm hover:shadow-md transition-shadow flex flex-col gap-4 animate-fadeIn"
                                    >
                                      {/* 학교 상단부 헤더: ○ 학교명, 나이스 역산법 표시 */}
                                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                                        <div className="flex items-center gap-2.5">
                                          {/* 순서 숫자 아이콘 */}
                                          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-600 font-extrabold text-[11px] font-mono shrink-0 shadow-inner">
                                            {schoolIdx + 1}
                                          </span>
                                          <div>
                                            <h6 className="font-bold text-slate-900 text-sm md:text-base font-display flex items-center gap-2">
                                              {schoolName}
                                            </h6>
                                            <p className="text-xs text-slate-400 font-mono mt-0.5 flex items-center gap-1">
                                              <Clock className="w-3 h-3 text-slate-400" />
                                              {minSchoolDate.replace(/-/g, '.')} ~ {maxSchoolDate.replace(/-/g, '.')}
                                            </p>
                                          </div>
                                        </div>

                                        <div className="flex flex-col sm:items-end gap-0.5 shrink-0">
                                          <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">
                                            실근무 계산 (나이스 역산법)
                                          </span>
                                          <span className="bg-indigo-50 border border-indigo-100/50 text-indigo-700 px-3 py-1 rounded-xl font-bold font-mono text-xs md:text-sm mt-0.5 flex items-center gap-1">
                                            <Award className="w-3.5 h-3.5 shrink-0" />
                                            <span>
                                              {schoolCombined.years > 0 && `${schoolCombined.years}년 `}
                                              {schoolCombined.months > 0 && `${schoolCombined.months}개월 `}
                                              {schoolCombined.days > 0 && `${schoolCombined.days}일 `}
                                              {schoolCombined.years === 0 && schoolCombined.months === 0 && schoolCombined.days === 0 && '0일'}
                                              {exactDays > 0 && ` (${exactDays}일)`}
                                            </span>
                                          </span>
                                        </div>
                                      </div>

                                      {/* 세부 임용/발령 사항 행 단위 표출 */}
                                      <div className="flex flex-col divide-y divide-slate-100/60">
                                        {filteredSchoolPeriods.map((p) => {
                                          const pDurationStr = p.years > 0 && p.months > 0 
                                            ? `${p.years}년 ${p.months}개월` 
                                            : p.years > 0 
                                            ? `${p.years}년` 
                                            : p.months > 0 
                                            ? `${p.months}개월` 
                                            : `${p.days}일`;

                                          const cleanOfficeName = g.officeName.replace("경상남도", "").split("(")[0].trim();

                                          return (
                                            <div 
                                              key={p.id} 
                                              className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 first:pt-0 last:pb-0"
                                            >
                                              {/* 🚫 / 💼 아이콘 + 발령 사항 및 소속명 */}
                                              <div className="flex items-center gap-3">
                                                {p.isExcluded ? (
                                                  <div className="p-1 bg-rose-50 text-rose-500 rounded-full shrink-0 border border-rose-100" title="경력 제외 발령">
                                                    <Ban className="w-3.5 h-3.5" />
                                                  </div>
                                                ) : (
                                                  <div className="p-1 bg-amber-50 text-amber-600 rounded-full shrink-0 border border-amber-100" title="실근무 산입 발령">
                                                    <Activity className="w-3.5 h-3.5" />
                                                  </div>
                                                )}

                                                <div className="flex flex-wrap items-center gap-2">
                                                  <span className={`px-2 py-0.5 rounded text-[9px] font-bold whitespace-nowrap min-w-[70px] text-center ${getAppointmentTypeColorClass(p.appointmentType, p.isExcluded)}`}>
                                                    {p.appointmentType}
                                                  </span>

                                                  <span className={`text-xs md:text-sm font-semibold ${
                                                    p.isExcluded 
                                                      ? 'line-through text-slate-400 decoration-rose-400 decoration-2 font-medium' 
                                                      : 'text-slate-800'
                                                  }`}>
                                                    {cleanOfficeName} {p.schoolName}
                                                  </span>

                                                  {p.splitReason && (
                                                    <span className="text-[9px] bg-purple-50 text-purple-600 px-1.5 py-0.5 rounded border border-purple-100/60 font-medium">
                                                      {p.splitReason}
                                                    </span>
                                                  )}
                                                </div>
                                              </div>

                                              {/* 우측: 날짜 범위 및 기여도 개월/일 */}
                                              <div className="flex items-center justify-between md:justify-end gap-3 pl-8 md:pl-0 font-mono text-xs">
                                                <span className="text-slate-500 font-medium whitespace-nowrap">
                                                  {p.startDate.replace(/-/g, '.')} ~ {p.endDate.replace(/-/g, '.')}
                                                </span>

                                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border whitespace-nowrap ${
                                                  p.isExcluded 
                                                    ? 'bg-slate-50 text-slate-400 border-slate-200 line-through' 
                                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                                                }`}>
                                                  {p.isExcluded ? '경력제외' : `(${pDurationStr})`}
                                                </span>
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </motion.div>
                )}

                {/* 탭 2: 디테일한 계산식 타임라인 분석 */}
                {activeTab === 'timeline' && (
                  <motion.div
                    key="timeline"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="flex flex-col gap-6"
                    id="timeline_panel"
                  >
                    <div>
                      <h4 className="text-base font-bold text-slate-950 font-display">관공서 역산법 수밀 산출 상세</h4>
                      <p className="text-xs text-slate-500">각 발령행들에 대해 민법 제160조 달력 빌림 과정과 나비효과 보정식 등이 대입된 전말을 한눈에 확인할 수 있습니다.</p>
                    </div>

                    <div className="relative border-l border-slate-200 ml-3 md:ml-4 pl-6 md:pl-8 space-y-6" id="vertical_timeline">
                      {sortedDisplayPeriods.map((p, idx) => (
                        <div key={p.id} className="relative group" id={`timeline_node_${idx}`}>
                          {/* 타임라인 노드 불릿 */}
                          <div className={`absolute left-0 top-1 -translate-x-[calc(1.5rem+1px)] md:-translate-x-[calc(2rem+1px)] w-5 h-5 rounded-full flex items-center justify-center font-mono text-[10px] font-bold text-white shadow group-hover:scale-110 transition-transform ${
                            p.isExcluded ? 'bg-amber-500' : 'bg-indigo-600'
                          }`}>
                            {overviewSortOrder === 'desc' ? sortedDisplayPeriods.length - idx : idx + 1}
                          </div>

                          <div className="bg-slate-50 hover:bg-slate-100/50 transition border border-slate-100 rounded-2xl p-5 flex flex-col md:flex-row md:items-start justify-between gap-4">
                            <div className="flex-1 flex flex-col gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className={`px-2 py-0.5 rounded text-xs font-semibold ${getAppointmentTypeColorClass(p.appointmentType, p.isExcluded)}`}>
                                  {p.appointmentType}
                                </span>
                                <h4 className="font-semibold text-sm text-slate-900 flex items-center gap-1.5">
                                  {p.schoolName}
                                  <span className="text-xs text-slate-500 font-normal">근무 발령</span>
                                </h4>
                                <span className="text-[10px] bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded font-mono font-medium">PHASE #{p.phaseId}</span>
                              </div>

                              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-y-1 gap-x-3 font-mono mt-1">
                                <span className="flex items-center gap-1">
                                  <CalendarDays className="w-3.5 h-3.5 text-slate-400" />
                                  발령일정: {p.startDate} ~ {p.endDate}
                                </span>
                                <span>|</span>
                                <span className="flex items-center gap-1">
                                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                                  소속: {p.appointmentDetails}
                                </span>
                              </div>

                              {/* 계산 backlog 상세설명 노출 */}
                              <div className="mt-3 bg-white border border-slate-200/60 rounded-xl p-3 text-xs leading-relaxed text-slate-600" id={`math_explanation_${idx}`}>
                                <div className="font-semibold text-slate-800 mb-1 flex items-center gap-1">
                                  <Info className="w-3.5 h-3.5 text-indigo-500" />
                                  <span>민법 160조 역산 상세 산출식:</span>
                                </div>
                                <p className="font-mono whitespace-pre-line text-[11px] text-slate-500 bg-slate-50 p-2.5 rounded-lg border border-slate-100">{p.mathBacklog}</p>
                              </div>
                            </div>

                            {/* 우측 역산 결과 총합 */}
                            <div className="shrink-0 text-right flex flex-col justify-between items-end gap-2 md:self-stretch">
                              <div className="text-right">
                                <span className="text-[10px] text-slate-400 block uppercase font-mono font-medium">인수기간</span>
                                <div className="text-md font-display font-bold text-slate-900 mt-0.5 whitespace-nowrap">
                                  {p.isExcluded ? (
                                    <span className="text-amber-500 inline-flex items-center gap-1 flex-wrap">
                                      {/* 경력 제외 (휴직, 전보, 보직, 담임 등) */}
                                      <XCircle className="w-4 h-4 text-amber-500 shrink-0" />
                                      <span>경력 제외 대상 (휴직·전보·보직·담임·복귀 등) ({p.years > 0 ? `${p.years}년 ` : ''}{p.months > 0 ? `${p.months}월 ` : ''}{p.days}일)</span>
                                    </span>
                                  ) : (
                                    <span className="text-indigo-600">
                                      {p.years > 0 && `${p.years}년 `}
                                      {p.months > 0 && `${p.months}월 `}
                                      {p.days}일
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="text-right">
                                <span className="text-[10px] text-slate-400 block uppercase font-mono font-medium">가산 행정지구</span>
                                <span className={`px-2 py-0.5 rounded text-[11px] font-bold inline-block mt-1 ${
                                  p.district.includes('창원') ? 'bg-indigo-50 text-indigo-700 border border-indigo-100' :
                                  p.district.includes('마산') ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' :
                                  p.district.includes('진해') ? 'bg-amber-50 text-amber-700 border border-amber-100' :
                                  'bg-slate-100 text-slate-500 border border-slate-200'
                                }`}>
                                  {p.district}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}

                {/* 탭 3: 소속 학교 조회 및 수동 수정 */}
                {activeTab === 'schools' && (
                  <motion.div
                    key="schools"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="flex flex-col gap-4"
                    id="schools_panel"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div>
                        <h4 className="text-base font-bold text-slate-950 font-display">소속 학교 조회 내역 (실주소 기반 분류 필터링)</h4>
                        <p className="text-xs text-slate-500">나이스 원격 학교정보 API 조회를 통해 추출되었으며, 수동 지정 및 구제책임 동기화에 의해 성마산/창원/진해 지구로 분류된 목록입니다.</p>
                      </div>
                    </div>

                    {isFetchingSchools && (
                      <div className="flex items-center gap-2 p-3 bg-indigo-50 border border-indigo-100 rounded-2xl text-xs text-indigo-700 animate-pulse">
                        <Clock className="w-4 h-4 text-indigo-600 animate-spin" />
                        <span>나이스 전체 망 주소 조회 필터 분석 중... 실시간 지연이 방지된 로컬 덤프 연동 가능</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-4" id="schools_grid">
                      {uniqueSchoolNames
                        .filter(name => !name.includes("교육청") && !name.includes("교육지원청") && !name.endsWith("청") && name !== "기타기관")
                        .map((name, idx) => {
                        const info = schoolApiMap[name];
                        const orderNumber = idx + 1;
                        return (
                          <div key={name} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between gap-4">
                            <div>
                              <div className="flex justify-between items-start">
                                <h4 className="font-semibold text-slate-900 text-sm flex items-center gap-1.5 leading-none">
                                  <span className="text-indigo-600 font-extrabold font-mono text-xs bg-indigo-50 border border-indigo-100/60 px-1.5 py-0.5 rounded">
                                    {String(orderNumber).padStart(2, '0')}
                                  </span>
                                  <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                                  {name}
                                  {info?.searchMethod === '수동' && (
                                    <span className="text-[9px] bg-amber-50 text-amber-600 border border-amber-200 px-1 rounded">수동 지정</span>
                                  )}
                                  {info?.districtClassification === '조회실패' && !info?.roadAddress.includes("구제") && (
                                    <span className="text-[9px] bg-red-50 text-red-600 border border-red-200 px-1 rounded">미탐색</span>
                                  )}
                                </h4>
                                
                                <span className={`px-2 py-0.5 rounded text-xs font-bold leading-normal ${
                                  info?.districtClassification === '창원' ? 'bg-indigo-100 text-indigo-800' :
                                  info?.districtClassification === '마산' ? 'bg-emerald-100 text-emerald-800' :
                                  info?.districtClassification === '진해' ? 'bg-amber-100 text-amber-800' :
                                  info?.districtClassification === '기타' ? 'bg-slate-100 text-slate-700' :
                                  'bg-red-50 text-red-700 border border-red-100'
                                }`}>
                                  분류: {info ? (info.districtClassification === '조회실패' ? '조회실패' : info.districtClassification) : '조회 중...'}
                                </span>
                              </div>

                              <p className="text-xs text-slate-500 mt-2 font-mono" title="도로명 주소">
                                <strong>도로명 주소:</strong> {info ? info.roadAddress : '나이스 API 조회 대기 중'}
                              </p>
                              <p className="text-xs text-slate-500 mt-0.5 font-mono" title="관할 지원청">
                                <strong>관할 교육청:</strong> {info ? info.jurisdiction : '정보 수집 대기 중'}
                              </p>
                            </div>

                            <div className="border-t border-slate-200/60 pt-3 flex justify-between items-center text-xs text-slate-400">
                              <span>검색 방식: {info?.searchMethod === '수동' ? '사용자 수동 편집' : '백엔드/로컬 API 크롤'}</span>
                              
                              <button 
                                onClick={() => startEditSchool(name)}
                                className="text-xs text-indigo-600 hover:text-indigo-800 font-medium flex items-center gap-1 hover:underline"
                                id={`school_edit_btn_${name}`}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                                수동 세부조정
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        )}
      </main>

      {/* 수동 세부조정 오버레이 (모달 형태) */}
      {editingSchoolName && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fadeIn" id="school_edit_modal">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-200 shadow-xl flex flex-col gap-4">
            <div>
              <h3 className="text-lg font-bold text-slate-950 font-display">학교 관리 상세 조정 ({editingSchoolName})</h3>
              <p className="text-xs text-slate-500">나이스 데이터에서 주소를 찾기 어렵거나 타지역으로 잘못 탐지된 관내 학교의 분류 지구를 수동으로 강제 동기화 보정해 주는 패널입니다.</p>
            </div>

            <div className="flex flex-col gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">매칭 도로명 주소:</label>
                <input 
                  type="text" 
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="w-full bg-slate-50 text-sm border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-600 rounded-xl px-3 py-2 text-slate-800 font-mono"
                  placeholder="예: 경상남도 창원시 마산합포구 용마로 22"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">행정구역 분류 (직접 입력 및 선택):</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editDistrict}
                    onChange={(e) => setEditDistrict(e.target.value)}
                    className="w-1/2 bg-slate-50 text-sm border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-600 rounded-xl px-3 py-2 text-slate-800 font-mono font-bold"
                    placeholder="예: 의령, 창원, 창원(마산)"
                  />
                  <select 
                    onChange={(e) => {
                      if (e.target.value) {
                        setEditDistrict(e.target.value);
                      }
                    }}
                    className="w-1/2 bg-slate-50 text-sm border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-600 rounded-xl px-2 py-2 text-slate-800"
                    defaultValue=""
                  >
                    <option value="" disabled>빠른 선택...</option>
                    <option value="창원">창원 (통합 전)</option>
                    <option value="마산">마산 (통합 전)</option>
                    <option value="진해">진해 (통합 전)</option>
                    <option value="창원(창원)">창원(창원) (통합 후 성산/의창)</option>
                    <option value="창원(마산)">창원(마산) (통합 후 합포/회원)</option>
                    <option value="창원(진해)">창원(진해) (통합 후 진해구)</option>
                    <option value="의령">의령군</option>
                    <option value="함안">함안군</option>
                    <option value="사천">사천시</option>
                    <option value="기타">기타 지역</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 mt-2">
              <button 
                onClick={() => setEditingSchoolName(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition"
                id="modal_cancel"
              >
                취소
              </button>
              <button 
                onClick={saveSchoolEdit}
                className="px-4 py-2 text-xs font-medium bg-slate-950 text-white hover:bg-slate-800 rounded-xl transition"
                id="modal_save"
              >
                변경 정보 적용
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 바닥 유틸 바 */}
      <footer className="border-t border-slate-200 bg-white/75 text-center py-4 text-xs text-slate-400 mt-auto" id="footer_section">
        <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row items-center justify-between gap-2">
          <span>© 2026 대한민국 교육공무원 임용발령 실근무 분석 시스템</span>
          <span className="font-mono flex items-center gap-1">
            <BookOpen className="w-3.5 h-3.5" />
            초등학교 교과경력 가산심사 증빙용 (민법 제160조 준수)
          </span>
        </div>
      </footer>
    </div>
  );
}
