import assert from 'node:assert/strict';
import test from 'node:test';
import { christmasDays, treeState, ornamentHeight, treePositions } from '../src/app/gift/[token]/tree-state.ts';

test('tree countdown follows calendar days and snowfall is reserved for completed trees on or after Dec 25',()=>{
 const slots=Array.from({length:7},(_,i)=>({date:`2026-12-${19+i}`,progress:{openedAt:i<3?'opened':null,hangingAt:i<2?'hung':null}}));
 assert.equal(christmasDays('2026-12-21'),4);
 assert.deepEqual(treeState('2026-12-21',slots),{count:2,remaining:5,more:true,complete:false,snow:false});
 assert.equal(treeState('2026-12-25',slots).snow,false);
 for(const slot of slots)slot.progress.hangingAt='hung';
 assert.equal(treeState('2026-12-25',slots).snow,true);
 assert.equal(treeState('2026-12-26',slots).snow,true);
 assert.equal(christmasDays('2026-12-26'),0);
 assert.equal(treePositions.length,7);
 assert.equal((314.3359375*ornamentHeight).toFixed(1),'68.3');
});

test('reveal and individual keepsake share the tree position angle', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = file => readFile(new URL('../src/app/gift/[token]/' + file, import.meta.url), 'utf8');
  const receiver = await source('receiver.tsx');
  assert.match(receiver, /<GiftReveal angle=\{revealAngle\}/);
  assert.match(receiver, /const angle = revealAngle \* Math.PI \/ 180/);
  assert.match(receiver, /toShareCanvas\(source,[^\n]+rotate: "none"/);
  assert.match(receiver, /ctx.translate\(canvas.width \/ 2, canvas.height \/ 2\)/);
  assert.match(await source('receiver-tree.tsx'), /<GiftReveal angle=\{ornamentRotation\(active\)\}/);
});
