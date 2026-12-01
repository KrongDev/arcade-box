import { bindAccount, createSession, followAccountSwitch, guestLogin, newDeviceSecret, type Session } from '../account/index.ts';
import { createApiClient, newKey, type ApiClient } from '../api/index.ts';
import { boardOrdering, catalogStore, isStale, loadCatalog, refreshCatalog } from '../catalog/index.ts';
import { bindEntitlement } from '../entitlement/index.ts';
import type { KeyValueStore } from '../platform/types.ts';
import { startPlay } from '../play/index.ts';
import { bindReward } from '../reward/index.ts';
import { bindSettings } from '../settings/index.ts';
import { createSyncQueue, emitReach, loadCachedMe, markMeStale, onSent, refreshMe, resetLocal, type SyncQueue } from '../sync/index.ts';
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
  /** 연결이 돌아왔다고 웹뷰가 알릴 때 (platform.onOnline) */
  onOnline?: (handler: () => void) => () => void;
  /** 켜는 단계 하나가 던졌을 때 (개발 빌드에서 로그). 던져도 다음 단계로 간다 */
  onError?: (error: unknown, step: string) => void;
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
  /**
   * 못 보낸 것이 남았고 보내는 중이 아니면 지금 한 번 보내 보고 연결을 잇는다 (게임에서 메인으로 돌아올 때).
   * 실패하면 대기열은 원래 간격(3·10·30·60·300초)으로 돌아간다
   */
  nudge(): void;
  /**
   * 세션이 서버에서 다른 사용자로 바뀐 것을 알았을 때 (이어 하기·로그아웃·삭제의 답을 잃었거나 다른 폰에서 계정을 지움).
   * 기기의 보관 자료와 대기열은 이미 비우고 새 사용자의 내 상태를 받는 중이다. 화면은 처음 화면으로 간다. 끊는 함수를 돌려준다
   */
  onAccountSwitched(listener: () => void): () => void;
  /**
   * 지금 버전 묻기 (`GET /v2/app/release`, 스펙 5.2). 세션이 있으면 토큰을 붙인다: 테스터에게 먼저 주는 묶음은 서버가 세션으로 알아본다.
   * 세션이 없으면 토큰 없이 묻는다 (손님 등록을 기다리지 않는다). failed는 이 기기에서 실패한 버전 (한 번만 알린다). 답의 몸을 그대로 준다
   */
  fetchRelease(failed: number | null, timeoutMs: number): Promise<unknown>;
  /** 지금 하던 연결·보내기가 끝날 때까지 (테스트) */
  whenSettled(): Promise<void>;
  /** 잇던 것을 모두 끊는다 */
  stop(): void;
}

export async function startApp(deps: BootDeps): Promise<AppServices> {
  const { storage } = deps;
  // 하던 연결·보내기 (whenSettled가 기다린다). 세션이 켜는 도중에도 부를 수 있어 맨 앞에 둔다
  const pending = new Set<Promise<unknown>>();
  const track = <T>(p: Promise<T>): Promise<T> => {
    pending.add(p);
    void p.finally(() => pending.delete(p));
    return p;
  };
  // 세 번 받아도 그사이 쓰기가 끼어 펴지 못했으면, 잠시 뒤 한 번 더 받는다 (대기열이 비어 있으면 다른 누구도 다시 받지 않는다)
  const RETRY_ME_MS = 1000;
  // 다시 받기의 약속도 track한다 (whenSettled가 그것까지 기다리게). queue는 부를 때 읽는다 (아래에서 만든다)
  const doRefreshMe = (): Promise<boolean> => refreshMe({ api, storage, queue, retryLater: () => deps.schedule(() => void track(doRefreshMe()), RETRY_ME_MS) });
  let session!: Session;
  // 요청마다 서버에 닿았는지 지갑에 알린다 (설정의 '기록 저장')
  const api = createApiClient({ base: deps.apiBase, fetch: deps.fetch, token: () => session.token(), renew: (stale) => session.renew(stale), onReach: emitReach });
  const switchListeners = new Set<() => void>();
  session = createSession({
    secrets: deps.secrets,
    guest: guestLogin(api),
    randomSecret: newDeviceSecret,
    // 서버에서 계정이 바뀌었다: 앞 사용자의 판이 새 사용자에게 가지 않게 대기열을 멈추고 기기를 비운 뒤 새 내 상태를 받는다 (스펙 5.7)
    onSwitched: () => {
      void track(
        followAccountSwitch({ queue, resetLocal: () => resetLocal({ storage, queue }), refreshMe: () => doRefreshMe() }).then(() => {
          for (const listener of [...switchListeners]) listener();
        }),
      );
    },
  });
  const queue = createSyncQueue({ api, storage, schedule: deps.schedule });

  // 켜는 단계는 하나가 던져도 다음 단계로 간다: 화면은 무엇이 있든 뜬다 (Review Focus 3). 던진 것은 onError로 알린다
  const offs: Array<() => void> = [];
  const step = async (name: string, fn: () => unknown): Promise<void> => {
    try {
      const off = await fn();
      if (typeof off === 'function') offs.push(off as () => void);
    } catch (error) {
      deps.onError?.(error, name);
    }
  };

  // 도메인 저장소를 내 상태·대기열 알림에 잇는다 (켜기 전에: 저장된 내 상태를 펴면 바로 받게)
  for (const [name, bind] of [['wallet', bindWallet], ['entitlement', bindEntitlement], ['reward', bindReward], ['settings', bindSettings], ['account', bindAccount]] as const) {
    await step(name, bind);
  }
  // 판을 보냈으면 대기열을 다 비운 뒤 내 상태를 한 번 다시 받는다: 받은 내 상태가 기기에 저장돼서,
  // 다음에 연결 없이 켜도 마지막으로 본 잔액(보다 작지 않은 값)이 보인다
  await step('sent', () =>
    onSent((op) => {
      if (op.kind === 'run') markMeStale();
    }),
  );
  await step('catalog', () => loadCatalog(storage));
  await step('play', () => startPlay(storage, { orderingOf: (boardId) => boardOrdering(catalogStore.get().catalog, boardId) }));
  await step('me', () => loadCachedMe(storage));
  await step('session', () => session.load());
  await step('queue', () => queue.start());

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

  /** 던지지 않는다: 무엇이 실패해도 false (켤 때의 online이 거부되지 않게) */
  async function connect(catalogAlways: boolean): Promise<boolean> {
    try {
      return await connectOnce(catalogAlways);
    } catch (error) {
      deps.onError?.(error, 'connect');
      return false;
    }
  }

  async function connectOnce(catalogAlways: boolean): Promise<boolean> {
    if (!(await session.ensure())) return false;
    const me = await doRefreshMe();
    if (catalogInflight) await catalogInflight;
    else if ((catalogAlways && !catalogThisRun) || isStale(catalogStore.get().fetchedAt, deps.now())) await doRefreshCatalog();
    return me;
  }

  const online = track(connect(true));

  // 연결이 돌아왔다는 알림이 오면: 다시 보내기 예약(최대 5분)을 기다리지 않고 지금 보내 본다
  const onOnline = deps.onOnline;
  if (onOnline) {
    await step('online', () =>
      onOnline(() => {
        void track(queue.flush());
        void track(connect(false));
      }),
    );
  }

  // 앞으로 돌아오면: 밀린 판을 보내고 내 상태를 다시 받는다 (켜 둔 채 서버의 날이 바뀌었을 수 있다)
  const onResume = deps.onResume;
  if (onResume) {
    await step('resume', () =>
      onResume(() => {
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
    // 세션은 켤 때 이미 읽었다 (session.load). 받는 쪽이 optional이라 401이 오지 않는다: 세션을 새로 받으러 가지 않는다
    fetchRelease: (failed, timeoutMs) => api.get<unknown>(`/v2/app/release${failed === null ? '' : `?failed=${failed}`}`, { auth: true, timeoutMs }),
    nudge() {
      const s = queue.state();
      if (s.size === 0 || s.sending) return;
      void track(queue.flush());
      void track(connect(false));
    },
    onAccountSwitched(listener) {
      switchListeners.add(listener);
      return () => {
        switchListeners.delete(listener);
      };
    },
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
