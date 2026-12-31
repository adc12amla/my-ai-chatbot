# My AI — deployment starter (PostgreSQL)

A Node.js/Express AI chat website with email/password accounts, per-user chat history, PostgreSQL-backed sessions, basic rate limits, and optional web search through the OpenAI Responses API.

## Deploy on Render + Neon

1. Create a Neon PostgreSQL project and copy its pooled connection string. Keep it private.
2. Create a private GitHub repository and upload the contents of this folder (not the folder itself).
3. In Render, create **New → Web Service**, connect the GitHub repository, and select the Node runtime.
4. Build command: `npm install`
5. Start command: `npm start`
6. Add environment variables in Render:
   - `DATABASE_URL` = Neon connection string
   - `OPENAI_API_KEY` = OpenAI API key
   - `OPENAI_MODEL` = a model enabled for your API project (default `gpt-5`)
   - `SESSION_SECRET` = a unique random value of at least 32 characters
   - `NODE_ENV` = `production`
7. Deploy. Render provides an `onrender.com` address and HTTPS.

## Important limitations and launch checklist

This is a starter, not a security-audited production service. Before promoting it widely, add email verification, password reset, account deletion, privacy policy/terms, CSRF protection, CAPTCHA/bot defense, database backups, monitoring, and stronger per-account spend controls. The included per-account limit is 40 user messages per day and the chat endpoint has a basic IP rate limit. Free hosting may sleep when idle. Set a hard API budget/alerts in the OpenAI API billing dashboard; ChatGPT subscriptions do not pay for API usage.

The app stores account email addresses and conversation text in PostgreSQL. Tell users clearly what is collected and how long it is retained. Never put API keys in browser code or commit secrets to GitHub.

File upload/document analysis and voice output are not included. Browser speech recognition may be available as speech-to-text depending on browser support.
