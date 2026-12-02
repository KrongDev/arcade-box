import type { BoardRecord } from '../games/contract.ts';

/**
 * 서버 답의 모양. 서버 코드가 정본이다 (`server/src/view/service.ts`의 Me·Catalog, `play/service.ts`의 RunOutcome,
 * `order/service.ts`의 Purchased, `account/routes.ts`의 손님 등록). 왕복 테스트(test/integration)가 진짜 답과 견준다.
 * 서버가 필드를 더해도 앱은 모르는 필드를 무시한다.
 */

export type Provider = 'guest' | 'google' | 'kakao' | 'apple';

export interface EquippedRow {
  gameId: string;
  slot: string;
  productId: string;
}

/** `GET /v2/me` — 내 상태 한 번에 */
export interface Me {
  userId: string;
  providers: string[];
  /** 서버가 확인한 잔액 */
  balance: number;
  /** 사거나 지급받은 상품. 누구나 가진(everyone) 상품은 목록(Catalog)에서 안다 */
  owned: string[];
  equipped: EquippedRow[];
  settings: { sound: boolean; haptic: boolean };
  /** adRewardCoins: 광고 한 번에 받는 코인 (서버 설정값 `ad_reward_coins`). 옛 서버·옛 저장값에는 없어 100으로 읽는다 */
  rewards: { attendanceClaimedToday: boolean; adRewardsLeft: number; adRewardCoins: number };
  /** 오늘(서버 날짜) 판으로 번 코인과 하루 상한 (상한이 없으면 null) */
  runCoins: { earnedToday: number; limit: number | null };
  boards: Record<string, BoardRecord>;
  /** 서버의 오늘 (한국 날짜 YYYY-MM-DD). 출석과 하루 상한은 이 날짜로만 판단한다 */
  serverDate: string;
}

export type ProductKind = 'game' | 'item' | 'coin_pack';
export type ProductAccess = 'everyone' | 'purchase';
export type Currency = 'COIN' | 'KRW';
export type Ordering = 'higher' | 'lower';

export interface CatalogGame {
  id: string;
  name: string;
  description: string;
  iconUrl: string | null;
  sortOrder: number;
  /**
   * 이 게임의 game 상품 ID. 판매를 멈춘(숨김·판매 끝) 상품이어도 있다: 이미 가진 사람은 계속 한다 (서버 설계 5.8).
   * 상품이 없으면 null. 이 필드가 없는 옛 답·기기에 보관된 옛 목록은 product의 id로 대신한다 (catalog/rules.ts)
   */
  productId: string | null;
  /** 이 게임의 게임 상품. 팔리는 것만 보이고 아니면 null. 가격은 COIN 가격 (누구나 가진 게임은 null) */
  product: { id: string; access: ProductAccess; price: { currency: 'COIN'; amount: number } | null } | null;
  boards: Array<{ id: string; label: string; ordering: Ordering }>;
}

export interface CatalogProduct {
  id: string;
  kind: ProductKind;
  name: string;
  description: string;
  iconUrl: string | null;
  gameId: string | null;
  slot: string | null;
  access: ProductAccess;
  prices: Array<{ currency: Currency; amount: number }>;
}

/** 서버 스위치 (광고·카카오 설계 5.5). 꺼져 있으면 그 버튼을 그리지 않는다 */
export interface Features {
  ads: boolean;
  kakaoLogin: boolean;
}

/** `GET /v2/catalog` — live 게임과 팔리는 상품, 서버 스위치 */
export interface Catalog {
  serverDate: string;
  /** 없거나 모양이 틀리면 둘 다 false로 읽는다 (catalog/rules.ts) */
  features: Features;
  games: CatalogGame[];
  products: CatalogProduct[];
}

/** `POST /v2/auth/guest`, `POST /v2/auth/link/resolve` — 새 세션 */
export interface SessionGrant {
  userId: string;
  token: string;
  expiresAt: string;
}

/** `POST /v2/me/runs` — 판 결과를 반영한 답 (서버의 RunOutcome. 게임 약속의 RunOutcome과 다른 것이다) */
export interface RunAnswer {
  boardId: string;
  recordValue: number | null;
  isBest: boolean;
  firstClear: boolean;
  /** 실제로 들어간 코인 (하루 상한에 걸리면 보낸 것보다 적다) */
  coins: number;
  /** 이 판 뒤에 오늘 더 벌 수 있는 코인. 상한이 없으면 null */
  coinsLeftToday: number | null;
  balance: number;
  replayed: boolean;
}

/** `POST /v2/shop/purchase` */
export interface PurchaseAnswer {
  orderId: string;
  productId: string;
  balance: number;
  replayed: boolean;
}

/** `POST /v2/me/attendance` */
export interface AttendanceAnswer {
  coins: number;
  balance: number;
  replayed: boolean;
}

/** `POST /v2/me/ad-reward` — left는 받은 뒤 오늘 남은 횟수 */
export interface AdRewardAnswer {
  coins: number;
  balance: number;
  left: number;
  replayed: boolean;
}

/** `PUT /v2/me/settings` */
export interface SettingsAnswer {
  settings: { sound: boolean; haptic: boolean };
}

/** `PUT /v2/me/equipped` */
export interface EquipAnswer {
  equipped: EquippedRow[];
}
