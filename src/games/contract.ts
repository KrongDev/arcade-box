import type { ComponentType } from 'react';

/**
 * 게임 모듈의 약속 (스펙 5.5) — 타입뿐이다.
 * 게임 폴더(games/<id>/)는 GameModule 하나를 내놓고, 앱은 게임 화면에 GameHost를 넘겨준다.
 * 게임은 도메인을 모른다: 장착한 모양, 지금 기록, 결과 알리기, 나가기는 모두 host로 받는다.
 */

/** 칸 그림의 [색, path] 묶음. 같은 색 칸은 path 하나다 */
export type PixelPaths = [color: string, d: string][];

/** w×h칸 그림 */
export interface PixelPicture {
  w: number;
  h: number;
  paths: PixelPaths;
}

/** 순위표 하나 (= 단계). ID는 서버 순위표 ID와 같다 */
export interface BoardDef {
  id: string;
  label: string;
}

/** 꾸미기 자리 (판, 공, 발판 …) */
export interface SlotDef {
  id: string;
  name: string;
  /** 아무것도 사지 않았을 때 쓰는 아이템 */
  defaultItemId: string;
}

/** 아이템 하나. ID는 서버 상품 ID와 같다. 가격과 판매 여부는 서버 목록이 정한다 */
export interface ItemDef {
  id: string;
  slot: string;
  name: string;
  /** 능력 설명 한 줄씩 (상점 카드·사기 확인 창·장착 안내) */
  notes: string[];
  /** 눈에 보이는 이펙트 한 줄 (상점 카드에 반짝이와 함께). 없으면 비운다 */
  effect?: string;
  /** 상점 미리보기 그림 */
  preview: () => PixelPicture;
}

/** 서버 POST /v2/me/runs에 보내는 값에서 키와 묶음 버전을 뺀 것 */
export interface RunReport {
  boardId: string;
  coins: number;
  score?: number;
  seconds?: number;
  won?: boolean;
  opened?: number;
  correctFlags?: number;
  wrongFlags?: number;
  shields?: number;
}

/** 순위표 하나의 내 기록 */
export interface BoardRecord {
  best: number | null;
  bestSeconds: number | null;
  cleared: boolean;
}

/** 한 판을 마무리한 결과 */
export interface RunOutcome {
  /** 이번 판에 받은 코인 */
  coins: number;
  /** 하루 상한 등으로 코인이 깎였는지 */
  capped: boolean;
  isBest: boolean;
  best: number | null;
  isBestTime: boolean;
  bestSeconds: number | null;
  /** 이 단계를 처음 깼는지 */
  firstClear: boolean;
}

export interface GameHost {
  /** 지금 가진 코인 (게임 안 코인 표시) */
  coins(): number;
  /** 그 자리에 장착한 아이템 ID (가진 것이 없으면 기본 아이템) */
  equipped(slot: string): string;
  record(boardId: string): BoardRecord;
  /** 한 판이 끝났다. value는 이 판의 기록 값(점수 순위표면 점수)이고 기록이 아니면 null */
  finishRun(run: { report: RunReport; value: number | null }): RunOutcome;
  exit(): void;
}

/**
 * 게임 화면 — 앱은 host 하나만 넘긴다. 각 게임의 Screen.tsx는 이 타입으로 선언해서
 * 앱 타입 검사가 화면 파일에서 직접 약속을 본다 (module.ts의 load 줄은 테스트 설정 때문에 타입 검사를 끈다).
 */
export type GameScreen = ComponentType<{ host: GameHost }>;

export interface GameModule {
  /** 서버의 게임 ID와 같다: ^[a-z][a-z0-9-]{1,31}$ */
  id: string;
  /** 서버 목록을 받기 전에 쓰는 이름과 설명 (받으면 서버 값을 쓴다) */
  name: string;
  description: string;
  /** 16×16 칸 지도 (글자 하나 = 한 칸의 색, ui/pixel의 팔레트) */
  icon: string[];
  /** 메인 화면 오락기에 띄우는 그림 (66×42) */
  art: () => PixelPicture;
  /** 순위표(단계). 쉬운 단계부터 */
  boards: BoardDef[];
  /** 순위표 위에 보여 줄 점수 매기는 법 한 줄 */
  scoreNote?: string;
  slots: SlotDef[];
  items: ItemDef[];
  /** 게임 화면. 열 때 읽는다 */
  load: () => Promise<{ default: GameScreen }>;
}
