import { networkInterfaces } from 'node:os';

/**
 * 列出本机的局域网 IPv4 地址。
 *
 * 来源：docs/10 §7.6——本期**只做手动输 IP 直连**（UDP 广播是扩展功能），
 * 所以「服务端把地址打在控制台上」就是全部的发现机制。
 *
 * ⚠️ 会有**多张网卡**同时命中（VMware / WSL / Hyper-V / 虚拟网桥都会造出
 *    `192.168.x.x` 或 `172.x.x.x`）。所以这里**不猜**「哪个才是真的」，
 *    统一打出来让人自己挑——猜错一次比多打两行更浪费时间。
 */
export function listLanAddresses(): string[] {
  const addresses: string[] = [];

  for (const infos of Object.values(networkInterfaces())) {
    for (const info of infos ?? []) {
      // node 早期类型里 family 是 string，新版本是 'IPv4' | 'IPv6'，两种都能比较
      if (info.family !== 'IPv4') continue;
      if (info.internal) continue;
      addresses.push(info.address);
    }
  }

  return [...new Set(addresses)].sort();
}

/** 该地址看起来是不是局域网/回环（用来给控制台输出分级：推荐的 / 仅供参考的） */
export function isPrivateIPv4(address: string): boolean {
  if (address.startsWith('10.')) return true;
  if (address.startsWith('192.168.')) return true;
  if (address.startsWith('172.')) {
    const second = Number(address.split('.')[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}
