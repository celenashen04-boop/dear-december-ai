import test from 'node:test';
import assert from 'node:assert/strict';
import { WORD_FEELING, photoFeeling, letterFeelings, treeVotes } from '../app/lib/feelings.ts';

test('gratitude and surprise words use yellow while happy faces stay red', () => {
 assert.equal(WORD_FEELING.gratitude,'surprise');
 assert.equal(WORD_FEELING.surprise,'surprise');
 assert.equal(photoFeeling(['surprise']),'surprise');
 assert.equal(photoFeeling(['happy']),'joy');
 assert.equal(photoFeeling(['neutral']),null);
});
test('old grateful letters and multi-feeling letters map to yellow once', () => {
 assert.deepEqual(letterFeelings({emotion:'grateful'}),['surprise']);
 assert.deepEqual(letterFeelings({emotion:'grateful',feelings:['grateful','surprise','joy']}),['surprise','joy']);
});
test('tree combines letter gratitude and surprised photos while preserving their separate channels', () => {
 const votes=treeVotes([
  {emotion:'grateful',photo:true,faces:['surprise']},
  {emotion:'joy',photo:true,faces:['happy']},
 ]);
 assert.deepEqual(votes.counts,{joy:2,sadness:0,anger:0,surprise:2});
 assert.equal(votes.total,4);
 assert.equal(votes.topWhite,true);
 assert.equal(treeVotes([{emotion:'joy'},{emotion:'joy'},{emotion:'grateful'}]).topWhite,true);
});
