import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {validatePhoto} from '../src/lib/photo-validation.ts';

test('photo content must decode as the declared allowed format', async () => {
  for (const [format,mime] of [['png','image/png'],['jpeg','image/jpeg'],['webp','image/webp']]) {
    const data=await sharp({create:{width:2,height:2,channels:3,background:'#234567'}}).toFormat(format).toBuffer();
    assert.equal(await validatePhoto(data,mime),true,format);
    assert.equal(await validatePhoto(data,'image/svg+xml'),false);
    assert.equal(await validatePhoto(Buffer.from('not an image'),mime),false);
    assert.equal(await validatePhoto(data.subarray(0,12),mime),false);
    if(format!=='png') assert.equal(await validatePhoto(data,'image/png'),false);
  }
});
