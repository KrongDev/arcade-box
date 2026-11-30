import type { KeyValueStore, Updater } from '../platform/types.ts';

/** 켤 때의 흐름(flow.ts)이 쓰는 저장소·부품 도우미. 던지지 않는다 */

const INT_MAX = 2_147_483_647;

/** 부품의 묶음 ID('26112701')를 버전으로. 모양이 틀리면 null */
export function versionOfId(id: string | null): number | null {
  if (id === null || !/^[1-9][0-9]{0,9}$/.test(id)) return null;
  const n = Number(id);
  return n <= INT_MAX ? n : null;
}

/** 저장소 읽기. 없으면 null, 읽지 못하면 undefined */
export async function readText(storage: KeyValueStore, key: string): Promise<string | null | undefined> {
  try {
    return await storage.getItem(key);
  } catch {
    return undefined;
  }
}

export function parse(text: string | null | undefined): unknown {
  if (typeof text !== 'string') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function write(storage: KeyValueStore, key: string, value: unknown): Promise<void> {
  try {
    await storage.setItem(key, JSON.stringify(value));
  } catch {
    // 쓰기 실패는 여는 것을 막지 않는다
  }
}

/** 같은 묶음을 두 번 받지 않는다 (뒤에서 마저 받는 중에 다시 밟을 때). 부품마다 묶음 ID로 */
const inflight = new WeakMap<Updater, Map<string, { promise: Promise<void>; listeners: Set<(received: number, total: number) => void> }>>();

export function startDownload(updater: Updater, input: { bundleId: string; url: string; sha256: string }, onProgress: (received: number, total: number) => void) {
  let jobs = inflight.get(updater);
  if (!jobs) inflight.set(updater, (jobs = new Map()));
  const table = jobs;
  let job = table.get(input.bundleId);
  if (!job) {
    const listeners = new Set<(received: number, total: number) => void>();
    const promise = updater
      .download({ ...input, onProgress: (r, t) => listeners.forEach((l) => l(r, t)) })
      .finally(() => table.delete(input.bundleId));
    job = { promise, listeners };
    table.set(input.bundleId, job);
  }
  const listeners = job.listeners;
  listeners.add(onProgress);
  return { promise: job.promise, detach: () => listeners.delete(onProgress) };
}

/** 받기 실패가 "받은 파일이 깨짐"인지 (플랫폼의 DownloadError.kind). 모르는 것은 아니다 */
export const isCorrupt = (error: unknown) => typeof error === 'object' && error !== null && (error as { kind?: unknown }).kind === 'corrupt';

/** 갈아 끼운 묶음의 채널·크기 (버전마다). 되돌아간 묶음도 TEST와 크기를 보여 주게 최근 몇 버전을 둔다 */
export type AppliedMap = Record<string, { channel: 'live' | 'test'; sizeBytes: number }>;
const APPLIED_KEEP = 3;

/** 저장된 값을 읽는다. 모양이 틀린 항목은 버리고, 옛 모양({version, channel, sizeBytes})도 읽는다 */
export function readApplied(raw: unknown): AppliedMap {
  const out: AppliedMap = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  const entries: Array<[unknown, unknown]> = 'version' in r ? [[r.version, r]] : Object.entries(r);
  for (const [key, value] of entries) {
    const version = versionOfId(typeof key === 'number' ? String(key) : typeof key === 'string' ? key : null);
    const v = value as { channel?: unknown; sizeBytes?: unknown } | null;
    if (version === null || typeof v !== 'object' || v === null) continue;
    if (v.channel !== 'live' && v.channel !== 'test') continue;
    const sizeBytes = typeof v.sizeBytes === 'number' && Number.isSafeInteger(v.sizeBytes) && v.sizeBytes > 0 ? v.sizeBytes : 0;
    out[String(version)] = { channel: v.channel, sizeBytes };
  }
  return out;
}

/** 한 버전을 적은 새 값. 가장 최근 APPLIED_KEEP개만 남긴다 (적은 차례대로) */
export function withApplied(map: AppliedMap, version: number, entry: AppliedMap[string]): AppliedMap {
  const rest = Object.entries(map).filter(([k]) => k !== String(version));
  return Object.fromEntries([...rest, [String(version), entry]].slice(-APPLIED_KEEP));
}
