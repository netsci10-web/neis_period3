const DEFAULTS = { neisUrl: '', analyzerUrl: 'http://localhost:3000/' };
const $ = (id) => document.getElementById(id);

function normalize(url) {
  if (!url) return '';
  const u = new URL(url.trim());
  if (!/^https?:$/.test(u.protocol)) throw new Error('http 또는 https 주소만 쓸 수 있습니다.');
  return u.href;
}

const builtIn = (host) => /(^|\.)neis\.go\.kr$/i.test(host) || /(^|\.)eduptl\.kr$/i.test(host) ||
  host === 'localhost' || host === '127.0.0.1' || host === 'netsci10-web.github.io';

chrome.storage.sync.get(DEFAULTS).then((s) => {
  $('neisUrl').value = s.neisUrl;
  $('analyzerUrl').value = s.analyzerUrl;
});

$('save').addEventListener('click', async () => {
  const msg = $('msg');
  msg.className = '';
  msg.textContent = '';
  try {
    const neisUrl = normalize($('neisUrl').value);
    const analyzerUrl = normalize($('analyzerUrl').value) || DEFAULTS.analyzerUrl;

    // 기본 목록에 없는 주소는 접근 권한을 요청 (버튼 클릭 안에서만 요청 가능)
    const origins = [neisUrl, analyzerUrl]
      .filter(Boolean)
      .map((u) => new URL(u))
      .filter((u) => !builtIn(u.hostname))
      .map((u) => `${u.origin}/*`);
    if (origins.length) {
      const granted = await chrome.permissions.request({ origins });
      if (!granted) throw new Error('주소 접근 권한이 거부되어 저장하지 않았습니다.');
    }

    await chrome.storage.sync.set({ neisUrl, analyzerUrl });
    msg.className = 'ok';
    msg.textContent = '저장했습니다. 분석기 탭을 새로고침하면 적용됩니다.';
  } catch (e) {
    msg.className = 'err';
    msg.textContent = `저장 실패: ${e.message || e}`;
  }
});
