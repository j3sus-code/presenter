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
  }
}
