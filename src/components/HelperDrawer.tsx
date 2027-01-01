import { FormEvent, useEffect, useRef, useState } from 'react';
import { Send, Shuffle, Sparkles, Trash2, X, Code2 } from 'lucide-react';
import { HelperContext, HelperMessage } from '../types';
import { COMMON_QUESTIONS, answerLocally } from '../data/helperKnowledge';
import { Button3D } from './Button3D';

export { COMMON_QUESTIONS };

function pickShuffled(count: number, exclude: string[] = []): string[] {
  const pool = COMMON_QUESTIONS.filter((q) => !exclude.includes(q));
  const source = pool.length >= count ? [...pool] : [...COMMON_QUESTIONS];
  for (let i = source.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [source[i], source[j]] = [source[j], source[i]];
  }
  return source.slice(0, count);
}

function renderInlineRich(text: string, keyPrefix: string) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={`${keyPrefix}-${i}`} className="helper-inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={`${keyPrefix}-${i}`}>{part.slice(2, -2)}</strong>;
    }
    return <span key={`${keyPrefix}-${i}`}>{part}</span>;
  });
}

function renderMessageContent(text: string) {
  const segments = text.split(/(```[\s\S]*?```)/g);
  return segments.map((seg, idx) => {
    if (seg.startsWith('```') && seg.endsWith('```')) {
      const inner = seg.slice(3, -3).replace(/^[a-zA-Z0-9_+-]+\n/, '');
      return (
        <pre key={idx} className="helper-code">
          <code>{inner.trimEnd()}</code>
        </pre>
      );
    }
    return (
      <span key={idx} className="helper-text">
        {renderInlineRich(seg, `seg-${idx}`)}
      </span>
    );
  });
}

interface HelperDrawerProps {
  open: boolean;
  onClose: () => void;
  context: HelperContext | null;
  pendingPrompt?: string | null;
  onPromptConsumed?: () => void;
}

export function HelperDrawer({
  open,
  onClose,
  context,
  pendingPrompt,
  onPromptConsumed,
}: HelperDrawerProps) {
  const [messages, setMessages] = useState<HelperMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [attachContext, setAttachContext] = useState(true);
  const [suggestions, setSuggestions] = useState<string[]>(() => pickShuffled(4));
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
  }, []);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (open && e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const sendQuestion = (question: string) => {
    const trimmed = question.trim();
    if (!trimmed || busy) return;
    const nextMessages: HelperMessage[] = [...messages, { role: 'user', content: trimmed }];
    setMessages(nextMessages);
    setInput('');
    setBusy(true);

    const activeCtx = attachContext && context ? context : null;
    const reply = answerLocally(trimmed, activeCtx);

    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setMessages((prev) => [...prev, { role: 'assistant', content: reply }]);
      setBusy(false);
      timerRef.current = null;
    }, 120);
  };

  useEffect(() => {
    if (open && pendingPrompt && !busy) {
      const q = pendingPrompt;
      onPromptConsumed?.();
      sendQuestion(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pendingPrompt]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendQuestion(input);
  };

  const handleShuffle = () => {
    setSuggestions((prev) => pickShuffled(4, prev));
  };

  if (!open) return null;

  return (
    <aside className="helper-drawer" aria-label="Helper Assistant">
      <div className="helper-head">
        <div className="helper-title">
          <Sparkles size={15} className="accent-icon-sm" />
          <h3>Helper</h3>
        </div>
        <div className="helper-head-actions">
          {messages.length > 0 && (
            <Button3D
              variant="icon"
              onClick={() => setMessages([])}
              title="Clear chat"
              aria-label="Clear chat"
            >
              <Trash2 size={14} />
            </Button3D>
          )}
          <Button3D
            variant="icon"
            onClick={onClose}
            title="Close Helper"
            aria-label="Close Helper"
          >
            <X size={15} />
          </Button3D>
        </div>
      </div>

      <div className="helper-scope-note">
        Helper solves only questions from the shuffle.
      </div>

      {context?.title && (
        <div className="helper-context-bar">
          <label className="helper-ctx-toggle">
            <input
              type="checkbox"
              checked={attachContext}
              onChange={(e) => setAttachContext(e.target.checked)}
            />
            <Code2 size={13} />
            <span className="mono">{context.title}</span>
          </label>
          {context.lastVerdict && (
            <span className="badge">{context.lastVerdict}</span>
          )}
        </div>
      )}

      <div className="helper-body">
        {messages.length === 0 ? (
          <div className="helper-empty">
            <div className="helper-suggest-head">
              <span className="mono helper-eyebrow">Quick Questions</span>
              <Button3D variant="secondary" className="shuffle-btn" onClick={handleShuffle}>
                <Shuffle size={12} />
                <span>Shuffle</span>
              </Button3D>
            </div>
            <div className="helper-chips">
              {suggestions.map((q) => (
                <Button3D
                  key={q}
                  variant="chip"
                  onClick={() => sendQuestion(q)}
                >
                  {q}
                </Button3D>
              ))}
            </div>
          </div>
        ) : (
          <div className="helper-messages">
            {messages.map((m, idx) => (
              <div key={idx} className={`helper-msg ${m.role}`}>
                <div className="helper-msg-role mono">{m.role === 'user' ? 'You' : 'Helper'}</div>
                <div className="helper-msg-body">{renderMessageContent(m.content)}</div>
              </div>
            ))}
            {busy && (
              <div className="helper-msg assistant">
                <div className="helper-msg-role mono">Helper</div>
                <div className="helper-msg-body hint">Thinking…</div>
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {messages.length > 0 && (
        <div className="helper-inline-shuffle">
          <Button3D variant="secondary" className="shuffle-btn" onClick={handleShuffle}>
            <Shuffle size={12} />
            <span>Shuffle</span>
          </Button3D>
          <div className="helper-mini-chips">
            {suggestions.slice(0, 2).map((q) => (
              <Button3D
                key={q}
                variant="chip"
                className="helper-mini-chip"
                onClick={() => sendQuestion(q)}
                disabled={busy}
              >
                {q}
              </Button3D>
            ))}
          </div>
        </div>
      )}

      <form className="helper-form" onSubmit={handleSubmit}>
        <textarea
          ref={inputRef}
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Pick a question from the shuffle…"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              sendQuestion(input);
            }
          }}
        />
        <Button3D
          type="submit"
          variant="primary"
          className="helper-send"
          disabled={busy || !input.trim()}
          aria-label="Send"
        >
          <Send size={14} />
        </Button3D>
      </form>
    </aside>
  );
}
