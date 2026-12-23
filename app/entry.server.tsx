import type { EntryContext } from 'react-router';
import { ServerRouter } from 'react-router';
// The Web Streams build by name: under Bun, plain "react-dom/server" resolves to a shim that fails on Windows.
import { renderToReadableStream } from 'react-dom/server.browser';

export default async function handleRequest(request: Request, status: number, headers: Headers, context: EntryContext) {
  let failed = false;
  const stream = await renderToReadableStream(<ServerRouter context={context} url={request.url} />, {
    signal: AbortSignal.timeout(5_000),
    onError(error: unknown) {
      failed = true;
      console.error(error);
    },
  });
  // Nothing here is deferred, so send the document whole.
  await stream.allReady;
  headers.set('Content-Type', 'text/html; charset=utf-8');
  return new Response(stream, { headers, status: failed ? 500 : status });
}
