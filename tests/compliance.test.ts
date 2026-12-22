import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BRIDGE_NAMESPACE, isAllowedOrigin, parseInboundCommand } from '../src/embed/bridge';

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...collectSourceFiles(full));
    else if (/\.(ts|tsx|css|html)$/.test(entry)) out.push(full);
  }
  return out;
}

describe('合规红线与 iframe 安全边界', () => {
  it('iframe postMessage 来源白名单严格拦截未知 origin', () => {
    const allowed = ['https://jiuhuweisi.me'];
    expect(isAllowedOrigin('https://jiuhuweisi.me', allowed)).toBe(true);
    expect(isAllowedOrigin('https://untrusted.example', allowed)).toBe(false);

    expect(
      parseInboundCommand(
        { channel: BRIDGE_NAMESPACE, type: 'ssg:command', command: 'reset' },
        'https://jiuhuweisi.me',
        allowed
      )?.command
    ).toBe('reset');

    expect(
      parseInboundCommand(
        { channel: BRIDGE_NAMESPACE, type: 'ssg:command', command: 'reset' },
        'https://untrusted.example',
        allowed
      )
    ).toBeNull();
  });

  it('源码中严禁出现外汇、杠杆、保证金、贷款、透支、做空、加密货币或期货术语', () => {
    const forbidden = [
      '货币对',
      'EUR/USD',
      'GBP/USD',
      '保证金',
      '爆仓',
      '杠杆',
      '周转小金库',
      '申请贷款',
      '偿还贷款',
      '贷款',
      '透支',
      '加密货币',
      '期货',
      '外汇',
    ];
    const files = collectSourceFiles(join(process.cwd(), 'src'));
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      for (const word of forbidden) {
        expect(content, `文件 ${file} 含禁用词: ${word}`).not.toContain(word);
      }
    }
  });
});
