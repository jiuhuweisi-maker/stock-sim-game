/**
 * 隔离 iframe 通信桥：
 * - 严格校验 postMessage 来源（origin 白名单）
 * - 仅发送最小化状态摘要与控制事件，不暴露隐私或多余账户字段
 */

export const BRIDGE_NAMESPACE = 'jiuhuweisi:stock-sim-game:v1';

export type OutboundBridgeEvent =
  | {
      channel: typeof BRIDGE_NAMESPACE;
      type: 'ssg:ready';
      payload: { version: '2.0.0'; seed: string; mode: 'historical' | 'infinite' };
    }
  | {
      channel: typeof BRIDGE_NAMESPACE;
      type: 'ssg:summary';
      payload: {
        day: number;
        mode: 'historical' | 'infinite';
        status: 'active' | 'finished';
        returnPct: number;
      };
    }
  | {
      channel: typeof BRIDGE_NAMESPACE;
      type: 'ssg:exit';
    }
  | {
      channel: typeof BRIDGE_NAMESPACE;
      type: 'ssg:reset';
    };

export type InboundBridgeCommand = {
  channel: typeof BRIDGE_NAMESPACE;
  type: 'ssg:command';
  command: 'reset' | 'new-seed';
  seed?: string;
};

export function normalizeOrigin(raw: string): string | null {
  try {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function isAllowedOrigin(origin: string, allowedOrigins: string[]): boolean {
  if (!origin || allowedOrigins.length === 0) return false;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  return allowedOrigins.some((item) => normalizeOrigin(item) === normalized);
}

export function parseInboundCommand(
  data: unknown,
  origin: string,
  allowedParentOrigins: string[]
): InboundBridgeCommand | null {
  if (!isAllowedOrigin(origin, allowedParentOrigins)) return null;
  if (!data || typeof data !== 'object') return null;
  const msg = data as Partial<InboundBridgeCommand>;
  if (msg.channel !== BRIDGE_NAMESPACE || msg.type !== 'ssg:command') return null;
  if (msg.command !== 'reset' && msg.command !== 'new-seed') return null;
  if (msg.seed !== undefined && typeof msg.seed !== 'string') return null;
  return {
    channel: BRIDGE_NAMESPACE,
    type: 'ssg:command',
    command: msg.command,
    seed: msg.seed?.trim() || undefined,
  };
}

export function createEmbedBridge(options: {
  enabled: boolean;
  allowedParentOrigins: string[];
  onCommand?: (command: InboundBridgeCommand) => void;
}) {
  const allowed = options.allowedParentOrigins
    .map(normalizeOrigin)
    .filter((v): v is string => Boolean(v));

  const post = (message: OutboundBridgeEvent) => {
    if (!options.enabled || typeof window === 'undefined') return;
    if (!window.parent || window.parent === window) return;
    if (allowed.length === 0) return;
    for (const targetOrigin of allowed) {
      window.parent.postMessage(message, targetOrigin);
    }
  };

  const listen = () => {
    if (!options.enabled || typeof window === 'undefined' || allowed.length === 0) {
      return () => undefined;
    }
    const handler = (event: MessageEvent) => {
      if (window.parent && event.source !== window.parent) return;
      const parsed = parseInboundCommand(event.data, event.origin, allowed);
      if (parsed && options.onCommand) options.onCommand(parsed);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  };

  return {
    allowedOrigins: allowed,
    post,
    listen,
  };
}
