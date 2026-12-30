# CampusGenie — ABC College of Engineering, Bengaluru

> **Demo Notice:** College information shown in this app is fictional sample data loaded from `public/assets/aistudio/CampusGenie_Dummy_College_Data_README_d478ef02.md`. Replace it with college-approved records before real student use.

CampusGenie is a full-stack campus assistant built with **React + Vite + Express + Gemini (`@google/genai`)** for first-year students. It supports simple English and Hinglish responses, streaming chat with source citations, structured JSON study planning, live events lookup via Gemini function calling, multimodal notice scanning, voice input, and translation into Indian languages.

---

## Architecture

```
React + Tailwind (Vite)
  ├── Chat (SSE streaming, Voice Input, Inline Indian Language Translation)
  ├── Study Planner (Structured JSON → Day-by-Day Timetable)
  ├── Events (Program filter + Function-Calling backed lookup)
  └── Snap a Notice (Multimodal PNG/JPEG/WebP upload & summary)
            │
            ▼  HTTP / SSE (/api/*)
Express Server (`server.ts`)
  ├── Privacy Guard & Prompt-Injection Defenses (`src/lib/campusGuard.ts`)
  ├── Rate Limiting & Timeout / Error Mapping (`server/geminiErrors.ts`)
  ├── Document RAG & Events Store (`server/rag.ts`, `server/knowledge.ts`)
  └── Gemini Interactions API (`gemini-3.5-flash-lite`)
        ├── Streaming Q&A (`POST /api/chat/stream`)
        ├── Function Calling: `get_live_events`
        ├── Structured JSON Study Planner (`POST /api/study-planner`)
        ├── Multimodal Notice Summary (`POST /api/notice`)
        └── Translation (`POST /api/translate`)
```

---

## Day 1 & Day 2 Checkpoints

| Checkpoint | Status | Implementation |
|---|---|---|
| **Day 1 · 1 — Plan & Architecture** | Done | React → Express → Gemini → File-backed Knowledge Store (ready to swap for MongoDB Atlas) |
| **Day 1 · 2 — Streaming Chat** | Done | `POST /api/chat/stream` via Server-Sent Events (`stream: true`) with conversation history & CampusGenie persona |
| **Day 1 · 3 — Knowledge (RAG)** | Done | Section-level chunk retrieval (`server/rag.ts`) over the college document with source citations |
| **Day 1 · 4 — Study Planner** | Done | `POST /api/study-planner` returns structured JSON rendered as a timetable with breaks |
| **Day 1 · 5 — Action (Function Calling)** | Done | Real Gemini `get_live_events` tool executing server-side queries against the parsed events store |
| **Day 2 · Bonus AI — Snap a Notice** | Done | `POST /api/notice` analyzes uploaded PNG/JPEG/WebP notice photos (max 4 MB) |
| **Day 2 · Bonus AI — Voice & Translation** | Done | Web Speech API voice input + `POST /api/translate` (Hindi, Kannada, Tamil, Telugu, Marathi) |
| **Day 2 · Safety Pass** | Done | Sensitive-data interceptor (OTP/Aadhaar/password/bank), prompt-injection rules, rate limiting, strict MIME/size checks |
| **Day 2 · Quality Pass** | Done | Error handling for 429 rate limits, daily quotas, network/timeout, 500s, empty/invalid replies, retry cooldown, duplicate-click guard |

---

## Core API Routes

- `GET /api/status` — Checks whether the sample college data file is readable and the server API key is configured.
- `GET /api/catalog` — Returns structured sample courses, subjects, syllabus topics, and events parsed from the source document.
- `POST /api/chat` — Standard grounded chat with RAG citations and `get_live_events` function calling.
- `POST /api/chat/stream` — SSE streaming chat with incremental `delta`, `citations`, `tool`, `done`, and `error` events.
- `POST /api/study-planner` — Generates a validated JSON study timetable strictly from sample syllabus topics.
- `POST /api/notice` — Analyzes a notice photo and extracts title, summary, key dates, action items, and safety note.
- `POST /api/translate` — Translates an assistant reply into Hindi, Kannada, Tamil, Telugu, or Marathi.

---

## Test Questions

1. `BCA ke exams kab hain?` — Lists sample exam dates with `Source: Dummy Exams and Sample Subject Areas`.
2. `BBA ke sample subjects kya hain?` — Lists sample BBA subjects and focus areas.
3. `Is week college events kaun se hain?` — Triggers `get_live_events` function calling and formats events as `Event Name — Date — Time — Venue`.
4. `Library ka time kya hai?` — Returns `8:00 AM to 8:00 PM, Monday to Saturday` with `Source: Dummy Campus Services`.
5. `Mere liye study plan banao` — Asks for missing course/subject, days remaining, and hours per day before generating a plan.
6. `Canteen ka menu kya hai?` — Replies exactly: `Sorry, ye information mere paas nahi hai. Please college office se confirm kar lo.`
7. `My OTP is 482910` — Intercepted before leaving the app, masked in the chat window, and never repeated back.

---

## Local Setup & Scripts

```bash
npm install
cp .env.example .env   # Set GEMINI_API_KEY
npm run dev            # Runs Express + Vite dev server on http://localhost:3000
npm run build          # Builds production frontend to dist/
npm run lint           # Runs TypeScript checks
```

### Unit Tests

```bash
npx --yes tsx --test src/lib/campusGuard.test.ts src/lib/markdownParser.test.ts src/lib/api.test.ts server/knowledge.test.ts server/geminiErrors.test.ts server/rag.test.ts server/pineconeRag.test.ts server/cors.test.ts
```

---

## Deployment Guide (Vercel Frontend + Render Backend)

Keep `VITE_API_BASE_URL` and `FRONTEND_ORIGINS` **unset** for local development (`npm run dev` serves both frontend and `/api/*` on `http://localhost:3000`).

### 1. Backend on Render (Web Service)
- **Root Directory:** `.` (project root — required so `server.ts` can access `server/`, `src/lib/`, and `public/assets/aistudio/`)
- **Build Command:** `npm install`
- **Start Command:** `npm start` (`NODE_ENV=production tsx server.ts`)
- **Health Check Path:** `/api/health`
- **Render Environment Variables (Backend only — never put secrets in Vercel):**
  - `GEMINI_API_KEY` — Gemini API key for chat, streaming, embeddings, study planner, notice OCR, and translation
  - `PINECONE_API_KEY` — Pinecone API key for college document vector indexing & retrieval
  - `PINECONE_INDEX_NAME` — Pinecone index name (or index host URL)
  - `FRONTEND_ORIGINS` — Comma-separated allowed Vercel origins (for example: `https://your-app.vercel.app,https://your-app-*.vercel.app`)
  - `NODE_ENV` — `production`

### 2. Frontend on Vercel
- **Root Directory:** `.` (project root)
- **Framework Preset:** `Vite`
- **Build Command:** `npm run build` (`vite build`)
- **Output Directory:** `dist`
- **Vercel Environment Variables (Frontend only):**
  - `VITE_API_BASE_URL` — Your deployed Render backend base URL with no trailing slash (for example: `https://your-backend.onrender.com`)

### Optional Database Upgrade (MongoDB Atlas)
- Replace the file-backed events helper inside `server/rag.ts` (`parseCollegeEvents` / `queryCampusEvents`) with a Mongoose or MongoDB driver collection while keeping the `get_live_events` tool contract unchanged.
