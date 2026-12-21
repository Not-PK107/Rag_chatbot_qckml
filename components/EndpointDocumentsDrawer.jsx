'use client';

function getStatusBadgeClass(status) {
  const normalized = String(status || '').toLowerCase();
  if (normalized === 'active') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300';
  }
  if (normalized === 'inactive' || normalized === 'failed' || normalized === 'error') {
    return 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300';
  }
  return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300';
}

export default function EndpointDocumentsDrawer({
  isOpen,
  onClose,
  data,
  isLoading,
  error,
  lastUpdatedAt,
  onRefresh,
}) {
  if (!isOpen) return null;

  const documents = Array.isArray(data?.documents) ? data.documents : [];
  const unavailableIds = Array.isArray(data?.unavailableDocumentIds)
    ? data.unavailableDocumentIds
    : [];
  const allDocuments = data?.allDocuments === true;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="endpoint-documents-title"
    >
      <div
        className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-50 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2
              id="endpoint-documents-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Endpoint Documents
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Documents associated with this RAG endpoint
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              aria-label="Refresh endpoint documents"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              >
                <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                <path d="M21 3v5h-5" />
              </svg>
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close documents panel"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
                aria-hidden="true"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {isLoading && !data && !error && (
            <div className="space-y-3" aria-live="polite">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="h-2 w-2 animate-pulse rounded-full bg-indigo-500" />
                Loading endpoint document configuration...
              </div>
              {[1, 2, 3].map((item) => (
                <div
                  key={item}
                  className="h-16 animate-pulse rounded-xl border border-slate-200/80 bg-slate-100/70 dark:border-slate-800 dark:bg-slate-800/60"
                />
              ))}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50/90 p-4 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
            >
              <p className="font-semibold">Unable to load endpoint documents</p>
              <p className="mt-1 leading-relaxed text-rose-700 dark:text-rose-300">
                {error}
              </p>
              <button
                type="button"
                onClick={onRefresh}
                disabled={isLoading}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200 dark:hover:bg-rose-900/50"
              >
                Retry
              </button>
            </div>
          )}

          {data && (
            <>
              {allDocuments && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 p-3.5 text-xs text-indigo-900 dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-200">
                  <div className="flex items-start gap-2.5">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <path d="M12 16v-4" />
                      <path d="M12 8h.01" />
                    </svg>
                    <div>
                      <p className="font-semibold">
                        All active Knowledge Base documents enabled
                      </p>
                      <p className="mt-1 leading-relaxed text-indigo-800/90 dark:text-indigo-300/90">
                        This RAG endpoint has no explicit document filter bound,
                        so it automatically searches all active documents in the
                        Knowledge Base.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Bound Documents ({documents.length})
                  </h3>
                  {isLoading && (
                    <span className="text-[11px] text-indigo-600 dark:text-indigo-400">
                      Refreshing...
                    </span>
                  )}
                </div>

                {documents.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center dark:border-slate-800 dark:bg-slate-950/40">
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {allDocuments
                        ? 'No explicit document list is bound to this endpoint'
                        : 'No documents are currently bound to this endpoint'}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                      {allDocuments
                        ? 'Because allDocuments is enabled, queries search across all active Knowledge Base documents.'
                        : 'Associate documents with this RAG endpoint in Catalyst QuickML to scope retrieval.'}
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {documents.map((doc, index) => (
                      <li
                        key={doc.documentId || `${doc.documentName}-${index}`}
                        className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-950/50"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                              {doc.documentName}
                            </p>
                            {doc.documentId && (
                              <p className="mt-1 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                ID: {doc.documentId}
                              </p>
                            )}
                          </div>
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${getStatusBadgeClass(
                              doc.status
                            )}`}
                          >
                            {doc.status}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {unavailableIds.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 dark:border-amber-800/60 dark:bg-amber-950/40">
                  <h3 className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                    Unavailable Document IDs ({unavailableIds.length})
                  </h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-amber-800/90 dark:text-amber-300/90">
                    These document IDs are referenced by the endpoint but are no
                    longer available in the Knowledge Base:
                  </p>
                  <ul className="mt-2 space-y-1">
                    {unavailableIds.map((docId) => (
                      <li
                        key={docId}
                        className="truncate rounded-md bg-amber-100/80 px-2 py-1 font-mono text-[11px] text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
                      >
                        {docId}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>

        <div className="border-t border-slate-200/80 px-5 py-3 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
          {lastUpdatedAt
            ? `Last synced at ${new Date(lastUpdatedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}`
            : 'Synced from QuickML endpoint configuration'}
        </div>
      </aside>
    </div>
  );
}
