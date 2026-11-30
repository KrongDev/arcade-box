/**
 * 묶음에 넣는 목록(`src/catalog/builtin-catalog.json`)을 만든다: `npm run catalog:snapshot`.
 * 처음 켰는데 연결이 없을 때 앱이 쓰는 목록이다 (스펙 5.8).
 *
 * 서버를 이 프로세스 안에서 띄우고(PGlite + 처음 자료 `server/src/seed-data.ts`) `GET /v2/catalog`의 진짜 답을 받는다.
 * 그래서 서버가 주는 모양과 늘 같다 (숨긴 유료 아이템은 서버가 빼서 들어가지 않는다). 바뀌는 값인 `serverDate`만 비운다.
 * 서버 소스는 경로를 값으로 넘겨 가져온다 (루트 타입 검사가 서버 소스를 따라가지 않게). 서버의 의존성이 있어야 돈다.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Handler = (req: unknown, res: unknown) => Promise<void>;

const server = (path: string) => new URL(`../server/${path}`, import.meta.url).href;

/**
 * 서버 소스 하나를 가져온다. 서버의 의존성이 없으면 무엇을 하면 되는지 알려 준다
 * (앱 테스트의 왕복 테스트와 목록 테스트도 이것으로 가져온다).
 */
export async function importServer<T>(path: string): Promise<T> {
  try {
    return (await import(server(path))) as T;
  } catch (err) {
    if ((err as { code?: unknown }).code === 'ERR_MODULE_NOT_FOUND') {
      throw new Error(`서버 소스 server/${path}를 가져오지 못했어요. 서버의 의존성을 먼저 설치해 주세요: (cd server && npm ci)`, { cause: err });
    }
    throw err;
  }
}

export const BUILTIN_FILE = fileURLToPath(new URL('../src/catalog/builtin-catalog.json', import.meta.url));

/** 서버의 처음 자료로 만든 목록 (serverDate는 빈 글) */
export async function snapshotCatalog(): Promise<unknown> {
  const { testDb } = await importServer<{ testDb(): Promise<{ db: unknown; close(): Promise<void> }> }>('test/helpers/db.ts');
  const { call } = await importServer<{ call(h: Handler, method: string, path: string): Promise<{ status: number; body: unknown }> }>('test/helpers/http.ts');
  const { testConfig } = await importServer<{ testConfig: Record<string, unknown> }>('test/account/helpers.ts');
  const { seed } = await importServer<{ seed(db: unknown): Promise<unknown> }>('src/seed.ts');
  const { buildServer } = await importServer<{ buildServer(deps: Record<string, unknown>): Handler }>('src/server.ts');
  const { devVerifier } = await importServer<{ devVerifier(): unknown }>('src/account/index.ts');

  const { db, close } = await testDb();
  try {
    await seed(db);
    const handler = buildServer({ db, config: testConfig, now: () => new Date('2026-01-01T00:00:00Z'), verify: devVerifier() });
    const res = await call(handler, 'GET', '/v2/catalog');
    if (res.status !== 200) throw new Error(`GET /v2/catalog가 ${res.status}로 답했어요`);
    return { ...(res.body as Record<string, unknown>), serverDate: '' };
  } finally {
    await close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const catalog = await snapshotCatalog();
  writeFileSync(BUILTIN_FILE, `${JSON.stringify(catalog, null, 2)}\n`);
  console.log(`${BUILTIN_FILE}를 만들었어요`);
}
