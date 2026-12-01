import type { Args, Command } from '../shared/cli/index.ts';
import type { Db, Q, Tx } from '../shared/db/index.ts';
import { RuleError } from '../shared/errors.ts';
import { isUuid } from '../shared/validate.ts';
import { insertAction, readConfig, writeConfig } from './repo.ts';

// ── 운영 기록 ────────────────────────────────────────────────

/** 운영 기록 한 줄을 남기고 그 번호를 돌려준다. 바꾸는 일과 같은 트랜잭션에서 부른다 */
export async function audit(
  tx: Tx,
  a: { actor: string; action: string; targetUserId?: string; targetRef?: string; params: unknown; reason: string },
): Promise<number> {
  if (a.reason.trim() === '') throw new RuleError(400, 'reason_required', '--reason으로 까닭을 적어 주세요');
  if (a.actor.trim() === '') throw new RuleError(400, 'actor_required', '누가 실행하는지 알 수 없어요 (ADMIN_ACTOR)');
  return insertAction(tx, {
    actor: a.actor,
    action: a.action,
    targetUserId: a.targetUserId ?? null,
    targetRef: a.targetRef ?? null,
    params: a.params ?? {},
    reason: a.reason,
  });
}

// ── 설정값 ──────────────────────────────────────────────────

export type ConfigKey =
  | 'attendance_coins'
  | 'ad_reward_coins'
  | 'ad_rewards_per_day'
  | 'run_coins_per_day'
  | 'min_supported_shell_api'
  | 'ads_enabled'
  | 'kakao_login_enabled';

/**
 * 출석 보상과 하루 광고 횟수의 처음 값은 v1과 같다: 출석 50코인, 하루 3번.
 * 광고 보상은 100코인이다 (사용자 결정 2026-12-01, 광고·카카오 설계 5.1. v1은 50). 하루에 판으로 버는 코인 상한은 v2에서 생겼다
 */
export const CONFIG_DEFAULTS: Record<ConfigKey, number> = {
  attendance_coins: 50,
  ad_reward_coins: 100,
  ad_rewards_per_day: 3,
  /** 하루(한국 날짜)에 판 결과로 벌 수 있는 코인의 상한. 0이면 상한이 없다 (운영자 결정 2026-11-26: 처음 값 1,500) */
  run_coins_per_day: 1500,
  /**
   * 지원하는 가장 낮은 껍데기(앱 쪽 약속의 버전, 앱 설계 5.2·5.9). 이보다 낮은 껍데기의 앱은 시작 화면에서 멈추고 스토어 업데이트를 안내한다.
   * 처음 값 2 (껍데기 2.0.0이 첫 v2 앱이다)
   */
  min_supported_shell_api: 2,
  /**
   * 켜고 끄는 스위치 (광고·카카오 설계 5.5). 1이면 켜짐, 0이면 꺼짐이고 처음에는 꺼져 있다.
   * 목록(`/v2/catalog`의 `features`)으로 앱에 내려가고, 꺼져 있으면 서버도 받지 않는다(`403 feature_off`).
   * 광고는 구글 플레이 공개 출시 날, 카카오 로그인은 새 개인정보처리방침 시행일에 운영자가 켠다
   */
  ads_enabled: 0,
  kakao_login_enabled: 0,
};

const CONFIG_MAX = 100_000;
/** 0을 받지 않는 설정의 가장 작은 값. 적지 않은 설정은 0부터 받는다 (껍데기 약속의 버전은 1부터다) */
const CONFIG_MIN: Partial<Record<ConfigKey, number>> = { min_supported_shell_api: 1 };
/** 0(끔)과 1(켬)만 받는 스위치 */
const SWITCHES: ReadonlySet<ConfigKey> = new Set(['ads_enabled', 'kakao_login_enabled']);
const minOf = (key: ConfigKey) => CONFIG_MIN[key] ?? 0;
const maxOf = (key: ConfigKey) => (SWITCHES.has(key) ? 1 : CONFIG_MAX);

export function isConfigKey(key: string): key is ConfigKey {
  return Object.hasOwn(CONFIG_DEFAULTS, key);
}

function checkKey(key: string): asserts key is ConfigKey {
  if (!isConfigKey(key)) {
    throw new RuleError(400, 'unknown_config', `모르는 설정이에요: ${key}. 쓸 수 있는 이름은 ${Object.keys(CONFIG_DEFAULTS).join(', ')}이에요`);
  }
}

function isConfigValue(key: ConfigKey, value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= minOf(key) && value <= maxOf(key);
}

export async function getNumber(q: Q, key: ConfigKey): Promise<number> {
  checkKey(key);
  const stored = await readConfig(q, key);
  // 행이 없으면 기본값. 손으로 넣은 엉뚱한 값도 기본값으로 본다
  return isConfigValue(key, stored) ? stored : CONFIG_DEFAULTS[key];
}

/** 그 설정이 받는 값인지 본다: 0~100,000의 정수 (`min_supported_shell_api`는 1~100,000, 스위치는 0과 1). 아니면 `400 invalid_value` */
export function checkConfigValue(key: ConfigKey, value: number): void {
  checkKey(key);
  if (isConfigValue(key, value)) return;
  if (SWITCHES.has(key)) throw new RuleError(400, 'invalid_value', `${key}는 0(끔) 또는 1(켬)이어야 해요`);
  throw new RuleError(400, 'invalid_value', `${key}는 ${minOf(key)}~100,000의 정수여야 해요`);
}

/** 설정값을 바꾼다. 받지 않는 값이면 `400 invalid_value` (`checkConfigValue`) */
export async function setNumber(tx: Tx, key: ConfigKey, value: number): Promise<void> {
  checkConfigValue(key, value);
  await writeConfig(tx, key, value);
}

// ── 켜고 끄는 기능 ─────────────────────────────────────────────

/** 서버 스위치로 켜고 끄는 기능 (광고·카카오 설계 5.5) */
export type Feature = 'ads' | 'kakaoLogin';

const FEATURE_SWITCH: Record<Feature, ConfigKey> = { ads: 'ads_enabled', kakaoLogin: 'kakao_login_enabled' };
const FEATURE_OFF_MESSAGE: Record<Feature, string> = {
  ads: '지금은 광고 보상을 받을 수 없어요',
  kakaoLogin: '지금은 카카오 로그인을 쓸 수 없어요',
};

/** 그 기능의 스위치가 켜져(1) 있는지. 행이 없거나 엉뚱한 값이면 꺼진 것이다 */
export async function isFeatureOn(q: Q, feature: Feature): Promise<boolean> {
  return (await getNumber(q, FEATURE_SWITCH[feature])) === 1;
}

/** 스위치가 꺼져 있으면 `403 feature_off`를 던진다. 앱의 보내기 대기열은 이 답을 받으면 그 항목을 버린다 */
export async function requireFeature(q: Q, feature: Feature): Promise<void> {
  if (!(await isFeatureOn(q, feature))) throw new RuleError(403, 'feature_off', FEATURE_OFF_MESSAGE[feature]);
}

// ── 바꾸는 명령의 틀 ────────────────────────────────────────────

/**
 * 무언가를 바꾸는 운영 명령은 모두 이 틀을 거친다 (스펙 5.11, 5.15).
 * `--reason`이 꼭 있어야 하고, 요약을 보여 준 뒤 확인을 받고(`--yes`면 건너뜀),
 * 한 트랜잭션 안에서 운영 기록을 남기고(`audit`) 바꾼다(`apply`). `apply`가 던지면 운영 기록도 남지 않는다.
 *
 * - `describe`: 무엇을 바꿀지 한 줄 요약. 인자가 틀렸으면 여기서 `RuleError`를 던진다 (확인을 묻기 전이다)
 * - `target`: 이 일이 가리키는 사용자나 대상 (운영 기록의 target_user_id, target_ref)
 * - `apply`: 바꾸는 일. 받은 `adminActionId`를 코인 기록·보유 같은 곳에 남길 수 있다
 * - `report`: 끝난 뒤 보여 줄 한 줄
 */
export function mutation<T>(
  db: Db,
  actor: string,
  spec: {
    action: string;
    describe(args: Args): string;
    target?(args: Args): { userId?: string; ref?: string };
    apply(tx: Tx, args: Args, adminActionId: number): Promise<T>;
    report?(result: T): string;
  },
): Command['run'] {
  return async (args, io) => {
    const reason = args.flags.reason;
    if (typeof reason !== 'string' || reason.trim() === '') {
      throw new RuleError(400, 'reason_required', '바꾸는 명령에는 --reason으로 까닭을 적어 주세요 (까닭이 --로 시작하면 --reason=… 으로 적어요)');
    }
    const summary = spec.describe(args);
    const target = spec.target?.(args) ?? {};
    if (target.userId !== undefined && !isUuid(target.userId)) {
      throw new RuleError(400, 'invalid_user_id', `사용자 ID 모양이 아니에요: ${target.userId}`);
    }

    io.out(`[${spec.action}] ${summary}`);
    io.out(`까닭: ${reason} · 실행하는 사람: ${actor}`);
    if (args.flags.yes !== true && !(await io.confirm('이대로 실행할까요?'))) {
      throw new RuleError(409, 'canceled', '그만뒀어요. 아무것도 바뀌지 않았어요');
    }

    // 까닭은 따로 열에 들어가고 --yes는 뜻이 없으니 params에서 뺀다
    const { reason: _reason, yes: _yes, ...flags } = args.flags;
    const done = await db.transaction(async (tx) => {
      const id = await audit(tx, { actor, action: spec.action, targetUserId: target.userId, targetRef: target.ref, params: { positional: args.positional, flags }, reason });
      return { id, result: await spec.apply(tx, args, id) };
    });
    io.out(spec.report ? spec.report(done.result) : '끝났어요');
    io.out(`운영 기록 #${done.id}`);
  };
}
