import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 「나이스 임용발령 가져오기」 크롬 확장 프로그램과의 연결
 * - 확장 프로그램의 bridge.js가 이 페이지에 들어와 window.postMessage로 통신합니다.
 * - 이 앱은 나이스에 직접 접속하지 않습니다. 사용자가 로그인한 나이스 화면의 표를 확장 프로그램이 읽어 전달합니다.
 */

export type NeisImportStage = 'idle' | 'scanning' | 'login' | 'navigate' | 'reading' | 'done' | 'error';

export interface NeisImportResult {
  rows: string[][];
  rowCount: number;
  fetchedAt: string;
}

interface BridgeMessage {
  __neisPeriod: true;
  dir: 'ext' | 'app';
  type: string;
  [key: string]: unknown;
}

const isBridgeMessage = (data: unknown): data is BridgeMessage =>
  !!data && typeof data === 'object' && (data as BridgeMessage).__neisPeriod === true && (data as BridgeMessage).dir === 'ext';

const post = (type: string) =>
  window.postMessage({ __neisPeriod: true, dir: 'app', type }, window.location.origin);

export function useNeisBridge(onResult: (result: NeisImportResult) => void) {
  const [installed, setInstalled] = useState<boolean | null>(null); // null = 확인 중
  const [stage, setStage] = useState<NeisImportStage>('idle');
  const [message, setMessage] = useState<string>('');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!isBridgeMessage(msg)) return;

      switch (msg.type) {
        case 'READY':
          setInstalled(true);
          break;
        case 'STATUS':
          setStage((msg.stage as NeisImportStage) || 'scanning');
          setMessage(String(msg.text ?? ''));
          setErrorCode(null);
          break;
        case 'RESULT': {
          const rows = Array.isArray(msg.rows) ? (msg.rows as unknown[][]).map(r => (Array.isArray(r) ? r.map(c => String(c ?? '')) : [])) : [];
          setStage('done');
          setMessage(`나이스에서 임용발령 기록 ${Number(msg.rowCount) || 0}건을 가져왔습니다.`);
          onResultRef.current({ rows, rowCount: Number(msg.rowCount) || 0, fetchedAt: String(msg.fetchedAt ?? '') });
          break;
        }
        case 'ERROR':
          setStage('error');
          setMessage(String(msg.text ?? '가져오기에 실패했습니다.'));
          setErrorCode(typeof msg.code === 'string' ? msg.code : null);
          break;
        case 'CANCELLED':
          setStage('idle');
          setMessage(String(msg.text ?? ''));
          break;
      }
    };
    window.addEventListener('message', handler);
    post('PING');
    const timer = window.setTimeout(() => setInstalled(prev => (prev === null ? false : prev)), 1500);
    return () => {
      window.removeEventListener('message', handler);
      window.clearTimeout(timer);
    };
  }, []);

  const start = useCallback(() => {
    setStage('scanning');
    setMessage('나이스 연결을 확인하고 있습니다…');
    setErrorCode(null);
    post('IMPORT');
  }, []);

  const cancel = useCallback(() => {
    post('CANCEL');
    setStage('idle');
    setMessage('');
  }, []);

  const recheck = useCallback(() => {
    setInstalled(null);
    post('PING');
    window.setTimeout(() => setInstalled(prev => (prev === null ? false : prev)), 1500);
  }, []);

  const busy = stage === 'scanning' || stage === 'login' || stage === 'navigate' || stage === 'reading';
  return { installed, stage, message, errorCode, busy, start, cancel, recheck };
}
