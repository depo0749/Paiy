import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

type Props = { api: string; projectId: string; runtime: 'node' | 'python' };

export default function TerminalPanel({ api, projectId, runtime }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState('Bağlanıyor…');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!host.current || !projectId) return;
    const term = new Terminal({ cursorBlink: true, fontSize: 13, rows: 14, convertEol: false, theme: { background: '#0b1020' } });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current);
    const safeFit = () => { try { fit.fit(); } catch { /* host henüz ölçülemiyor */ } };
    safeFit();

    const url = api.replace(/^http/, 'ws') + '/ws/terminal?projectId=' + encodeURIComponent(projectId) + '&runtime=' + runtime;
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    const sendResize = () => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'r', c: term.cols, r: term.rows })); };
    ws.onopen = () => { setStatus('Hazırlanıyor…'); sendResize(); };
    ws.onmessage = (event) => {
      if (typeof event.data === 'string') {
        try {
          const msg = JSON.parse(event.data) as { t: string; m?: string };
          if (msg.t === 'ready') { setStatus(msg.m || 'Hazır'); term.focus(); }
          else if (msg.t === 's') setStatus(msg.m || '');
          else if (msg.t === 'e' || msg.t === 'x') { setStatus(msg.m || 'Bağlantı kapandı.'); term.write('\r\n\x1b[33m' + (msg.m || '') + '\x1b[0m\r\n'); }
        } catch { /* yoksay */ }
      } else term.write(new Uint8Array(event.data as ArrayBuffer));
    };
    ws.onclose = () => setStatus(s => (s.startsWith('Hazır') || s === 'Bağlanıyor…' || s === 'Hazırlanıyor…') ? 'Bağlantı kapandı.' : s);
    ws.onerror = () => setStatus('Terminal sunucusuna bağlanılamadı.');
    const data = term.onData(d => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'i', d })); });
    const onResize = () => { safeFit(); sendResize(); };
    window.addEventListener('resize', onResize);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    observer?.observe(host.current);
    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
      data.dispose();
      ws.close();
      term.dispose();
    };
  }, [api, projectId, runtime, attempt]);

  return (
    <div className="terminal-panel">
      <div className="live-preview-bar">
        <b>TERMİNAL</b>
        <small>{status}</small>
        <button className="secondary-button" onClick={() => setAttempt(a => a + 1)}>Yeni oturum</button>
      </div>
      <div ref={host} className="terminal-host" />
    </div>
  );
}
