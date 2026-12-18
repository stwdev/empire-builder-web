import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getContent, isOutdatedMap, mapVersionOf, outdatedMapMessage } from '../content/registry.ts';
import { isOutdatedSave, mapVersionForSave } from './compat.ts';

describe('board versions of saved games', () => {
  it('North America is at board version 2; the other maps are unversioned (1)', () => {
    assert.equal(mapVersionOf(getContent('north-america')!), 2);
    for (const id of ['south-america', 'europe', 'meridia']) assert.equal(mapVersionOf(getContent(id)!), 1, id);
  });

  it('treats a missing version as old only where the board was redesigned', () => {
    assert.equal(isOutdatedMap('north-america', undefined), true);
    assert.equal(isOutdatedMap('north-america', 1), true);
    assert.equal(isOutdatedMap('north-america', 2), false);
    for (const id of ['south-america', 'europe', 'meridia']) {
      assert.equal(isOutdatedMap(id, undefined), false, id);
      assert.equal(isOutdatedMap(id, 1), false, id);
    }
    assert.equal(isOutdatedMap('no-such-map', undefined), false);
  });

  it('flags old North America saves (no mapVersion) and keeps everything else playable', () => {
    assert.equal(isOutdatedSave({ contentId: 'north-america' }), true);
    assert.equal(isOutdatedSave({ contentId: 'north-america', mapVersion: 2 }), false);
    assert.equal(isOutdatedSave({ contentId: 'south-america' }), false);
    assert.equal(isOutdatedSave({ contentId: 'europe' }), false);
    assert.equal(isOutdatedSave({}), false); // saves from before the map picker are Meridia
  });

  it('stamps new saves with the installed board and never re-stamps an old save', () => {
    assert.equal(mapVersionForSave('north-america', undefined), 2);
    assert.equal(mapVersionForSave('south-america', undefined), 1);
    // an existing save keeps whatever it was made with (absent stays absent, so it stays "old")
    assert.equal(mapVersionForSave('north-america', { contentId: 'north-america' }), undefined);
    assert.equal(mapVersionForSave('north-america', { contentId: 'north-america', mapVersion: 2 }), 2);
    assert.equal(isOutdatedSave({ contentId: 'north-america', mapVersion: mapVersionForSave('north-america', { contentId: 'north-america' }) }), true);
  });

  it('explains the problem in plain words', () => {
    assert.match(outdatedMapMessage('north-america'), /older version of the North America map and can’t be continued/);
  });
});
