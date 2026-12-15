// 실근무경력 분석기 페이지 ↔ 확장 프로그램 중계 스크립트
// 페이지와는 window.postMessage로, 확장 프로그램 내부와는 chrome.runtime 메시지로 통신합니다.
(() => {
  if (window.__neisPeriodBridge) return;
  window.__neisPeriodBridge = true;

  const VERSION = chrome.runtime.getManifest().version;
  const toPage = (type, payload = {}) =>
    window.postMessage({ __neisPeriod: true, dir: 'ext', type, ...payload }, location.origin);

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const msg = event.data;
    if (!msg || msg.__neisPeriod !== true || msg.dir !== 'app') return;

    if (msg.type === 'PING') {
      toPage('READY', { version: VERSION });
      // 툴바 버튼으로 먼저 가져온 결과가 기다리고 있으면 받아 옵니다 (페이지가 수신 준비된 뒤에만)
      chrome.runtime.sendMessage({ type: 'BRIDGE_HELLO' }).catch(() => {});
    } else if (msg.type === 'IMPORT') {
      chrome.runtime.sendMessage({ type: 'START_IMPORT' }).catch(() => {
        toPage('ERROR', { text: '확장 프로그램과 연결하지 못했습니다. 확장 프로그램을 새로고침한 뒤 다시 시도하세요.' });
      });
    } else if (msg.type === 'CANCEL') {
      chrome.runtime.sendMessage({ type: 'CANCEL_IMPORT' }).catch(() => {});
    }
  });

  // 확장 프로그램 → 페이지
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.target === 'bridge') toPage(msg.type, msg.payload || {});
  });

  const announce = () => toPage('READY', { version: VERSION });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', announce, { once: true });
  } else {
    announce();
  }
})();
