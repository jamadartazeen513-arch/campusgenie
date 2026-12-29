export interface KnowledgeChunk {
  id: string;
  title: string;
  sectionTitle: string;
  content: string;
  keywords: string[];
}

export interface CollegeEvent {
  id: string;
  name: string;
  date: string;
  time: string;
  venue: string;
  extraDetail: string;
}

export interface CourseExamTopic {
  course: string;
  examDate: string;
  subject: string;
  topics: string;
}

export interface CollegeCatalog {
  courses: Array<{
    name: string;
    focusAreas: string;
    subjects: CourseExamTopic[];
  }>;
  events: CollegeEvent[];
}

const STOP_WORDS = new Set([
  'the',
  'is',
  'are',
  'a',
  'an',
  'of',
  'to',
  'for',
  'in',
  'on',
  'at',
  'and',
  'or',
  'what',
  'when',
  'where',
  'who',
  'how',
  'can',
  'you',
  'me',
  'my',
  'ka',
  'ki',
  'ke',
  'kya',
  'kab',
  'kaun',
  'hai',
  'hain',
  'se',
  'ko',
  'mein',
  'me',
  'mere',
  'mera',
  'meri',
  'batao',
  'please',
  'this',
  'that',
  'tell',
  'about',
  'with',
]);

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

/**
 * Splits the attached college markdown file into section/subsection RAG chunks
 * while preserving the parent ## sectionTitle for accurate Source citations.
 */
export function parseKnowledgeChunks(markdown: string): KnowledgeChunk[] {
  const sections = markdown.split(/\n(?=##\s+)/);
  const chunks: KnowledgeChunk[] = [];

  for (const section of sections) {
    const trimmed = section.trim();
    if (!trimmed.startsWith('## ')) continue;
    const firstNewline = trimmed.indexOf('\n');
    const sectionTitle = (
      firstNewline === -1 ? trimmed : trimmed.slice(0, firstNewline)
    )
      .replace(/^##\s+/, '')
      .trim();
    const content = firstNewline === -1 ? '' : trimmed.slice(firstNewline + 1).trim();

    if (
      /^(chatbot instructions|first message|study planner behavior|information not included)$/i.test(
        sectionTitle
      )
    ) {
      continue;
    }

    const parentId = sectionTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const hasSubsections = /\n###\s+/.test(`\n${content}`);

    if (!hasSubsections) {
      const keywords = Array.from(new Set(tokenize(`${sectionTitle} ${content}`)));
      chunks.push({
        id: parentId,
        title: sectionTitle,
        sectionTitle,
        content,
        keywords,
      });
      continue;
    }

    const subSections = content.split(/\n(?=###\s+)/);
    for (const sub of subSections) {
      const subTrimmed = sub.trim();
      if (!subTrimmed) continue;
      if (!subTrimmed.startsWith('### ')) {
        const keywords = Array.from(new Set(tokenize(`${sectionTitle} ${subTrimmed}`)));
        chunks.push({
          id: parentId,
          title: sectionTitle,
          sectionTitle,
          content: subTrimmed,
          keywords,
        });
        continue;
      }

      const subNewline = subTrimmed.indexOf('\n');
      const subTitle = (
        subNewline === -1 ? subTrimmed : subTrimmed.slice(0, subNewline)
      )
        .replace(/^###\s+/, '')
        .trim();
      const subBody = subNewline === -1 ? '' : subTrimmed.slice(subNewline + 1).trim();
      const fullTitle = `${sectionTitle} — ${subTitle}`;
      const subId = `${parentId}--${subTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      const keywords = Array.from(
        new Set(tokenize(`${sectionTitle} ${subTitle} ${subBody}`))
      );

      chunks.push({
        id: subId,
        title: fullTitle,
        sectionTitle,
        content: `### ${subTitle}\n${subBody}`.trim(),
        keywords,
      });
    }
  }

  return chunks;
}

/**
 * Formats retrieved knowledge chunks into a clean markdown context block
 * preserving parent section headings so Source citations stay exact.
 */
export function formatChunksAsContext(chunks: KnowledgeChunk[]): string {
  if (chunks.length === 0) return '';
  const grouped = new Map<string, string[]>();
  for (const chunk of chunks) {
    const key = chunk.sectionTitle || chunk.title;
    const existing = grouped.get(key) ?? [];
    existing.push(chunk.content);
    grouped.set(key, existing);
  }
  const blocks: string[] = [];
  for (const [sectionTitle, contents] of grouped.entries()) {
    blocks.push(`## ${sectionTitle}\n\n${contents.join('\n\n')}`);
  }
  return blocks.join('\n\n');
}

/**
 * Retrieves the top matching knowledge sections for RAG source citations.
 */
export function retrieveRelevantChunks(
  query: string,
  chunks: KnowledgeChunk[],
  topK = 3
): KnowledgeChunk[] {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return [];

  const scored = chunks
    .map((chunk) => {
      const titleLower = chunk.title.toLowerCase();
      const contentLower = chunk.content.toLowerCase();
      let score = 0;

      for (const token of queryTokens) {
        if (titleLower.includes(token)) score += 4;
        if (chunk.keywords.includes(token)) score += 2;
        else if (contentLower.includes(token)) score += 1;
      }

      // Friendly Hinglish / synonym boosts
      if (/\b(event|fest|meetup|workshop|talk|week)\b/i.test(query) && /events/i.test(chunk.title)) {
        score += 5;
      }
      if (/\b(exam|syllabus|subject|study|plan|topic|padh)\b/i.test(query) && /exams/i.test(chunk.title)) {
        score += 5;
      }
      if (/\b(library|hostel|bus|transport|warden|cabin|teacher|staff)\b/i.test(query) && /services/i.test(chunk.title)) {
        score += 5;
      }
      if (/\b(fee|fees|holiday|diwali|christmas|due|late)\b/i.test(query) && /academic/i.test(chunk.title)) {
        score += 5;
      }
      if (/\b(club|coding club|dance|sports|photography|business club)\b/i.test(query) && /clubs/i.test(chunk.title)) {
        score += 5;
      }
      if (/\b(class|timetable|monday|tuesday|wednesday|thursday|friday|saturday|room|lab)\b/i.test(query) && /timetable/i.test(chunk.title)) {
        score += 5;
      }
      if (/\b(principal|hours|timing|college|office)\b/i.test(query) && /profile/i.test(chunk.title)) {
        score += 4;
      }

      return { chunk, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, topK).map((entry) => entry.chunk);
}

function parseMarkdownTableRows(sectionContent: string): string[][] {
  const lines = sectionContent.split('\n').map((l) => l.trim());
  const rows: string[][] = [];
  let inTable = false;
  let skippedHeader = false;

  for (const line of lines) {
    if (line.startsWith('|') && line.endsWith('|')) {
      if (!inTable) {
        inTable = true;
        skippedHeader = false;
        continue;
      }
      if (!skippedHeader && /^\|(?:\s*:?-+:?\s*\|)+$/.test(line)) {
        skippedHeader = true;
        continue;
      }
      const cells = line
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      rows.push(cells);
    } else if (inTable) {
      break;
    }
  }

  return rows;
}

/**
 * Extracts structured events from the attached dummy college data file.
 * Used as the real data backing for both the Events tab and Gemini function calling.
 */
export function parseCollegeEvents(markdown: string): CollegeEvent[] {
  const chunks = parseKnowledgeChunks(markdown);
  const eventsChunk = chunks.find((c) => /^dummy events$/i.test(c.title));
  if (!eventsChunk) return [];

  return parseMarkdownTableRows(eventsChunk.content)
    .filter((cells) => cells.length >= 4)
    .map((cells) => ({
      id: cells[0].toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name: cells[0],
      date: cells[1],
      time: cells[2],
      venue: cells[3],
      extraDetail: cells[4] || '',
    }));
}

/**
 * Executes a filtered search over the events list for Gemini function calling.
 */
export function queryCampusEvents(
  events: CollegeEvent[],
  args?: { query?: string; program?: string }
): CollegeEvent[] {
  const q = args?.query?.trim().toLowerCase() || '';
  const prog = args?.program?.trim().toLowerCase() || '';

  return events.filter((ev) => {
    const haystack = `${ev.name} ${ev.date} ${ev.time} ${ev.venue} ${ev.extraDetail}`.toLowerCase();
    const matchesQuery =
      !q ||
      q === 'all' ||
      q === 'upcoming' ||
      q === 'this week' ||
      haystack.includes(q);
    const matchesProgram =
      !prog ||
      prog === 'all' ||
      ev.extraDetail.toLowerCase().includes('all sample programs') ||
      ev.extraDetail.toLowerCase().includes(prog);
    return matchesQuery && matchesProgram;
  });
}

/**
 * Extracts the structured catalog of courses, subjects, syllabus topics, and events
 * directly from the attached dummy college markdown file.
 */
export function parseCollegeCatalog(markdown: string): CollegeCatalog {
  const chunks = parseKnowledgeChunks(markdown);
  const courseChunk = chunks.find((c) => /^dummy course information$/i.test(c.title));
  const examChunk = chunks.find((c) => /^dummy exams/i.test(c.title));

  const courseFocusRows = courseChunk ? parseMarkdownTableRows(courseChunk.content) : [];
  const examRows = examChunk ? parseMarkdownTableRows(examChunk.content) : [];

  const examTopics: CourseExamTopic[] = examRows
    .filter((cells) => cells.length >= 4)
    .map((cells) => ({
      course: cells[0],
      examDate: cells[1],
      subject: cells[2],
      topics: cells[3],
    }));

  const courses = courseFocusRows
    .filter((cells) => cells.length >= 2)
    .map((cells) => ({
      name: cells[0],
      focusAreas: cells[1],
      subjects: examTopics.filter(
        (t) => t.course.toLowerCase() === cells[0].toLowerCase()
      ),
    }));

  return {
    courses,
    events: parseCollegeEvents(markdown),
  };
}

/**
 * Validates uploaded notice images before sending to Gemini multimodal API.
 */
export function validateImageUpload(
  mimeType: unknown,
  base64Data: unknown
): { ok: true; mimeType: string; data: string } | { ok: false; error: string } {
  const normalizedMime =
    typeof mimeType === 'string' && mimeType.trim().toLowerCase() === 'image/jpg'
      ? 'image/jpeg'
      : typeof mimeType === 'string'
      ? mimeType.trim().toLowerCase()
      : '';

  if (!normalizedMime || !ALLOWED_IMAGE_MIME_TYPES.has(normalizedMime)) {
    return {
      ok: false,
      error: 'Please upload a PNG, JPEG, or WebP image of the notice.',
    };
  }

  if (typeof base64Data !== 'string' || !base64Data.trim()) {
    return {
      ok: false,
      error: 'No image data was received. Please select an image and try again.',
    };
  }

  const cleaned = base64Data.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
  if (!/^[A-Za-z0-9+/=\s]+$/.test(cleaned)) {
    return {
      ok: false,
      error: 'Invalid image format. Please choose a different image file.',
    };
  }

  const decodedBytes = Math.floor((cleaned.replace(/\s+/g, '').length * 3) / 4);
  if (decodedBytes === 0) {
    return {
      ok: false,
      error: 'The selected image appears to be empty.',
    };
  }
  if (decodedBytes > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      error: 'Please upload an image smaller than 4 MB.',
    };
  }

  return {
    ok: true,
    mimeType: normalizedMime,
    data: cleaned.replace(/\s+/g, ''),
  };
}
