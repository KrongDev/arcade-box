import { gameOffer, visibleGames, type Catalog } from '../catalog/index.ts';

/**
 * 메인 화면 오락기에 띄울 게임 한 장씩 (스펙 5.8, 시안 ①). 묶음에 있으면서 서버 목록에도 있는 게임을 sortOrder 순으로.
 * 이름과 설명은 서버 목록의 값이다 (비어 있으면 게임 모듈의 값).
 * 할 수 있는 게임은 누구나 가진 게임과 산 게임이다. 안 산 게임은 그림이 어둡고 가격이 보인다.
 * 게임 상품이 목록에 없으면(팔지 않음) 가격 없이 잠긴다.
 */
export interface CabinetSlide {
  id: string;
  name: string;
  description: string;
  playable: boolean;
  /** 안 산 게임의 코인 가격 (서버 목록의 값). 할 수 있거나 팔지 않으면 null */
  price: number | null;
  /** 사는 상품. 게임 상품이 목록에 없으면 null */
  productId: string | null;
}

export function cabinetSlides(
  catalog: Catalog,
  modules: readonly { id: string; name: string; description: string }[],
  isOwned: (productId: string) => boolean,
): CabinetSlide[] {
  return visibleGames(modules, catalog).map((game) => {
    const module = modules.find((m) => m.id === game.id);
    const offer = gameOffer(catalog, game.id);
    const playable = offer !== null && (offer.everyone || isOwned(offer.productId));
    return {
      id: game.id,
      name: game.name || (module?.name ?? game.id),
      description: game.description || (module?.description ?? ''),
      playable,
      price: playable || offer === null ? null : offer.price,
      productId: offer?.productId ?? null,
    };
  });
}

/**
 * 오락기 화면 위에 보여 줄 대표 기록 ("HI 1,200"): 순위표가 여럿이면 가장 어려운 단계부터 기록이 있는 것.
 * boards는 쉬운 단계부터다 (게임 모듈의 boards). 0점은 기록이 아니다. 없으면 null ("NEW")
 */
export function headlineRecord(boards: readonly string[], best: (boardId: string) => number | null): number | null {
  for (const id of [...boards].reverse()) {
    const value = best(id);
    if (value !== null && value > 0) return value;
  }
  return null;
}
