import type { NetworkInterfaceInfo } from 'node:os';

type Interfaces = NodeJS.Dict<NetworkInterfaceInfo[]>;

/** "::ffff:192.168.1.5" and "fe80::1%12" in their plain form. */
export const plainAddress = (a: string): string => a.toLowerCase().replace(/%.*$/, '').replace(/^\[|\]$/g, '').replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');

function v4(a: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  const parts = m?.slice(1).map(Number);
  return parts?.every((n) => n < 256) ? parts : null;
}

/** Loopback, RFC 1918, link-local and IPv6 unique local addresses. Everything else is the internet. */
export function isPrivate(address: string | undefined): boolean {
  if (!address) return false;
  const a = plainAddress(address);
  const ip = v4(a);
  if (ip) {
    const [x, y] = ip as [number, number];
    return x === 127 || x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254);
  }
  return a === '::1' || /^f[cd][0-9a-f]{2}:/.test(a) || /^fe[89ab][0-9a-f]:/.test(a);
}

const VIRTUAL = /vethernet|hyper-v|wsl|virtual|vmware|vbox|docker|container|vpn|tailscale|zerotier|wireguard|hamachi|radmin|openvpn|bluetooth|loopback|^(tap|tun|utun|wg|ppp|br-|bridge|veth|virbr|awdl|llw)/i;
/** Hyper-V, VMware and VirtualBox network cards. */
const VIRTUAL_MAC = /^(00:15:5d|00:50:56|00:0c:29|00:05:69|08:00:27|0a:00:27|02:42)/i;
const REAL = /wi-?fi|wlan|wireless|ethernet|^(eth|en|wl)/i;

/** This computer's private IPv4 addresses, the ones a phone on the church's network can most likely reach first. */
export function lanAddresses(interfaces: Interfaces): string[] {
  const score = (name: string, i: NetworkInterfaceInfo): number =>
    (VIRTUAL.test(name) || VIRTUAL_MAC.test(i.mac) ? 0 : 10) + (REAL.test(name) ? 4 : 0) + (i.address.startsWith('192.168.') ? 3 : i.address.startsWith('10.') ? 2 : 1) - (i.address.startsWith('169.254.') ? 9 : 0);
  return Object.entries(interfaces)
    .flatMap(([name, list]) => (list ?? []).filter((i) => i.family === 'IPv4' && !i.internal && isPrivate(i.address)).map((i) => ({ address: i.address, score: score(name, i) })))
    .sort((a, b) => b.score - a.score).map((x) => x.address);
}

/** Every name this computer may be called by in a Host header, without the port. Refusing the rest stops DNS rebinding. */
export function ownHosts(interfaces: Interfaces): Set<string> {
  const all = Object.values(interfaces).flatMap((list) => (list ?? []).map((i) => plainAddress(i.address)));
  return new Set(['localhost', '127.0.0.1', '::1', ...all]);
}
