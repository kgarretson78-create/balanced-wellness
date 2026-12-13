/**
 * KelliAI API Routes — standalone version
 * All workspace:* deps replaced with direct imports
 *
 * Endpoints:
 *   POST /api/kelliai/chat            — streaming Claude chat
 *   POST /api/kelliai/voice           — ElevenLabs TTS
 *   POST /api/kelliai/lead            — save lead to Postgres
 *   GET  /api/kelliai/leads           — admin: list leads (x-admin-key header)
 *   GET  /api/kelliai/leads.csv       — admin: export CSV
 *
 * Note: analyze-image and treatment-preview require OpenAI GPT-4o vision.
 *       Set OPENAI_API_KEY to enable them; they'll 503 gracefully without it.
 */

import { Router } from "express";
import pg from "pg";

const router = Router();
const { Pool } = pg;
const KELLIAI_PUBLIC_API = (process.env.KELLIAI_PUBLIC_API || "https://app.kelliai.ai/api").replace(/\/$/, "");

const previewTreatmentIds: Record<string, Record<string, string>> = {
  balanced: {
    lipfiller: "lip-filler",
    "lip-filler": "lip-filler",
    cheekfiller: "cheek-filler",
    "cheek-filler": "cheek-filler",
    botox: "botox-forehead",
    laser: "chemical-peel",
    glow: "hydrafacial",
  },
  skindulgence: {
    lipfiller: "lip-filler",
    "lip-filler": "lip-filler",
    cheekfiller: "cheek-filler",
    "cheek-filler": "cheek-filler",
    botox: "botox-forehead",
    laser: "laser-resurfacing",
    glow: "laser-resurfacing",
  },
};

async function postToKelliAI(path: string, body: unknown, timeoutMs = 100_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${KELLIAI_PUBLIC_API}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

// ── Clients ─────────────────────────────────────────────────────────────────

let db: InstanceType<typeof Pool> | null = null;
if (process.env.DATABASE_URL) {
  db = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  // Ensure leads table exists
  db.query(`
    CREATE TABLE IF NOT EXISTS kelli_leads (
      id SERIAL PRIMARY KEY,
      "createdAt" TIMESTAMPTZ DEFAULT NOW(),
      "firstName" TEXT,
      email TEXT,
      phone TEXT,
      "smsConsent" BOOLEAN DEFAULT FALSE,
      "primaryGoal" TEXT,
      "treatmentInterest" TEXT,
      "preferredLocation" TEXT,
      "conversationSummary" TEXT,
      messages JSONB,
      status TEXT DEFAULT 'new',
      source TEXT DEFAULT 'kelliai'
    )
  `).then(() =>
    db!.query(`ALTER TABLE kelli_leads ADD COLUMN IF NOT EXISTS "preferredLocation" TEXT`),
  ).catch((e: Error) => console.error("DB init error:", e.message));
}

// ── ElevenLabs rate limit ───────────────────────────────────────────────────
const voiceRateLimit = new Map<string, { count: number; resetAt: number }>();
function checkVoiceRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = voiceRateLimit.get(ip);
  if (!entry || entry.resetAt < now) {
    voiceRateLimit.set(ip, { count: 1, resetAt: now + 60_000 });
    if (voiceRateLimit.size > 5000) {
      for (const [k, v] of voiceRateLimit) if (v.resetAt < now) voiceRateLimit.delete(k);
    }
    return true;
  }
  if (entry.count >= 8) return false;
  entry.count += 1;
  return true;
}

// ── KelliAI system prompt ───────────────────────────────────────────────────
// The concierge prompt now lives in kelliAI (src/clinics.js, "balancedWebsite").

// ── POST /api/kelliai/chat ──────────────────────────────────────────────────
// The conversation runs in kelliAI on AWS (Amazon Bedrock, covered by the AWS
// BAA) using its "balancedWebsite" clinic profile. This route keeps the
// widget's streaming format: one SSE chunk with the full reply, then done.
router.post("/kelliai/chat", async (req: any, res: any) => {
  try {
    const { messages } = req.body;
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "Messages array is required" });
    }
    if (messages.length > 50) {
      return res.status(400).json({ error: "Too many messages. Please start a new chat." });
    }
    const turns = messages
      .map((m: { role: string; content: string }) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 2000) }))
      .filter((m: { content: string }) => m.content.trim());
    const last = turns.at(-1);
    if (!last || last.role !== "user") return res.status(400).json({ error: "The last message must come from the visitor" });

    const upstream = await postToKelliAI("/chat", { message: last.content, history: turns.slice(0, -1).slice(-12), clinic: "balancedWebsite" }, 60_000);
    const payload: any = await upstream.json().catch(() => ({}));
    if (!upstream.ok || typeof payload.reply !== "string") {
      console.error("KelliAI chat upstream error:", upstream.status, payload?.error);
      return res.status(502).json({ error: "Failed to process chat request" });
    }
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.write(`data: ${JSON.stringify({ content: payload.reply })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (error) {
    console.error("KelliAI chat error:", error);
    if (!res.headersSent) res.status(500).json({ error: "Failed to process chat request" });
  }
});

// ── POST /api/kelliai/voice ─────────────────────────────────────────────────
// Read-aloud runs on Amazon Polly through kelliAI on AWS.
const KELLIAI_ORIGIN = KELLIAI_PUBLIC_API.replace(/\/api$/, "");
router.post("/kelliai/voice", async (req: any, res: any) => {
  const ip = (req.headers["x-forwarded-for"]?.toString().split(",")[0].trim()) || req.ip || "unknown";
  if (!checkVoiceRateLimit(ip)) {
    return res.status(429).json({ error: "Too many voice requests. Please wait a minute." });
  }
  const { text } = req.body;
  if (!text || typeof text !== "string") return res.status(400).json({ error: "text is required" });
  if (text.length > 1500) return res.status(400).json({ error: "Text too long. Max 1500 characters." });
  const cleaned = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").trim();
  if (!cleaned) return res.status(400).json({ error: "Empty text after cleaning" });
  try {
    const ttsResp = await fetch(`${KELLIAI_ORIGIN}/tts/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text: cleaned }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!ttsResp.ok) {
      console.error("Voice upstream error:", ttsResp.status);
      return res.status(502).json({ error: "Voice generation failed" });
    }
    const audioBuf = Buffer.from(await ttsResp.arrayBuffer());
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-store");
    res.send(audioBuf);
  } catch (error) {
    console.error("Voice error:", error);
    if (!res.headersSent) res.status(500).json({ error: "Failed to generate voice" });
  }
});

// ── POST /api/kelliai/lead ──────────────────────────────────────────────────
router.post("/kelliai/lead", async (req: any, res: any) => {
  const { firstName, email, phone, smsConsent, primaryGoal, treatmentInterest, preferredLocation, conversationSummary, messages } = req.body;
  if (!email && !phone) return res.status(400).json({ error: "Email or phone is required" });

  if (!db) {
    try {
      const upstream = await postToKelliAI("/kelliai/leads", {
        firstName,
        email,
        phone,
        smsConsent,
        primaryGoal,
        treatmentInterest,
        preferredLocation,
        message: conversationSummary || "Balanced website KelliAI lead",
        sourcePage: "balancedmedicalspa.com/kelliai",
        conversation: messages,
      }, 15_000);
      const payload = await upstream.json().catch(() => ({}));
      return res.status(upstream.ok ? 201 : upstream.status).json(payload);
    } catch {
      return res.status(502).json({ error: "Lead routing is temporarily unavailable" });
    }
  }

  // Whitelist preferredLocation values to avoid arbitrary text in this column.
  const safeLocation =
    preferredLocation === "kingsport" || preferredLocation === "jonesborough"
      ? preferredLocation
      : null;

  try {
    await db.query(
      `INSERT INTO kelli_leads ("firstName", email, phone, "smsConsent", "primaryGoal", "treatmentInterest", "preferredLocation", "conversationSummary", messages, status, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'new','kelliai')`,
      [firstName || null, email ? String(email).toLowerCase() : null, phone || null, !!smsConsent,
       primaryGoal || null, treatmentInterest || null, safeLocation, conversationSummary || null,
       messages ? JSON.stringify(messages) : null],
    );
    res.json({ success: true });
  } catch (error) {
    console.error("Lead capture error:", error);
    res.status(500).json({ error: "Failed to save lead" });
  }
});

router.post("/subscribe", async (req: any, res: any) => {
  const { firstName, email, phone, emailConsent, smsConsent } = req.body || {};
  if (!email || typeof email !== "string") return res.status(400).json({ error: "Email is required" });
  if (!emailConsent && !smsConsent) return res.status(400).json({ error: "Please select at least one contact method" });
  if (smsConsent && !phone) return res.status(400).json({ error: "Phone is required for text updates" });
  try {
    const upstream = await postToKelliAI("/kelliai/leads", {
      firstName,
      email,
      phone: phone || null,
      smsConsent: Boolean(smsConsent),
      treatmentInterest: "mailing_list",
      preferredLocation: "unknown",
      message: `Balanced mailing-list signup. Email consent: ${Boolean(emailConsent)}. SMS consent: ${Boolean(smsConsent)}.`,
      sourcePage: "balancedmedicalspa.com/mailing-list",
    }, 15_000);
    const payload = await upstream.json().catch(() => ({}));
    return res.status(upstream.ok ? 201 : upstream.status).json(payload);
  } catch {
    return res.status(502).json({ error: "Subscription routing is temporarily unavailable" });
  }
});

router.post("/kelliai/treatment-preview", async (req: any, res: any) => {
  const image = req.body?.image;
  const treatment = String(req.body?.treatment || "").toLowerCase();
  const clinic = process.env.KELLIAI_SELFIE_CLINIC === "skindulgence" ? "skindulgence" : "balanced";
  const treatmentId = previewTreatmentIds[clinic][treatment];
  if (!image || typeof image !== "string") return res.status(400).json({ error: "A selfie is required" });
  if (!treatmentId) return res.status(400).json({ error: "Unknown treatment preview" });
  try {
    const upstream = await postToKelliAI("/selfie/simulate", {
      image,
      treatmentId,
      clinic,
    });
    const payload: any = await upstream.json().catch(() => ({}));
    if (!upstream.ok || !payload.image) {
      return res.status(upstream.status || 502).json({
        error: payload.error || "Preview generation failed",
        configured: payload.configured,
      });
    }
    return res.json({
      previewImage: payload.image,
      treatment: payload.treatment,
      disclaimer: "This AI-generated preview is illustrative only. Actual results vary and require an in-person consultation.",
    });
  } catch (error: any) {
    const timedOut = error?.name === "AbortError";
    return res.status(timedOut ? 504 : 502).json({ error: timedOut ? "Preview timed out. Please try again." : "Preview generation failed" });
  }
});

// ── Admin helpers ───────────────────────────────────────────────────────────
function requireAdmin(req: any, res: any): boolean {
  const adminKey = process.env.ADMIN_API_KEY;
  const provided = req.headers["x-admin-key"] || req.query.key;
  if (!adminKey || provided !== adminKey) { res.status(401).json({ error: "Unauthorized" }); return false; }
  return true;
}

router.get("/kelliai/leads", async (req: any, res: any) => {
  if (!requireAdmin(req, res)) return;
  if (!db) return res.status(503).json({ error: "Database not configured" });
  try {
    const { rows } = await db.query(`SELECT * FROM kelli_leads ORDER BY "createdAt" DESC`);
    res.json({ leads: rows, total: rows.length });
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch leads" });
  }
});

function csvEscape(v: unknown): string {
  if (v == null) return "";
  const s = String(v).replace(/"/g, '""');
  return /[",\n\r]/.test(s) ? `"${s}"` : s;
}

router.get("/kelliai/leads.csv", async (req: any, res: any) => {
  if (!requireAdmin(req, res)) return;
  if (!db) return res.status(503).json({ error: "Database not configured" });
  try {
    const { rows } = await db.query(`SELECT * FROM kelli_leads ORDER BY "createdAt" DESC`);
    const headers = ["id", "createdAt", "firstName", "email", "phone", "smsConsent",
                     "primaryGoal", "treatmentInterest", "preferredLocation", "status", "source", "conversationSummary"];
    const csv = [headers.join(","), ...rows.map((r: any) => headers.map((h) => csvEscape(r[h])).join(","))].join("\n");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="kelliai-leads-${new Date().toISOString().slice(0,10)}.csv"`);
    res.send(csv);
  } catch (error) {
    res.status(500).json({ error: "Failed to export CSV" });
  }
});

export default router;
