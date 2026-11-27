import { bindAccount, createSession, guestLogin, newDeviceSecret, type Session } from '../account/index.ts';
import { createApiClient, newKey, type ApiClient } from '../api/index.ts';
import { boardOrdering, catalogStore, isStale, loadCatalog, refreshCatalog } from '../catalog/index.ts';
import { bindEntitlement } from '../entitlement/index.ts';
import type { KeyValueStore } from '../platform/types.ts';
import { startPlay } from '../play/index.ts';
import { bindReward } from '../reward/index.ts';
import { bindSettings } from '../settings/index.ts';
import { createSyncQueue, loadCachedMe, markMeStale, onSent, refreshMe, type SyncQueue } from '../sync/index.ts';
import { bindWallet } from '../wallet/index.ts';

/**
 * 켤 때 한 번 (스펙 5.2·5.6·5.7). 기기에 있는 것을 먼저 펴서 화면을 바로 띄우고, 서버는 뒤에서 잇는다:
 *
 *   저장소 잇기 → 목록·기록 펴기 → loadCachedMe → session.load → 대기열 start → (연결되면) session.ensure → refreshMe → refreshCatalog
 *
 * 연결이 없으면 세션 없이 열고(묶음에 넣은 목록, 마지막으로 받은 내 상태) 연결되면 그때 받는다.
 * 무엇이 실패해도 던지지 않는다: 저장값이 깨졌으면 기본값으로 시작한다 (Review Focus 3).
 * 화면(React)과 설정값(config.ts)을 모른다: 부르는 쪽(main.tsx)이 넣어 준다 (node --test로 확인한다).
 */

export interface BootDeps {
  storage: KeyValueStore;
  secrets: KeyValueStore;
  fetch: typeof fetch;
  apiBase: string;
  /** 이 묶음의 버전 (판 결과의 gameVersion. 개발 빌드는 0) */
  bundleVersion: number;
  schedule: (fn: () => void, ms: number) => void;
  /** 기기 시계 (목록을 다시 받을 때를 정하는 데만 쓴다) */
  now: () => number;
  /** 앱이 앞으로 돌아올 때 (platform.onResume) */
  onResume?: (handler: (awayMs: number) => void) => () => void;
}

/** 화면이 쓰는 것: 켤 때 만든 서버 부르기·세션·대기열 */
export interface AppServices {
  api: ApiClient;
  session: Session;
  queue: SyncQueue;
  storage: KeyValueStore;
  newKey: () => string;
  gameVersion: number;
  /** 켤 때의 연결 단계 (세션 → 내 상태 → 목록). 연결되지 않았으면 false */
  online: Promise<boolean>;
  /** 내 상태를 다시 받는다 (대기열이 아는 못 보낸 설정·장착을 얹어서) */
  refreshMe(): Promise<boolean>;
  /** 받은 지 10분이 넘었으면 목록을 다시 받는다 (메인 화면·상점을 열 때) */
  refreshCatalogIfStale(): Promise<void>;
  /** 세션이 없으면 받고, 내 상태와 (오래됐으면) 목록을 다시 받는다 */
  connect(): Promise<boolean>;
  /** 지금 하던 연결·보내기가 끝날 때까지 (테스트) */
  whenSettled(): Promise<void>;
  /** 잇던 것을 모두 끊는다 */
  stop(): void;
}

export async function startApp(deps: BootDeps): Promise<AppServices> {
  const { storage } = deps;
  let session!: Session;
  const api = createApiClient({ base: deps.apiBase, fetch: deps.fetch, token: () => session.token(), renew: (stale) => session.renew(stale) });
  session = createSession({ secrets: deps.secrets, guest: guestLogin(api), randomSecret: newDeviceSecret });
  const queue = createSyncQueue({ api, storage, schedule: deps.schedule });

  // 도메인 저장소를 내 상태·대기열 알림에 잇는다 (켜기 전에: 저장된 내 상태를 펴면 바로 받게)
  const offs: Array<() => void> = [bindWallet(), bindEntitlement(), bindReward(), bindSettings(), bindAccount()];
  // 판을 보냈으면 대기열을 다 비운 뒤 내 상태를 한 번 다시 받는다: 받은 내 상태가 기기에 저장돼서,
  // 다음에 연결 없이 켜도 마지막으로 본 잔액(보다 작지 않은 값)이 보인다
  offs.push(
    onSent((op) => {
      if (op.kind === 'run') markMeStale();
    }),
  );
  await loadCatalog(storage);
  offs.push(await startPlay(storage, { orderingOf: (boardId) => boardOrdering(catalogStore.get().catalog, boardId) }));
  await loadCachedMe(storage);
  await session.load();
  await queue.start();

  const pending = new Set<Promise<unknown>>();
  const track = <T>(p: Promise<T>): Promise<T> => {
    pending.add(p);
    void p.finally(() => pending.delete(p));
    return p;
  };

  const doRefreshMe = () => refreshMe({ api, storage, queue });
  // 켤 때와 메인 화면을 열 때가 겹쳐도 목록은 한 번만 받는다
  // 켤 때는 저장된 목록이 10분 안의 것이어도 한 번 받는다 (이번 실행에서 받았으면 다시 받지 않는다)
  let catalogInflight: Promise<boolean> | null = null;
  let catalogThisRun = false;
  const doRefreshCatalog = () => {
    catalogInflight ??= refreshCatalog({ api, storage, now: deps.now })
      .then((ok) => {
        if (ok) catalogThisRun = true;
        return ok;
      })
      .finally(() => (catalogInflight = null));
    return catalogInflight;
  };

  async function connect(catalogAlways: boolean): Promise<boolean> {
    if (!(await session.ensure())) return false;
    const me = await doRefreshMe();
    if (catalogInflight) await catalogInflight;
    else if ((catalogAlways && !catalogThisRun) || isStale(catalogStore.get().fetchedAt, deps.now())) await doRefreshCatalog();
    return me;
  }

  const online = track(connect(true));

  // 앞으로 돌아오면: 밀린 판을 보내고 내 상태를 다시 받는다 (켜 둔 채 서버의 날이 바뀌었을 수 있다)
  if (deps.onResume) {
    offs.push(
      deps.onResume(() => {
        void track(queue.flush());
        void track(connect(false));
      }),
    );
  }

  let stopped = false;
  return {
    api,
    session,
    queue,
    storage,
    newKey: () => newKey(),
    gameVersion: deps.bundleVersion,
    online,
    refreshMe: () => track(doRefreshMe()),
    async refreshCatalogIfStale() {
      if (catalogInflight) await catalogInflight;
      else if (isStale(catalogStore.get().fetchedAt, deps.now())) await track(doRefreshCatalog());
    },
    connect: () => track(connect(false)),
    async whenSettled() {
      while (pending.size > 0) await Promise.allSettled([...pending]);
      await queue.whenIdle();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      for (const off of offs.splice(0)) off();
    },
  };
}
