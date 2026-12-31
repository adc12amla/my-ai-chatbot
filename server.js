import "dotenv/config";
import express from "express";
import OpenAI from "openai";
import bcrypt from "bcryptjs";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import pg from "pg";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const { Pool } = pg;
const app = express();
const port = Number(process.env.PORT || 3000);
const model = process.env.OPENAI_MODEL || "gpt-5";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const production = process.env.NODE_ENV === "production";
if (production) app.set("trust proxy", 1);

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required. Add your Neon PostgreSQL connection string.");
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters.");
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "disable" ? false : { rejectUnauthorized: false },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

await pool.query(`CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`);
await pool.query(`CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')), content TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`);
await pool.query("CREATE INDEX IF NOT EXISTS messages_user_created_idx ON messages(user_id, created_at DESC)");

const client = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;
const PgStore = connectPgSimple(session);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(session({
  store: new PgStore({ pool, tableName: "user_sessions", createTableIfMissing: true }),
  name: "myai.sid",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: production, maxAge: 7 * 24 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, "public")));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false });
const chatLimiter = rateLimit({ windowMs: 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false });
const query = (sql, params = []) => pool.query(sql, params);
function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "Please sign in to continue." });
  next();
}

app.get("/api/health", (_req, res) => res.json({ ok: true, configured: Boolean(client), model }));
app.get("/api/me", (req, res) => res.json({ user: req.session.user || null }));
app.post("/api/register", authLimiter, async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Enter a valid email address." });
    if (password.length < 12) return res.status(400).json({ error: "Use a password with at least 12 characters." });
    if (password.length > 200) return res.status(400).json({ error: "Password is too long." });
    const hash = await bcrypt.hash(password, 12);
    const id = randomUUID();
    await query("INSERT INTO users(id,email,password_hash) VALUES($1,$2,$3)", [id, email, hash]);
    req.session.user = { id, email };
    res.json({ user: req.session.user });
  } catch (e) {
    if (e.code === "23505") return res.status(409).json({ error: "An account with this email already exists." });
    console.error(e); res.status(500).json({ error: "Could not create account." });
  }
});
app.post("/api/login", authLimiter, async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const result = await query("SELECT id,email,password_hash FROM users WHERE email=$1", [email]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: "Email or password is incorrect." });
    req.session.regenerate((err) => {
      if (err) return res.status(500).json({ error: "Could not sign in." });
      req.session.user = { id: user.id, email: user.email };
      req.session.save((saveErr) => saveErr ? res.status(500).json({ error: "Could not sign in." }) : res.json({ user: req.session.user }));
    });
  } catch (e) { console.error(e); res.status(500).json({ error: "Could not sign in." }); }
});
app.post("/api/logout", requireAuth, (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get("/api/history", requireAuth, async (req, res) => {
  try {
    const result = await query("SELECT role,content,created_at FROM messages WHERE user_id=$1 ORDER BY created_at DESC LIMIT 80", [req.session.user.id]);
    res.json({ messages: result.rows.reverse() });
  } catch (e) { console.error(e); res.status(500).json({ error: "Could not load conversation history." }); }
});
app.delete("/api/history", requireAuth, async (req, res) => {
  try { await query("DELETE FROM messages WHERE user_id=$1", [req.session.user.id]); res.json({ ok: true }); }
  catch (e) { console.error(e); res.status(500).json({ error: "Could not clear history." }); }
});
app.post("/api/chat", requireAuth, chatLimiter, async (req, res) => {
  try {
    if (!client) return res.status(503).json({ error: "AI is not configured yet. The site owner must add an API key." });
    const prompt = String(req.body?.message || "").trim();
    const webSearch = Boolean(req.body?.webSearch);
    if (!prompt) return res.status(400).json({ error: "Please enter a message." });
    if (prompt.length > 8000) return res.status(413).json({ error: "Message is too long." });
    const uid = req.session.user.id;
    const usage = await query("SELECT COUNT(*)::int AS count FROM messages WHERE user_id=$1 AND role='user' AND created_at >= date_trunc('day', NOW())", [uid]);
    if (usage.rows[0].count >= 40) return res.status(429).json({ error: "Daily message limit reached. Please try again tomorrow." });
    await query("INSERT INTO messages(id,user_id,role,content) VALUES($1,$2,'user',$3)", [randomUUID(), uid, prompt]);
    const recent = await query("SELECT role,content FROM messages WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20", [uid]);
    const input = recent.rows.reverse().map(m => ({ role: m.role, content: m.content }));
    const result = await client.responses.create({
      model,
      instructions: "You are My AI, a helpful, careful AI assistant. Answer clearly and accurately. Never invent facts or sources. If uncertain, say so. Distinguish facts from estimates and match the user's language. For high-stakes topics, explain limitations.",
      input,
      ...(webSearch ? { tools: [{ type: "web_search" }] } : {})
    });
    const answer = result.output_text || "I couldn't produce a text response. Please try again.";
    await query("INSERT INTO messages(id,user_id,role,content) VALUES($1,$2,'assistant',$3)", [randomUUID(), uid, answer]);
    res.json({ answer });
  } catch (e) { console.error("Chat error:", e?.message || e); res.status(500).json({ error: "The assistant couldn't complete that request. Please try again." }); }
});

app.listen(port, () => console.log(`My AI is running on port ${port}`));
