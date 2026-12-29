import type { PlayerCommand, PlayerReport } from '../preload/player-protocol';
import type { ChancelApi } from '../shared/contract';
import type { MediaProgress, OutputFrame } from '../shared/live';

declare global {
  interface Window {
    /** Operator window only. */
    chancel: ChancelApi;
    /** Audience window only. */
    chancelOutput: {
      ready(): void;
      onFrame(listener: (frame: OutputFrame) => void): () => void;
      onIdentify(listener: (label: string) => void): () => void;
      progress(p: MediaProgress): void;
    };
    /** Hidden music window only. */
    chancelPlayer: { ready(): void; onCommand(listener: (command: PlayerCommand) => void): void; report(r: PlayerReport): void };
  }
}
