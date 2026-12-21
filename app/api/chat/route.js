import { NextResponse } from 'next/server';
import { ConfigurationError } from '@/lib/config';
import { ZohoAuthError } from '@/lib/zohoAuth';
import {
  queryQuickML,
  QuickMLError,
  RAG_MODES,
  MAX_QUERY_LENGTH,
} from '@/lib/quickml';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const query = typeof body?.query === 'string' ? body.query.trim() : '';
  if (!query) {
    return NextResponse.json(
      { error: 'Please enter a non-empty question.' },
      { status: 400 }
    );
  }

  if (query.length > MAX_QUERY_LENGTH) {
    return NextResponse.json(
      { error: `Question must be ${MAX_QUERY_LENGTH} characters or fewer.` },
      { status: 400 }
    );
  }

  const mode =
    typeof body?.mode === 'string' && body.mode.trim()
      ? body.mode.trim()
      : RAG_MODES.RESPONSE_GENERATION;

  try {
    const result = await queryQuickML(query, { mode, signal: request.signal });
    return NextResponse.json(
      {
        answer: result.answer,
        responseType: result.responseType,
        mode: result.mode,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error('[/api/chat] Error:', err?.name || 'Error', err?.message || err);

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
      { error: 'An unexpected error occurred while processing your request.' },
      { status: 500 }
    );
  }
}
