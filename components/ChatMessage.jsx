'use client';

import { memo, useEffect, useRef, useState } from 'react';

function formatTimestamp(isoString) {
  if (!isoString) return '';
  try {
    return new Date(isoString).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/**
 * Renders inline markdown (**bold**, *italic*, `code`) into clean React nodes
 * without leaving raw asterisks or backticks in the UI.
 */
function renderInlineText(text) {
  const tokens = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match;
  let keyIndex = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong
          key={`b-${keyIndex++}`}
          className="font-semibold text-slate-900 dark:text-white"
        >
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(
        <em key={`i-${keyIndex++}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={`c-${keyIndex++}`}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-indigo-700 dark:bg-slate-800 dark:text-indigo-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens.length > 0 ? tokens : text;
}

/**
 * Converts markdown-formatted assistant responses into clean, structured
 * paragraphs, headings, and lists with zero raw asterisks or hashes.
 */
function FormattedResponse({ content }) {
  const lines = String(content || '').split(/\r?\n/);
  const blocks = [];
  let currentList = null;

  const flushList = () => {
    if (currentList) {
      blocks.push(currentList);
      currentList = null;
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      flushList();
      continue;
    }

    const headingMatch = trimmed.match(/^#{1,4}\s+(.*)$/);
    if (headingMatch) {
      flushList();
      blocks.push({ type: 'heading', text: headingMatch[1] });
      continue;
    }

    const bulletMatch = rawLine.match(/^(\s*)[*-]\s+(.*)$/);
    if (bulletMatch) {
      const indent = bulletMatch[1].length >= 2;
      if (!currentList || currentList.type !== 'ul') {
        flushList();
        currentList = { type: 'ul', items: [] };
      }
      currentList.items.push({ text: bulletMatch[2], indent });
      continue;
    }

    const orderedMatch = rawLine.match(/^\s*\d+\.\s+(.*)$/);
    if (orderedMatch) {
      if (!currentList || currentList.type !== 'ol') {
        flushList();
        currentList = { type: 'ol', items: [] };
      }
      currentList.items.push({ text: orderedMatch[1], indent: false });
      continue;
    }

    flushList();
    blocks.push({ type: 'paragraph', text: trimmed });
  }

  flushList();

  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
      {blocks.map((block, index) => {
        if (block.type === 'heading') {
          return (
            <h3
              key={`h-${index}`}
              className="pt-1 text-sm font-semibold text-slate-900 dark:text-white"
            >
              {renderInlineText(block.text)}
            </h3>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul key={`ul-${index}`} className="space-y-1.5 pl-1">
              {block.items.map((item, itemIdx) => (
                <li
                  key={`li-${itemIdx}`}
                  className={`flex items-start gap-2.5 ${
                    item.indent ? 'pl-5' : ''
                  }`}
                >
                  <span
                    className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${
                      item.indent
                        ? 'border border-indigo-400 bg-transparent'
                        : 'bg-indigo-500'
                    }`}
                  />
                  <span className="flex-1 break-words">
                    {renderInlineText(item.text)}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol
              key={`ol-${index}`}
              className="list-decimal space-y-1.5 pl-5 marker:font-medium marker:text-indigo-600 dark:marker:text-indigo-400"
            >
              {block.items.map((item, itemIdx) => (
                <li key={`oli-${itemIdx}`} className="pl-1 break-words">
                  {renderInlineText(item.text)}
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={`p-${index}`} className="break-words">
            {renderInlineText(block.text)}
          </p>
        );
      })}
    </div>
  );
}

function ChatMessage({ message, onRetry, isLoading }) {
  const [copied, setCopied] = useState(false);
  const fullContent = message.content || '';
  const shouldAnimate =
    message.role === 'assistant' &&
    !message.isError &&
    message.animate === true;
  const [revealedLength, setRevealedLength] = useState(() =>
    shouldAnimate ? Math.min(24, fullContent.length) : fullContent.length
  );
  const copyTimerRef = useRef(null);
  const isUser = message.role === 'user';
  const isError = message.isError === true;

  useEffect(() => {
    if (!shouldAnimate || revealedLength >= fullContent.length) return;

    const step = Math.max(8, Math.ceil(fullContent.length / 22));
    const timer = setInterval(() => {
      setRevealedLength((prev) => {
        const next = Math.min(fullContent.length, prev + step);
        if (next >= fullContent.length) {
          clearInterval(timer);
        }
        return next;
      });
    }, 20);

    return () => clearInterval(timer);
  }, [shouldAnimate, fullContent.length, revealedLength]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const displayedContent = shouldAnimate
    ? fullContent.slice(0, revealedLength)
    : fullContent;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content || '');
      setCopied(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors in restricted environments
    }
  };

  if (isUser) {
    return (
      <div className="flex w-full justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-gradient-to-br from-indigo-600 to-blue-600 px-4 py-3 text-white shadow-sm sm:max-w-[75%]">
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
            {message.content}
          </p>
          <div className="mt-1.5 text-right text-[11px] text-indigo-100/90">
            {formatTimestamp(message.timestamp)}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full items-start gap-3">
      <div
        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-xs font-semibold shadow-2xs ${
          isError
            ? 'border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
            : 'border-indigo-100 bg-indigo-50 text-indigo-600 dark:border-indigo-900/60 dark:bg-indigo-950/60 dark:text-indigo-400'
        }`}
        aria-hidden="true"
      >
        {isError ? '!' : 'AI'}
      </div>

      <div
        className={`min-w-0 max-w-[85%] flex-1 rounded-2xl rounded-tl-md px-4 py-3.5 sm:max-w-[78%] ${
          isError
            ? 'border border-rose-200 bg-rose-50/80 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
            : 'border border-slate-200/90 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900'
        }`}
      >
        {isError ? (
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
            {displayedContent}
          </p>
        ) : (
          <FormattedResponse content={displayedContent} />
        )}

        <div
          className={`mt-2.5 flex items-center justify-between gap-3 border-t pt-2 text-[11px] ${
            isError
              ? 'border-rose-200/70 text-rose-700 dark:border-rose-900/50 dark:text-rose-300'
              : 'border-slate-100 text-slate-400 dark:border-slate-800 dark:text-slate-500'
          }`}
        >
          <span>{formatTimestamp(message.timestamp)}</span>

          <div className="flex items-center gap-2">
            {!isError && (
              <button
                type="button"
                onClick={handleCopy}
                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            )}

            {isError && message.retryQuery && onRetry && (
              <button
                type="button"
                disabled={isLoading}
                onClick={() => onRetry(message.id, message.retryQuery)}
                className="rounded-md bg-rose-100 px-2.5 py-0.5 font-medium text-rose-800 transition hover:bg-rose-200 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-rose-900/60 dark:text-rose-100 dark:hover:bg-rose-800"
              >
                Retry
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default memo(ChatMessage);
