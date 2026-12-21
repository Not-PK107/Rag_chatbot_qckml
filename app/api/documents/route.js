import { NextResponse } from 'next/server';
import { ConfigurationError } from '@/lib/config';
import { ZohoAuthError } from '@/lib/zohoAuth';
import { getEndpointDocuments, QuickMLError, RAG_MODES } from '@/lib/quickml';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 30;

export async function GET(request) {
  try {
    const url = request?.url ? new URL(request.url) : null;
    const rawMode = url?.searchParams?.get('mode');
    const mode =
      typeof rawMode === 'string' && rawMode.trim()
        ? rawMode.trim()
        : RAG_MODES.RESPONSE_GENERATION;

    const result = await getEndpointDocuments({
      mode,
      signal: request?.signal,
    });
    return NextResponse.json(
      {
        allDocuments: result.allDocuments,
        documents: result.documents,
        unavailableDocumentIds: result.unavailableDocumentIds,
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch (err) {
    console.error(
      '[/api/documents] Error:',
      err?.name || 'Error',
      err?.message || err
    );

    if (err instanceof ConfigurationError) {
      return NextResponse.json(
        { error: err.message, code: 'CONFIGURATION_ERROR' },
        { status: 500 }
      );
    }

    if (err instanceof ZohoAuthError) {
      return NextResponse.json(
        { error: err.message, code: 'AUTH_ERROR' },
        { status: err.statusCode || 502 }
      );
    }

    if (err instanceof QuickMLError) {
      return NextResponse.json(
        { error: err.message, code: 'QUICKML_ERROR' },
        { status: err.statusCode || 502 }
      );
    }

    return NextResponse.json(
      { error: 'An unexpected error occurred while fetching endpoint documents.' },
      { status: 500 }
    );
  }
}
