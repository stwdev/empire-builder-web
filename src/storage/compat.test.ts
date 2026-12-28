import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getContent, isOutdatedMap, mapVersionOf, outdatedMapMessage } from '../content/registry.ts';
import { isOutdatedSave, mapVersionForSave } from './compat.ts';

describe('board versions of saved games', () => {
  it('the cropped maps are at board version 2 (Europe 3, Anatolia back as land); Meridia is unversioned (1)', () => {
    for (const id of ['north-america', 'south-america']) assert.equal(mapVersionOf(getContent(id)!), 2, id);
    assert.equal(mapVersionOf(getContent('europe')!), 3);
    assert.equal(mapVersionOf(getContent('meridia')!), 1);
  });

  it('treats a missing version as old only where the board was redesigned', () => {
    for (const id of ['north-america', 'south-america', 'europe']) {
      assert.equal(isOutdatedMap(id, undefined), true, id);
      assert.equal(isOutdatedMap(id, 1), true, id);
      assert.equal(isOutdatedMap(id, 2), id === 'europe', id);
    }
    assert.equal(isOutdatedMap('europe', 3), false);
    assert.equal(isOutdatedMap('meridia', undefined), false);
    assert.equal(isOutdatedMap('meridia', 1), false);
    assert.equal(isOutdatedMap('no-such-map', undefined), false);
  });

  it('flags old saves of cropped maps (no mapVersion) and keeps everything else playable', () => {
    for (const id of ['north-america', 'south-america', 'europe']) {
      assert.equal(isOutdatedSave({ contentId: id }), true, id);
      assert.equal(isOutdatedSave({ contentId: id, mapVersion: 1 }), true, id);
      assert.equal(isOutdatedSave({ contentId: id, mapVersion: 2 }), id === 'europe', id);
    }
    assert.equal(isOutdatedSave({ contentId: 'europe', mapVersion: 3 }), false);
    assert.equal(isOutdatedSave({ contentId: 'meridia' }), false);
    assert.equal(isOutdatedSave({}), false); // saves from before the map picker are Meridia
  });

  it('stamps new saves with the installed board and never re-stamps an old save', () => {
    assert.equal(mapVersionForSave('north-america', undefined), 2);
    assert.equal(mapVersionForSave('south-america', undefined), 2);
    assert.equal(mapVersionForSave('europe', undefined), 3);
    assert.equal(mapVersionForSave('meridia', undefined), 1);
    // an existing save keeps whatever it was made with (absent stays absent, so it stays "old")
    assert.equal(mapVersionForSave('north-america', { contentId: 'north-america' }), undefined);
    assert.equal(mapVersionForSave('north-america', { contentId: 'north-america', mapVersion: 2 }), 2);
    assert.equal(isOutdatedSave({ contentId: 'north-america', mapVersion: mapVersionForSave('north-america', { contentId: 'north-america' }) }), true);
  });

  it('explains the problem in plain words', () => {
    assert.match(outdatedMapMessage('north-america'), /older version of the North America map and can’t be continued/);
    assert.match(outdatedMapMessage('south-america'), /older version of the South America map and can’t be continued/);
    assert.match(outdatedMapMessage('europe'), /older version of the Europe map and can’t be continued/);
  });
});
