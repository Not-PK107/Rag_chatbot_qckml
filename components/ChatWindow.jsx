'use client';

import { useEffect, useRef, useState } from 'react';
import ChatMessage from './ChatMessage';

const STANDARD_STAGES = [
  'Searching knowledge base...',
  'Retrieving relevant sections...',
  'Composing your answer...',
  'Finalizing details...',
];

const AGENTIC_STAGES = [
  'Analyzing your question...',
  'Planning retrieval steps...',
  'Cross-checking documentation...',
  'Reasoning through findings...',
  'Crafting final response...',
];

function ThinkingIndicator({ mode }) {
  const stages = mode === 'agentic_rag' ? AGENTIC_STAGES : STANDARD_STAGES;
  const [stageIndex, setStageIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setStageIndex((prev) =>
        prev < stages.length - 1 ? prev + 1 : prev
      );
    }, 3000);
    return () => clearInterval(timer);
  }, [stages.length]);

  const currentStage = stages[Math.min(stageIndex, stages.length - 1)];

  return (
    <div className="flex w-full items-start gap-3">
      <div className="relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center">
        <span
          className="absolute inset-0 animate-ping rounded-lg bg-indigo-500/30"
          aria-hidden="true"
        />
        <div
          className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-600 shadow-2xs dark:border-indigo-800/80 dark:bg-indigo-950/80 dark:text-indigo-400"
          aria-hidden="true"
        >
          AI
        </div>
      </div>

      <div className="w-full max-w-[85%] rounded-2xl rounded-tl-md border border-slate-200/90 bg-white px-4 py-3.5 shadow-xs sm:max-w-[78%] dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-700 dark:text-slate-200">
          <span className="flex items-end gap-0.5" aria-hidden="true">
            <span className="h-3 w-1 animate-pulse rounded-full bg-indigo-500 [animation-delay:-0.3s]" />
            <span className="h-4 w-1 animate-pulse rounded-full bg-indigo-500 [animation-delay:-0.15s]" />
            <span className="h-2.5 w-1 animate-pulse rounded-full bg-indigo-500" />
          </span>
          <span
            key={currentStage}
            className="animate-[fadeSlideIn_0.28s_ease-out]"
          >
            {currentStage}
          </span>
        </div>

        <div className="mt-3 space-y-2" aria-hidden="true">
          <div className="h-2.5 w-4/5 animate-pulse rounded-full bg-slate-200/80 dark:bg-slate-800" />
          <div className="h-2.5 w-3/5 animate-pulse rounded-full bg-slate-200/60 [animation-delay:0.15s] dark:bg-slate-800/70" />
        </div>
      </div>
    </div>
  );
}

export default function ChatWindow({
  messages,
  isLoading,
  onRetry,
  selectedMode,
}) {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto flex max-w-4xl flex-col gap-5">
        {messages.map((msg) => (
          <ChatMessage
            key={msg.id}
            message={msg}
            onRetry={onRetry}
            isLoading={isLoading}
          />
        ))}

        {isLoading && <ThinkingIndicator mode={selectedMode} />}

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
