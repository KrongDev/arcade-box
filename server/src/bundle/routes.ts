import { join } from 'node:path';
import { isTester } from '../account/index.ts';
import type { Config } from '../shared/config.ts';
import type { Db } from '../shared/db/index.ts';
import { RuleError, safeMessage } from '../shared/errors.ts';
import { file, json, type Route } from '../shared/http/index.ts';
import { parseBundleFile, parseFailed } from './rules.ts';
import { findDownload, release, reportFailure } from './service.ts';

export interface BundleDeps {
  db: Db;
  config: Config;
}

const notFound = () => new RuleError(404, 'not_found', '없는 묶음이에요');

/** 내보낸 묶음: 버전마다 내용이 바뀌지 않으니 중간(Cloudflare)과 앱이 오래 캐시해도 된다 */
const SHARED_CACHE = 'public, max-age=31536000, immutable';
/** 올리기만 한 묶음: 열쇠를 가진 테스터에게만 주니 어디에도 캐시하지 않는다 */
const PRIVATE_CACHE = 'private, no-store';

export function routes(deps: BundleDeps): Route[] {
  const { db, config } = deps;
  return [
    {
      // 지금 버전 (앱 설계 5.2·5.9). 로그인은 선택이고, 테스터의 세션이면 올리기만 한 버전을 먼저 준다.
      // `?failed=<버전>`은 앱이 실패로 적은 버전이다: 그 수만 센다. 모양이 틀리면 오류 없이 넘긴다
      method: 'GET',
      path: '/v2/app/release',
      auth: 'optional',
      limit: { by: 'ip', perMinute: 60 },
      async handle(ctx) {
        const failed = parseFailed(ctx.query.get('failed'));
        // 세다가 실패해도(문장 시간 제한 등) 지금 버전은 답한다. 보고는 덤이고, 답이 없으면 앱이 새 버전을 받지 못한다.
        // 로그에는 DB 오류의 메시지만 남긴다 (누가 보냈는지는 어디에도 남기지 않는다)
        if (failed !== null) await reportFailure(db, failed).catch((err: unknown) => console.error('[bundle] 실패 보고를 세지 못했어요:', safeMessage(err)));
        const tester = ctx.session ? await isTester(db, ctx.session.userId) : false;
        // 사람(테스터인지)에 따라 답이 달라서 중간에서 캐시하지 않는다
        return json(await release(db, { tester }), 'no-store');
      },
    },
    {
      // 묶음 내려받기. 로그인을 보지 않는다 (앱의 갈아 끼우는 부품이 주소만으로 받는다).
      // 응답의 content-length는 앱의 받는 중 진행 표시가 쓴다 (`file()`이 파일 크기로 채운다)
      method: 'GET',
      path: '/v2/app/bundles/:file',
      auth: 'none',
      limit: { by: 'ip', perMinute: 30 },
      async handle(ctx) {
        // 모양이 틀린 파일 이름은 DB도 디스크도 보지 않고 404다
        const version = parseBundleFile(ctx.params.file);
        if (version === null) throw notFound();
        const found = await findDownload(db, version, ctx.query.get('key'));
        if (!found) throw notFound();
        // 경로는 서버가 올릴 때 만든 것(`bundles/app/<버전>.zip`)이고 주소에서 온 글자가 들어가지 않는다
        return file(join(config.dataDir, found.path), 'application/zip', found.shared ? SHARED_CACHE : PRIVATE_CACHE);
      },
    },
  ];
}
