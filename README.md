# Knowledge-Base Chatbot (QuickML RAG + Catalyst Slate)

[![CI](https://github.com/Not-PK107/Rag_chatbot_qckml/actions/workflows/ci.yml/badge.svg)](https://github.com/Not-PK107/Rag_chatbot_qckml/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/release/Not-PK107/Rag_chatbot_qckml?label=version&sort=semver)](https://github.com/Not-PK107/Rag_chatbot_qckml/releases)

A Next.js (JavaScript + Tailwind CSS) documentation chatbot powered by **Zoho Catalyst QuickML** Retrieval-Augmented Generation (RAG) and hosted on **Zoho Catalyst Slate**. Supports both **Standard RAG** (Response Generation) and **Agentic RAG** deployments, dark/light themes, and in-memory session conversation history.

---

## Prerequisites: QuickML Knowledge Base & Endpoints

1. Open your **Zoho Catalyst Console → QuickML → Generative AI → Knowledge Base**.
2. **Upload your documentation** (PDF, DOCX, TXT, WorkDrive, or Zoho Learn) and wait for indexing to complete.
3. Deploy a **Response Generation** RAG endpoint (and optionally an **Agentic RAG** endpoint) and note each **Endpoint URL** and **Endpoint Key**.
4. Ensure your Zoho OAuth 2.0 credentials include the `QuickML.deployment.READ` scope.

---

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local` and fill in your credentials:
   ```env
   ZOHO_CLIENT_ID=
   ZOHO_CLIENT_SECRET=
   ZOHO_REFRESH_TOKEN=
   ZOHO_ACCOUNTS_URL=

   QUICKML_ENDPOINT_URL=
   QUICKML_ENDPOINT_KEY=
   QUICKML_ENVIRONMENT=

   QUICKML_AGENTIC_ENDPOINT_URL=
   QUICKML_AGENTIC_ENDPOINT_KEY=

   ORG_ID=
   ```

3. Run locally:
   ```bash
   npm run dev
   ```

4. Run tests, lint, and production build:
   ```bash
   npm run lint
   npm test
   npm run build
   ```

---

## Deploying to Zoho Catalyst Slate

1. Push this repository to GitHub/GitLab.
2. In **Catalyst Console → Slate**, connect your repository and select **Next.js** as the framework.
3. Open **Slate → Configuration → Environment Variables** and add all variables from `.env.example` (use `ORG_ID` for your Catalyst Organization ID).
4. Trigger a build and deploy.
   > **Note:** Slate injects environment variables at build time—whenever you update any variable in the Console, trigger a new build/deploy.

---

## Versioning & Releases

This project uses [Semantic Versioning](https://semver.org/). Pushing a version tag (`v*.*.*`) triggers the [Release workflow](.github/workflows/release.yml), which verifies the tag matches `package.json`, runs `lint`, `test`, and `build`, and publishes a GitHub Release.

```bash
npm version patch   # or minor / major
git push origin main --follow-tags
```
