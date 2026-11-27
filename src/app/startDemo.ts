import type { FlowState, StartupResult } from '../update/index.ts';
import type { Startup } from './App.tsx';

/**
 * 개발에서만 쓰는 시작 화면 상태 띄워 보기 (`npm run dev` 주소에 `?start=<상태>`). main.tsx가 `import.meta.env.DEV`일 때만
 * 이 파일을 읽어서 운영 빌드에는 들어가지 않는다 (`dist`에서 grep으로 확인한다).
 *
 * 멈춰 두는 상태: check · download(58%, 0.7 / 1.2MB) · ready · ready-new(받은 뒤 100%) · offline · slow · blocked
 * 끝까지 가는 상태(메인 화면으로 넘어감): latest · update · offline-enter
 * 덧붙임: `&test=1`이면 테스터 묶음(TEST), `&notice=1`이면 메인 화면에 스토어 안내
 */

const TOTAL = Math.round(1.2 * 1024 * 1024);
const base: FlowState = { phase: 'check', received: 0, total: 0, fresh: false, channel: null, storeNotice: false };
const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
const never = () => new Promise<StartupResult>(() => undefined);

export function demoStartup(kind: string): Startup | null {
  const params = new URLSearchParams(window.location.search);
  const extra: Partial<FlowState> = { channel: params.get('test') === '1' ? 'test' : null, storeNotice: params.get('notice') === '1' };
  const states: Record<string, (emit: (s: Partial<FlowState>) => void) => Promise<StartupResult>> = {
    async check() {
      return never();
    },
    async download(emit) {
      await wait(400);
      emit({ phase: 'download', received: Math.round(TOTAL * 0.58), total: TOTAL });
      return never();
    },
    async ready(emit) {
      await wait(300);
      emit({ phase: 'ready' });
      return never();
    },
    async 'ready-new'(emit) {
      emit({ phase: 'ready', fresh: true, received: TOTAL, total: TOTAL });
      return never();
    },
    async offline(emit) {
      await wait(600);
      emit({ phase: 'offline' });
      return never();
    },
    async slow(emit) {
      await wait(300);
      emit({ phase: 'download', received: Math.round(TOTAL * 0.4), total: TOTAL });
      await wait(600);
      emit({ phase: 'slow' });
      return never();
    },
    async blocked(emit) {
      await wait(300);
      emit({ phase: 'blocked' });
      return 'blocked';
    },
    async latest(emit) {
      await wait(150);
      emit({ phase: 'ready' });
      return 'enter';
    },
    async update(emit) {
      await wait(300);
      for (let i = 0; i <= 20; i++) {
        emit({ phase: 'download', received: Math.round((TOTAL * i) / 20), total: TOTAL });
        await wait(120);
      }
      emit({ phase: 'ready', fresh: true, received: TOTAL, total: TOTAL });
      return 'enter';
    },
    async 'offline-enter'(emit) {
      await wait(600);
      emit({ phase: 'offline' });
      return 'enter';
    },
  };
  const play = states[kind];
  if (!play) return null;
  return async ({ onState }) => {
    let state: FlowState = { ...base, ...extra };
    const emit = (patch: Partial<FlowState>) => {
      state = { ...state, ...patch };
      onState(state);
    };
    emit({ phase: 'check' });
    return play(emit);
  };
}
