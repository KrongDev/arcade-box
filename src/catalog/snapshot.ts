import type { Catalog } from '../api/index.ts';
import builtin from './builtin-catalog.json' with { type: 'json' };
import { readCatalog } from './rules.ts';

/**
 * 묶음에 넣은 목록: 처음 켰는데 연결이 없을 때 쓴다 (스펙 5.8). `tools/catalog-snapshot.ts`가 서버의 처음 자료로 만든다.
 * 날짜를 모르므로 `serverDate`는 빈 글이다 ("오늘"은 내 상태의 serverDate로만 판단한다).
 */
export const BUILTIN_CATALOG: Catalog = readCatalog(builtin) ?? { serverDate: '', features: { ads: false, kakaoLogin: false }, games: [], products: [] };
