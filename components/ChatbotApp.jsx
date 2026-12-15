'use client';

import { useState, useRef, useEffect, useSyncExternalStore } from 'react';
import ChatHeader from './ChatHeader';
import ConversationSidebar from './ConversationSidebar';
import WelcomeScreen from './WelcomeScreen';
import ChatWindow from './ChatWindow';
import ChatInput from './ChatInput';

function createId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function buildConversationTitle(query) {
  const clean = query.trim().replace(/\s+/g, ' ');
  return clean.length > 48 ? `${clean.slice(0, 48)}...` : clean;
}

function subscribeTheme(callback) {
  window.addEventListener('storage', callback);
  window.addEventListener('theme-change', callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener('theme-change', callback);
  };
}

function getThemeSnapshot() {
  try {
    return localStorage.getItem('theme') === 'dark';
  } catch {
    return false;
  }
}

export default function ChatbotApp() {
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [selectedMode, setSelectedMode] = useState('response_generation');
  const [isLoading, setIsLoading] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const inFlightRef = useRef(false);

  const isDark = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    () => false
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  const activeConversation =
    conversations.find((c) => c.id === activeConversationId) || null;
  const activeMessages = activeConversation ? activeConversation.messages : [];

  const handleToggleTheme = () => {
    const next = !isDark;
    try {
      localStorage.setItem('theme', next ? 'dark' : 'light');
    } catch {
      // Ignore storage access errors
    }
    window.dispatchEvent(new Event('theme-change'));
  };

  const appendMessageToConversation = (
    conversationId,
    message,
    { replaceErrorId = null } = {}
  ) => {
    setConversations((prev) =>
      prev.map((conv) => {
        if (conv.id !== conversationId) return conv;
        const filtered = replaceErrorId
          ? conv.messages.filter((m) => m.id !== replaceErrorId)
          : conv.messages;
        return {
          ...conv,
          messages: [...filtered, message],
        };
      })
    );
  };

  const sendToQuickML = async (
    conversationId,
    query,
    mode,
    quickmlConversationId,
    { replaceErrorId = null } = {}
  ) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsLoading(true);

    if (replaceErrorId) {
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === conversationId
            ? {
                ...conv,
                messages: conv.messages.filter((m) => m.id !== replaceErrorId),
              }
            : conv
        )
      );
    }

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          mode,
          conversationId: quickmlConversationId,
        }),
      });

      let data = null;
      let rawText = '';
      try {
        rawText = await response.text();
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!response.ok) {
        const fallbackDetail =
          rawText && !rawText.trim().startsWith('<')
            ? rawText.trim().slice(0, 160)
            : response.statusText || '';
        const errorMessage =
          data?.error ||
          `Request failed (HTTP ${response.status}${fallbackDetail ? `: ${fallbackDetail}` : ''}). Please try again.`;

        appendMessageToConversation(conversationId, {
          id: createId(),
          role: 'assistant',
          content: errorMessage,
          isError: true,
          retryQuery: query,
          timestamp: new Date().toISOString(),
        });
        return;
      }

      if (data?.conversationId) {
        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === conversationId
              ? { ...conv, quickmlConversationId: data.conversationId }
              : conv
          )
        );
      }

      appendMessageToConversation(conversationId, {
        id: createId(),
        role: 'assistant',
        content: data.answer,
        timestamp: new Date().toISOString(),
      });
    } catch {
      appendMessageToConversation(conversationId, {
        id: createId(),
        role: 'assistant',
        content:
          'Network error: Unable to reach the server. Please check your connection and retry.',
        isError: true,
        retryQuery: query,
        timestamp: new Date().toISOString(),
      });
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  };

  const handleSend = (rawQuery) => {
    const query = rawQuery.trim();
    if (!query || inFlightRef.current) return;

    const userMessage = {
      id: createId(),
      role: 'user',
      content: query,
      timestamp: new Date().toISOString(),
    };

    let targetConversationId = activeConversationId;
    const modeToUse = activeConversation?.mode || selectedMode;
    const quickmlConvId = activeConversation?.quickmlConversationId || null;

    if (!targetConversationId) {
      targetConversationId = createId();
      const newConv = {
        id: targetConversationId,
        title: buildConversationTitle(query),
        mode: modeToUse,
        quickmlConversationId: null,
        createdAt: new Date().toISOString(),
        messages: [userMessage],
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveConversationId(targetConversationId);
    } else {
      appendMessageToConversation(targetConversationId, userMessage);
    }

    sendToQuickML(targetConversationId, query, modeToUse, quickmlConvId);
  };

  const handleRetry = (errorMessageId, query) => {
    if (!activeConversationId) return;
    const modeToUse = activeConversation?.mode || selectedMode;
    const quickmlConvId = activeConversation?.quickmlConversationId || null;
    sendToQuickML(activeConversationId, query, modeToUse, quickmlConvId, {
      replaceErrorId: errorMessageId,
    });
  };

  const handleNewConversation = () => {
    if (inFlightRef.current) return;
    setActiveConversationId(null);
  };

  const handleSelectConversation = (conversationId) => {
    if (inFlightRef.current) return;
    setActiveConversationId(conversationId);
    const found = conversations.find((c) => c.id === conversationId);
    if (found?.mode) {
      setSelectedMode(found.mode);
    }
  };

  const handleChangeMode = (mode) => {
    if (inFlightRef.current) return;
    setSelectedMode(mode);
    if (activeConversationId) {
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === activeConversationId ? { ...conv, mode } : conv
        )
      );
    }
  };

  return (
    <div className="flex h-dvh bg-slate-50 dark:bg-slate-950">
      <ConversationSidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={handleSelectConversation}
        onNewConversation={handleNewConversation}
        isLoading={isLoading}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <ChatHeader
          onNewConversation={handleNewConversation}
          isLoading={isLoading}
          hasMessages={activeMessages.length > 0}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
          onOpenSidebar={() => setIsSidebarOpen(true)}
        />

        {activeMessages.length === 0 ? (
          <WelcomeScreen onSelectQuestion={handleSend} disabled={isLoading} />
        ) : (
          <ChatWindow
            messages={activeMessages}
            isLoading={isLoading}
            onRetry={handleRetry}
          />
        )}

        <ChatInput
          onSend={handleSend}
          isLoading={isLoading}
          selectedMode={activeConversation?.mode || selectedMode}
          onChangeMode={handleChangeMode}
        />
      </div>
    </div>
  );
}
