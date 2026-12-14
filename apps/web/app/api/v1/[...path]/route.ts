import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function getBackendBaseUrl(): string {
  const url =
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://127.0.0.1:8002/api/v1';
  return url.replace(/\/+$/, '');
}

async function proxyRequest(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const hasInvalidSegment = (path || []).some((segment) => {
    let decoded = segment;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      decoded = segment;
    }
    return (
      segment === '.' ||
      segment === '..' ||
      decoded === '.' ||
      decoded === '..' ||
      segment.includes('\\') ||
      segment.includes('\0') ||
      decoded.includes('/') ||
      decoded.includes('\\') ||
      decoded.includes('\0')
    );
  });

  if (hasInvalidSegment) {
    return NextResponse.json(
      {
        error: {
          code: 'INVALID_PATH',
          message: 'Percorso API non valido.',
        },
      },
      { status: 400 }
    );
  }

  const subPath = path ? path.join('/') : '';
  const search = req.nextUrl.search;
  const backendBase = getBackendBaseUrl();
  const targetUrl = `${backendBase}/${subPath}${search}`;

  const forwardHeaders = new Headers(req.headers);
  forwardHeaders.delete('host');
  forwardHeaders.delete('accept-encoding');

  try {
    const hasBody = !['GET', 'HEAD'].includes(req.method.toUpperCase());
    const body = hasBody ? await req.arrayBuffer() : undefined;

    const res = await fetch(targetUrl, {
      method: req.method,
      headers: forwardHeaders,
      body,
      redirect: 'manual',
    });

    const responseHeaders = new Headers(res.headers);
    responseHeaders.delete('set-cookie');
    responseHeaders.delete('content-encoding');
    responseHeaders.delete('content-length');
    responseHeaders.delete('transfer-encoding');
    responseHeaders.delete('connection');

    const responseBody =
      res.status === 204 || res.status === 205 || res.status === 304 ? null : res.body;

    const nextResponse = new NextResponse(responseBody, {
      status: res.status,
      statusText: res.statusText,
      headers: responseHeaders,
    });

    // Inoltra correttamente tutti i cookie Set-Cookie ricevuti dal backend NestJS
    type HeadersWithGetSetCookie = Headers & {
      getSetCookie?: () => string[];
    };
    const rawHeaders = res.headers as HeadersWithGetSetCookie;
    const singleSetCookie = res.headers.get('set-cookie');
    const cookies: string[] =
      typeof rawHeaders.getSetCookie === 'function'
        ? rawHeaders.getSetCookie()
        : singleSetCookie
        ? [singleSetCookie]
        : [];

    for (const cookie of cookies) {
      nextResponse.headers.append('set-cookie', cookie);
    }

    return nextResponse;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[API Proxy Error] Fallita chiamata a ${targetUrl}:`, message);
    return NextResponse.json(
      {
        error: {
          code: 'BACKEND_GATEWAY_ERROR',
          message: `Impossibile raggiungere il backend HaruKaizen su ${targetUrl}: ${message}`,
        },
      },
      { status: 502 }
    );
  }
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
export const OPTIONS = proxyRequest;

