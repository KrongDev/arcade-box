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
