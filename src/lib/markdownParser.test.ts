import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMessageBlocks } from './markdownParser';

test('parses study plan markdown table with breaks and trailing source line', () => {
  const sample = [
    'Ye ek sample study plan hai based on dummy data:',
    '',
    '| Day | Subject | Topic | Time |',
    '| --- | --- | --- | --- |',
    '| Day 1 | Programming Fundamentals | Variables, conditions | 1 hour |',
    '| Day 1 | Break | Rest | 15 mins |',
    '| Day 1 | Programming Fundamentals | Loops, functions | 1 hour |',
    '',
    'Source: Dummy Exams and Sample Subject Areas',
  ].join('\n');

  const blocks = parseMessageBlocks(sample);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].type, 'paragraph');
  assert.equal(blocks[1].type, 'table');
  if (blocks[1].type === 'table') {
    assert.equal(blocks[1].headers.length, 4);
    assert.equal(blocks[1].rows.length, 3);
    assert.equal(blocks[1].rows[1][1][0].text, 'Break');
  }
  assert.deepEqual(blocks[2], {
    type: 'source',
    text: 'Source: Dummy Exams and Sample Subject Areas',
  });
});

test('parses bold source line and unordered list safely without HTML injection', () => {
  const sample = [
    'Here are the sample events:',
    '- **Student Coding Meetup** — 5 August — 10:00 AM — Auditorium',
    '- Business Ideas Workshop — 7 August — 2:00 PM — Seminar Hall',
    '',
    '**Source: Dummy Events**',
  ].join('\n');

  const blocks = parseMessageBlocks(sample);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[1].type, 'list');
  if (blocks[1].type === 'list') {
    assert.equal(blocks[1].ordered, false);
    assert.equal(blocks[1].items.length, 2);
    assert.deepEqual(blocks[1].items[0][0], {
      type: 'bold',
      text: 'Student Coding Meetup',
    });
  }
  assert.deepEqual(blocks[2], {
    type: 'source',
    text: 'Source: Dummy Events',
  });
});

test('treats raw HTML tags as plain text segments', () => {
  const blocks = parseMessageBlocks('<script>alert(1)</script>');
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'paragraph');
  if (blocks[0].type === 'paragraph') {
    assert.equal(blocks[0].segments[0].type, 'text');
    assert.equal(blocks[0].segments[0].text, '<script>alert(1)</script>');
  }
});
