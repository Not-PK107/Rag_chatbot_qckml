'use client';

import { useState } from 'react';

export default function ChatInput({
  onSend,
  isLoading,
  selectedMode,
  onChangeMode,
}) {
  const [value, setValue] = useState('');
  const [validationError, setValidationError] = useState('');

  const submitQuery = () => {
    if (isLoading) return;

    const trimmed = value.trim();
    if (!trimmed) {
      setValidationError('Please enter a question before sending.');
      return;
    }

    if (trimmed.length > 4000) {
      setValidationError('Question must be 4,000 characters or fewer.');
      return;
    }

    setValidationError('');
    setValue('');
    onSend(trimmed);
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitQuery();
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    submitQuery();
  };

  return (
    <footer className="shrink-0 border-t border-slate-200 bg-white px-4 py-3.5 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
      <form
        onSubmit={handleSubmit}
        className="mx-auto flex max-w-4xl flex-col gap-1.5"
      >
        <div className="flex flex-col rounded-2xl border border-slate-300 bg-slate-50 px-3 pt-2.5 pb-2 shadow-2xs transition focus-within:border-indigo-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-indigo-500/15 dark:border-slate-700 dark:bg-slate-800/80 dark:focus-within:bg-slate-800">
          <textarea
            rows={1}
            maxLength={4000}
            value={value}
            disabled={isLoading}
            onChange={(e) => {
              setValue(e.target.value);
              if (validationError) setValidationError('');
            }}
            onKeyDown={handleKeyDown}
            placeholder="Ask a question about the documentation..."
            aria-label="Ask a question"
            className="max-h-32 min-h-[36px] w-full resize-none bg-transparent px-1.5 py-1 text-sm leading-6 text-slate-900 placeholder-slate-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:text-slate-100 dark:placeholder-slate-500"
          />

          <div className="mt-1.5 flex items-center justify-between gap-2 pt-1">
            <div className="relative inline-flex items-center">
              <select
                id="rag-mode-select"
                aria-label="Select RAG mode"
                value={selectedMode}
                disabled={isLoading}
                onChange={(e) => onChangeMode(e.target.value)}
                className="cursor-pointer appearance-none rounded-lg border-0 bg-transparent py-1 pr-7 pl-2 text-sm font-medium text-slate-600 transition hover:bg-slate-200/60 hover:text-slate-900 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:text-slate-300 dark:hover:bg-slate-700/50 dark:hover:text-white"
              >
                <option value="response_generation">Standard RAG</option>
                <option value="agentic_rag">Agentic RAG</option>
              </select>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="pointer-events-none absolute right-1.5 h-4 w-4 text-slate-500 dark:text-slate-400"
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              aria-label="Send message"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-3.5 text-xs font-medium text-white shadow-xs transition hover:from-indigo-500 hover:to-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>{isLoading ? 'Sending...' : 'Send'}</span>
              {!isLoading && (
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-3.5 w-3.5"
                  aria-hidden="true"
                >
                  <path d="m22 2-7 20-4-9-9-4Z" />
                  <path d="M22 2 11 13" />
                </svg>
              )}
            </button>
          </div>
        </div>

        <div className="flex min-h-[16px] items-center justify-between px-1 text-[11px]">
          <span className="text-rose-600 dark:text-rose-400">
            {validationError}
          </span>
          <span className="hidden text-slate-400 sm:inline dark:text-slate-500">
            Enter to send · Shift+Enter for new line
          </span>
        </div>
      </form>
    </footer>
  );
}
