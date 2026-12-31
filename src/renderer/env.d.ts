import type { PlayerCommand, PlayerReport } from '../preload/player-protocol';
import type { PdfDone, PdfJob, PdfPage } from '../preload/pdf-protocol';
import type { GracelandApi } from '../shared/contract';
import type { MediaProgress, OutputFrame } from '../shared/live';

declare global {
  interface Window {
    /** Operator window only. */
    chancel: GracelandApi;
    /** Audience window only. */
    chancelOutput: {
      ready(): void;
      onFrame(listener: (frame: OutputFrame) => void): () => void;
      onIdentify(listener: (label: string) => void): () => void;
      progress(p: MediaProgress): void;
    };
    /** Hidden music window only. */
    chancelPlayer: { ready(): void; onCommand(listener: (command: PlayerCommand) => void): void; report(r: PlayerReport): void };
    /** Hidden PDF window only. */
    chancelPdf: { ready(): void; onJob(listener: (job: PdfJob) => void): void; page(p: PdfPage): Promise<void>; done(d: PdfDone): void };
  }
}
