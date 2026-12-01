/**
 * 카카오 연결 끊기를 운영 기록·명령줄과 잇는다 (광고·카카오 설계 5.2, 조립).
 * 끊기 자체는 account(`account/kakao-unlink.ts`)에 있고, 운영 기록은 admin에 있다. 둘은 같은 단이라 서로 가져오지 못해서
 * 조립(src 바로 아래)인 이 파일이 둘을 잇는다: 서버(`server.ts`)와 명령줄(`commands.ts`)이 여기서 가져간다.
 */
import { countKakaoUnlinks, forgetKakaoUnlinkByHash, kakaoUnlinkApi, kakaoUnlinker, type KakaoUnlink, type KakaoUnlinker, type UnlinkRecorder } from './account/index.ts';
import { audit } from './admin/index.ts';
import type { Command } from './shared/cli/index.ts';
import type { Config } from './shared/config.ts';
import type { Db } from './shared/db/index.ts';
import { RuleError } from './shared/errors.ts';

/** 서버가 스스로 남기는 운영 기록의 "누가" */
const SERVER_ACTOR = 'server';

/**
 * 끊기를 그만두거나 미룬 것을 운영 기록(`admin_actions`)에 남긴다. `target_ref`에는 회원번호 대신 그 SHA-256을 적는다.
 * 이 해시는 가리는 값이 아니다: 회원번호는 자릿수가 적은 숫자라 모든 값을 해시해 보면 쉽게 되돌릴 수 있다.
 * 기다림 표(`kakao_unlinks`)의 행과 맞춰 보려는 값이고, 운영 기록은 운영자만 본다.
 * 어드민 키와 카카오의 응답은 받지도 않는다.
 */
export const recordKakaoUnlink: UnlinkRecorder = async (tx, note) => {
  if (note.kind === 'gave_up') {
    await audit(tx, {
      actor: SERVER_ACTOR,
      action: 'account.kakao_unlink_gave_up',
      targetRef: note.subjectHash,
      params: { attempts: note.attempts },
      reason: `카카오 연결 끊기 ${note.attempts}번 실패. 저절로는 더 해 보지 않아요 (고친 뒤 account kakao-unlink-retry)`,
    });
    return;
  }
  await audit(tx, {
    actor: SERVER_ACTOR,
    action: 'account.kakao_unlink_no_admin_key',
    targetRef: note.subjectHash,
    params: {},
    reason: 'KAKAO_ADMIN_KEY가 없어 카카오 연결 끊기를 미뤘어요 (키를 넣은 뒤 account kakao-unlink-retry)',
  });
};

/**
 * 서버와 명령줄이 쓰는 끊기 일꾼. `unlink`를 주지 않으면 설정을 따른다: 어드민 키가 있으면 카카오 API, 없으면 부르지 않는다.
 * 테스트는 가짜 `unlink`(또는 null)를 준다.
 */
export function kakaoUnlinks(
  db: Db,
  config: Pick<Config, 'kakaoAdminKey'>,
  unlink: KakaoUnlink | null = config.kakaoAdminKey ? kakaoUnlinkApi(config.kakaoAdminKey) : null,
): KakaoUnlinker {
  return kakaoUnlinker({ db, unlink, record: recordKakaoUnlink });
}

const USAGE = 'account kakao-unlink-retry --reason <까닭> [--yes]';

/**
 * 명령 `account kakao-unlink-retry`: 기다림 표에 남은 카카오 끊기를 모두(5번 실패해 멈춘 것도) 지금 한 번씩 해 본다.
 * 다른 바꾸는 명령처럼 `--reason`이 꼭 있어야 하고, 요약을 보여 준 뒤 확인을 받고(`--yes`면 건너뜀), 운영 기록을 남긴다.
 * 다만 `mutation` 틀은 쓰지 않는다: 그 틀은 한 트랜잭션 안에서 바꾸는데, 카카오의 답을 기다리는 동안 트랜잭션을 열어 둘 수 없어서다.
 * 운영 기록을 먼저 남기고(짧은 트랜잭션), 끊기는 그 뒤에 하나씩 한다.
 */
export function kakaoUnlinkRetryCommand(db: Db, actor: string, unlinks: KakaoUnlinker, now: () => Date = () => new Date()): Command {
  return {
    name: 'account kakao-unlink-retry',
    usage: USAGE,
    flags: ['reason', 'yes'],
    async run(args, io) {
      const reason = args.flags.reason;
      if (typeof reason !== 'string' || reason.trim() === '') {
        throw new RuleError(400, 'reason_required', '바꾸는 명령에는 --reason으로 까닭을 적어 주세요 (까닭이 --로 시작하면 --reason=… 으로 적어요)');
      }
      if (args.positional.length > 0) throw new RuleError(400, 'invalid_args', `이렇게 써 주세요: ${USAGE}`);
      if (!unlinks.ready) {
        throw new RuleError(409, 'kakao_admin_key_missing', 'KAKAO_ADMIN_KEY가 없어 카카오 연결을 끊을 수 없어요. 서버 설정에 넣은 뒤 다시 해 주세요 (docs/deploy.md)');
      }
      const { waiting, gaveUp } = await countKakaoUnlinks(db);
      io.out(`[account.kakao_unlink_retry] 카카오 연결 끊기를 다시 해 봐요: 기다리는 것 ${waiting}개 (5번 실패해 멈춘 것 ${gaveUp}개 포함)`);
      if (waiting === 0) {
        io.out('기다리는 끊기가 없어요. 아무것도 하지 않았어요');
        return;
      }
      io.out(`까닭: ${reason} · 실행하는 사람: ${actor}`);
      if (args.flags.yes !== true && !(await io.confirm('이대로 실행할까요?'))) {
        throw new RuleError(409, 'canceled', '그만뒀어요. 아무것도 바뀌지 않았어요');
      }
      const id = await db.transaction((tx) => audit(tx, { actor, action: 'account.kakao_unlink_retry', params: { waiting, gaveUp }, reason }));
      const result = await unlinks.retryAll(now());
      io.out(`끊음 ${result.done}, 실패 ${result.failed} · 남은 것 ${result.waiting}개`);
      io.out(`운영 기록 #${id}`);
    },
  };
}

const FORGET_USAGE = 'account kakao-unlink-forget --hash <운영 기록의 해시> --reason <까닭> [--yes]';
const SHA256_HEX = /^[0-9a-f]{64}$/;

/**
 * 명령 `account kakao-unlink-forget`: 끊을 수 없는 카카오 끊기 기다림을 하나 뺀다 (사용자가 카카오 계정을 탈퇴해 카카오가 계속 오류로 답하는 것 등).
 * 운영 기록(`account.kakao_unlink_gave_up`·`no_admin_key`)의 `target_ref` 해시로 고른다: 운영자가 회원번호를 다루지 않게.
 * 카카오를 부르지 않아서 어드민 키가 없어도 된다. `--reason`, 확인(`--yes`면 건너뜀), 운영 기록은 다른 바꾸는 명령과 같고,
 * 빼기와 운영 기록은 한 트랜잭션이다. 빼면 그 회원번호는 서버 어디에도 남지 않는다 (운영 기록의 해시만 남는다).
 */
export function kakaoUnlinkForgetCommand(db: Db, actor: string): Command {
  return {
    name: 'account kakao-unlink-forget',
    usage: FORGET_USAGE,
    flags: ['hash', 'reason', 'yes'],
    async run(args, io) {
      const reason = args.flags.reason;
      if (typeof reason !== 'string' || reason.trim() === '') {
        throw new RuleError(400, 'reason_required', '바꾸는 명령에는 --reason으로 까닭을 적어 주세요 (까닭이 --로 시작하면 --reason=… 으로 적어요)');
      }
      const hash = typeof args.flags.hash === 'string' ? args.flags.hash.trim().toLowerCase() : '';
      if (!SHA256_HEX.test(hash) || args.positional.length > 0) throw new RuleError(400, 'invalid_args', `이렇게 써 주세요: ${FORGET_USAGE} (해시는 운영 기록의 target_ref, 64자)`);
      io.out(`[account.kakao_unlink_forget] 카카오 끊기 기다림 하나를 빼요 (끊지 않고 잊어요): ${hash}`);
      io.out(`까닭: ${reason} · 실행하는 사람: ${actor}`);
      if (args.flags.yes !== true && !(await io.confirm('이대로 실행할까요?'))) {
        throw new RuleError(409, 'canceled', '그만뒀어요. 아무것도 바뀌지 않았어요');
      }
      const id = await db.transaction(async (tx) => {
        if (!(await forgetKakaoUnlinkByHash(tx, hash))) throw new RuleError(404, 'not_found', '그 해시의 기다리는 끊기가 없어요. 아무것도 바뀌지 않았어요');
        return audit(tx, { actor, action: 'account.kakao_unlink_forget', targetRef: hash, params: {}, reason });
      });
      io.out(`뺐어요. 운영 기록 #${id}`);
    },
  };
}
