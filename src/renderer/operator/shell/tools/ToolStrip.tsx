import { t } from '@shared/i18n';
import { CountdownTool } from './CountdownTool';
import { MessageTool } from './MessageTool';
import { MusicTool } from './MusicTool';
import { SermonTool } from './SermonTool';

/** Things beside the slides. Always one row of the same height, directly above the live buttons, so those never move. */
export function ToolStrip() {
  return (
    <div role="group" aria-label={t('Message, timers and music')} className="flex h-11 items-center gap-1 border-b border-line px-2" data-testid="tool-strip">
      <MessageTool />
      <CountdownTool />
      <SermonTool />
      <div className="mx-1 h-7 w-px shrink-0 bg-line" />
      <MusicTool />
    </div>
  );
}
