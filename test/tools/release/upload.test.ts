import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { latestHere, uploadRelease, type Target } from '../../../tools/release/upload.ts';

/** 올리기 (스펙 5.3): 이 컴퓨터의 기록(release/<버전>.json)은 서버에 등록된 뒤에만 '올렸음'이 되고, 그것만 다음 번호를 셀 때 쓴다 */

const INFO = { version: 26112801, sha256: 'ab'.repeat(32), sizeBytes: 10, minShellApi: 2, signature: 'c2ln', notes: '메모', publicKey: 'k' };

function fake(fail: 'upload' | 'cli' | null = null) {
  const calls: string[][] = [];
  const t: Target = {
    label: '가짜 서버',
    upload(file) {
      calls.push(['upload', file]);
      if (fail === 'upload') throw new Error('연결이 끊겼어요');
      return `/tmp/upload/${file.split('/').pop()}`;
    },
    cli(args) {
      calls.push(args);
      if (fail === 'cli') throw new Error('그만뒀어요');
    },
    read: () => '',
  };
  return { t, calls };
}

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'arcade-upload-'));
  const zip = join(dir, '26112801.zip');
  writeFileSync(zip, 'zip');
  return { dir, zip, json: (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<string, unknown> };
}

test('uploadRelease: 올리고 add-version이 된 뒤에야 uploaded가 참이 되고 올린 곳이 적힌다', () => {
  const s = setup();
  try {
    const { t, calls } = fake();
    uploadRelease(t, { dir: s.dir, zip: s.zip, info: INFO, dryRun: false, reason: '까닭', yes: true });
    assert.deepEqual(calls[0], ['upload', s.zip]);
    assert.deepEqual(calls[1], ['app', 'add-version', '26112801', '--file', '/tmp/upload/26112801.zip', '--signature', 'c2ln', '--min-shell-api', '2', '--notes', '메모', '--reason', '까닭', '--yes']);
    const rec = s.json('26112801.json');
    assert.equal(rec.uploaded, true);
    assert.equal(rec.uploadedTo, '가짜 서버');
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

for (const where of ['upload', 'cli'] as const) {
  test(`uploadRelease: ${where === 'upload' ? '파일 올리기' : 'add-version(거절·취소)'}가 실패하면 기록은 uploaded:false로 남고 오류 글이 다시 올릴 때를 알려 준다`, () => {
    const s = setup();
    try {
      const { t } = fake(where);
      assert.throws(() => uploadRelease(t, { dir: s.dir, zip: s.zip, info: INFO, dryRun: false, reason: '까닭', yes: false }), /등록되지 않았어요[\s\S]*다시 올려요 \(번호는 서버 목록으로 다시 정해요\)/);
      assert.equal(s.json('26112801.json').uploaded, false);
    } finally {
      rmSync(s.dir, { recursive: true, force: true });
    }
  });
}

test('uploadRelease: --dry-run은 <버전>.dry-run.json에 적고, latestHere는 그것을 세지 않는다 (번호를 쓰지 않는다)', () => {
  const s = setup();
  try {
    const { t } = fake();
    uploadRelease(t, { dir: s.dir, zip: s.zip, info: INFO, dryRun: true, reason: '까닭', yes: false });
    assert.equal(existsSync(join(s.dir, '26112801.json')), false);
    assert.equal(s.json('26112801.dry-run.json').uploaded, false);
    assert.equal(latestHere(s.dir), null);
    writeFileSync(join(s.dir, '26112802.json'), JSON.stringify({ uploaded: true }));
    assert.equal(latestHere(s.dir), 26112802);
    assert.equal(latestHere(join(s.dir, 'none')), null);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test('latestHere: 서버에 등록되지 못한 기록(uploaded:false)과 모양이 틀린 기록은 세지 않는다 (그 번호는 다시 써도 된다)', () => {
  const s = setup();
  try {
    writeFileSync(join(s.dir, '26112802.json'), JSON.stringify({ uploaded: true }));
    writeFileSync(join(s.dir, '26112803.json'), JSON.stringify({ uploaded: false }));
    writeFileSync(join(s.dir, '26112804.json'), '{깨짐');
    writeFileSync(join(s.dir, '26112805.json'), '{}');
    assert.equal(latestHere(s.dir), 26112802);
    // 올리다 실패한 버전은 기록이 uploaded:false로 남아 세지 않는다
    const { t } = fake('cli');
    const zip = join(s.dir, '26112806.zip');
    writeFileSync(zip, 'zip');
    assert.throws(() => uploadRelease(t, { dir: s.dir, zip, info: { ...INFO, version: 26112806 }, dryRun: false, reason: '까닭', yes: true }));
    assert.equal(latestHere(s.dir), 26112802);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});
