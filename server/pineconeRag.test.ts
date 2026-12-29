import test from 'node:test';
import assert from 'node:assert/strict';
import type { GoogleGenAI } from '@google/genai';
import { DEFAULT_SOURCE_FILE, loadCollegeKnowledge } from './knowledge';
import {
  computeDocumentHash,
  ensureCollegeKnowledgeIndexed,
  getPineconeConfig,
  isPineconeConfigured,
  resetPineconeSyncCache,
  retrieveCollegeContext,
  type VectorStoreAdapter,
} from './pineconeRag';

const dummyAi = {} as GoogleGenAI;

test('reads PINECONE_API_KEY and PINECONE_INDEX_NAME safely from env', () => {
  assert.equal(isPineconeConfigured({}), false);
  assert.equal(
    isPineconeConfigured({ PINECONE_API_KEY: 'pc-key', PINECONE_INDEX_NAME: '' }),
    false
  );
  const cfg = getPineconeConfig({
    PINECONE_API_KEY: '  pc-key-123  ',
    PINECONE_INDEX_NAME: '  campusgenie-idx ',
  });
  assert.deepEqual(cfg, {
    apiKey: 'pc-key-123',
    indexName: 'campusgenie-idx',
    indexHost: undefined,
    namespace: 'campusgenie-college-data',
  });

  const hostCfg = getPineconeConfig({
    PINECONE_API_KEY: 'pc-key-123',
    PINECONE_INDEX_NAME: 'https://campusgenie-ajr7dy9.svc.aped-4627-b74a.pinecone.io/',
  });
  assert.deepEqual(hostCfg, {
    apiKey: 'pc-key-123',
    indexName: 'campusgenie',
    indexHost: 'https://campusgenie-ajr7dy9.svc.aped-4627-b74a.pinecone.io',
    namespace: 'campusgenie-college-data',
  });
});

test('computes deterministic SHA-256 document hash', () => {
  const h1 = computeDocumentHash('doc.md', 'hello world');
  const h2 = computeDocumentHash('doc.md', 'hello world');
  const h3 = computeDocumentHash('doc.md', 'hello world 2');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.equal(h1.length, 24);
});

test('indexes attached college document into dense Pinecone index once and retrieves matching context', async () => {
  resetPineconeSyncCache();
  const loaded = loadCollegeKnowledge();
  assert.ok(loaded.content);

  let upsertCount = 0;
  const stored = new Map<string, { values: number[]; sourceHash: string }>();

  const adapter: VectorStoreAdapter = {
    async describeIndex() {
      return { mode: 'dense', dimension: 4 };
    },
    async fetchHashes(ids) {
      const out: Record<string, string | undefined> = {};
      for (const id of ids) {
        out[id] = stored.get(id)?.sourceHash;
      }
      return out;
    },
    async upsertDense(records) {
      upsertCount += 1;
      for (const r of records) {
        stored.set(r.id, { values: r.values, sourceHash: r.metadata.sourceHash });
      }
    },
    async queryDense() {
      return [
        { id: 'dummy-campus-services--library', score: 0.94 },
        { id: 'dummy-college-profile', score: 0.72 },
      ];
    },
    async upsertIntegrated() {
      throw new Error('Unexpected integrated call');
    },
    async searchIntegrated() {
      throw new Error('Unexpected integrated search');
    },
  };

  const embedFn = async () => [0.1, 0.2, 0.3, 0.4];

  const first = await retrieveCollegeContext({
    query: 'Library ka time kya hai?',
    knowledgeContent: loaded.content,
    sourceName: DEFAULT_SOURCE_FILE,
    ai: dummyAi,
    config: { apiKey: 'test-key', indexName: 'test-idx', namespace: 'ns' },
    adapter,
    embedFn,
  });

  assert.equal(first.source, 'pinecone');
  assert.equal(first.indexedNow, true);
  assert.equal(upsertCount, 1);
  assert.ok(stored.size >= 8);
  assert.ok(first.citations.includes('Dummy campus services'));
  assert.ok(first.contextText.includes('8:00 AM to 8:00 PM'));

  // Second query with unchanged document should skip re-upserting
  const second = await retrieveCollegeContext({
    query: 'Library fine kitna hai?',
    knowledgeContent: loaded.content,
    sourceName: DEFAULT_SOURCE_FILE,
    ai: dummyAi,
    config: { apiKey: 'test-key', indexName: 'test-idx', namespace: 'ns' },
    adapter,
    embedFn,
  });

  assert.equal(second.source, 'pinecone');
  assert.equal(second.indexedNow, false);
  assert.equal(upsertCount, 1);

  // Even after clearing in-memory cache, fetchHashes detects existing sourceHash in Pinecone
  resetPineconeSyncCache();
  const third = await ensureCollegeKnowledgeIndexed({
    knowledgeContent: loaded.content,
    sourceName: DEFAULT_SOURCE_FILE,
    ai: dummyAi,
    config: { apiKey: 'test-key', indexName: 'test-idx', namespace: 'ns' },
    adapter,
    embedFn,
  });
  assert.equal(third.indexed, true);
  assert.equal(third.updated, false);
  assert.equal(upsertCount, 1);
});

test('supports integrated-inference Pinecone indexes cleanly', async () => {
  resetPineconeSyncCache();
  const loaded = loadCollegeKnowledge();
  assert.ok(loaded.content);

  let upsertedRecords: Array<{ _id: string; [key: string]: string }> = [];
  const adapter: VectorStoreAdapter = {
    async describeIndex() {
      return { mode: 'integrated', textField: 'chunk_text' };
    },
    async fetchHashes() {
      return {};
    },
    async upsertDense() {
      throw new Error('Unexpected dense upsert');
    },
    async queryDense() {
      throw new Error('Unexpected dense query');
    },
    async upsertIntegrated(records) {
      upsertedRecords = records;
    },
    async searchIntegrated() {
      return [{ id: 'dummy-events', score: 0.91 }];
    },
  };

  const result = await retrieveCollegeContext({
    query: 'What college events are happening?',
    knowledgeContent: loaded.content,
    sourceName: DEFAULT_SOURCE_FILE,
    ai: dummyAi,
    config: { apiKey: 'test-key', indexName: 'integrated-idx', namespace: 'ns' },
    adapter,
  });

  assert.equal(result.source, 'pinecone');
  assert.ok(upsertedRecords.length >= 8);
  assert.ok(typeof upsertedRecords[0].chunk_text === 'string');
  assert.ok(result.citations.includes('Dummy events'));
  assert.ok(result.contextText.includes('Student Coding Meetup'));
});

test('supports Pinecone 2026 document-schema indexes with dense_vector fields', async () => {
  resetPineconeSyncCache();
  const loaded = loadCollegeKnowledge();
  assert.ok(loaded.content);

  let upsertedDocs: Array<{ _id: string; [key: string]: string | number[] }> = [];
  let searchedField = '';
  const adapter: VectorStoreAdapter = {
    async describeIndex() {
      return {
        mode: 'documents',
        searchKind: 'dense_vector',
        vectorField: 'embedding',
        dimension: 4,
      };
    },
    async fetchHashes() {
      return {};
    },
    async upsertDense() {
      throw new Error('Should not call vectors.upsert on document-schema index');
    },
    async queryDense() {
      throw new Error('Should not call vectors.query on document-schema index');
    },
    async upsertIntegrated() {
      throw new Error('Should not call upsertRecords on document-schema index');
    },
    async searchIntegrated() {
      throw new Error('Should not call searchRecords on document-schema index');
    },
    async upsertDocuments(docs) {
      upsertedDocs = docs;
    },
    async searchDocuments(params) {
      searchedField = `${params.searchKind}:${params.field}`;
      return [{ id: 'dummy-campus-services--library', score: 0.96 }];
    },
  };

  const result = await retrieveCollegeContext({
    query: 'Library ka time aur late fine kya hai?',
    knowledgeContent: loaded.content,
    sourceName: DEFAULT_SOURCE_FILE,
    ai: dummyAi,
    config: { apiKey: 'test-key', indexName: 'campusgenie', namespace: 'ns' },
    adapter,
    embedFn: async () => [0.2, 0.4, 0.6, 0.8],
  });

  assert.equal(result.source, 'pinecone');
  assert.equal(searchedField, 'dense_vector:embedding');
  assert.ok(upsertedDocs.length >= 8);
  assert.ok(Array.isArray(upsertedDocs[0].embedding));
  assert.ok(result.contextText.includes('Late return fine: Rs 5 per day'));
});

test('falls back cleanly to attached document retrieval when Pinecone is unconfigured or errors', async () => {
  resetPineconeSyncCache();
  const loaded = loadCollegeKnowledge();
  assert.ok(loaded.content);

  const unconfigured = await retrieveCollegeContext({
    query: 'BCA ke exams kab hain?',
    knowledgeContent: loaded.content,
    sourceName: DEFAULT_SOURCE_FILE,
    ai: dummyAi,
    config: null,
  });
  assert.equal(unconfigured.source, 'local');
  assert.ok(unconfigured.citations.some((c) => /exams/i.test(c)));

  const failingAdapter: VectorStoreAdapter = {
    async describeIndex() {
      throw new Error('Network error');
    },
    async fetchHashes() {
      return {};
    },
    async upsertDense() {},
    async queryDense() {
      return [];
    },
    async upsertIntegrated() {},
    async searchIntegrated() {
      return [];
    },
  };

  const errored = await retrieveCollegeContext({
    query: 'Library ka time kya hai?',
    knowledgeContent: loaded.content,
    sourceName: DEFAULT_SOURCE_FILE,
    ai: dummyAi,
    config: { apiKey: 'k', indexName: 'i', namespace: 'ns' },
    adapter: failingAdapter,
  });
  assert.equal(errored.source, 'local');
  assert.ok(errored.contextText.includes('8:00 AM to 8:00 PM'));
});
