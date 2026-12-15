// 나이스 → 실근무경력 분석기 가져오기 흐름 제어 (서비스 워커)
//
// [분석기에서 「나이스에서 가져오기」를 누르면]
//  1) 열려 있는 나이스 탭을 모두 살펴봄
//     - 임용발령 표가 이미 보이면 → 바로 읽어서 분석기로 전달
//  2) 표가 없으면 나이스 탭(없으면 새로 열기)을 앞으로 가져와 감시 시작
//     - 로그인 안 됨 → "인증서로 로그인하세요" 안내, 로그인될 때까지 대기
//     - 로그인 됨   → "임용발령 조회 화면을 여세요" 안내, 표가 나타나면 자동 전달
//  ※ 인증서 로그인은 사용자가 직접 합니다. 확장 프로그램은 비밀번호·인증서를 다루지 않습니다.

const DEFAULT_SETTINGS = { neisUrl: '', analyzerUrl: 'http://localhost:3000/' };
const BUILTIN_NEIS_HOSTS = [/(^|\.)neis\.go\.kr$/i, /(^|\.)eduptl\.kr$/i];

// ---------- 설정 ----------
async function getSettings() {
  const s = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...s };
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

function isNeisUrl(url, settings) {
  const host = hostOf(url);
  if (!host) return false;
  if (BUILTIN_NEIS_HOSTS.some((re) => re.test(host))) return true;
  const custom = hostOf(settings.neisUrl);
  return !!custom && host === custom;
}

function isAnalyzerUrl(url, settings) {
  const host = hostOf(url);
  if (host === 'localhost' || host === '127.0.0.1') return true;
  if (/^https:\/\/netsci10-web\.github\.io\/neis_period3\//.test(url)) return true; // 공식 배포 주소
  try { return new URL(url).origin === new URL(settings.analyzerUrl).origin; } catch { return false; }
}

// ---------- 작업 상태 (서비스 워커가 재시작돼도 유지) ----------
async function getJob() {
  return (await chrome.storage.session.get('job')).job || null;
}
async function setJob(job) {
  if (job) await chrome.storage.session.set({ job });
  else await chrome.storage.session.remove('job');
}

// ---------- 분석기 탭으로 알림 ----------
async function toAnalyzer(tabId, type, payload) {
  if (tabId == null) return;
  try {
    await chrome.tabs.sendMessage(tabId, { target: 'bridge', type, payload });
  } catch {
    /* 분석기 탭이 닫혔거나 새로고침 중 */
  }
}
const status = (job, stage, text) => toAnalyzer(job.analyzerTabId, 'STATUS', { stage, text });

// ---------- 나이스 탭 조작 ----------
async function injectAgent(tabId, frameIds) {
  const target = frameIds ? { tabId, frameIds } : { tabId, allFrames: true };
  try {
    await chrome.scripting.executeScript({ target, files: ['neis-agent.js'] });
  } catch {
    /* 권한이 없는 프레임(다른 사이트 광고 등)은 건너뜀 */
  }
}

async function toAgent(tabId, msg, frameId) {
  try {
    await chrome.tabs.sendMessage(tabId, { target: 'agent', ...msg }, frameId != null ? { frameId } : undefined);
  } catch { /* 에이전트가 아직 없는 프레임 */ }
}

/** WebSquare 그리드라면 프레임워크 API로 전체 행 읽기 (페이지 MAIN 영역에서 실행, 실패 시 null) */
function readWebSquareGrids() {
  try {
    const W = window.WebSquare;
    if (!W) return null;
    const DATE_HEADER = /발령일자|발령일|임용일자|임용일|기간/;
    const getComp = (id) => {
      try {
        return (W.util && typeof W.util.getComponentById === 'function' && W.util.getComponentById(id)) ||
          (window.$p && typeof window.$p.getComponentById === 'function' && window.$p.getComponentById(id)) || null;
      } catch { return null; }
    };
    let best = null;
    for (const el of document.querySelectorAll('[id]')) {
      if (!/\bw2grid\b/.test(el.className || '')) continue;
      const comp = getComp(el.id);
      if (!comp) continue;
      const rowCount = typeof comp.getRowCount === 'function' ? comp.getRowCount()
        : typeof comp.getDataLength === 'function' ? comp.getDataLength() : 0;
      const colCount = typeof comp.getColumnCount === 'function' ? comp.getColumnCount() : 0;
      const getCell = typeof comp.getCellDisplayData === 'function' ? comp.getCellDisplayData.bind(comp)
        : typeof comp.getCellData === 'function' ? comp.getCellData.bind(comp) : null;
      if (!rowCount || !colCount || !getCell) continue;
      const header = [];
      for (let c = 0; c < colCount; c++) {
        let h = '';
        try {
          const id = typeof comp.getHeaderID === 'function' ? comp.getHeaderID(c) : null;
          h = id && typeof comp.getHeaderValue === 'function' ? String(comp.getHeaderValue(id) ?? '') : '';
        } catch { /* 무시 */ }
        header.push(h.replace(/\s+/g, ' ').trim());
      }
      if (!header.some((h) => DATE_HEADER.test(h.replace(/\s/g, '')))) continue;
      const rows = [];
      for (let r = 0; r < rowCount; r++) {
        const row = [];
        for (let c = 0; c < colCount; c++) {
          let v = '';
          try { v = String(getCell(r, c) ?? ''); } catch { /* 무시 */ }
          row.push(v.replace(/\s+/g, ' ').trim());
        }
        rows.push(row);
      }
      if (!best || rows.length > best.dataRowCount) best = { rows: [header, ...rows], dataRowCount: rows.length };
    }
    return best;
  } catch {
    return null;
  }
}

/** 탭 하나를 즉시 살펴보기 → { state, table?, frameUrl?, title? } */
async function scanTab(tabId) {
  await injectAgent(tabId);
  let frames = [];
  try {
    frames = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: () => (window.__neisPeriodAgent ? window.__neisPeriodAgent.scan() : null),
    });
  } catch { /* 탭 접근 불가 */ }

  let best = null;
  let sawLoggedIn = false;
  let sawLoggedOut = false;
  for (const f of frames) {
    const r = f && f.result;
    if (!r) continue;
    if (r.state === 'table' && r.table && (!best || r.table.dataRowCount > best.table.dataRowCount)) best = r;
    if (r.state === 'loggedIn') sawLoggedIn = true;
    if (r.state === 'loggedOut') sawLoggedOut = true;
  }

  // WebSquare 그리드 API로 더 많은 행을 읽을 수 있으면 그쪽을 사용 (가상 스크롤 대비)
  try {
    const main = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      func: readWebSquareGrids,
    });
    for (const f of main) {
      const t = f && f.result;
      if (t && t.dataRowCount > 0 && (!best || t.dataRowCount > best.table.dataRowCount)) {
        best = { state: 'table', table: t };
      }
    }
  } catch { /* 무시 */ }

  if (best) return best;
  if (sawLoggedIn) return { state: 'loggedIn' };
  if (sawLoggedOut) return { state: 'loggedOut' };
  return { state: 'unknown' };
}

async function focusTab(tabId) {
  try {
    const tab = await chrome.tabs.update(tabId, { active: true });
    if (tab && tab.windowId != null) await chrome.windows.update(tab.windowId, { focused: true });
  } catch { /* 무시 */ }
}

// ---------- 완료 처리 ----------
async function deliver(analyzerTabId, table, source) {
  const payload = { rows: table.rows, rowCount: table.dataRowCount, source, fetchedAt: new Date().toISOString() };
  if (analyzerTabId != null) {
    await toAnalyzer(analyzerTabId, 'RESULT', payload);
    await focusTab(analyzerTabId);
    return;
  }
  // 툴바 버튼으로 시작한 경우: 분석기 탭을 찾거나 열고, 결과를 맡겨 둠 (분석기 페이지가 준비되면 가져감)
  await chrome.storage.session.set({ pendingResult: payload });
  const settings = await getSettings();
  const tabs = await chrome.tabs.query({});
  const existing = tabs.find((t) => t.url && isAnalyzerUrl(t.url, settings));
  if (existing) {
    await focusTab(existing.id);
    // 이미 열린 분석기라면 바로 전달
    const { pendingResult } = await chrome.storage.session.get('pendingResult');
    if (pendingResult) {
      await toAnalyzer(existing.id, 'RESULT', pendingResult);
      await chrome.storage.session.remove('pendingResult');
    }
  } else {
    await chrome.tabs.create({ url: settings.analyzerUrl, active: true });
  }
}

async function finishJob(job, table, frameUrl) {
  await setJob(null);
  await toAgent(job.neisTabId, { type: 'STOP', keepPanel: true });
  await toAgent(job.neisTabId, { type: 'PANEL', stage: 'done', extra: `(${table.dataRowCount}건)` }, 0);
  await deliver(job.analyzerTabId, table, { frameUrl: frameUrl || '' });
}

// ---------- 가져오기 시작 ----------
async function startImport(analyzerTabId) {
  const settings = await getSettings();
  const old = await getJob();
  if (old && old.neisTabId != null) await toAgent(old.neisTabId, { type: 'STOP' });

  const job = { analyzerTabId, neisTabId: null, startedAt: Date.now(), stage: 'scanning' };
  await setJob(job);
  await status(job, 'scanning', '열려 있는 나이스 화면을 확인하고 있습니다…');

  // 1) 열려 있는 나이스 탭 확인
  const tabs = (await chrome.tabs.query({})).filter((t) => t.url && isNeisUrl(t.url, settings));
  let loggedInTab = null;
  let anyTab = null;
  for (const t of tabs) {
    const r = await scanTab(t.id);
    if (r.state === 'table') {
      job.neisTabId = t.id;
      await status(job, 'reading', `나이스 화면에서 임용발령 기록 ${r.table.dataRowCount}건을 찾았습니다.`);
      await finishJob(job, r.table, t.url);
      return;
    }
    if (r.state === 'loggedIn' && !loggedInTab) loggedInTab = t;
    if (!anyTab) anyTab = t;
    if (r.state === 'loggedIn') rememberNeisUrl(t.url, settings);
  }

  // 2) 감시할 나이스 탭 정하기 (로그인된 탭 > 아무 나이스 탭 > 새 탭)
  let target = loggedInTab || anyTab;
  let loggedIn = !!loggedInTab;
  if (!target) {
    if (!settings.neisUrl) {
      await setJob(null);
      await toAnalyzer(analyzerTabId, 'ERROR', {
        code: 'NO_NEIS_URL',
        text: '열려 있는 나이스 창이 없고, 나이스 접속 주소도 아직 설정되지 않았습니다. 나이스(업무포털)를 한 번 열어 두거나 확장 프로그램 설정에서 평소 쓰는 나이스 주소를 입력하세요.',
      });
      chrome.runtime.openOptionsPage();
      return;
    }
    target = await chrome.tabs.create({ url: settings.neisUrl, active: true });
    job.openedByExtension = true;
  }
  job.neisTabId = target.id;
  job.stage = loggedIn ? 'navigate' : 'login';
  await setJob(job);

  await focusTab(target.id);
  await injectAgent(target.id);
  await toAgent(target.id, { type: 'WATCH' });
  await toAgent(target.id, { type: 'PANEL', stage: job.stage }, 0);
  await status(job, job.stage, loggedIn
    ? '나이스에 로그인되어 있습니다. 나이스 창에서 임용발령 조회 화면을 열면 자동으로 가져옵니다.'
    : '나이스 창을 열었습니다. 인증서로 로그인해 주세요. 로그인 후 임용발령 조회 화면을 열면 자동으로 가져옵니다.');
}

async function rememberNeisUrl(url, settings) {
  if (settings.neisUrl) return;
  try {
    await chrome.storage.sync.set({ neisUrl: new URL(url).origin + '/' });
  } catch { /* 무시 */ }
}

async function cancelImport(reason) {
  const job = await getJob();
  if (!job) return;
  await setJob(null);
  if (job.neisTabId != null) await toAgent(job.neisTabId, { type: 'STOP' });
  await toAnalyzer(job.analyzerTabId, 'CANCELLED', { text: reason || '가져오기를 취소했습니다.' });
}

// 툴바 버튼: 지금 보고 있는 나이스 화면에서 바로 보내기
async function sendFromCurrentTab(tab) {
  const settings = await getSettings();
  if (!tab || !tab.url || !isNeisUrl(tab.url, settings)) {
    chrome.runtime.openOptionsPage();
    return;
  }
  const r = await scanTab(tab.id);
  if (r.state === 'table') {
    rememberNeisUrl(tab.url, settings);
    await toAgent(tab.id, { type: 'PANEL', stage: 'done', extra: `(${r.table.dataRowCount}건)` }, 0);
    const job = await getJob();
    if (job && job.neisTabId === tab.id) await finishJob(job, r.table, tab.url);
    else await deliver(null, r.table, { frameUrl: tab.url });
  } else {
    await toAgent(tab.id, { type: 'PANEL', stage: r.state === 'loggedOut' ? 'login' : 'notfound' }, 0);
  }
}

// ---------- 이벤트 ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    const settings = await getSettings();
    const tabId = sender.tab && sender.tab.id;
    const senderUrl = (sender.tab && sender.tab.url) || sender.url || '';

    switch (msg && msg.type) {
      case 'START_IMPORT':
        if (tabId != null && isAnalyzerUrl(senderUrl, settings)) await startImport(tabId);
        break;
      case 'CANCEL_IMPORT':
        await cancelImport();
        break;
      case 'BRIDGE_HELLO': {
        if (tabId == null || !isAnalyzerUrl(senderUrl, settings)) break;
        const { pendingResult } = await chrome.storage.session.get('pendingResult');
        if (pendingResult) {
          await chrome.storage.session.remove('pendingResult');
          await toAnalyzer(tabId, 'RESULT', pendingResult);
        }
        break;
      }
      case 'AGENT_FOUND': {
        const job = await getJob();
        if (!job || job.neisTabId !== tabId) break;
        // WebSquare API로 더 많은 행을 읽을 수 있는지 한 번 더 확인
        const full = await scanTab(tabId);
        const table = full.state === 'table' && full.table.dataRowCount >= msg.table.dataRowCount ? full.table : msg.table;
        await status(job, 'reading', `임용발령 기록 ${table.dataRowCount}건을 읽었습니다.`);
        await finishJob(job, table, msg.frameUrl);
        break;
      }
      case 'AGENT_STATE': {
        const job = await getJob();
        if (!job || job.neisTabId !== tabId) break;
        if (msg.state === 'loggedIn' && job.stage !== 'navigate') {
          job.stage = 'navigate';
          await setJob(job);
          rememberNeisUrl(senderUrl, settings);
          await toAgent(tabId, { type: 'PANEL', stage: 'navigate' }, 0);
          await status(job, 'navigate', '로그인이 확인되었습니다. 나이스에서 임용발령 조회 화면을 열고 [조회]를 누르세요.');
        } else if (msg.state === 'loggedOut' && msg.isTop && job.stage !== 'login') {
          job.stage = 'login';
          await setJob(job);
          await toAgent(tabId, { type: 'PANEL', stage: 'login' }, 0);
          await status(job, 'login', '나이스 로그인이 필요합니다. 나이스 창에서 인증서로 로그인해 주세요.');
        }
        break;
      }
      case 'AGENT_MANUAL_SCAN': {
        if (tabId == null) break;
        await toAgent(tabId, { type: 'PANEL', stage: 'reading' }, 0);
        const r = await scanTab(tabId);
        const job = await getJob();
        if (r.state === 'table') {
          if (job && job.neisTabId === tabId) await finishJob(job, r.table, senderUrl);
          else {
            await toAgent(tabId, { type: 'PANEL', stage: 'done', extra: `(${r.table.dataRowCount}건)` }, 0);
            await deliver(null, r.table, { frameUrl: senderUrl });
          }
        } else {
          await toAgent(tabId, { type: 'PANEL', stage: 'notfound' }, 0);
        }
        break;
      }
      case 'AGENT_TIMEOUT':
        await cancelImport('20분 동안 임용발령 화면이 나타나지 않아 가져오기를 멈췄습니다. 다시 시도하세요.');
        break;
      default:
        break;
    }
  })().finally(() => sendResponse({ ok: true }));
  return true;
});

// 나이스 탭이 페이지/프레임을 새로 불러오면 에이전트를 다시 넣고 감시를 이어감 (로그인 후 화면 전환 대응)
chrome.webNavigation.onCompleted.addListener(async (details) => {
  const job = await getJob();
  if (!job || job.neisTabId !== details.tabId) return;
  await injectAgent(details.tabId, [details.frameId]);
  await toAgent(details.tabId, { type: 'WATCH' }, details.frameId);
  if (details.frameId === 0) await toAgent(details.tabId, { type: 'PANEL', stage: job.stage }, 0);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const job = await getJob();
  if (!job) return;
  if (job.neisTabId === tabId) await cancelImport('나이스 창이 닫혀 가져오기를 멈췄습니다.');
  else if (job.analyzerTabId === tabId) {
    await setJob(null);
    if (job.neisTabId != null) await toAgent(job.neisTabId, { type: 'STOP' });
  }
});

chrome.action.onClicked.addListener((tab) => sendFromCurrentTab(tab));

// 설정한 분석기 주소(배포 주소)에 중계 스크립트 등록
async function registerBridge() {
  const settings = await getSettings();
  try {
    await chrome.scripting.unregisterContentScripts({ ids: ['bridge-custom'] });
  } catch { /* 처음 등록 */ }
  let origin;
  try { origin = new URL(settings.analyzerUrl).origin; } catch { return; }
  const host = hostOf(origin);
  if (host === 'localhost' || host === '127.0.0.1') return; // manifest에 이미 등록됨
  if (settings.analyzerUrl.startsWith('https://netsci10-web.github.io/neis_period3/')) return;
  const pattern = `${origin}/*`;
  if (!(await chrome.permissions.contains({ origins: [pattern] }))) return;
  await chrome.scripting.registerContentScripts([{
    id: 'bridge-custom',
    matches: [pattern],
    js: ['bridge.js'],
    runAt: 'document_start',
  }]);
}

chrome.runtime.onInstalled.addListener(() => registerBridge());
chrome.runtime.onStartup.addListener(() => registerBridge());
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.analyzerUrl) registerBridge();
});
chrome.permissions.onAdded.addListener(() => registerBridge());
