import test from 'node:test';
import assert from 'node:assert/strict';
import {previewTargetMatches} from '../db/preview-target.mjs';

test('preview migration requires either a pinned host or a pinned managed project and matching host',()=>{
  const base={VERCEL_ENV:'preview',DATABASE_URL_UNPOOLED:'postgresql://fake:fake@isolated.invalid/test'};
  assert.equal(previewTargetMatches(base),false);
  assert.equal(previewTargetMatches({...base,DIGIXMAS_PREVIEW_DB_HOST:'isolated.invalid'}),true);
  const managed={...base,DIGIXMAS_PREVIEW_NEON_PROJECT_ID:'fake-project',NEON_PROJECT_ID:'fake-project',PGHOST_UNPOOLED:'isolated.invalid'};
  assert.equal(previewTargetMatches(managed),true);
  assert.equal(previewTargetMatches({...managed,VERCEL_ENV:'production'}),false);
  assert.equal(previewTargetMatches({...managed,NEON_PROJECT_ID:'other-project'}),false);
  assert.equal(previewTargetMatches({...managed,PGHOST_UNPOOLED:'other.invalid'}),false);
  assert.equal(previewTargetMatches({...managed,DATABASE_URL_UNPOOLED:'invalid'}),false);
  assert.equal(previewTargetMatches({...managed,DIGIXMAS_PREVIEW_DB_HOST:'other.invalid'}),false);
});
