import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCollegeKnowledge } from './knowledge';
import {
  parseCollegeCatalog,
  parseCollegeEvents,
  parseKnowledgeChunks,
  queryCampusEvents,
  retrieveRelevantChunks,
  validateImageUpload,
} from './rag';

test('parses RAG chunks from attached college data and retrieves relevant citations', () => {
  const loaded = loadCollegeKnowledge();
  assert.ok(loaded.content);
  const chunks = parseKnowledgeChunks(loaded.content);
  assert.ok(chunks.length >= 6);

  const eventHits = retrieveRelevantChunks('Is week college events kaun se hain?', chunks);
  assert.ok(eventHits.some((c) => /events/i.test(c.title)));

  const examHits = retrieveRelevantChunks('BCA ke exams kab hain?', chunks);
  assert.ok(examHits.some((c) => /exams/i.test(c.title)));

  const serviceHits = retrieveRelevantChunks('Library ka time kya hai?', chunks);
  assert.ok(serviceHits.some((c) => /services/i.test(c.title)));
});

test('parses live events and filters by program/query for function calling', () => {
  const loaded = loadCollegeKnowledge();
  assert.ok(loaded.content);
  const events = parseCollegeEvents(loaded.content);
  assert.equal(events.length, 4);
  assert.equal(events[0].name, 'Student Coding Meetup');
  assert.equal(events[0].venue, 'Auditorium');

  const bbaEvents = queryCampusEvents(events, { program: 'BBA' });
  assert.ok(bbaEvents.some((e) => e.name === 'Business Ideas Workshop'));
  assert.ok(bbaEvents.some((e) => e.name === 'Student Coding Meetup'));

  const festOnly = queryCampusEvents(events, { query: 'Cultural' });
  assert.equal(festOnly.length, 1);
  assert.equal(festOnly[0].name, 'Campus Cultural Fest');
});

test('parses full course catalog and exact syllabus topics from source file', () => {
  const loaded = loadCollegeKnowledge();
  assert.ok(loaded.content);
  const catalog = parseCollegeCatalog(loaded.content);
  assert.equal(catalog.courses.length, 6);
  const bca = catalog.courses.find((c) => c.name === 'BCA');
  assert.ok(bca);
  assert.equal(bca.subjects.length, 3);
  assert.equal(bca.subjects[0].subject, 'Programming Fundamentals');
});

test('validates notice image upload mime types and payloads', () => {
  assert.equal(validateImageUpload('image/svg+xml', 'PHN2Zz4=').ok, false);
  assert.equal(validateImageUpload('image/png', '').ok, false);
  assert.equal(validateImageUpload('image/png', 'not-valid-base64!@#$').ok, false);
  const ok = validateImageUpload('image/jpeg', 'data:image/jpeg;base64,/9j/4AAQ');
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.mimeType, 'image/jpeg');
    assert.equal(ok.data, '/9j/4AAQ');
  }
  const jpgAlias = validateImageUpload('image/jpg', 'data:image/jpg;base64,/9j/4AAQ');
  assert.equal(jpgAlias.ok, true);
  if (jpgAlias.ok) {
    assert.equal(jpgAlias.mimeType, 'image/jpeg');
  }
});
