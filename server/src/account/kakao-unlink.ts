import { and, asc, eq, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { sha256Hex } from '../shared/crypto.ts';
import type { Db, Q, Tx } from '../shared/db/index.ts';
import { safeMessage } from '../shared/errors.ts';
import { kakaoUnlinks, userIdentities } from './schema.ts';

/**
 * 카카오 연결 끊기 (광고·카카오 설계 5.2). 폰에는 카카오 토큰을 두지 않아서(앱 v2의 규칙) 계정을 지울 때 서버가 어드민 키로 끊는다.
 *
 * 흐름: 계정 삭제 트랜잭션이 회원번호를 기다림 표(`kakao_unlinks`)에 넣는다(`queueKakaoUnlink`) → 응답을 보낸 뒤 기다리지 않고
 * 끊기를 해 본다(`KakaoUnlinker.afterDelete`) → 끊기면 표에서 지우고, 못 끊으면 실패 횟수를 올려 남긴다.
 * 다음 계정 삭제 때(10분 넘게 지난 것만)와 명령 `account kakao-unlink-retry`가 남은 것을 다시 해 본다.
 * 5번 실패하면 저절로는 더 하지 않고 운영 기록에 남긴다. 명령은 그것도 다시 해 본다.
 */

/** 카카오 연결 끊기 한 번. 끊었으면(이미 끊겨 있었으면) 'done', 못 끊었으면(카카오의 오류, 연결 문제, 시간 초과) 'failed'. 던지지 않는다 */
export type KakaoUnlink = (sub: string) => Promise<'done' | 'failed'>;

/** 카카오 개발자 문서 '연결 해제'의 서비스 앱 어드민 키 방식 */
const KAKAO_UNLINK_URL = 'https://kapi.kakao.com/v1/user/unlink';
/**
 * 카카오 개발자 문서 '에러 코드'의 -101(HTTP 400): 해당 앱에 카카오계정 연결이 완료되지 않은 사용자.
 * 사용자가 카카오 쪽에서 먼저 연결을 끊었으면 이 답이 온다. 끊을 것이 없으니 끊은 것으로 본다.
 */
const NOT_LINKED_CODE = -101;
/** 카카오의 답을 기다리는 시간. 계정 삭제의 응답은 이것을 기다리지 않는다 */
const UNLINK_TIMEOUT_MS = 5_000;
/** 이만큼 실패하면 저절로는 더 해 보지 않는다 */
export const MAX_UNLINK_ATTEMPTS = 5;
/** 실패한 끊기를 다음 삭제 때 다시 해 보기까지의 간격. 카카오가 막힌 동안 삭제가 이어져도 횟수를 한꺼번에 쓰지 않게 */
const RETRY_AFTER_MS = 10 * 60 * 1000;
/** 계정 삭제 뒤에 한 번 돌 때 해 보는 수 */
const BATCH = 20;
/** 명령이 한 번에 해 보는 가장 많은 수 (보통은 몇 개뿐이다) */
const MANUAL_LIMIT = 500;

/** 카카오 오류 본문(`{"msg": …, "code": -101}`)의 숫자 `code`만 꺼낸다. 모양이 다르면 null. 본문의 다른 것은 보지 않는다 */
function kakaoErrorCode(body: string): number | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const code = (parsed as { code?: unknown }).code;
    return typeof code === 'number' ? code : null;
  } catch {
    return null;
  }
}

/**
 * 운영 구현: 어드민 키로 카카오의 연결 해제 API를 부른다.
 * 어드민 키와 카카오의 응답 본문은 로그·오류 글에 남기지 않는다. 실패하면 HTTP 상태나 오류의 종류만 남긴다 (회원번호도 남기지 않는다).
 * 이미 끊긴 사용자(HTTP 400, 오류 코드 -101)는 끊은 것으로 본다. 오류 본문에서는 숫자 `code`만 읽는다.
 * `fetch`와 `timeoutMs`는 테스트가 바꿔 넣는다.
 */
export function kakaoUnlinkApi(adminKey: string, opts: { fetch?: typeof fetch; timeoutMs?: number } = {}): KakaoUnlink {
  const send = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? UNLINK_TIMEOUT_MS;
  return async (sub) => {
    try {
      const res = await send(KAKAO_UNLINK_URL, {
        method: 'POST',
        headers: { Authorization: `KakaoAK ${adminKey}`, 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
        body: new URLSearchParams({ target_id_type: 'user_id', target_id: sub }).toString(),
        signal: AbortSignal.timeout(timeoutMs),
      });
      // 본문은 끝까지 읽는다 (연결을 놓아 주려고). 오류의 숫자 코드 말고는 어디에도 쓰지 않는다
      const body = await res.text().catch(() => '');
      if (res.ok) return 'done';
      if (res.status === 400 && kakaoErrorCode(body) === NOT_LINKED_CODE) {
        console.warn('[kakao] 카카오 쪽에서 이미 끊긴 사용자예요. 끊은 것으로 봐요');
        return 'done';
      }
      console.warn(`[kakao] 연결 끊기가 되지 않았어요: HTTP ${res.status}`);
      return 'failed';
    } catch (err) {
      // 오류 글에 무엇이 섞여 있을지 모르니 종류만 남긴다
      console.warn(`[kakao] 연결 끊기를 부르지 못했어요: ${err instanceof Error ? err.name : 'unknown'}`);
      return 'failed';
    }
  };
}

/**
 * 끊기를 그만두거나 미룬 것을 운영 기록에 남긴다. 조립이 admin의 운영 기록(`audit`)으로 넣어 준다 (account는 admin을 가져오지 못한다).
 * 회원번호의 SHA-256을 준다. 회원번호는 자릿수가 적은 숫자라 해시를 되돌리기 쉽다: 가리는 값이 아니라 기다림 표의 행과 맞춰 보는 값이다
 * (운영 기록은 운영자만 본다).
 * - `gave_up`: 5번 실패해서 저절로는 더 해 보지 않는다
 * - `no_admin_key`: 어드민 키가 없어 부르지 않고 미뤘다
 */
export type UnlinkNote = { kind: 'gave_up'; subjectHash: string; attempts: number } | { kind: 'no_admin_key'; subjectHash: string };
export type UnlinkRecorder = (tx: Tx, note: UnlinkNote) => Promise<void>;

/** 다시 해 본 결과: 끊은 수, 실패한 수, 아직 기다리는 수(5번 실패해 멈춘 것 포함) */
export interface UnlinkSummary {
  done: number;
  failed: number;
  waiting: number;
}

/**
 * 계정 삭제 트랜잭션 안에서 부른다: 이 사용자의 카카오 회원번호를 기다림 표에 넣는다. 넣었으면 그 회원번호, 카카오가 없으면 null.
 * 로그인 수단을 지우기 전에 불러야 한다. 이미 기다리는 회원번호면 그대로 둔다.
 */
export async function queueKakaoUnlink(tx: Tx, userId: string, now: Date): Promise<string | null> {
  const [kakao] = await tx
    .select({ subject: userIdentities.subject })
    .from(userIdentities)
    .where(and(eq(userIdentities.userId, userId), eq(userIdentities.provider, 'kakao')));
  if (!kakao) return null;
  await tx.insert(kakaoUnlinks).values({ subject: kakao.subject, createdAt: now }).onConflictDoNothing();
  return kakao.subject;
}

/** 이 카카오 계정을 다시 이었다: 기다리던 끊기를 지운다 (새로 이은 연결을 끊지 않게). 연결과 같은 트랜잭션에서 부른다 */
export async function forgetKakaoUnlink(tx: Tx, subject: string): Promise<void> {
  await tx.delete(kakaoUnlinks).where(eq(kakaoUnlinks.subject, subject));
}

/**
 * 운영자가 끊을 수 없는 기다림을 뺀다 (카카오 계정을 탈퇴해 카카오가 계속 오류로 답하는 것 등). 운영 기록의 해시(회원번호의 SHA-256)로 고른다.
 * 뺐으면 참, 그 해시의 기다림이 없으면 거짓. 운영 기록과 같은 트랜잭션에서 부른다 (명령 `account kakao-unlink-forget`)
 */
export async function forgetKakaoUnlinkByHash(tx: Tx, subjectHash: string): Promise<boolean> {
  const rows = await tx.select({ subject: kakaoUnlinks.subject }).from(kakaoUnlinks);
  const match = rows.find((r) => sha256Hex(r.subject) === subjectHash);
  if (!match) return false;
  await tx.delete(kakaoUnlinks).where(eq(kakaoUnlinks.subject, match.subject));
  return true;
}

/** 기다리는 끊기의 수: 모두, 그 가운데 5번 실패해 멈춘 것 */
export async function countKakaoUnlinks(q: Q): Promise<{ waiting: number; gaveUp: number }> {
  const [row] = await q
    .select({
      waiting: sql<number>`count(*)::int`,
      gaveUp: sql<number>`(count(*) filter (where ${kakaoUnlinks.attempts} >= ${MAX_UNLINK_ATTEMPTS}))::int`,
    })
    .from(kakaoUnlinks);
  return { waiting: row?.waiting ?? 0, gaveUp: row?.gaveUp ?? 0 };
}

/**
 * 이 회원번호를 지금 끊어도 되는지: 아직 기다림 표에 있고, 이 카카오로 이어진 사용자가 없어야 한다.
 * 이어진 사용자가 있으면(다시 이었으면) 기다림 표에서 빼고 거짓을 준다.
 * 이 확인과 카카오를 부르는 사이의 아주 짧은 틈은 남는다 (그 사이에 다시 이으면 다음 카카오 로그인 때 다시 동의하면 같은 기록으로 이어진다).
 */
async function stillToUnlink(db: Db, subject: string): Promise<boolean> {
  const [row] = await db.select({ subject: kakaoUnlinks.subject }).from(kakaoUnlinks).where(eq(kakaoUnlinks.subject, subject));
  if (!row) return false;
  const [linked] = await db
    .select({ userId: userIdentities.userId })
    .from(userIdentities)
    .where(and(eq(userIdentities.provider, 'kakao'), eq(userIdentities.subject, subject)))
    .limit(1);
  if (!linked) return true;
  await db.delete(kakaoUnlinks).where(eq(kakaoUnlinks.subject, subject));
  return false;
}

/**
 * 기다리는 끊기를 한 번씩 해 본다 (오래된 것부터). 카카오를 부르는 동안은 트랜잭션을 열어 두지 않는다.
 * - 저절로(`manual` 거짓): 5번 실패해 멈춘 것과 10분 안에 해 본 것은 빼고 `BATCH`개까지
 * - 명령(`manual` 참): 모두 (`MANUAL_LIMIT`개까지)
 * 실패해서 횟수가 5에 이르면 그 트랜잭션에서 운영 기록을 남긴다 (한 번만: 5를 넘긴 뒤의 실패는 다시 남기지 않는다).
 * 부르기 전에 다시 이은 것은 부르지 않고 셈에도 넣지 않는다.
 */
async function retryOnce(db: Db, unlink: KakaoUnlink, record: UnlinkRecorder, now: Date, manual: boolean): Promise<UnlinkSummary> {
  const due = manual
    ? undefined
    : and(lt(kakaoUnlinks.attempts, MAX_UNLINK_ATTEMPTS), or(isNull(kakaoUnlinks.lastTriedAt), lte(kakaoUnlinks.lastTriedAt, new Date(now.getTime() - RETRY_AFTER_MS))));
  const rows = await db
    .select({ subject: kakaoUnlinks.subject })
    .from(kakaoUnlinks)
    .where(due)
    .orderBy(asc(kakaoUnlinks.createdAt), asc(kakaoUnlinks.subject))
    .limit(manual ? MANUAL_LIMIT : BATCH);
  let done = 0;
  let failed = 0;
  for (const { subject } of rows) {
    // 표를 읽은 뒤 같은 카카오를 다시 이었을 수 있다: 부르기 바로 전에 다시 본다 (새로 이은 연결을 끊지 않게)
    if (!(await stillToUnlink(db, subject))) continue;
    if ((await unlink(subject)) === 'done') {
      await db.delete(kakaoUnlinks).where(eq(kakaoUnlinks.subject, subject));
      done++;
      continue;
    }
    failed++;
    await db.transaction(async (tx) => {
      const [row] = await tx
        .update(kakaoUnlinks)
        .set({ attempts: sql`${kakaoUnlinks.attempts} + 1`, lastTriedAt: now })
        .where(eq(kakaoUnlinks.subject, subject))
        .returning({ attempts: kakaoUnlinks.attempts });
      if (row?.attempts === MAX_UNLINK_ATTEMPTS) await record(tx, { kind: 'gave_up', subjectHash: sha256Hex(subject), attempts: row.attempts });
    });
  }
  return { done, failed, waiting: (await countKakaoUnlinks(db)).waiting };
}

/** 계정 삭제 뒤에 끊기를 해 보는 일꾼. 서버(조립)가 하나 만들어 계정 경로와 명령줄에 넣는다 */
export interface KakaoUnlinker {
  /** 어드민 키가 있는지 (없으면 끊기를 부르지 않는다) */
  readonly ready: boolean;
  /**
   * 계정을 지운 뒤(트랜잭션이 끝난 뒤) 부른다. 기다리지 않는다: 뒤에서 남은 끊기를 해 본다.
   * `queued`는 이번 삭제로 기다림 표에 넣은 회원번호다 (어드민 키가 없으면 그것을 미뤘다고 운영 기록에 남긴다).
   */
  afterDelete(now: Date, queued: string | null): void;
  /** 뒤에서 도는 일이 모두 끝날 때까지 기다린다 (테스트가 쓴다) */
  settled(): Promise<void>;
  /** 명령 `account kakao-unlink-retry`: 남은 끊기를 모두(5번 실패한 것도) 지금 한 번씩 해 본다. 어드민 키가 없으면 던진다 */
  retryAll(now: Date): Promise<UnlinkSummary>;
}

/**
 * 끊기 일꾼을 만든다. `unlink`가 null이면(어드민 키가 없으면) 카카오를 부르지 않고 기다림 표에 남긴다.
 * 뒤에서 하는 일은 줄을 세워 하나씩 돈다. 아직 시작하지 않은 차례가 있으면 새 삭제는 그 차례에 맡긴다 (그 차례가 표를 새로 읽는다).
 * 뒤에서 난 오류는 서버를 멈추지 않고 한 줄만 남긴다 (기다림 표에 남아 다음에 다시 해 본다).
 */
export function kakaoUnlinker(deps: { db: Db; unlink: KakaoUnlink | null; record: UnlinkRecorder }): KakaoUnlinker {
  const { db, unlink, record } = deps;
  let tail: Promise<void> = Promise.resolve();
  let waitingTurn = false;

  const enqueue = (job: () => Promise<unknown>) => {
    tail = tail.then(job).then(
      () => undefined,
      (err: unknown) => console.error(`[kakao] 연결 끊기를 뒤에서 하다 멈췄어요: ${safeMessage(err)}`),
    );
  };

  return {
    ready: unlink !== null,
    afterDelete(now, queued) {
      if (!unlink) {
        if (queued !== null) enqueue(() => db.transaction((tx) => record(tx, { kind: 'no_admin_key', subjectHash: sha256Hex(queued) })));
        return;
      }
      if (waitingTurn) return;
      waitingTurn = true;
      enqueue(() => {
        waitingTurn = false;
        return retryOnce(db, unlink, record, now, false);
      });
    },
    async settled() {
      let seen: Promise<void>;
      do {
        seen = tail;
        await seen;
      } while (seen !== tail);
    },
    async retryAll(now) {
      if (!unlink) throw new Error('KAKAO_ADMIN_KEY가 없어 카카오 연결을 끊을 수 없어요');
      return retryOnce(db, unlink, record, now, true);
    },
  };
}
