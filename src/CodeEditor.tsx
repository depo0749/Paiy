import { useEffect, useRef } from 'react';
import Editor, { loader, type OnMount } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';

type WorkerEnvironment = typeof globalThis & {
  MonacoEnvironment?: {
    getWorker: (_workerId: string, label: string) => Worker;
  };
};

const workerHost = globalThis as WorkerEnvironment;
workerHost.MonacoEnvironment = {
  getWorker(_workerId, label) {
    if (label === 'json') return new jsonWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker();
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker();
    if (label === 'typescript' || label === 'javascript') return new tsWorker();
    return new editorWorker();
  },
};

// Use the locally bundled Monaco instance instead of fetching editor assets from a CDN.
loader.config({ monaco });

type CodeEditorProps = {
  path: string;
  language: string;
  value: string;
  onChange: (value: string) => void;
  onSave?: () => void;
  onRun?: () => void;
};

export default function CodeEditor({
  path,
  language,
  value,
  onChange,
  onSave,
  onRun,
}: CodeEditorProps) {
  const saveRef = useRef(onSave);
  const runRef = useRef(onRun);

  useEffect(() => {
    saveRef.current = onSave;
    runRef.current = onRun;
  }, [onSave, onRun]);

  const handleMount: OnMount = (editor) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveRef.current?.());
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current?.());
  };

  return (
    <div className="ide-monaco-editor">
      <Editor
        path={path}
        language={language}
        value={value}
        theme="vs-dark"
        onChange={(nextValue) => onChange(nextValue ?? '')}
        onMount={handleMount}
        loading={<div className="ide-editor-loading">Kod editörü yükleniyor…</div>}
        options={{
          automaticLayout: true,
          minimap: { enabled: true, scale: 0.8 },
          fontSize: 13,
          lineHeight: 21,
          fontFamily: "'SFMono-Regular', Consolas, 'Liberation Mono', monospace",
          tabSize: 2,
          insertSpaces: true,
          scrollBeyondLastLine: false,
          wordWrap: 'off',
          renderLineHighlight: 'all',
          renderWhitespace: 'selection',
          bracketPairColorization: { enabled: true },
          guides: { indentation: true, bracketPairs: true },
          padding: { top: 12, bottom: 12 },
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
          smoothScrolling: true,
          formatOnPaste: true,
          formatOnType: true,
          suggestOnTriggerCharacters: true,
          quickSuggestions: { other: true, comments: false, strings: true },
          parameterHints: { enabled: true },
          folding: true,
          foldingHighlight: true,
          glyphMargin: true,
          stickyScroll: { enabled: true },
          accessibilitySupport: 'auto',
          ariaLabel: 'Paiy kod editörü',
        }}
      />
    </div>
  );
}
