// 나이스 화면(모든 프레임)에 주입되는 에이전트
// - 로그인 상태 판별
// - 임용발령 표 찾기·읽기 (가상 스크롤 표는 스크롤하며 모든 행 수집)
// - 로그인/화면 이동을 기다리며 감시하고, 표가 나타나면 확장 프로그램으로 전달
// - 최상위 프레임에는 안내 패널 표시
(() => {
  if (window.__neisPeriodAgent) return;

  const DATE_HEADER = /발령일자|발령일|임용일자|임용일|발령기간|기간/;
  const OTHER_HEADER = /발령종류|발령구분|임용구분|임용종류|임용사항|발령사항|발령내용|소속|부서|근무지|발령기관|직위|직급/;
  const DATE_VALUE = /(19|20)\d{2}\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}|(19|20)\d{6}/;
  const POLL_MS = 1500;
  const WATCH_LIMIT_MS = 20 * 60 * 1000;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cellText = (el) => (el.innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const isHidden = (el) => el.getClientRects().length === 0;

  /** 표 요소(table 또는 ARIA grid) → 2차원 문자열 배열 (colspan은 같은 글자로 채워 열 맞춤) */
  function readMatrix(el) {
    const out = [];
    if (el.tagName === 'TABLE') {
      for (const row of el.rows) {
        if (row.closest('table') !== el) continue; // 중첩 표의 행 제외
        const cells = [];
        for (const cell of row.cells) {
          if (isHidden(cell)) continue;
          const t = cellText(cell);
          const span = Math.min(Math.max(cell.colSpan || 1, 1), 20);
          for (let i = 0; i < span; i++) cells.push(t);
        }
        if (cells.length) out.push(cells);
      }
    } else {
      for (const row of el.querySelectorAll('[role="row"]')) {
        const cells = [...row.querySelectorAll('[role="columnheader"],[role="gridcell"],[role="cell"],[role="rowheader"]')]
          .filter((c) => !isHidden(c))
          .map(cellText);
        if (cells.length) out.push(cells);
      }
    }
    return out;
  }

  const isHeaderRow = (row) => {
    const short = row.filter((c) => c && c.length <= 20);
    return short.some((c) => DATE_HEADER.test(c.replace(/\s/g, ''))) &&
      short.some((c) => OTHER_HEADER.test(c.replace(/\s/g, '')));
  };
  const isDataRow = (row) => row.some((c) => DATE_VALUE.test(c));

  /** 스크롤 가능한 조상(또는 근처의 세로 스크롤 막대) 찾기 */
  function findScroller(el) {
    let node = el;
    for (let i = 0; i < 10 && node && node !== document.body; i++) {
      const st = getComputedStyle(node);
      if (/(auto|scroll)/.test(st.overflowY) && node.scrollHeight > node.clientHeight + 4) return node;
      node = node.parentElement;
    }
    // 표 본문과 스크롤 막대가 분리된 그리드(예: WebSquare)
    let box = el.parentElement;
    for (let i = 0; i < 6 && box; i++, box = box.parentElement) {
      for (const cand of box.querySelectorAll('div')) {
        const st = getComputedStyle(cand);
        if (/(auto|scroll)/.test(st.overflowY) && cand.scrollHeight > cand.clientHeight + 4) return cand;
      }
    }
    return null;
  }

  /** 화면에 보이는 임용발령 표 찾기 → { header, bodyEl, rows, score } */
  function locate() {
    const candidates = [...document.querySelectorAll('table, [role="grid"], [role="treegrid"]')];
    let best = null;
    for (const el of candidates) {
      if (isHidden(el)) continue;
      const m = readMatrix(el);
      const h = m.findIndex(isHeaderRow);
      if (h === -1) continue;
      const header = m[h];
      let bodyEl = el;
      let rows = m.slice(h + 1).filter(isDataRow);

      if (rows.length === 0) {
        // 머리글 표와 본문 표가 분리된 그리드: 가까운 조상 안에서 날짜가 든 표를 찾음
        let box = el.parentElement;
        for (let i = 0; i < 8 && box && rows.length === 0; i++, box = box.parentElement) {
          for (const t of box.querySelectorAll('table')) {
            if (t === el || t.contains(el) || el.contains(t) || isHidden(t)) continue;
            const tm = readMatrix(t).filter(isDataRow);
            if (tm.length > rows.length) {
              rows = tm;
              bodyEl = t;
            }
          }
        }
      }
      const score = rows.length;
      if (score > 0 && (!best || score > best.score)) best = { header, bodyEl, rows, score };
    }
    return best;
  }

  /** 가상 스크롤까지 고려해 모든 행 수집 */
  async function extractFull() {
    const found = locate();
    if (!found) return null;
    const { header, bodyEl } = found;
    const seen = new Map();
    const collect = () => {
      const m = bodyEl === null ? [] : readMatrix(bodyEl);
      for (const r of m) {
        if (!isDataRow(r) || isHeaderRow(r)) continue;
        const key = r.join('␟');
        if (!seen.has(key)) seen.set(key, r);
      }
    };
    collect();

    const scroller = findScroller(bodyEl);
    if (scroller) {
      const original = scroller.scrollTop;
      try {
        scroller.scrollTop = 0;
        await sleep(200);
        for (let i = 0; i < 300; i++) {
          collect();
          if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) break;
          const before = scroller.scrollTop;
          scroller.scrollTop = before + Math.max(20, scroller.clientHeight * 0.7);
          if (scroller.scrollTop === before) break;
          await sleep(150);
        }
        collect();
      } finally {
        scroller.scrollTop = original;
      }
    }
    const rows = [...seen.values()];
    return { rows: [header, ...rows], dataRowCount: rows.length };
  }

  /** 로그인 상태 추정: 'loggedIn' | 'loggedOut' | 'unknown' */
  function loginState() {
    const text = (document.body?.innerText || '').slice(0, 200000);
    if (/로그아웃|LOGOUT|Log\s*out/i.test(text)) return 'loggedIn';
    const pw = [...document.querySelectorAll('input[type="password"]')].some((i) => !isHidden(i));
    if (pw || /인증서\s*로그인|인증서\s*선택|공동인증서|행정전자서명|EPKI|GPKI|간편\s*인증|로그인\s*하기/.test(text)) return 'loggedOut';
    return 'unknown';
  }

  /** 한 번 살펴보기 (백그라운드의 즉시 조회용) */
  async function scan() {
    const table = await extractFull();
    return {
      state: table && table.dataRowCount > 0 ? 'table' : loginState(),
      table,
      frameUrl: location.href,
      title: document.title,
      isTop: window === window.top,
    };
  }

  // ---------- 감시 모드 ----------
  let watchTimer = null;
  let watchStarted = 0;
  let lastState = '';
  let lastSentAt = 0;
  let sending = false;

  async function tick() {
    if (Date.now() - watchStarted > WATCH_LIMIT_MS) {
      stopWatch();
      chrome.runtime.sendMessage({ type: 'AGENT_TIMEOUT' }).catch(() => {});
      return;
    }
    if (sending) return;
    const quick = locate();
    if (quick && quick.score > 0) {
      sending = true;
      try {
        const table = await extractFull();
        if (table && table.dataRowCount > 0) {
          stopWatch();
          await chrome.runtime.sendMessage({
            type: 'AGENT_FOUND',
            table,
            frameUrl: location.href,
            title: document.title,
          }).catch(() => {});
          return;
        }
      } finally {
        sending = false;
      }
    }
    const state = loginState();
    // 상태가 바뀌었거나 10초마다(서비스 워커 재시작 대비) 보고
    if (state !== lastState || Date.now() - lastSentAt > 10000) {
      lastState = state;
      lastSentAt = Date.now();
      chrome.runtime.sendMessage({ type: 'AGENT_STATE', state, isTop: window === window.top }).catch(() => {});
    }
  }

  function startWatch() {
    if (watchTimer) return;
    watchStarted = Date.now();
    lastState = '';
    watchTimer = setInterval(tick, POLL_MS);
    tick();
  }

  function stopWatch() {
    if (watchTimer) clearInterval(watchTimer);
    watchTimer = null;
  }

  // ---------- 안내 패널 (최상위 프레임만) ----------
  const PANEL_ID = '__neis_period_panel';
  const MESSAGES = {
    login: {
      icon: '🔐',
      title: '나이스 로그인을 기다리는 중',
      body: '인증서로 로그인한 뒤 임용발령(전체) 조회 화면을 열고 [조회]를 누르세요. 표가 나타나면 자동으로 가져옵니다.',
    },
    navigate: {
      icon: '📋',
      title: '로그인 확인됨 — 임용발령 화면을 열어 주세요',
      body: '임용발령(전체) 기록을 조회하는 화면을 열고 [조회]를 누르세요. 표가 나타나면 자동으로 가져옵니다.',
    },
    reading: { icon: '⏳', title: '임용발령 기록을 읽는 중', body: '잠시만 기다려 주세요.' },
    done: { icon: '✅', title: '가져오기 완료', body: '실근무경력 분석기 탭으로 이동합니다.' },
    notfound: {
      icon: '⚠️',
      title: '이 화면에서 임용발령 표를 찾지 못했습니다',
      body: '발령일자·발령종류(또는 임용사항) 열이 있는 조회 결과가 화면에 보이는지 확인하세요.',
    },
  };

  function showPanel(stage, extra) {
    if (window !== window.top) return;
    const info = MESSAGES[stage];
    if (!info) return hidePanel();
    let panel = document.getElementById(PANEL_ID);
    if (!panel) {
      panel = document.createElement('div');
      panel.id = PANEL_ID;
      panel.setAttribute('style', [
        'position:fixed', 'right:20px', 'bottom:20px', 'z-index:2147483647', 'width:320px',
        'background:#fff', 'border:1px solid #c7d2fe', 'border-radius:14px',
        'box-shadow:0 10px 30px rgba(30,41,59,.25)', 'padding:14px 16px',
        'font:13px/1.5 "Malgun Gothic","Apple SD Gothic Neo",sans-serif', 'color:#0f172a',
      ].join(';'));
      document.documentElement.appendChild(panel);
    }
    panel.innerHTML = '';
    const head = document.createElement('div');
    head.setAttribute('style', 'font-weight:700;color:#4338ca;margin-bottom:4px');
    head.textContent = `${info.icon} ${info.title}`;
    const body = document.createElement('div');
    body.setAttribute('style', 'color:#334155');
    body.textContent = extra ? `${info.body} ${extra}` : info.body;
    const sub = document.createElement('div');
    sub.setAttribute('style', 'font-size:11px;color:#94a3b8;margin-top:6px');
    sub.textContent = '실근무경력 분석기 · 화면에 보이는 내용만 읽으며 로그인 정보는 다루지 않습니다';
    panel.append(head, body, sub);

    if (stage === 'navigate' || stage === 'notfound' || stage === 'login') {
      const bar = document.createElement('div');
      bar.setAttribute('style', 'display:flex;gap:6px;margin-top:10px');
      const mk = (label, primary, onClick) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.setAttribute('style', `flex:1;padding:6px 8px;border-radius:8px;cursor:pointer;font:inherit;font-size:12px;font-weight:700;${
          primary ? 'background:#4f46e5;color:#fff;border:0' : 'background:#f1f5f9;color:#334155;border:1px solid #e2e8f0'}`);
        b.addEventListener('click', onClick);
        return b;
      };
      bar.append(mk('지금 화면에서 가져오기', true, () =>
        chrome.runtime.sendMessage({ type: 'AGENT_MANUAL_SCAN' }).catch(() => {})));
      bar.append(mk('취소', false, () =>
        chrome.runtime.sendMessage({ type: 'CANCEL_IMPORT' }).catch(() => {})));
      panel.append(bar);
    }
    if (stage === 'done') setTimeout(hidePanel, 2500);
  }

  function hidePanel() {
    document.getElementById(PANEL_ID)?.remove();
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.target !== 'agent') return;
    if (msg.type === 'WATCH') startWatch();
    else if (msg.type === 'STOP') { stopWatch(); if (msg.keepPanel !== true) hidePanel(); }
    else if (msg.type === 'PANEL') showPanel(msg.stage, msg.extra);
  });

  window.__neisPeriodAgent = { scan, startWatch, stopWatch, showPanel, hidePanel };
})();
