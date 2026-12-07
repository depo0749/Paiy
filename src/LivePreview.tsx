import { useEffect, useRef, useState } from 'react';

type PFile = { path: string; content: string };
type Props = {
  api: string;
  projectId: string;
  entry?: string;
  overrides?: Record<string, string>;
  refreshKey?: number;
  telemetry?: boolean;
};

const esc = (s: string) => s.replace(/<\/(script|style)/gi, '<\\/$1');
const norm = (p: string) => p.replace(/^\.?\//, '');
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
const resolve = (base: string, ref: string) => {
  const parts = (base + ref).split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
};

const TELEMETRY = `<script>(function(){
var f=0,t=performance.now();
function loop(n){f++;if(n-t>=1000){parent.postMessage({paiy:'fps',fps:Math.round(f*1000/(n-t))},'*');f=0;t=n;}requestAnimationFrame(loop);}
requestAnimationFrame(loop);
window.addEventListener('error',function(e){parent.postMessage({paiy:'error',message:String(e.message)+' ('+(e.filename||'').split('/').pop()+':'+e.lineno+')'},'*');});
window.addEventListener('unhandledrejection',function(e){parent.postMessage({paiy:'error',message:'Promise: '+String(e.reason)},'*');});
var ol=console.log;console.log=function(){parent.postMessage({paiy:'log',message:[].slice.call(arguments).join(' ')},'*');ol.apply(console,arguments);};
})();<\/script>`;

export function buildPreviewDoc(files: PFile[], entry: string, telemetry: boolean): string {
  const map = new Map(files.map(f => [norm(f.path), f.content]));
  const entryPath = norm(entry);
  let html = map.get(entryPath);
  if (html === undefined) return '<body style="font-family:sans-serif;padding:24px;color:#888">Önizlenecek ' + entryPath + ' dosyası bulunamadı.</body>';
  const base = dirOf(entryPath);
  html = html.replace(/<link[^>]+rel=["']stylesheet["'][^>]*>/gi, tag => {
    const href = /href=["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href || /^(https?:)?\/\//i.test(href)) return '';
    const css = map.get(resolve(base, href));
    return css === undefined ? '' : '<style>' + esc(css) + '</style>';
  });
  html = html.replace(/<script([^>]*)\bsrc=["']([^"']+)["']([^>]*)><\/script>/gi, (_m, a, src, b) => {
    if (/^(https?:)?\/\//i.test(src)) return '';
    const js = map.get(resolve(base, src));
    return js === undefined ? '' : '<script' + a + b + '>' + esc(js) + '</script>';
  });
  const inject = telemetry ? TELEMETRY : '';
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + inject) : inject + html;
}

export default function LivePreview({ api, projectId, entry = 'index.html', overrides, refreshKey = 0, telemetry = false }: Props) {
  const [files, setFiles] = useState<PFile[]>([]);
  const [fps, setFps] = useState<number | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [run, setRun] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    fetch(api + '/api/projects/' + projectId + '/files', { credentials: 'include' })
      .then(r => r.json())
      .then(d => { if (alive) setFiles(d.files || []); })
      .catch(() => { if (alive) setError('Dosyalar yüklenemedi.'); });
    return () => { alive = false; };
  }, [api, projectId, refreshKey, run]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data?.paiy) return;
      if (e.data.paiy === 'fps') setFps(e.data.fps);
      if (e.data.paiy === 'error') setLogs(l => [...l.slice(-49), '⚠ ' + e.data.message]);
      if (e.data.paiy === 'log') setLogs(l => [...l.slice(-49), e.data.message]);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const merged = files.filter(f => !(overrides && f.path in overrides)).concat(Object.entries(overrides || {}).map(([path, content]) => ({ path, content })));
  const doc = buildPreviewDoc(merged, entry, telemetry);

  return (
    <div className="live-preview">
      <div className="live-preview-bar">
        <b>CANLI ÖNİZLEME</b>
        <small>{entry}{telemetry && fps !== null ? ' · ' + fps + ' FPS' : ''}</small>
        <button className="secondary-button" onClick={() => { setLogs([]); setFps(null); setRun(r => r + 1); }}>Yeniden başlat</button>
      </div>
      {error && <div className="project-error">{error}</div>}
      <iframe key={run + ':' + (telemetry ? 't' : 'p')} ref={frame} title="Önizleme" sandbox="allow-scripts" srcDoc={doc} className="live-preview-frame" />
      {telemetry && <pre className="live-preview-log">{logs.length ? logs.join('\n') : 'Oyun günlüğü ve hata çıktısı burada görünür.'}</pre>}
    </div>
  );
}
