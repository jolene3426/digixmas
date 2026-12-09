import assert from 'node:assert/strict';
import { displayEnvironment } from '../src/lib/display-environment.ts';
assert.equal(displayEnvironment('production'), 'production');
assert.equal(displayEnvironment('preview'), 'preview');
assert.equal(displayEnvironment(undefined), 'local');
assert.equal(displayEnvironment('development'), 'local');
console.log('PASS production, preview and local environment selection');
