import { mutation } from '../admin/index.ts';
import { setTester } from '../account/index.ts';
import type { Args, Command } from '../shared/cli/index.ts';
import type { Db } from '../shared/db/index.ts';
import { RuleError } from '../shared/errors.ts';
import { isUuid } from '../shared/validate.ts';
import { readAllVersions, readLive } from './repo.ts';
import { checkMinShellApi, checkNotes, checkSignature, checkVersion, INT_MAX } from './rules.ts';
import { addVersion, publish, rollback, withdraw } from './service.ts';

export interface BundleEnv {
  dataDir: string;
  publicKey: string | null;
}

const usage = (line: string) => new RuleError(400, 'invalid_args', `이렇게 써 주세요: ${line}`);

/** 값이 있는 flag. 없으면 undefined, 값 없이 적었으면(`--file`만) 거절 */
function flag(args: Args, name: string): string | undefined {
  const v = args.flags[name];
  if (v === true) throw new RuleError(400, `invalid_${name.replace(/-/g, '_')}`, `--${name}에 값을 적어 주세요`);
  return v;
}

/** 명령줄의 숫자 글: 0 없이 시작하는 자연수만 (`1.5`, `1e3`, `-1`, `../1`, `01`은 받지 않는다) */
function positiveInt(text: string | undefined, code: string, label: string): number {
  if (text === undefined || !/^[1-9][0-9]{0,9}$/.test(text) || Number(text) > INT_MAX) {
    throw new RuleError(400, `invalid_${code}`, `${label}은 1~${INT_MAX}의 정수예요`);
  }
  return Number(text);
}

const ADD = 'app add-version <버전> --file <묶음.zip> --signature <base64> --min-shell-api <n> [--notes <메모>] --reason <까닭> [--yes]';
const PUBLISH = 'app publish <버전> --reason <까닭> [--yes]';
const WITHDRAW = 'app withdraw <버전> --reason <까닭> [--yes]';
const ROLLBACK = 'app rollback [--to <버전>] --reason <까닭> [--yes]';
const TESTER = 'user tester <사용자ID> on|off --reason <까닭> [--yes]';

function addArgs(args: Args) {
  if (args.positional.length !== 1) throw usage(ADD);
  const filePath = flag(args, 'file');
  const signature = flag(args, 'signature');
  const minShellApi = flag(args, 'min-shell-api');
  if (filePath === undefined || signature === undefined || minShellApi === undefined) throw usage(ADD);
  return {
    version: checkVersion(positiveInt(args.positional[0], 'version', '버전')),
    filePath,
    signature: checkSignature(signature),
    minShellApi: checkMinShellApi(positiveInt(minShellApi, 'min_shell_api', 'min_shell_api')),
    notes: checkNotes(flag(args, 'notes')) ?? undefined,
  };
}

function versionArg(args: Args, line: string): number {
  if (args.positional.length !== 1) throw usage(line);
  return positiveInt(args.positional[0], 'version', '버전');
}

function rollbackArgs(args: Args): { to: number | undefined } {
  if (args.positional.length !== 0) throw usage(ROLLBACK);
  const to = flag(args, 'to');
  return { to: to === undefined ? undefined : positiveInt(to, 'version', '버전') };
}

function testerArgs(args: Args): { userId: string; on: boolean } {
  if (args.positional.length !== 2) throw usage(TESTER);
  const [userId, switchText] = args.positional;
  if (!isUuid(userId)) throw new RuleError(400, 'invalid_user_id', `사용자 ID 모양이 아니에요: ${userId}`);
  if (switchText !== 'on' && switchText !== 'off') throw usage(TESTER);
  return { userId, on: switchText === 'on' };
}

/**
 * 앱 묶음 명령 (앱 설계 5.3·5.9)과 테스터 표시 명령. 바꾸는 명령은 모두 `admin`의 `mutation` 틀을 거친다.
 * `user tester`가 여기 있는 까닭: `account`는 `admin`과 같은 단이라 `mutation`을 가져올 수 없고, 테스터 표시는 묶음을 먼저 받는 데만 쓴다.
 */
export function commands(db: Db, actor: string, env: BundleEnv): Command[] {
  return [
    {
      name: 'app add-version',
      usage: ADD,
      flags: ['file', 'signature', 'min-shell-api', 'notes', 'reason', 'yes'],
      run: mutation(db, actor, {
        action: 'app.add_version',
        describe: (args) => {
          const a = addArgs(args);
          return `앱 묶음 버전 ${a.version}을 올려요 (파일 ${a.filePath}, min_shell_api ${a.minShellApi}). 서명을 확인한 뒤 uploaded로 넣어요 (테스터만 받아요)`;
        },
        target: (args) => ({ ref: `app@${addArgs(args).version}` }),
        apply: (tx, args) => addVersion(tx, addArgs(args), env),
        report: (r) => `올렸어요 (uploaded): 버전 ${r.version} · sha256 ${r.sha256} · ${r.sizeBytes}바이트. 모두에게 내보내려면 app publish를 해요`,
      }),
    },
    {
      name: 'app publish',
      usage: PUBLISH,
      flags: ['reason', 'yes'],
      run: mutation(db, actor, {
        action: 'app.publish',
        describe: (args) => `앱의 지금 버전을 ${versionArg(args, PUBLISH)}으로 내보내요 (모두가 받아요)`,
        target: (args) => ({ ref: `app@${versionArg(args, PUBLISH)}` }),
        apply: async (tx, args) => {
          const version = versionArg(args, PUBLISH);
          await publish(tx, version);
          return version;
        },
        report: (version) => `지금 버전: ${version}`,
      }),
    },
    {
      name: 'app withdraw',
      usage: WITHDRAW,
      flags: ['reason', 'yes'],
      run: mutation(db, actor, {
        action: 'app.withdraw',
        describe: (args) => `올리기만 한 앱 묶음 버전 ${versionArg(args, WITHDRAW)}을 거둬요 (테스터도 더는 받지 않아요)`,
        target: (args) => ({ ref: `app@${versionArg(args, WITHDRAW)}` }),
        apply: async (tx, args) => {
          const version = versionArg(args, WITHDRAW);
          await withdraw(tx, version);
          return version;
        },
        report: (version) => `거뒀어요: ${version} (withdrawn)`,
      }),
    },
    {
      name: 'app rollback',
      usage: ROLLBACK,
      flags: ['to', 'reason', 'yes'],
      run: mutation(db, actor, {
        action: 'app.rollback',
        describe: (args) => {
          const { to } = rollbackArgs(args);
          return `앱의 지금 버전을 거두고 ${to === undefined ? '직전에 내보낸 버전' : `버전 ${to}`}으로 되돌려요`;
        },
        target: () => ({ ref: 'app' }),
        apply: (tx, args) => rollback(tx, rollbackArgs(args).to),
        report: (r) => `되돌렸어요: ${r.from} → ${r.to} (${r.from}은 withdrawn)`,
      }),
    },
    {
      // 읽기만 한다: 까닭도 확인도 받지 않고 운영 기록도 남기지 않는다. 내려받기 열쇠는 보여 주지 않는다
      name: 'app list',
      usage: 'app list',
      flags: [],
      run: async (args, io) => {
        if (args.positional.length > 0) throw usage('app list');
        const all = await readAllVersions(db);
        if (all.length === 0) {
          io.out('올린 묶음이 없어요');
          return;
        }
        const live = await readLive(db);
        io.out(`지금 버전: ${live?.version ?? '없음'}`);
        for (const v of all) {
          const mark = v.id === live?.id ? '  ← 지금' : '';
          const notes = v.notes ? `  ${v.notes.split('\n')[0]}` : '';
          io.out(`${v.version}  ${v.status}  ${v.sizeBytes}B  shell ${v.minShellApi}  실패 보고 ${v.failReports}${mark}${notes}`);
        }
      },
    },
    {
      name: 'user tester',
      usage: TESTER,
      flags: ['reason', 'yes'],
      run: mutation(db, actor, {
        action: 'user.tester',
        describe: (args) => {
          const a = testerArgs(args);
          return a.on ? `사용자 ${a.userId}를 테스터로 정해요 (올리기만 한 묶음을 먼저 받아요)` : `사용자 ${a.userId}의 테스터 표시를 꺼요`;
        },
        target: (args) => ({ userId: testerArgs(args).userId }),
        apply: async (tx, args) => {
          const a = testerArgs(args);
          if (!(await setTester(tx, a.userId, a.on))) throw new RuleError(404, 'not_found', '없는 사용자예요');
          return a.on;
        },
        report: (on) => (on ? '테스터로 정했어요' : '테스터 표시를 껐어요'),
      }),
    },
  ];
}
