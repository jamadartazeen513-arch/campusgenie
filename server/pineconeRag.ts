import { createHash } from 'node:crypto';
import { Pinecone } from '@pinecone-database/pinecone';
import type { GoogleGenAI } from '@google/genai';
import {
  formatChunksAsContext,
  type KnowledgeChunk,
  parseKnowledgeChunks,
  retrieveRelevantChunks,
} from './rag';

export const DEFAULT_PINECONE_NAMESPACE = 'campusgenie-college-data';
export const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-001';
const DEFAULT_VECTOR_DIMENSION = 768;
const MAX_GEMINI_EMBEDDING_DIMENSION = 3072;

export interface PineconeConfig {
  apiKey: string;
  indexName: string;
  indexHost?: string;
  namespace: string;
}

export function parsePineconeIndexInput(raw: string): {
  indexName: string;
  indexHost?: string;
} {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(trimmed) || /\.pinecone\.io$/i.test(trimmed)) {
    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    try {
      const parsed = new URL(withProtocol);
      const firstLabel = parsed.hostname.split('.')[0] || '';
      // Pinecone hostnames use "<index-name>-<id>.svc.<region>.pinecone.io"
      const derivedName = firstLabel.replace(/-[a-z0-9]{6,10}$/i, '') || firstLabel;
      return {
        indexName: derivedName,
        indexHost: parsed.origin,
      };
    } catch {
      return { indexName: trimmed };
    }
  }
  return { indexName: trimmed };
}

export interface ChunkRecordMetadata {
  title: string;
  sectionTitle: string;
  content: string;
  sourceFile: string;
  sourceHash: string;
  [key: string]: string;
}

export interface IndexModeInfo {
  mode: 'dense' | 'integrated' | 'documents';
  dimension?: number;
  textField?: string;
  vectorField?: string;
  searchKind?: 'embed' | 'dense_vector' | 'text';
  host?: string;
}

export interface VectorStoreAdapter {
  describeIndex(): Promise<IndexModeInfo>;
  fetchHashes(ids: string[]): Promise<Record<string, string | undefined>>;
  upsertDense(
    records: Array<{
      id: string;
      values: number[];
      metadata: ChunkRecordMetadata;
    }>
  ): Promise<void>;
  queryDense(
    vector: number[],
    topK: number
  ): Promise<Array<{ id: string; score: number }>>;
  upsertIntegrated(
    records: Array<{
      _id: string;
      [key: string]: string;
    }>
  ): Promise<void>;
  searchIntegrated(
    query: string,
    topK: number
  ): Promise<Array<{ id: string; score: number }>>;
  upsertDocuments?(
    documents: Array<{
      _id: string;
      [key: string]: string | number[];
    }>
  ): Promise<void>;
  searchDocuments?(params: {
    searchKind: 'embed' | 'dense_vector' | 'text';
    field: string;
    query?: string;
    vector?: number[];
    topK: number;
  }): Promise<Array<{ id: string; score: number }>>;
}

export type EmbedTextFn = (params: {
  text: string;
  dimension: number;
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';
}) => Promise<number[]>;

export interface RetrievedCollegeContext {
  source: 'pinecone' | 'local';
  chunks: KnowledgeChunk[];
  citations: string[];
  contextText: string;
  indexedNow: boolean;
}

export interface PineconeStatusSummary {
  hasApiKey: boolean;
  hasIndexName: boolean;
  configured: boolean;
  connected: boolean;
  indexed: boolean;
  mode?: 'dense' | 'integrated' | 'documents';
  dimension?: number;
  chunkCount?: number;
  error?: string;
}

const verifiedSyncKeys = new Set<string>();
const inFlightSyncs = new Map<string, Promise<boolean>>();
let lastPineconeError: string | null = null;
let lastIndexMeta: {
  mode: 'dense' | 'integrated' | 'documents';
  dimension?: number;
  chunkCount?: number;
} | null = null;

function sanitizeErrorMessage(err: unknown, apiKey?: string): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown Pinecone error');
  if (apiKey && raw.includes(apiKey)) {
    return raw.split(apiKey).join('[REDACTED]');
  }
  return raw;
}

export function getPineconeConfig(
  env: Record<string, string | undefined> = process.env
): PineconeConfig | null {
  const apiKey = env.PINECONE_API_KEY?.trim() || '';
  const rawIndex = env.PINECONE_INDEX_NAME?.trim() || '';
  if (!apiKey || !rawIndex) {
    return null;
  }
  const { indexName, indexHost } = parsePineconeIndexInput(rawIndex);
  const namespace =
    env.PINECONE_NAMESPACE?.trim() || DEFAULT_PINECONE_NAMESPACE;
  return { apiKey, indexName, indexHost, namespace };
}

export function isPineconeConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return getPineconeConfig(env) !== null;
}

export function computeDocumentHash(sourceName: string, content: string): string {
  return createHash('sha256')
    .update(`${sourceName}\n${content}`, 'utf8')
    .digest('hex')
    .slice(0, 24);
}

export function resetPineconeSyncCache(): void {
  verifiedSyncKeys.clear();
  inFlightSyncs.clear();
  lastPineconeError = null;
  lastIndexMeta = null;
}

function buildChunkEmbeddingInput(chunk: KnowledgeChunk): string {
  return `${chunk.title}\nSection: ${chunk.sectionTitle}\n\n${chunk.content}`;
}

function createGeminiEmbedFn(ai: GoogleGenAI): EmbedTextFn {
  return async ({ text, dimension, taskType }) => {
    const safeDim = Math.min(
      Math.max(Math.trunc(dimension || DEFAULT_VECTOR_DIMENSION), 128),
      MAX_GEMINI_EMBEDDING_DIMENSION
    );
    const response = await ai.models.embedContent({
      model: GEMINI_EMBEDDING_MODEL,
      contents: text,
      config: {
        outputDimensionality: safeDim,
        taskType,
      },
    });
    const values = response.embeddings?.[0]?.values;
    if (!Array.isArray(values) || values.length === 0) {
      throw new Error('Gemini embedding API returned empty vector values.');
    }
    return values;
  };
}

function normalizeHostForCompare(host: string | undefined): string {
  if (!host) return '';
  return host
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

function createSdkVectorStoreAdapter(config: PineconeConfig): VectorStoreAdapter {
  const pc = new Pinecone({ apiKey: config.apiKey });

  let cachedModel: Awaited<ReturnType<typeof pc.indexes.describe>> | null = null;
  async function getModel() {
    if (cachedModel) return cachedModel;

    if (config.indexHost) {
      const targetHost = normalizeHostForCompare(config.indexHost);
      const list = await pc.indexes.list();
      const matched = (list.indexes ?? []).find(
        (idx) => normalizeHostForCompare(idx.host) === targetHost
      );
      if (matched) {
        cachedModel = matched;
        return cachedModel;
      }
    }

    cachedModel = await pc.indexes.describe(config.indexName);
    return cachedModel;
  }

  async function getNamespacedIndex() {
    const model = await getModel();
    return pc.index({
      name: model.name || config.indexName,
      host: model.host || config.indexHost,
      namespace: config.namespace,
    });
  }

  async function classifyModel(): Promise<IndexModeInfo> {
    const model = await getModel();
    const fields = model.schema?.fields ?? {};
    const fieldEntries = Object.entries(fields);
    const hasReservedVectorField = fieldEntries.some(
      ([name]) => name === '_values' || name === '_sparse_values'
    );

    let embedTextField: string | undefined;
    let embedDimension: number | undefined;
    let fullTextField: string | undefined;
    let customDenseField: string | undefined;
    let customDenseDimension: number | undefined;

    for (const [fieldName, field] of fieldEntries) {
      if (!field || !('type' in field)) continue;
      if (field.type === 'semantic_text') {
        embedTextField = embedTextField ?? fieldName;
      } else if (field.type === 'string') {
        if ('embed' in field && field.embed) {
          embedTextField = embedTextField ?? fieldName;
          embedDimension =
            typeof field.embed.dimension === 'number'
              ? field.embed.dimension
              : embedDimension;
        }
        if ('fullTextSearch' in field && field.fullTextSearch) {
          fullTextField = fullTextField ?? fieldName;
        }
      } else if (
        field.type === 'dense_vector' &&
        fieldName !== '_values' &&
        fieldName !== '_sparse_values'
      ) {
        customDenseField = customDenseField ?? fieldName;
        if (typeof field.dimension === 'number') {
          customDenseDimension = field.dimension;
        }
      }
    }

    // Legacy integrated inference (no schema-based document fields)
    if (model.embed?.fieldMap?.text && fieldEntries.length === 0) {
      return {
        mode: 'integrated',
        textField: model.embed.fieldMap.text,
        dimension: model.embed.dimension,
        host: model.host,
      };
    }

    // Document-schema index (Pinecone 2026-07+ documents API)
    const isDocumentSchemaIndex =
      fieldEntries.length > 0 && !hasReservedVectorField;
    if (isDocumentSchemaIndex) {
      if (embedTextField) {
        return {
          mode: 'documents',
          searchKind: 'embed',
          textField: embedTextField,
          vectorField: customDenseField,
          dimension: embedDimension ?? customDenseDimension,
          host: model.host,
        };
      }
      if (customDenseField) {
        return {
          mode: 'documents',
          searchKind: 'dense_vector',
          vectorField: customDenseField,
          textField: fullTextField,
          dimension: customDenseDimension ?? DEFAULT_VECTOR_DIMENSION,
          host: model.host,
        };
      }
      return {
        mode: 'documents',
        searchKind: 'text',
        textField: fullTextField || 'content',
        host: model.host,
      };
    }

    return {
      mode: 'dense',
      dimension: model.dimension ?? customDenseDimension ?? DEFAULT_VECTOR_DIMENSION,
      host: model.host,
    };
  }

  return {
    describeIndex: classifyModel,

    async fetchHashes(ids: string[]) {
      const index = await getNamespacedIndex();
      const out: Record<string, string | undefined> = {};
      if (ids.length === 0) return out;
      const modeInfo = await classifyModel();
      if (modeInfo.mode === 'documents') {
        const fetched = await index.documents.fetch({ ids });
        for (const id of ids) {
          const doc = fetched.documents?.[id];
          out[id] = typeof doc?.sourceHash === 'string' ? doc.sourceHash : undefined;
        }
        return out;
      }
      const fetched = await index.fetch({ ids });
      for (const id of ids) {
        const meta = fetched.records?.[id]?.metadata;
        out[id] = typeof meta?.sourceHash === 'string' ? meta.sourceHash : undefined;
      }
      return out;
    },

    async upsertDense(records) {
      const index = await getNamespacedIndex();
      await index.upsert({ records });
    },

    async queryDense(vector, topK) {
      const index = await getNamespacedIndex();
      const res = await index.query({
        vector,
        topK,
        includeMetadata: true,
      });
      return (res.matches ?? []).map((m) => ({
        id: m.id,
        score: typeof m.score === 'number' ? m.score : 0,
      }));
    },

    async upsertIntegrated(records) {
      const index = await getNamespacedIndex();
      await index.upsertRecords({ records });
    },

    async searchIntegrated(query, topK) {
      const index = await getNamespacedIndex();
      const res = await index.searchRecords({
        query: {
          inputs: { text: query },
          topK,
        },
        fields: ['title', 'sectionTitle', 'sourceHash'],
      });
      return (res.result?.hits ?? []).map((hit) => ({
        id: hit._id,
        score: typeof hit._score === 'number' ? hit._score : 0,
      }));
    },

    async upsertDocuments(documents) {
      const index = await getNamespacedIndex();
      await index.documents.upsert({ documents });
    },

    async searchDocuments({ searchKind, field, query, vector, topK }) {
      const index = await getNamespacedIndex();
      const clause =
        searchKind === 'dense_vector'
          ? { type: 'dense_vector', field, values: vector }
          : { type: searchKind, field, query };
      const res = await index.documents.search({
        scoreBy: [clause],
        topK,
        includeFields: ['title', 'sectionTitle', 'sourceHash'],
      });
      return (res.matches ?? []).map((m) => ({
        id: m._id,
        score: typeof m._score === 'number' ? m._score : 0,
      }));
    },
  };
}

/**
 * Ensures the attached college document chunks are indexed in Pinecone.
 * Uses a SHA-256 content hash so unchanged documents are not re-embedded on every call.
 */
export async function ensureCollegeKnowledgeIndexed(params: {
  knowledgeContent: string;
  sourceName: string;
  ai: GoogleGenAI;
  config?: PineconeConfig | null;
  adapter?: VectorStoreAdapter;
  embedFn?: EmbedTextFn;
}): Promise<{
  indexed: boolean;
  updated: boolean;
  mode?: 'dense' | 'integrated' | 'documents';
  dimension?: number;
  chunkCount?: number;
}> {
  const config = params.config ?? getPineconeConfig();
  if (!config && !params.adapter) {
    return { indexed: false, updated: false };
  }

  const chunks = parseKnowledgeChunks(params.knowledgeContent);
  if (chunks.length === 0) {
    return { indexed: false, updated: false };
  }

  const sourceHash = computeDocumentHash(params.sourceName, params.knowledgeContent);
  const syncKey = `${config?.indexName ?? 'custom'}:${config?.namespace ?? DEFAULT_PINECONE_NAMESPACE}:${sourceHash}`;

  if (verifiedSyncKeys.has(syncKey)) {
    return {
      indexed: true,
      updated: false,
      mode: lastIndexMeta?.mode,
      dimension: lastIndexMeta?.dimension,
      chunkCount: lastIndexMeta?.chunkCount ?? chunks.length,
    };
  }

  const existingPromise = inFlightSyncs.get(syncKey);
  if (existingPromise) {
    const updated = await existingPromise;
    return {
      indexed: true,
      updated,
      mode: lastIndexMeta?.mode,
      dimension: lastIndexMeta?.dimension,
      chunkCount: lastIndexMeta?.chunkCount ?? chunks.length,
    };
  }

  const syncTask = (async () => {
    const adapter = params.adapter ?? createSdkVectorStoreAdapter(config!);
    const embedFn = params.embedFn ?? createGeminiEmbedFn(params.ai);
    const indexMeta = await adapter.describeIndex();
    lastIndexMeta = {
      mode: indexMeta.mode,
      dimension: indexMeta.dimension,
      chunkCount: chunks.length,
    };
    const chunkIds = chunks.map((c) => c.id);

    if (indexMeta.mode === 'dense') {
      const existingHashes: Record<string, string | undefined> = await adapter
        .fetchHashes(chunkIds)
        .catch((): Record<string, string | undefined> => ({}));
      const allCurrent = chunkIds.every((id) => existingHashes[id] === sourceHash);
      if (allCurrent) {
        verifiedSyncKeys.add(syncKey);
        lastPineconeError = null;
        return false;
      }

      const dimension = indexMeta.dimension || DEFAULT_VECTOR_DIMENSION;
      const records = await Promise.all(
        chunks.map(async (chunk) => ({
          id: chunk.id,
          values: await embedFn({
            text: buildChunkEmbeddingInput(chunk),
            dimension,
            taskType: 'RETRIEVAL_DOCUMENT',
          }),
          metadata: {
            title: chunk.title,
            sectionTitle: chunk.sectionTitle,
            content: chunk.content.slice(0, 8000),
            sourceFile: params.sourceName,
            sourceHash,
          },
        }))
      );

      await adapter.upsertDense(records);
      verifiedSyncKeys.add(syncKey);
      lastPineconeError = null;
      return true;
    }

    if (indexMeta.mode === 'documents' && adapter.upsertDocuments) {
      const existingHashes: Record<string, string | undefined> = await adapter
        .fetchHashes(chunkIds)
        .catch((): Record<string, string | undefined> => ({}));
      const allCurrent = chunkIds.every((id) => existingHashes[id] === sourceHash);
      if (allCurrent) {
        verifiedSyncKeys.add(syncKey);
        lastPineconeError = null;
        return false;
      }

      const textField = indexMeta.textField;
      const vectorField = indexMeta.vectorField;
      const dimension = indexMeta.dimension || DEFAULT_VECTOR_DIMENSION;

      const documents = await Promise.all(
        chunks.map(async (chunk) => {
          const doc: { _id: string; [key: string]: string | number[] } = {
            _id: chunk.id,
            title: chunk.title,
            sectionTitle: chunk.sectionTitle,
            content: chunk.content.slice(0, 8000),
            sourceFile: params.sourceName,
            sourceHash,
          };
          if (textField) {
            doc[textField] = buildChunkEmbeddingInput(chunk);
          }
          if (vectorField && indexMeta.searchKind === 'dense_vector') {
            doc[vectorField] = await embedFn({
              text: buildChunkEmbeddingInput(chunk),
              dimension,
              taskType: 'RETRIEVAL_DOCUMENT',
            });
          }
          return doc;
        })
      );
      await adapter.upsertDocuments(documents);
      verifiedSyncKeys.add(syncKey);
      lastPineconeError = null;
      return true;
    }

    const textField = indexMeta.textField || 'chunk_text';
    const records = chunks.map((chunk) => ({
      _id: chunk.id,
      [textField]: buildChunkEmbeddingInput(chunk),
      title: chunk.title,
      sectionTitle: chunk.sectionTitle,
      sourceFile: params.sourceName,
      sourceHash,
    }));
    await adapter.upsertIntegrated(records);
    verifiedSyncKeys.add(syncKey);
    lastPineconeError = null;
    return true;
  })();

  inFlightSyncs.set(syncKey, syncTask);
  try {
    const updated = await syncTask;
    return {
      indexed: true,
      updated,
      mode: lastIndexMeta?.mode,
      dimension: lastIndexMeta?.dimension,
      chunkCount: lastIndexMeta?.chunkCount ?? chunks.length,
    };
  } catch (err) {
    lastPineconeError = sanitizeErrorMessage(err, config?.apiKey);
    throw err;
  } finally {
    inFlightSyncs.delete(syncKey);
  }
}

/**
 * Verifies Pinecone configuration, live index connectivity, and document indexing
 * without exposing API key secrets.
 */
export async function verifyPineconeConnection(params: {
  knowledgeContent: string;
  sourceName: string;
  ai: GoogleGenAI | null;
  env?: Record<string, string | undefined>;
}): Promise<PineconeStatusSummary> {
  const env = params.env ?? process.env;
  const hasApiKey = Boolean(env.PINECONE_API_KEY?.trim());
  const hasIndexName = Boolean(env.PINECONE_INDEX_NAME?.trim());
  const config = getPineconeConfig(env);

  if (!config) {
    return {
      hasApiKey,
      hasIndexName,
      configured: false,
      connected: false,
      indexed: false,
      error: 'PINECONE_API_KEY or PINECONE_INDEX_NAME is not configured.',
    };
  }

  if (!params.ai) {
    return {
      hasApiKey,
      hasIndexName,
      configured: true,
      connected: false,
      indexed: false,
      error: 'GEMINI_API_KEY is required to embed documents for Pinecone.',
    };
  }

  try {
    const sync = await ensureCollegeKnowledgeIndexed({
      knowledgeContent: params.knowledgeContent,
      sourceName: params.sourceName,
      ai: params.ai,
      config,
    });
    return {
      hasApiKey,
      hasIndexName,
      configured: true,
      connected: sync.indexed,
      indexed: sync.indexed,
      mode: sync.mode,
      dimension: sync.dimension,
      chunkCount: sync.chunkCount,
    };
  } catch (err) {
    const sanitized = sanitizeErrorMessage(err, config.apiKey);
    lastPineconeError = sanitized;
    return {
      hasApiKey,
      hasIndexName,
      configured: true,
      connected: false,
      indexed: false,
      error: sanitized,
    };
  }
}

export function getLastPineconeError(): string | null {
  return lastPineconeError;
}

/**
 * Retrieves relevant college document chunks from Pinecone (with automatic indexing)
 * and builds the strict document-grounded context for the prompt.
 */
export async function retrieveCollegeContext(params: {
  query: string;
  knowledgeContent: string;
  sourceName: string;
  ai: GoogleGenAI | null;
  topK?: number;
  priorContextQuery?: string;
  config?: PineconeConfig | null;
  adapter?: VectorStoreAdapter;
  embedFn?: EmbedTextFn;
}): Promise<RetrievedCollegeContext> {
  const topK = params.topK ?? 5;
  const allChunks = parseKnowledgeChunks(params.knowledgeContent);
  const chunkById = new Map(allChunks.map((c) => [c.id, c]));
  const retrievalQuery = params.priorContextQuery
    ? `${params.priorContextQuery}\n${params.query}`.trim()
    : params.query;

  const config = params.config ?? getPineconeConfig();
  const canUsePinecone = Boolean((config || params.adapter) && params.ai);

  if (canUsePinecone) {
    try {
      const adapter = params.adapter ?? createSdkVectorStoreAdapter(config!);
      const embedFn = params.embedFn ?? createGeminiEmbedFn(params.ai!);
      const syncResult = await ensureCollegeKnowledgeIndexed({
        knowledgeContent: params.knowledgeContent,
        sourceName: params.sourceName,
        ai: params.ai!,
        config,
        adapter,
        embedFn,
      });

      const indexMeta = await adapter.describeIndex();
      let matches: Array<{ id: string; score: number }> = [];

      if (indexMeta.mode === 'dense') {
        const dimension = indexMeta.dimension || DEFAULT_VECTOR_DIMENSION;
        const queryVector = await embedFn({
          text: retrievalQuery,
          dimension,
          taskType: 'RETRIEVAL_QUERY',
        });
        matches = await adapter.queryDense(queryVector, topK);
      } else if (indexMeta.mode === 'documents' && adapter.searchDocuments) {
        const searchKind = indexMeta.searchKind || 'embed';
        if (searchKind === 'dense_vector') {
          const dimension = indexMeta.dimension || DEFAULT_VECTOR_DIMENSION;
          const queryVector = await embedFn({
            text: retrievalQuery,
            dimension,
            taskType: 'RETRIEVAL_QUERY',
          });
          matches = await adapter.searchDocuments({
            searchKind: 'dense_vector',
            field: indexMeta.vectorField || 'embedding',
            vector: queryVector,
            topK,
          });
        } else {
          matches = await adapter.searchDocuments({
            searchKind,
            field: indexMeta.textField || 'chunk_text',
            query: retrievalQuery,
            topK,
          });
        }
      } else {
        matches = await adapter.searchIntegrated(retrievalQuery, topK);
      }

      const retrievedChunks: KnowledgeChunk[] = [];
      const seenIds = new Set<string>();
      for (const match of matches) {
        const canonical = chunkById.get(match.id);
        if (canonical && !seenIds.has(canonical.id)) {
          seenIds.add(canonical.id);
          retrievedChunks.push(canonical);
        }
      }

      if (retrievedChunks.length > 0) {
        lastPineconeError = null;
        const citations = Array.from(
          new Set(retrievedChunks.map((c) => c.sectionTitle))
        ).slice(0, 3);
        return {
          source: 'pinecone',
          chunks: retrievedChunks,
          citations,
          contextText: formatChunksAsContext(retrievedChunks),
          indexedNow: syncResult.updated,
        };
      }
    } catch (err) {
      const msg = sanitizeErrorMessage(err, config?.apiKey);
      lastPineconeError = msg;
      console.warn(`Pinecone RAG unavailable (${msg}); using attached document fallback.`);
    }
  }

  const localHits = retrieveRelevantChunks(retrievalQuery, allChunks, topK);
  const citations = Array.from(new Set(localHits.map((c) => c.sectionTitle))).slice(0, 3);
  return {
    source: 'local',
    chunks: localHits,
    citations,
    contextText:
      localHits.length > 0
        ? formatChunksAsContext(localHits)
        : params.knowledgeContent,
    indexedNow: false,
  };
}
