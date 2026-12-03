/** Open the source of a message's HTML block from the Artifacts grid or Wall. */
import { useEffect } from 'react';
import type { InboxMessageWire } from '@plannotator/core/inbox-types';
import { inboxHtmlBlocksOf } from '@plannotator/core/inbox-artifact-pins';
import { readInboxHtmlArtifactKey } from '@plannotator/core/inbox-html-blocks';
import { PopoutDialog } from '@plannotator/ui/components/PopoutDialog';
import { closeHtmlArtifact, dropHtmlArtifact, useHtmlArtifactOpen } from '../htmlArtifactOpen';

export function HtmlArtifactOpen({ threadId, messages }: { threadId: string; messages: readonly InboxMessageWire[] }) {
  const request = useHtmlArtifactOpen(threadId);
  useEffect(() => () => dropHtmlArtifact(threadId), [threadId]);
  const named = request ? readInboxHtmlArtifactKey(request.key) : null;
  const message = named && messages.find((entry) => entry.id === named.messageId);
  const block = message && inboxHtmlBlocksOf(message).find((entry) => entry.hash === named?.hash);
  const missing = request !== null && messages.length > 0 && !block;
  useEffect(() => {
    if (missing) dropHtmlArtifact(threadId);
  }, [missing, threadId]);
  if (!block) return null;

  return (
    <PopoutDialog open onClose={closeHtmlArtifact} title="HTML source" dataAttributes={{ 'data-html-artifact-source': '' }}>
      <h2 className="px-4 py-3 pr-12 text-sm font-medium">HTML source</h2>
      <pre className="overflow-auto border-t border-border p-4 text-sm"><code>{block.content}</code></pre>
    </PopoutDialog>
  );
}
