/** The library shared between computers through a folder. The work is done by the main process. */
import { create } from 'zustand';
import type { SharingOffer, SharingStatus } from '@shared/sharing';
import { act, api } from '@/lib/api';

export const useSharing = create<{ status: SharingStatus | null; /** The question about deletions was put aside until later. */ later: boolean }>(() => ({ status: null, later: false }));
const accept = (status: SharingStatus): void => useSharing.setState((s) => ({ status, later: status.state === 'asking' && s.later }));
export async function startSharing(): Promise<void> {
  api.on('sharing.status', accept);
  await act(api.sharing.status().then(accept));
}
/** True when it worked; a failure has been reported. */
const run = async (work: Promise<SharingStatus>): Promise<boolean> => { const next = await act(work); if (next) accept(next); return !!next; };
export const sharing = {
  choose: (): Promise<SharingOffer | null | undefined> => act(api.sharing.choose()),
  join: () => run(api.sharing.join()),
  leave: () => run(api.sharing.leave()),
  syncNow: () => run(api.sharing.syncNow()),
  rename: (name: string) => run(api.sharing.setComputerName(name)),
  answer: (answer: 'delete' | 'keep') => run(api.sharing.answerDeletions(answer)),
  dismiss: (id: string) => run(api.sharing.dismissConflict(id)),
};
