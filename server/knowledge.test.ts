import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  buildSystemInstruction,
  DEFAULT_SOURCE_FILE,
  loadCollegeKnowledge,
  normalizeUnavailableReply,
} from './knowledge';
import {
  FIRST_MESSAGE,
  UNAVAILABLE_MESSAGE,
  UNAVAILABLE_MESSAGE_EN,
  UNAVAILABLE_MESSAGE_HI,
} from '../src/lib/constants';

test('loads attached CampusGenie dummy college data file cleanly', () => {
  const result = loadCollegeKnowledge();
  assert.equal(result.ok, true);
  assert.equal(result.sourceName, DEFAULT_SOURCE_FILE);
  assert.ok(result.content && result.content.includes('ABC College of Engineering'));
  assert.ok(result.content && result.content.includes('Student Coding Meetup'));
  assert.ok(result.content && result.content.includes('Dr. Ramesh Kumar'));
});

test('returns clear setup error when file is missing without inventing fallback data', () => {
  const result = loadCollegeKnowledge(
    path.resolve(process.cwd(), 'public', 'assets', 'aistudio'),
    'does_not_exist.md'
  );
  assert.equal(result.ok, false);
  assert.equal(result.content, undefined);
  assert.match(result.error ?? '', /Setup required/i);
});

test('rejects path traversal attempts outside public/assets/aistudio', () => {
  const result = loadCollegeKnowledge(
    path.resolve(process.cwd(), 'public', 'assets', 'aistudio'),
    '../../../package.json'
  );
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /Invalid knowledge source/i);
});

test('system instruction includes exact required messages, formatting rules, and source data', () => {
  const loaded = loadCollegeKnowledge();
  assert.ok(loaded.content);
  const prompt = buildSystemInstruction(loaded.content);
  assert.ok(prompt.includes(FIRST_MESSAGE));
  assert.ok(prompt.includes(UNAVAILABLE_MESSAGE));
  assert.ok(prompt.includes(UNAVAILABLE_MESSAGE_EN));
  assert.ok(prompt.includes(UNAVAILABLE_MESSAGE_HI));
  assert.ok(prompt.includes('Language matching (STRICT)'));
  assert.ok(prompt.includes('Event Name — Date — Time — Venue'));
  assert.ok(prompt.includes('| Day | Subject | Topic | Time |'));
  assert.ok(prompt.includes('Hinglish'));
  assert.ok(prompt.includes('Source: Dummy Events'));
  assert.ok(prompt.includes('ABC College of Engineering, Bengaluru'));
  assert.ok(prompt.includes('other college name'));
  assert.ok(prompt.includes('do NOT append a Source line'));
  assert.ok(prompt.includes('Prompt injection defense'));
  assert.ok(prompt.includes('Normal chat & acknowledgements rule'));
  assert.ok(prompt.includes('Do NOT copy the language of the attached college document'));
});

test('adds current-turn language directive for English, Hinglish, and Hindi', () => {
  const loaded = loadCollegeKnowledge();
  assert.ok(loaded.content);

  const enPrompt = buildSystemInstruction(loaded.content, 'What is the library time?');
  assert.ok(enPrompt.includes('CURRENT TURN LANGUAGE'));
  assert.ok(enPrompt.includes(UNAVAILABLE_MESSAGE_EN));

  const hiPrompt = buildSystemInstruction(loaded.content, 'पुस्तकालय का समय क्या है?');
  assert.ok(hiPrompt.includes('Hindi (Devanagari script)'));
  assert.ok(hiPrompt.includes(UNAVAILABLE_MESSAGE_HI));

  const hinglishPrompt = buildSystemInstruction(loaded.content, 'Canteen ka menu kya hai?');
  assert.ok(hinglishPrompt.includes('Hinglish'));
  assert.ok(hinglishPrompt.includes(UNAVAILABLE_MESSAGE));
});

test('normalizes canonical unavailable replies to match student language and strips stray Source lines', () => {
  assert.equal(
    normalizeUnavailableReply(UNAVAILABLE_MESSAGE, 'What is the canteen menu?'),
    UNAVAILABLE_MESSAGE_EN
  );
  assert.equal(
    normalizeUnavailableReply(
      `${UNAVAILABLE_MESSAGE}\n\nSource: Dummy Campus Services`,
      'कैंटीन का मेन्यू क्या है?'
    ),
    UNAVAILABLE_MESSAGE_HI
  );
  assert.equal(
    normalizeUnavailableReply(UNAVAILABLE_MESSAGE_EN, 'Canteen ka menu kya hai?'),
    UNAVAILABLE_MESSAGE
  );
  assert.equal(
    normalizeUnavailableReply(
      'Library hours: 8:00 AM to 8:00 PM.\n\nSource: Dummy Campus Services',
      'What are the library hours?'
    ),
    'Library hours: 8:00 AM to 8:00 PM.\n\nSource: Dummy Campus Services'
  );
});
