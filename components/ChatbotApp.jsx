'use client';

import {
  useState,
  useRef,
  useEffect,
  useCallback,
  useSyncExternalStore,
} from 'react';
import ChatHeader from './ChatHeader';
import ConversationSidebar from './ConversationSidebar';
import WelcomeScreen from './WelcomeScreen';
import ChatWindow from './ChatWindow';
import ChatInput from './ChatInput';
import EndpointDocumentsDrawer from './EndpointDocumentsDrawer';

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
    return localStorage.getItem('theme') !== 'light';
  } catch {
    return true;
  }
}

export default function ChatbotApp() {
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [selectedMode, setSelectedMode] = useState('response_generation');
  const [isLoading, setIsLoading] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isDocumentsOpen, setIsDocumentsOpen] = useState(false);
  const [documentsData, setDocumentsData] = useState(null);
  const [isDocumentsLoading, setIsDocumentsLoading] = useState(false);
  const [documentsError, setDocumentsError] = useState(null);
  const [documentsLastUpdatedAt, setDocumentsLastUpdatedAt] = useState(null);
  const inFlightRef = useRef(false);
  const abortControllerRef = useRef(null);
  const documentsAbortRef = useRef(null);
  const activeConversationIdRef = useRef(activeConversationId);
  const selectedModeRef = useRef(selectedMode);
  const conversationsRef = useRef(conversations);

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    selectedModeRef.current = selectedMode;
  }, [selectedMode]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      documentsAbortRef.current?.abort();
    };
  }, []);

  const fetchEndpointDocuments = useCallback(async (modeOverride) => {
    documentsAbortRef.current?.abort();
    const controller = new AbortController();
    documentsAbortRef.current = controller;

    const modeToFetch =
      typeof modeOverride === 'string'
        ? modeOverride
        : selectedModeRef.current || 'response_generation';

    setIsDocumentsLoading(true);
    setDocumentsError(null);

    try {
      const response = await fetch(
        `/api/documents?mode=${encodeURIComponent(modeToFetch)}`,
        {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        }
      );

      let payload = null;
      let rawText = '';
      try {
        rawText = await response.text();
        payload = rawText ? JSON.parse(rawText) : null;
      } catch {
        payload = null;
      }

      if (!response.ok) {
        const fallbackDetail =
          rawText && !rawText.trim().startsWith('<')
            ? rawText.trim().slice(0, 160)
            : response.statusText || '';
        throw new Error(
          payload?.error ||
            `Failed to fetch documents (HTTP ${response.status}${fallbackDetail ? `: ${fallbackDetail}` : ''}).`
        );
      }

      setDocumentsData(payload);
      setDocumentsLastUpdatedAt(new Date().toISOString());
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setDocumentsError(
        err?.message || 'Unable to load endpoint documents. Please try again.'
      );
    } finally {
      if (documentsAbortRef.current === controller) {
        documentsAbortRef.current = null;
      }
      setIsDocumentsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEndpointDocuments(selectedMode);
  }, [fetchEndpointDocuments, selectedMode]);

  const isDark = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    () => true
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  const activeConversation =
    conversations.find((c) => c.id === activeConversationId) || null;
  const activeMessages = activeConversation ? activeConversation.messages : [];

  const handleToggleTheme = useCallback(() => {
    const next = !isDark;
    try {
      localStorage.setItem('theme', next ? 'dark' : 'light');
    } catch {
      // Ignore storage access errors
    }
    window.dispatchEvent(new Event('theme-change'));
  }, [isDark]);

  const appendMessageToConversation = useCallback((conversationId, message) => {
    setConversations((prev) =>
      prev.map((conv) =>
        conv.id === conversationId
          ? { ...conv, messages: [...conv.messages, message] }
          : conv
      )
    );
  }, []);

  const sendToQuickML = useCallback(
    async (conversationId, query, mode, { replaceErrorId = null } = {}) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setIsLoading(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;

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
          body: JSON.stringify({ query, mode }),
          signal: controller.signal,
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

        appendMessageToConversation(conversationId, {
          id: createId(),
          role: 'assistant',
          content: data?.answer || 'No response received.',
          animate: true,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        if (err?.name === 'AbortError') return;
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
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        inFlightRef.current = false;
        setIsLoading(false);
      }
    },
    [appendMessageToConversation]
  );

  const handleSend = useCallback(
    (rawQuery) => {
      const query = rawQuery.trim();
      if (!query || inFlightRef.current) return;

      const userMessage = {
        id: createId(),
        role: 'user',
        content: query,
        timestamp: new Date().toISOString(),
      };

      let targetConversationId = activeConversationIdRef.current;
      const activeConv = conversationsRef.current.find(
        (c) => c.id === targetConversationId
      );
      const modeToUse = activeConv?.mode || selectedModeRef.current;

      if (!targetConversationId) {
        targetConversationId = createId();
        const newConv = {
          id: targetConversationId,
          title: buildConversationTitle(query),
          mode: modeToUse,
          createdAt: new Date().toISOString(),
          messages: [userMessage],
        };
        setConversations((prev) => [newConv, ...prev]);
        setActiveConversationId(targetConversationId);
      } else {
        appendMessageToConversation(targetConversationId, userMessage);
      }

      sendToQuickML(targetConversationId, query, modeToUse);
    },
    [appendMessageToConversation, sendToQuickML]
  );

  const handleRetry = useCallback(
    (errorMessageId, query) => {
      const convId = activeConversationIdRef.current;
      if (!convId) return;
      const activeConv = conversationsRef.current.find((c) => c.id === convId);
      const modeToUse = activeConv?.mode || selectedModeRef.current;
      sendToQuickML(convId, query, modeToUse, {
        replaceErrorId: errorMessageId,
      });
    },
    [sendToQuickML]
  );

  const handleNewConversation = useCallback(() => {
    if (inFlightRef.current) return;
    setActiveConversationId(null);
  }, []);

  const handleSelectConversation = useCallback((conversationId) => {
    if (inFlightRef.current) return;
    setActiveConversationId(conversationId);
    const found = conversationsRef.current.find((c) => c.id === conversationId);
    if (found?.mode) {
      setSelectedMode(found.mode);
    }
  }, []);

  const handleChangeMode = useCallback((mode) => {
    if (inFlightRef.current) return;
    setSelectedMode(mode);
    const convId = activeConversationIdRef.current;
    if (convId) {
      setConversations((prev) =>
        prev.map((conv) => (conv.id === convId ? { ...conv, mode } : conv))
      );
    }
  }, []);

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
          onOpenDocuments={() => setIsDocumentsOpen(true)}
          documentsBadge={
            documentsData
              ? documentsData.allDocuments
                ? 'All'
                : String(documentsData.documents?.length ?? 0)
              : null
          }
        />

        {activeMessages.length === 0 ? (
          <WelcomeScreen onSelectQuestion={handleSend} disabled={isLoading} />
        ) : (
          <ChatWindow
            messages={activeMessages}
            isLoading={isLoading}
            onRetry={handleRetry}
            selectedMode={activeConversation?.mode || selectedMode}
          />
        )}

        <ChatInput
          onSend={handleSend}
          isLoading={isLoading}
          selectedMode={activeConversation?.mode || selectedMode}
          onChangeMode={handleChangeMode}
        />
      </div>

      <EndpointDocumentsDrawer
        isOpen={isDocumentsOpen}
        onClose={() => setIsDocumentsOpen(false)}
        data={documentsData}
        isLoading={isDocumentsLoading}
        error={documentsError}
        lastUpdatedAt={documentsLastUpdatedAt}
        onRefresh={fetchEndpointDocuments}
      />
    </div>
  );
}
