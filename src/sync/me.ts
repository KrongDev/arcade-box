import type { ApiClient, EquippedRow, Me } from '../api/index.ts';
import type { BoardRecord } from '../games/contract.ts';
import type { KeyValueStore } from '../platform/types.ts';
import { createHub } from './hub.ts';
import type { QueueOp } from './queue.ts';
import { STORAGE_KEYS, storedQueue } from './send.ts';

/**
 * 내 상태(`GET /v2/me`) 받아 나눠 주기. sync는 도메인을 모른다: 지갑·보유·기록·출석·설정·계정이
 * `onMe`로 자기 저장소를 등록하고, 여기서 받은 내 상태를 나눠 준다.
 * "오늘"은 서버가 준 `serverDate`로만 판단한다. 기기 시계를 보지 않는다 (Review Focus 5).
 */

/** cached: 켤 때 기기에 저장해 둔 것을 편 것이다 (이번 실행에서 서버에게 받은 것이 아니라 "오늘"이 지났을 수 있다) */
export interface MeMeta {
  cached: boolean;
}

export type MeListener = (me: Me, meta: MeMeta) => void;

const meHub = createHub<[Me, MeMeta]>();

/** 도메인이 자기 저장소를 등록한다. 끊는 함수를 돌려준다 */
export function onMe(listener: MeListener): () => void {
  return meHub.on(listener);
}

/** 내 상태를 등록한 곳에 나눠 준다 */
export function applyMe(me: Me, meta: MeMeta = { cached: false }): void {
  meHub.emit(me, meta);
}

/**
 * 서버 상태를 바꾼 답의 번호 (잔액의 차례를 지키려고). 판·출석·구매처럼 잔액을 바꾸는 요청은 보내기 전에 번호를 읽고(writeEpoch),
 * 답을 받으면 noteServerWrite(읽은 번호)를 부른다. 그사이 번호가 바뀌었으면(다른 쓰기의 답이 먼저 왔으면) 그 답의 잔액은
 * 서버가 반영한 차례로는 낡았을 수 있어 쓰지 않고 내 상태를 다시 받는다. 내 상태(GET)도 받는 사이 번호가 바뀌면 펴지 않는다.
 * 이렇게 해서 화면의 코인이 올랐다가 줄지 않는다 (스펙 2절).
 */
let epoch = 0;

export function writeEpoch(): number {
  return epoch;
}

/** 쓰기 하나의 답이 왔다. 보내기 전의 번호 그대로였으면(그사이 다른 쓰기가 없었으면) 참: 그 답의 잔액을 써도 된다 */
export function noteServerWrite(startedAt: number): boolean {
  const fresh = startedAt === epoch;
  epoch++;
  return fresh;
}

/**
 * 계정이 바뀌었다 (resetLocal). 그 전에 출발한 답(내 상태, 판, 출석, 구매)은 앞 계정의 것이라 잔액에 쓰지 않는다:
 * 쓰기 번호를 올려 두면 받는 중이던 내 상태는 펴지 않고 다시 받고(새 세션으로), 쓰기의 답은 낡은 것으로 본다.
 */
export function forgetServerAnswers(): void {
  epoch++;
}

let stale = false;

/** 도메인이 "내 상태를 다시 받을 때"라고 알린다 (예: 판의 답을 보니 서버의 날이 바뀌었다). 대기열이 비면 sync가 다시 받는다 */
export function markMeStale(): void {
  stale = true;
}

/** 다시 받을 때인지 보고 표시를 지운다 */
export function takeMeStale(): boolean {
  const was = stale;
  stale = false;
  return was;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isNumOrNull = (v: unknown): v is number | null => v === null || isNum(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);

function readBoard(v: unknown): BoardRecord | null {
  if (!isObj(v) || !isNumOrNull(v.best) || !isNumOrNull(v.bestSeconds) || typeof v.cleared !== 'boolean') return null;
  return { best: v.best, bestSeconds: v.bestSeconds, cleared: v.cleared };
}

function readEquipped(v: unknown): EquippedRow[] {
  if (!Array.isArray(v)) return [];
  const out: EquippedRow[] = [];
  for (const row of v) {
    if (isObj(row) && typeof row.gameId === 'string' && typeof row.slot === 'string' && typeof row.productId === 'string') out.push({ gameId: row.gameId, slot: row.slot, productId: row.productId });
  }
  return out;
}

/** 광고 한 번의 코인을 서버가 주지 않았을 때 (옛 서버·옛 저장값): 서버의 처음 설정값 `ad_reward_coins`와 같다 */
const DEFAULT_AD_REWARD_COINS = 100;

/** 광고 한 번의 코인. 없거나 모양이 틀리면 처음 설정값으로 읽는다 (화면의 안내 글이라 내 상태 전체를 버리지 않는다) */
function readAdRewardCoins(v: unknown): number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : DEFAULT_AD_REWARD_COINS;
}

/**
 * 서버 답이나 기기에 저장된 내 상태를 읽는다. 모르는 필드는 무시하고(서버가 필드를 더해도 된다), 목록 속 모양이 틀린 항목만 버린다.
 * 잔액·날짜·설정처럼 꼭 있어야 할 값이 없거나 틀리면 null (옛 모양의 저장값도 null이다).
 */
export function readMe(raw: unknown): Me | null {
  if (!isObj(raw)) return null;
  const { userId, balance, settings, rewards, runCoins, serverDate } = raw;
  if (typeof userId !== 'string' || userId === '' || !isNum(balance) || typeof serverDate !== 'string') return null;
  if (!isObj(settings) || typeof settings.sound !== 'boolean' || typeof settings.haptic !== 'boolean') return null;
  if (!isObj(rewards) || typeof rewards.attendanceClaimedToday !== 'boolean' || !isNum(rewards.adRewardsLeft)) return null;
  if (!isObj(runCoins) || !isNum(runCoins.earnedToday) || !isNumOrNull(runCoins.limit)) return null;
  const boards: Record<string, BoardRecord> = {};
  if (isObj(raw.boards)) {
    for (const [id, value] of Object.entries(raw.boards)) {
      const record = readBoard(value);
      if (record) boards[id] = record;
    }
  }
  return {
    userId,
    providers: strings(raw.providers),
    balance,
    owned: strings(raw.owned),
    equipped: readEquipped(raw.equipped),
    settings: { sound: settings.sound, haptic: settings.haptic },
    rewards: { attendanceClaimedToday: rewards.attendanceClaimedToday, adRewardsLeft: rewards.adRewardsLeft, adRewardCoins: readAdRewardCoins(rewards.adRewardCoins) },
    runCoins: { earnedToday: runCoins.earnedToday, limit: runCoins.limit },
    boards,
    serverDate,
  };
}

/**
 * 아직 못 보낸 설정과 장착을 내 상태 위에 얹는다 (기기에 먼저 반영한 것이 서버 값에 덮이지 않게).
 * 못 보낸 광고 보상은 오늘 남은 횟수에서 뺀다 (끝까지 본 광고는 이미 쓴 몫이다).
 * 판과 광고 보상의 코인은 잔액에 얹지 않는다: 못 보낸 코인은 잔액에 미리 더하지 않고 대기열의 pendingCoins로 따로 보여 주며 (스펙 5.7),
 * 기록은 play가 기기 기록과 합친다.
 */
export function overlayPending(me: Me, ops: readonly QueueOp[]): Me {
  let { settings, equipped } = me;
  let ads = 0;
  for (const op of ops) {
    if (op.kind === 'settings') settings = { ...settings, ...op.patch };
    else if (op.kind === 'equip') equipped = [...equipped.filter((e) => !(e.gameId === op.gameId && e.slot === op.slot)), { gameId: op.gameId, slot: op.slot, productId: op.productId }];
    else if (op.kind === 'ad_reward') ads++;
  }
  if (settings === me.settings && equipped === me.equipped && ads === 0) return me;
  const rewards = ads === 0 ? me.rewards : { ...me.rewards, adRewardsLeft: Math.max(0, me.rewards.adRewardsLeft - ads) };
  return { ...me, settings, equipped, rewards };
}

/** refreshMe가 대기열에서 보는 만큼 */
export interface PendingSource {
  ops(): readonly QueueOp[];
  sentCount(): number;
}

/** 내 상태를 받는 사이 다른 쓰기가 끼면 다시 받는 횟수 */
const REFRESH_ATTEMPTS = 3;

/**
 * 내 상태를 받아 저장하고 나눠 준다. 연결이 없거나 답의 모양이 틀리면 false (던지지 않는다).
 * 받는 사이에 대기열이 무언가를 보냈거나 다른 쓰기(출석·구매)의 답이 왔으면 그 답은 낡았을 수 있어(잔액이 한 걸음 전) 펴지 않고 다시 받는다.
 * 세 번 모두 낡았으면 펴지 않고 false: 다시 받을 때라고 표시하고(대기열이 비면 받는다) retryLater가 있으면 나중에 다시 받게 맡긴다.
 */
export async function refreshMe(deps: { api: ApiClient; storage: KeyValueStore; queue?: PendingSource; retryLater?: (again: () => void) => void }): Promise<boolean> {
  const { api, storage, queue } = deps;
  try {
    for (let attempt = 0; attempt < REFRESH_ATTEMPTS; attempt++) {
      const sentBefore = queue?.sentCount() ?? 0;
      const epochBefore = epoch;
      const me = readMe(await api.get<unknown>('/v2/me', { auth: true }));
      if (!me) return false;
      const pending = queue ? queue.ops() : await storedQueue(storage);
      // 낡았는지 본 바로 그때(사이에 기다림 없이) 편다: 기다리는 사이 계정이 바뀌면(resetLocal) 앞 계정의 것을 펴게 된다
      if ((queue?.sentCount() ?? 0) !== sentBefore || epoch !== epochBefore) continue;
      applyMe(overlayPending(me, pending));
      await storage.setItem(STORAGE_KEYS.me, JSON.stringify(me)).catch(() => undefined);
      return true;
    }
    markMeStale();
    deps.retryLater?.(() => void refreshMe(deps));
    return false;
  } catch {
    return false;
  }
}

/**
 * 켤 때: 마지막으로 받은 내 상태를 먼저 편다 (못 보낸 설정·장착을 얹어서). 깨져 있으면 아무것도 하지 않는다.
 * `cached: true`로 나눠 준다: 그 뒤로 서버의 날이 바뀌었을 수 있어 "오늘"의 값은 모르는 것으로 본다.
 */
export async function loadCachedMe(storage: KeyValueStore): Promise<void> {
  try {
    const raw = await storage.getItem(STORAGE_KEYS.me);
    if (!raw) return;
    const me = readMe(JSON.parse(raw));
    if (me) applyMe(overlayPending(me, await storedQueue(storage)), { cached: true });
  } catch {
    // 깨진 JSON, 읽기 실패: 기본값으로 시작한다
  }
}
