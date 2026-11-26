# Hyundai Automotive Assistant

An AI automotive consultant for Hyundai cars, built on **retrieval-augmented generation (RAG)**. Upload official Hyundai PDF brochures, then ask questions in plain language: feature lists, model comparisons, variant breakdowns and recommendations. Every answer comes **only from the uploaded brochures** and cites the brochure page each fact came from. When the brochures don't cover something, the assistant says so instead of guessing.

| | |
|---|---|
| **Live app** | _Add your Vercel URL here_ |
| **Demo video** | _Add your video link here_ |
| **Demo login** | Click **Use demo account** on the sign-in page |

> Independent project. Not affiliated with or endorsed by Hyundai Motor Company.

---

## Contents

- [Features](#features)
- [What you can ask](#what-you-can-ask)
- [Tech stack](#tech-stack)
- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [Database](#database)
- [Run it locally](#run-it-locally)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Email verification setup](#email-verification-setup)
- [Deploy to Vercel](#deploy-to-vercel)
- [Limitations and notes](#limitations-and-notes)

---

## Features

**Authentication**
- Email and password sign-up and sign-in (Supabase Auth). Sign-up verifies the email address with an **emailed code** (8 digits by default): the user enters it on the next screen and the account is created and signed in. There's a 60-second resend timer, and unverified accounts get a fresh code at login.
- Every page and API route requires a signed-in user. A signed-out visitor is redirected to the login page, and signed-out API calls get a `401`.
- An optional demo account for reviewers, filled in by one click on the sign-in page.

**Brochure management**
- Upload one or several PDF brochures (up to 50 MB each). Files go straight from the browser to Supabase Storage, with a progress bar.
- The library shows each brochure's name, vehicle model, upload date and live processing status (*Queued → Processing x/y pages → Ready* or *Failed* with the reason).
- Brochures are processed and indexed automatically in the background. You can open the original PDF, change the detected model, retry a failed brochure, or delete one (the uploader only).
- The library is shared by all signed-in users, so anyone can chat as soon as they sign up.

**AI chat**
- A streaming chat with saved conversation history, a sidebar of past conversations, and a mobile drawer.
- Answers are formatted as markdown: headings, bullet lists and comparison tables.
- Inline citation badges and a **Sources** list link to the exact page of the PDF.
- Off-topic questions (for example "What is the weather today?") are politely declined.

**Agent capabilities**
- Feature lists for a model (for example the Alcazar).
- Comparisons between models (Alcazar vs Creta) across engine, safety, comfort, technology and performance or dimensions.
- Comparisons across one model's variants (for example Alcazar Executive, Prestige, Platinum and Signature).
- Recommendations matched to the customer's needs (for example i20 or Aura for city driving with a family of four), including trade-offs and what to check at the dealership.
- It states clearly when the brochures don't support an answer, and never invents specifications.

---

## What you can ask

| You ask | You get |
|---|---|
| "List the key features of the Hyundai Alcazar." | Features grouped into engine, safety, comfort, technology and dimensions, each fact cited. |
| "Compare the Alcazar and the Creta on engine, safety, comfort, technology and performance." | A side-by-side table, key differences, and who each car suits. |
| "Compare the Alcazar variants. What does each variant add?" | A variant table using the brochure's own variant names, plus what each step up adds. |
| "Mostly city driving, family of four, want an automatic. i20 or Aura?" | A recommendation with reasons, trade-offs and things to verify at the dealership. |
| "What is the ex-showroom price of the Alcazar diesel?" | *"The uploaded brochures don't mention…"*, with no invented numbers. |
| "Which of those two has the bigger boot?" (follow-up) | Uses the models from earlier in the conversation. |

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend and backend | [Next.js 16](https://nextjs.org) (App Router, Route Handlers, Server Actions), React 19, TypeScript |
| UI | Tailwind CSS 4, shadcn/ui (Base UI), lucide icons, react-markdown with GFM tables |
| Authentication | Supabase Auth with `@supabase/ssr` cookie sessions |
| Database | Supabase Postgres with **pgvector** and Row Level Security |
| File storage | Supabase Storage (private `brochures` bucket) |
| AI: page reading and answers | Google Gemini (`gemini-3.8-flash`, with automatic fallback models) via `@google/genai` |
| AI: embeddings | Gemini `gemini-embedding-2` (1024 dimensions) |
| PDF handling | `pdf-lib` (page splitting), `unpdf` (text fallback) |
| Hosting | Vercel |

---

## How it works

### 1. Brochure ingestion

```mermaid
flowchart LR
    A[Browser] -- PDF upload --> B[(Supabase Storage)]
    A -- register + start --> C["/api/documents/:id/process"]
    C --> D[Split into page batches<br/>pdf-lib]
    D --> E[Gemini reads the pages<br/>text + spec tables to markdown]
    E --> F[Chunk by section<br/>context line + table headers]
    F --> G[Gemini embeddings<br/>1024-dim]
    G --> H[(Postgres + pgvector<br/>document_chunks)]
```

- **The pages are read, not just their text.** Brochures are mostly images and spec tables, so each batch of pages is sent to Gemini as a PDF and transcribed into faithful markdown. Variant tables become real markdown tables, availability symbols (●/○/–) become Yes, Optional and No, and footnotes are kept. If the AI fails on a page, that page falls back to plain extracted text.
- **Self-describing chunks.** Each chunk starts with a context line such as `Hyundai Alcazar — Safety (brochure page 7)`. Long tables are split by rows, with the header row repeated on every piece.
- **The model is detected automatically** from the file name, the title or the pages themselves, and can be corrected in the UI.
- **Built for serverless limits.** Processing runs after the HTTP response (`after()`), in time-boxed rounds. When the time budget runs out, the run schedules its own continuation with an HMAC-signed request. A database lease stops two workers processing the same brochure, and the library page restarts processing that has stalled.

### 2. Answering a question

```mermaid
flowchart LR
    Q[Question] --> P[Planner<br/>models + intent + follow-ups]
    P --> R["Retrieval<br/>per model × per topic<br/>hybrid search (vector + keyword)"]
    R --> G["Grounded prompt<br/>numbered excerpts [S1]…[Sn]"]
    G --> L[Gemini streaming answer]
    L --> U[Chat UI<br/>markdown, tables, citations]
```

1. **Plan.** Detect which models are mentioned (resolving follow-ups like "those two" from earlier turns) and the request type: feature list, comparison, variants, recommendation or general.
2. **Retrieve fairly.** For comparisons and recommendations, search **each model separately and per topic** (engine, safety, comfort, technology, dimensions), so every car gets balanced evidence. Search is **hybrid**: pgvector cosine similarity plus Postgres full-text search, merged with Reciprocal Rank Fusion, which catches exact terms like "1.5 l Turbo GDi" or "6 airbags". All query embeddings are made in a single request.
3. **Ground.** The retrieved passages are numbered `[S1]…[Sn]` and sent with strict rules: answer only from them, cite every fact, write "Not in brochure" in tables when data is missing, and use a set layout for each request type.
4. **Stream and cite.** The answer streams to the browser. Citation badges link to the brochure PDF at the cited page, and only the sources actually cited are saved with the message.

**Resilience on the free tier.** If a Gemini model is overloaded, slow, or out of its daily quota, the app automatically tries the next model in the list and remembers which models are unhealthy for a few minutes, so later questions go straight to one that works.

---

## Project structure

```
hyundai-assistant/
├── src/
│   ├── app/
│   │   ├── page.tsx                  # Public landing page
│   │   ├── (auth)/                   # Login, sign-up, auth server actions
│   │   ├── (app)/                    # Signed-in area (shared header)
│   │   │   ├── chat/                 # Chat UI, conversation sidebar, markdown + citations
│   │   │   └── documents/            # Brochure library, upload dialog
│   │   └── api/
│   │       ├── chat/                 # Streaming RAG answers (NDJSON)
│   │       ├── conversations/[id]/   # Rename / delete a conversation
│   │       └── documents/            # Register, list, edit, delete, open PDF, process, retry
│   ├── components/                   # Brand, landing page, shadcn/ui components
│   ├── lib/
│   │   ├── ai/                       # Gemini client, model fallback, embeddings
│   │   ├── rag/                      # extract → chunk → process; retrieve → prompt
│   │   ├── supabase/                 # Browser, server, admin and proxy clients
│   │   ├── vehicles.ts               # Hyundai line-up and model detection
│   │   └── env.ts                    # Validated environment variables
│   └── proxy.ts                      # Session refresh + route protection
├── supabase/migrations/              # Database schema (tables, RLS, search function, storage)
├── scripts/                          # db:migrate, verify:setup, demo:user
├── docs/                             # Sample Hyundai brochures for testing uploads
└── .env.example                      # Every environment variable, documented
```

---

## Database

The schema lives in [`hyundai-assistant/supabase/migrations`](hyundai-assistant/supabase/migrations).

| Table | Purpose | Access (Row Level Security) |
|---|---|---|
| `documents` | One row per brochure: title, file, model, status, progress | All signed-in users can read; only the uploader can edit or delete |
| `document_chunks` | Indexed passages: page, section, content, `vector(1024)` embedding, full-text index | All signed-in users can read; only the server processor writes |
| `conversations` | Chat conversations | Owner only |
| `messages` | Chat messages, with the sources cited in each answer | Owner only |
| Storage `brochures` | The PDF files (private, PDF only, 50 MB limit) | Each user uploads into their own folder |

Search goes through `match_document_chunks(...)`, a `SECURITY INVOKER` SQL function that combines HNSW vector search and full-text search, with an optional per-model filter.

---

## Run it locally

### Prerequisites

- **Node.js 20.9 or newer** (developed on Node 24) and npm
- A free **[Supabase](https://supabase.com)** project
- A **Google Gemini API key** from [Google AI Studio](https://aistudio.google.com/apikey)

### 1. Clone and install

```bash
git clone https://github.com/telugujayaprakash/hyundai-app.git
```

```bash
cd hyundai-app/hyundai-assistant
```

```bash
npm install
```

### 2. Configure the environment

```bash
cp .env.example .env.local
```

Fill in `.env.local`. See [Environment variables](#environment-variables) for where each value comes from.

### 3. Create the database

The migration script creates every table, security policy, the search function and the storage bucket. It needs `SUPABASE_DB_URL` (and optionally `SUPABASE_DB_PASSWORD`) in `.env.local`.

```bash
npm run db:migrate
```

Then check that everything is in place:

```bash
npm run verify:setup
```

> Prefer the dashboard? Paste each file from `supabase/migrations/` into **Supabase → SQL Editor** and run them in order.

### 4. (Optional) Create the demo account

This creates a confirmed demo user and writes its email and password into `.env.local`. They power the **Use demo account** button.

```bash
npm run demo:user
```

### 5. Start the app

```bash
npm run dev
```

Open **http://localhost:3000**, create an account (or use the demo account), and then:

1. Go to **Brochures** and upload a PDF. Samples are in `hyundai-assistant/docs/`.
2. Wait until the status shows **Ready**.
3. Go to **Chat** and ask a question, or click one of the suggestions.

### Production build

```bash
npm run build
```

```bash
npm start
```

---

## Environment variables

Every variable is also documented in [`hyundai-assistant/.env.example`](hyundai-assistant/.env.example).

| Variable | Required | Where to find it |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase → Project Settings → API (`https://<ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Supabase → Project Settings → API Keys (`sb_publishable_…`) |
| `SUPABASE_SECRET_KEY` | Yes | Supabase → Project Settings → API Keys (`sb_secret_…`). Server-only; never expose it. |
| `GEMINI_API_KEY` | Yes | [Google AI Studio → API keys](https://aistudio.google.com/apikey) |
| `GEMINI_MODEL` | No | Default `gemini-3.8-flash` |
| `GEMINI_FALLBACK_MODELS` | No | Default `gemini-3.6-flash,gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite` |
| `GEMINI_EMBEDDING_MODEL` | No | Default `gemini-embedding-2` |
| `GEMINI_CONCURRENCY` | No | Parallel page-reading requests, default `2` |
| `GEMINI_PAGES_PER_CALL` | No | Brochure pages per request, default `5` |
| `SUPABASE_DB_URL` | Migrations only | Supabase → **Connect** → Session pooler → URI |
| `SUPABASE_DB_PASSWORD` | Migrations only | Your database password (avoids URL-encoding problems) |
| `NEXT_PUBLIC_DEMO_EMAIL` / `NEXT_PUBLIC_DEMO_PASSWORD` | No | Written by `npm run demo:user`. **Visible to anyone** on the sign-in page. |
| `NEXT_PUBLIC_EMAIL_OTP_LENGTH` | No | Code length, matching Supabase's "Email OTP length" setting. Default `8`. |
| `AUTH_EMAIL_OTP` | No | Default `true` (sign-up needs the emailed code). Set `false` to create accounts instantly without email. |

`.env.local` is git-ignored. Never commit real keys.

---

## Scripts

Run these from `hyundai-assistant/`.

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server on port 3000 |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | ESLint |
| `npm run db:migrate` | Apply any SQL migrations not yet applied (tracked in `supabase_migrations.schema_migrations`) |
| `npm run verify:setup` | Check the Supabase keys, tables, search function, storage bucket and security |
| `npm run demo:user` | Create or reset the confirmed demo account |

---

## Email verification setup

Sign-up sends a verification code (8 digits by default) through Supabase Auth. Supabase's built-in email service **only delivers to members of your Supabase team, and only 2 emails per hour**. To send codes to everyone, do this once in the Supabase dashboard:

1. **Add a custom SMTP sender:** Authentication → Emails → **SMTP Settings** → enable custom SMTP. Any provider works, for example:
   - **Gmail:** host `smtp.gmail.com`, port `465`, your Gmail address, and an [App Password](https://myaccount.google.com/apppasswords) (needs 2-step verification).
   - **Brevo** (free tier, no domain needed) or **Resend** (needs a verified domain).
2. **Put the code in the email:** Authentication → Emails → **Templates** → **Confirm signup**. Replace the body with something like:
   ```html
   <h2>Your Hyundai Assistant verification code</h2>
   <p>Enter this code to create your account:</p>
   <p style="font-size:28px;font-weight:bold;letter-spacing:6px">{{ .Token }}</p>
   <p>The code expires in 1 hour. If you didn't sign up, ignore this email.</p>
   ```
3. **Keep "Confirm email" on:** Authentication → Sign In / Providers → Email.
4. Optional: raise the email limit under Authentication → **Rate Limits** (custom SMTP starts at 30 emails per hour).

Until SMTP is set up, sign-up shows a clear message, and reviewers can still use the **demo account**, which is already verified. To skip verification entirely, set `AUTH_EMAIL_OTP=false`.

---

## Deploy to Vercel

1. Import the GitHub repository into Vercel.
2. Set **Root Directory** to `hyundai-assistant`. The app lives in that subfolder.
3. Add the environment variables for **Production**: the four required ones, plus the demo account variables if you want the demo button. `SUPABASE_DB_URL` and `SUPABASE_DB_PASSWORD` aren't needed at runtime.
4. Keep **Fluid compute** enabled (the default), so chat and brochure processing can run for up to 300 seconds.
5. Deploy. Later pushes to `main` redeploy automatically. After changing environment variables, redeploy to apply them.

---

## Limitations and notes

- **Answers are only as good as the brochures.** Prices, mileage and on-road costs are usually not printed in brochures, so the assistant will say they're missing.
- **Gemini free tier.** Each model allows a small number of requests per day, and models are sometimes overloaded. The app falls back across models automatically, but heavy use can still hit the daily limit, which resets at midnight Pacific time. Enabling billing on the Google AI Studio project removes these limits.
- **Brochures:** up to 50 MB and 80 pages each.
- **Email verification** needs custom SMTP in Supabase (see [Email verification setup](#email-verification-setup)). A basic per-IP throttle also limits automated sign-ups.
- **Security:** Row Level Security protects every table, the Supabase secret key is only used on the server, and the brochure processor's self-calls are HMAC-signed.
