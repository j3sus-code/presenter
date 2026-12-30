/** The small web server for phones and the livestream. Settings switch it on; this is what it says about itself. */
import { create } from 'zustand';
import type { NetworkStatus } from '@shared/network';
import type { Settings } from '@shared/model';
import { act, api } from '@/lib/api';
import { updateSettings, useData } from './data';

export const useNetwork = create<{ status: NetworkStatus | null }>(() => ({ status: null }));
const accept = (status: NetworkStatus): void => useNetwork.setState({ status });
export async function startNetwork(): Promise<void> {
  api.on('network.status', accept);
  await act(api.network.status().then(accept));
}
const run = async (work: Promise<NetworkStatus>): Promise<void> => { const next = await act(work); if (next) accept(next); };
export const network = {
  set: (patch: Partial<Settings['network']>) => updateSettings({ network: { ...useData.getState().settings.network, ...patch } }),
  newCode: () => run(api.network.newCode()),
  remove: (id: string) => run(api.network.removeDevice(id)),
  removeAll: () => run(api.network.removeAllDevices()),
};
