// Registers happy-dom globals for tests that mount React components (CM6 editor).
// Opt-in via DOM_TESTS=1 so the default `bun test` run keeps its native globals —
// happy-dom's window/fetch globals break server-oriented tests (cookie-proxy, ipc-server).
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { isLoopbackHostname } from '../../shared/loopback-host';
import { focusName } from '../../../tests/helpers/focus';
import { sendUsageBatchesForTests } from '../../inbox/usageBatches';

function isNonLoopbackRequest(url: string): boolean {
  const { protocol, hostname } = new URL(url);
  return (protocol === 'http:' || protocol === 'https:') && !isLoopbackHostname(hostname);
}

if (process.env.DOM_TESTS === '1' && typeof document === 'undefined') {
  const blocked = { status: 403, statusText: 'DOM tests require loopback HTTP' };
  GlobalRegistrator.register({
    settings: {
      fetch: {
        interceptor: {
          // Happy DOM uses its own fetch for subresources and navigation.
          async beforeAsyncRequest({ request, window }) {
            if (isNonLoopbackRequest(request.url)) return new window.Response(null, blocked);
          },
          beforeSyncRequest({ request, window }) {
            if (isNonLoopbackRequest(request.url)) {
              return {
                ...blocked,
                ok: false,
                url: request.url,
                redirected: false,
                headers: new window.Headers(),
                body: null,
              };
            }
          },
        },
      },
    },
  });
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  // The Inbox window's anonymous usage batch (POST /api/inbox/usage/count) goes about five seconds after its list
  // shows, by timing: never one of a DOM test's own requests. A test about the batch turns it on itself.
  sendUsageBatchesForTests(false);
  // A DOM node prints as one short line. Bun's expect prints a failing value through this, and a node printed
  // whole drags in its document and React's fiber graph: one failing `toBe(node)` printed 2.9 million lines
  // and ran the CI job past its limit (tests/focus-assertions.test.ts).
  Object.defineProperty(Node.prototype, Bun.inspect.custom, {
    configurable: true,
    value(this: Node) {
      if (this.nodeType === Node.ELEMENT_NODE) return focusName(this as Element);
      if (this.nodeType === Node.TEXT_NODE) return `#text ${JSON.stringify((this.textContent ?? '').slice(0, 40))}`;
      return this.nodeName;
    },
  });
}
