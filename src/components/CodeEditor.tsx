import { useEffect, useRef, useState } from 'react';

const MONACO_CDN = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.0/min/vs';
const MONACO_LANG: Record<string, string> = {
  cpp: 'cpp',
  c: 'c',
  python: 'python',
  javascript: 'javascript',
};

interface CodeEditorProps {
  language: string;
  value: string;
  onChange: (value: string) => void;
}

declare global {
  interface Window {
    monaco?: any;
    require?: any;
  }
}

export function CodeEditor({ language, value, onChange }: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<any>(null);
  const onChangeRef = useRef(onChange);
  const [monacoReady, setMonacoReady] = useState(false);

  onChangeRef.current = onChange;

  useEffect(() => {
    let cancelled = false;

    function createEditor() {
      if (cancelled || !containerRef.current || !window.monaco || editorRef.current) return;
      try {
        window.monaco.editor.defineTheme('judgebox-light', {
          base: 'vs',
          inherit: true,
          rules: [
            { token: 'keyword', foreground: '9B7329', fontStyle: 'bold' },
            { token: 'string', foreground: '15803D' },
            { token: 'comment', foreground: '71717A', fontStyle: 'italic' },
            { token: 'number', foreground: 'B45309' },
          ],
          colors: {
            'editor.background': '#FFFFFF',
            'editor.foreground': '#0F172A',
            'editorCursor.foreground': '#B58D46',
            'editor.lineHighlightBackground': '#F8F8FA',
            'editor.selectionBackground': '#D4AF6A38',
            'editorLineNumber.foreground': '#A1A1AA',
            'editorLineNumber.activeForeground': '#9B7329',
          },
        });
      } catch {
        // Theme may already be registered
      }

      const ed = window.monaco.editor.create(containerRef.current, {
        value,
        language: MONACO_LANG[language] || 'cpp',
        theme: 'judgebox-light',
        minimap: { enabled: false },
        fontSize: 13.5,
        fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
        tabSize: 4,
        automaticLayout: true,
        scrollBeyondLastLine: false,
        padding: { top: 12, bottom: 12 },
      });

      ed.onDidChangeModelContent(() => {
        onChangeRef.current(ed.getValue());
      });

      editorRef.current = ed;
      setMonacoReady(true);
    }

    if (window.monaco) {
      createEditor();
    } else if (!document.querySelector('script[data-monaco-loader]')) {
      const script = document.createElement('script');
      script.src = `${MONACO_CDN}/loader.js`;
      script.dataset.monacoLoader = '1';
      script.onload = () => {
        window.require?.config({ paths: { vs: MONACO_CDN } });
        window.require?.(['vs/editor/editor.main'], createEditor);
      };
      document.head.appendChild(script);
    } else {
      const poll = window.setInterval(() => {
        if (window.monaco) {
          window.clearInterval(poll);
          createEditor();
        }
      }, 120);
      return () => {
        cancelled = true;
        window.clearInterval(poll);
        editorRef.current?.dispose();
        editorRef.current = null;
      };
    }

    return () => {
      cancelled = true;
      editorRef.current?.dispose();
      editorRef.current = null;
    };
  }, []);

  useEffect(() => {
    const ed = editorRef.current;
    if (ed && window.monaco) {
      const model = ed.getModel();
      if (model) {
        window.monaco.editor.setModelLanguage(model, MONACO_LANG[language] || 'cpp');
      }
    }
  }, [language]);

  useEffect(() => {
    const ed = editorRef.current;
    if (ed && ed.getValue() !== value) {
      ed.setValue(value);
    }
  }, [value]);

  return (
    <div id="editor" className="editor-shell">
      <div ref={containerRef} className="monaco-mount" style={{ display: monacoReady ? 'block' : 'none' }} />
      {!monacoReady && (
        <textarea
          id="code"
          spellCheck={false}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
