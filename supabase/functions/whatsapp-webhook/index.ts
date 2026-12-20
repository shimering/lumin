import "jsr:@supabase/functions-js@2.117.3/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.117.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Cache-Control": "no-store", "Content-Type": "application/json" },
  });

function getSupabaseClient() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  return createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function authorizeWhatsAppStaff(request: Request, supabase: any): Promise<Response | null> {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return jsonResponse({ error: "Authentication required." }, 401);
  const { data, error } = await supabase.auth.getUser(authorization.slice(7));
  if (error || !data?.user) return jsonResponse({ error: "Invalid or expired session." }, 401);
  const profile = await supabase.from("user_profiles")
    .select("active,access_roles(is_admin,whatsapp_notifications,role_permissions(page_key,can_view))")
    .eq("user_id", data.user.id).maybeSingle();
  if (profile.error) return jsonResponse({ error: "Could not verify access." }, 503);
  const role = Array.isArray(profile.data?.access_roles) ? profile.data.access_roles[0] : profile.data?.access_roles;
  const hasWhatsAppPermission = Boolean(
    profile.data?.active && (
      role?.is_admin === true ||
      role?.whatsapp_notifications === true ||
      role?.role_permissions?.some(
        (p: any) =>
          (p.page_key === "whatsapp" ||
           p.page_key === "whatsapp_notifications" ||
           p.page_key === "appointments") &&
          p.can_view === true
      )
    )
  );
  if (!hasWhatsAppPermission) {
    return jsonResponse({ error: "WhatsApp access is required." }, 403);
  }
  return null;
}

function parseMetaErrorMessage(data: any, fallback: string): string {
  const code = data?.error?.code;
  if (code === 131047 || code === 131026) {
    return "Outside 24-hour customer window. WhatsApp requires an approved template message to re-engage this patient.";
  }
  return data?.error?.error_data?.details || data?.error?.message || fallback;
}

async function verifyMetaSignature(request: Request, raw: string): Promise<boolean> {
  const signature = request.headers.get("x-hub-signature-256") || "";
  const secret = Deno.env.get("WHATSAPP_APP_SECRET") || "";
  if (!secret || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  const bytes = Uint8Array.from(signature.slice(7).match(/../g)!, value => parseInt(value, 16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(raw));
}

async function readWebhookBody(request: Request): Promise<string | null> {
  const limit = 25 * 1024 * 1024;
  if (Number(request.headers.get("content-length") || 0) > limit) return null;
  if (!request.body) return "";
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return new TextDecoder("utf-8", {fatal: true}).decode(bytes);
}

const WHATSAPP_AI_EVENT_MAX_AGE_MS = 15 * 60 * 1000;

function incomingWhatsAppTiming(timestamp: unknown, now = Date.now()) {
  const seconds = typeof timestamp === "string" || typeof timestamp === "number" ? Number(timestamp) : NaN;
  const milliseconds = seconds * 1000;
  const valid = Number.isFinite(milliseconds) && milliseconds > 0 && milliseconds <= 8640000000000000;
  const age = now - milliseconds;
  return {
    sentAt: valid ? new Date(milliseconds).toISOString() : null,
    fresh: valid && age >= -5 * 60 * 1000 && age <= WHATSAPP_AI_EVENT_MAX_AGE_MS,
  };
}

function isWhatsAppAiInput(incoming: any, audioPart: any): boolean {
  if (incoming.type === "text") return Boolean(String(incoming.text?.body || "").trim());
  if (incoming.type === "audio" || incoming.type === "voice") return Boolean(audioPart);
  if (["image", "document", "video"].includes(incoming.type)) {
    return Boolean(String(incoming[incoming.type]?.caption || "").trim());
  }
  return false;
}

function prepareWhatsAppAiHistory(messages: any[], currentMessageId: string): any[] {
  return messages.filter((message: any) => {
    if (message.sender !== "patient" && !["sent", "delivered", "read"].includes(message.status)) return false;
    if (message.sender === "patient" && message.provider_sent_at && !message.ai_eligible) return false;
    const content = String(message.content || "").trim();
    if (!content) return false;
    if (/^(?:📷 Photo|🎤 Voice Message|\[(?:video|unsupported|sticker|message)\])$/.test(content) &&
      !(message.id === currentMessageId && message.message_type === "audio")) return false;
    if (message.sender !== "patient" && (
      content.includes("أهلاً بك في عيادة لومين لطب الأسنان! 🦷✨") ||
      content.includes("يوجد لدينا أكثر من ملف مسجل") ||
      content.includes("ملف مسجل بهذا الرقم في النظام") ||
      content.includes("ملف مسجل بحساب الواتساب")
    )) return false;
    return true;
  });
}

async function maySendWhatsAppAiReply(supabase: any, conversationId: string, messageId: string, sentAt: string | null): Promise<boolean> {
  if (!incomingWhatsAppTiming(sentAt ? Date.parse(sentAt) / 1000 : null).fresh) return false;
  const [latest, conversation] = await Promise.all([
    supabase.from("whatsapp_messages")
      .select("id, sender, status, ai_eligible")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(24),
    supabase.from("whatsapp_conversations").select("ai_enabled, status").eq("id", conversationId).maybeSingle(),
  ]);
  // Fail closed on read errors, staff replies, takeover, or a newer actionable patient message.
  if (latest.error || conversation.error || !conversation.data) {
    console.warn("Could not verify WhatsApp AI reply eligibility; skipping dispatch");
    return false;
  }
  if (!conversation.data.ai_enabled || conversation.data.status === "human_needed") return false;
  const latestRelevant = (latest.data || []).find((message: any) => message.sender === "patient"
    ? message.ai_eligible === true
    : ["sent", "delivered", "read"].includes(message.status));
  return latestRelevant?.id === messageId;
}

function compileWhatsAppAiInstructions(blocks: unknown, legacyInstructions: unknown): string {
  const compiledBlocks = (Array.isArray(blocks) ? blocks : [])
    .map((block: any, index: number) => {
      const title = String(block?.title || `Instruction ${index + 1}`).trim();
      const body = String(block?.body || "").trim();
      return body ? `### ${title}\n${body}` : "";
    })
    .filter(Boolean);

  return compiledBlocks.length
    ? compiledBlocks.join("\n\n")
    : String(legacyInstructions || "").trim();
}

// Check if an identifier is a WhatsApp Business-Scoped User ID (BSUID) or username-protected ID
function isBsuid(val: string): boolean {
  if (!val || typeof val !== "string") return false;
  const s = val.trim();
  return /^\+?[A-Za-z]{2}\.\d+$/i.test(s);
}

function formatWhatsAppCode(val: string): string {
  if (!val || typeof val !== "string") return "";
  const s = val.trim();
  if (!s) return "";
  return s.startsWith("+") ? s : `+${s}`;
}

function cleanWhatsAppCode(val: string): string {
  if (!val || typeof val !== "string") return "";
  return val.trim().replace(/^\+/, "");
}

// Clean phone numbers to standard international format (digits only, e.g. 9647701234567)
function cleanPhone(raw: string): string {
  if (isBsuid(raw)) return String(raw).trim();
  return String(raw || "").replace(/[^\d]/g, "");
}

// Extract phone number from unstructured text (e.g. notes or patient messages)
function extractPhoneFromText(text: string): string {
  if (!text || typeof text !== "string") return "";
  const match = text.match(/(?:\+?20|0)?1[0125]\d{8}/) || text.match(/\b\d{8,14}\b/);
  return match ? match[0] : "";
}

// Format phone for local matching (extract last 9-10 digits)
function getPhoneTail(phone: string): string {
  if (isBsuid(phone)) return String(phone).trim();
  const cleaned = cleanPhone(phone);
  return cleaned.length > 9 ? cleaned.slice(-9) : cleaned;
}

// Normalize Arabic names for robust fuzzy matching across Hamzas, Taa Marbouta, Alef Maksura, and titles
function normalizeArabicName(name: string): string {
  if (!name) return "";
  return String(name)
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "") // remove tashkeel / diacritics
    .replace(/^(دكتور|دكتورة|د\.?|أستاذ|أستاذة|سيد|سيدة|م\.?|mr\.?|mrs\.?|dr\.?)\s+/i, "") // remove titles/honorifics
    .replace(/[إأآا]/g, "ا") // normalize alefs to bare alef
    .replace(/[ة]/g, "ه") // normalize taa marbouta to haa
    .replace(/[ى]/g, "ي") // normalize alef maksura to yaa
    .replace(/[ؤئ]/g, "ء") // normalize waw/nabra hamzas to bare hamza (e.g. الرؤوف <-> الرءوف)
    .replace(/\s+/g, " ")
    .trim();
}

// Compute match score between a requested patient name and an existing candidate name (0 to 100)
function matchPatientNameScore(targetName: string, candidateName: string): number {
  const n1 = normalizeArabicName(targetName);
  const n2 = normalizeArabicName(candidateName);
  if (!n1 || !n2) return 0;
  if (n1 === n2) return 100;
  const w1 = n1.split(" ").filter(Boolean);
  const w2 = n2.split(" ").filter(Boolean);
  if (w1[0] && w2[0] && w1[0] === w2[0]) {
    if (w1.length > 1 && w2.length > 1 && w1[1] === w2[1]) {
      if (w1.length > 2 && w2.length > 2 && w1[2] === w2[2]) {
        if (w1.length > 3 && w2.length > 3 && w1[3] === w2[3]) return 98;
        return 95;
      }
      return 90;
    }
  }
  // Check if shorter name's words appear as consecutive whole words in the longer name (requires at least 2 words)
  if (w1.length >= 2 && w2.length >= 2) {
    const shorter = w1.length <= w2.length ? w1 : w2;
    const longer = w1.length <= w2.length ? w2 : w1;
    const shorterStr = shorter.join(" ");
    const longerStr = longer.join(" ");
    const escaped = shorterStr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(^|\\s)${escaped}(\\s|$)`);
    if (regex.test(longerStr)) return 80;
  }
  if (w1[0] && w2[0] && w1[0] === w2[0] && (w1.length === 1 || w2.length === 1)) return 60;
  return 0;
}

function namesMatch(name1: string, name2: string): boolean {
  return matchPatientNameScore(name1, name2) >= 60;
}

// Find all patients registered with a given phone number (supports local/international format and duplicates)
async function findPatientsByPhone(supabase: any, rawPhone: string): Promise<any[]> {
  if (!rawPhone || isBsuid(rawPhone)) return [];
  const clean = cleanPhone(rawPhone);
  if (!clean || clean.length < 6) return [];
  const tail = getPhoneTail(clean);

  const orParts: string[] = [
    `phone.eq.${clean}`,
    `phone.eq.+${clean}`,
  ];

  if (clean.length > 9) {
    const last10 = clean.slice(-10);
    orParts.push(`phone.eq.${last10}`);
    orParts.push(`phone.eq.0${last10}`);
    orParts.push(`phone.eq.+${last10}`);
  }

  if (tail && tail.length >= 7) {
    orParts.push(`phone.ilike.%${tail}`);
  }

  const { data, error } = await supabase
    .from("patients")
    .select("id, name, first_name, last_name, phone, patient_number, whatsapp_username, whatsapp_code")
    .or(orParts.join(","))
    .order("created_at", { ascending: false });

  if (error) {
    console.warn("findPatientsByPhone error:", error.message || error);
    return [];
  }

  if (!Array.isArray(data)) return [];

  const uniqueMap = new Map();
  for (const p of data) {
    if (!p || !p.id || uniqueMap.has(p.id)) continue;
    const pClean = cleanPhone(p.phone || "");
    if (
      pClean === clean ||
      (tail && pClean.endsWith(tail)) ||
      (clean && pClean && (clean.endsWith(pClean) || pClean.endsWith(clean))) ||
      (p.phone && tail && p.phone.replace(/[^\d]/g, "").endsWith(tail))
    ) {
      uniqueMap.set(p.id, p);
    }
  }

  return Array.from(uniqueMap.values());
}

// Find patients by WhatsApp BSUID code (+EG... / EG...) or WhatsApp username
async function findPatientsByWhatsApp(
  supabase: any,
  codeOrPhone?: string | null,
  username?: string | null
): Promise<any[]> {
  const uniqueMap = new Map();
  const selectCols = "id, name, first_name, last_name, phone, patient_number, whatsapp_username, whatsapp_code";

  // 1. Look up by WhatsApp code (BSUID) e.g. EG.4631528857091458 or +EG.4631528857091458
  if (codeOrPhone && isBsuid(codeOrPhone)) {
    const raw = codeOrPhone.trim();
    const withoutPlus = raw.replace(/^\+/, "");
    const withPlus = `+${withoutPlus}`;

    const { data: codeMatches, error: codeErr } = await supabase
      .from("patients")
      .select(selectCols)
      .or(`whatsapp_code.eq.${withPlus},whatsapp_code.eq.${withoutPlus}`);

    if (codeErr) console.warn("findPatientsByWhatsApp code lookup error:", codeErr.message || codeErr);

    if (Array.isArray(codeMatches)) {
      for (const p of codeMatches) {
        if (p?.id && !uniqueMap.has(p.id)) uniqueMap.set(p.id, p);
      }
    }
  }

  // 2. Look up by WhatsApp username (e.g. Roaa Alahl)
  if (username && typeof username === "string") {
    const cleanUser = username.trim();
    if (cleanUser && cleanUser !== "WhatsApp User" && !cleanUser.startsWith("+")) {
      const { data: userMatches, error: userErr } = await supabase
        .from("patients")
        .select(selectCols)
        .ilike("whatsapp_username", cleanUser);

      if (userErr) console.warn("findPatientsByWhatsApp username lookup error:", userErr.message || userErr);

      if (Array.isArray(userMatches)) {
        for (const p of userMatches) {
          if (p?.id && !uniqueMap.has(p.id)) uniqueMap.set(p.id, p);
        }
      }

      // CRITICAL PRIVACY & SECURITY GUARD: Never query patients table by WhatsApp display username!
      // A single first name (e.g. "هدى", "Ahmed", "Sarah") must NEVER match arbitrary patients across the clinic!
      // Even if words.length >= 2, we never suggest or match patients from database by WhatsApp display name.
      // Matching can ONLY happen if whatsapp_code or explicitly saved whatsapp_username matches, or if a phone number is given.
    }
  }

  return Array.from(uniqueMap.values());
}

// Persist / link WhatsApp identity (username and code) to patient file
async function savePatientWhatsAppIdentity(
  supabase: any,
  patientId: string,
  data: {
    whatsapp_username?: string | null;
    whatsapp_code?: string | null;
    phone?: string | null;
  }
) {
  if (!patientId) return;
  const updates: any = {};
  if (data.whatsapp_username && typeof data.whatsapp_username === "string") {
    const trimmed = data.whatsapp_username.trim();
    if (trimmed && trimmed !== "WhatsApp User" && !trimmed.startsWith("+")) {
      updates.whatsapp_username = trimmed;
    }
  }
  if (data.whatsapp_code && isBsuid(data.whatsapp_code)) {
    updates.whatsapp_code = formatWhatsAppCode(data.whatsapp_code);
  }
  if (data.phone && !isBsuid(data.phone)) {
    const cleaned = cleanPhone(data.phone);
    if (cleaned && cleaned.length >= 7) {
      const { data: current } = await supabase
        .from("patients")
        .select("phone")
        .eq("id", patientId)
        .maybeSingle();
      if (!current?.phone || current.phone === "0" || isBsuid(current.phone)) {
        updates.phone = data.phone.startsWith("+") ? data.phone : `+${cleaned}`;
      }
    }
  }
  if (Object.keys(updates).length > 0) {
    try {
      await supabase.from("patients").update(updates).eq("id", patientId);
    } catch (err: any) {
      console.warn("savePatientWhatsAppIdentity error:", err?.message || err);
    }
  }
}

// Search patients table for an existing registered patient with a matching name (requires at least 2 words and score >= 80)
async function findPatientByName(supabase: any, fullName: string): Promise<any | null> {
  if (!fullName) return null;
  const norm = normalizeArabicName(fullName);
  if (!norm) return null;
  const words = norm.split(" ").filter(Boolean);
  if (words.length < 2) return null; // Require at least 2 words to avoid matching generic single first names

  const rawFirstWord = fullName.trim().split(/\s+/)[0];
  const normFirstWord = words[0];

  const orParts: string[] = [];
  if (rawFirstWord) orParts.push(`name.ilike.${rawFirstWord}%`);
  if (normFirstWord && normFirstWord !== rawFirstWord) orParts.push(`name.ilike.${normFirstWord}%`);

  const { data: candidates, error } = await supabase
    .from("patients")
    .select("id, name, first_name, last_name, phone, patient_number, whatsapp_username, whatsapp_code")
    .or(orParts.join(","))
    .limit(100);

  if (error || !Array.isArray(candidates) || candidates.length === 0) return null;

  const scored = candidates
    .map((c: any) => ({
      patient: c,
      score: matchPatientNameScore(fullName, c.name),
    }))
    .filter((x: any) => x.score >= 80)
    .sort((a: any, b: any) => b.score - a.score);

  return scored.length > 0 ? scored[0].patient : null;
}

// Extract sender identifier from wamid (e.g. wamid.HBgTRUcu... -> EG.1016355928130143)
function extractIdentifierFromWamid(wamid: string): string | null {
  if (!wamid || typeof wamid !== "string" || !wamid.startsWith("wamid.HBg")) return null;
  try {
    const parts = wamid.split(".");
    if (!parts[1]) return null;
    const b64 = parts[1].replace(/^HBg[A-Za-z0-9]/, "");
    if (!b64) return null;
    const decoded = atob(b64);
    const bsuidMatch = decoded.match(/([A-Za-z]{2}\.\d+)/);
    if (bsuidMatch) return bsuidMatch[1];
    const phoneMatch = decoded.match(/(\d{9,15})/);
    if (phoneMatch) return phoneMatch[1];
  } catch {
    // ignore decode error
  }
  return null;
}

// Fetch WhatsApp and Gemini credentials from clinic_settings or environment
async function getClinicWhatsAppSettings(supabase: any) {
  let { data, error } = await supabase
    .from("clinic_settings")
    .select(
      "whatsapp_enabled, whatsapp_phone_number_id, whatsapp_business_account_id, whatsapp_access_token, whatsapp_verify_token, gemini_api_key, whatsapp_ai_instructions, whatsapp_ai_instruction_blocks, whatsapp_ai_model, whatsapp_ai_max_turns, attendance_timezone, onesignal_rest_api_key"
    )
    .eq("id", 1)
    .maybeSingle();

  // Keep deployments safe while the instruction-block migration is rolling out.
  if (error) {
    const fallback = await supabase
      .from("clinic_settings")
      .select(
        "whatsapp_enabled, whatsapp_phone_number_id, whatsapp_business_account_id, whatsapp_access_token, whatsapp_verify_token, gemini_api_key, whatsapp_ai_instructions, whatsapp_ai_model, attendance_timezone, onesignal_rest_api_key"
      )
      .eq("id", 1)
      .maybeSingle();
    data = fallback.data;
    error = fallback.error;
  }
  if (error) console.warn("Could not load WhatsApp clinic settings:", error.message || error);

  return {
    enabled: Boolean(data?.whatsapp_enabled ?? true),
    phoneId: String(data?.whatsapp_phone_number_id || Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "").trim(),
    wabaId: String(data?.whatsapp_business_account_id || Deno.env.get("WHATSAPP_BUSINESS_ACCOUNT_ID") || "").trim(),
    accessToken: String(data?.whatsapp_access_token || Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "").trim(),
    verifyToken: String(data?.whatsapp_verify_token || Deno.env.get("WHATSAPP_VERIFY_TOKEN") || "").trim(),
    geminiApiKey: String(data?.gemini_api_key || Deno.env.get("GEMINI_API_KEY") || "").trim(),
    aiInstructions: compileWhatsAppAiInstructions(data?.whatsapp_ai_instruction_blocks, data?.whatsapp_ai_instructions),
    aiModel: String(data?.whatsapp_ai_model || "gemini-3.8-flash").trim(),
    aiMaxTurns: Number.isFinite(Number(data?.whatsapp_ai_max_turns)) && Number(data?.whatsapp_ai_max_turns) >= 3 && Number(data?.whatsapp_ai_max_turns) <= 20 ? Number(data?.whatsapp_ai_max_turns) : 8,
    attendanceTimezone: String(data?.attendance_timezone || "Africa/Cairo").trim(),
    oneSignalApiKey: String(data?.onesignal_rest_api_key || Deno.env.get("ONESIGNAL_REST_API_KEY") || "").trim(),
  };
}

// Send a WhatsApp text message via Meta Graph API
async function sendMetaWhatsAppMessage(
  phoneId: string,
  accessToken: string,
  toPhone: string,
  text: string,
  contextMessageId?: string | null
) {
  const isTargetBsuid = isBsuid(toPhone);
  const clean = isTargetBsuid ? toPhone.trim() : cleanPhone(toPhone);
  if (!phoneId || !accessToken || !clean || !text) {
    console.warn("sendMetaWhatsAppMessage: missing required parameter", {
      phoneId: Boolean(phoneId),
      accessToken: Boolean(accessToken),
      toPhone: Boolean(clean),
    });
    return null;
  }

  const url = `https://graph.facebook.com/v21.0/${phoneId}/messages`;
  const payload: any = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    type: "text",
    text: { body: text },
  };

  if (isTargetBsuid) {
    payload.recipient = clean;
  } else {
    payload.to = clean;
  }

  if (contextMessageId) {
    payload.context = { message_id: contextMessageId };
  }

  const res = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    console.error("Meta Graph API error:", res.status);
    throw new Error(parseMetaErrorMessage(data, "Failed to send WhatsApp message via Meta API"));
  }
  return data;
}

type WhatsAppLocation = {
  latitude: number;
  longitude: number;
  name?: string;
  address?: string;
};

function normaliseWhatsAppLocation(value: any): WhatsAppLocation | null {
  const rawLatitude = value?.latitude;
  const rawLongitude = value?.longitude;
  if (rawLatitude === null || rawLatitude === undefined || rawLatitude === "" || rawLongitude === null || rawLongitude === undefined || rawLongitude === "") {
    return null;
  }
  const latitude = Number(rawLatitude);
  const longitude = Number(rawLongitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    return null;
  }
  const name = String(value?.name || "Current location").trim().slice(0, 160) || "Current location";
  const address = String(value?.address || "").trim().slice(0, 512);
  return { latitude, longitude, name, address };
}

function whatsappLocationContent(location: WhatsAppLocation): string {
  const query = encodeURIComponent(`${location.latitude},${location.longitude}`);
  return `📍 ${location.name || "Current location"}\nhttps://www.google.com/maps/search/?api=1&query=${query}`;
}

// Send a pinned location message via Meta Graph API.
async function sendMetaWhatsAppLocation(
  phoneId: string,
  accessToken: string,
  toPhone: string,
  location: WhatsAppLocation,
  contextMessageId?: string | null
) {
  const isTargetBsuid = isBsuid(toPhone);
  const clean = isTargetBsuid ? toPhone.trim() : cleanPhone(toPhone);
  if (!phoneId || !accessToken || !clean) {
    console.warn("sendMetaWhatsAppLocation: missing required parameter", {
      phoneId: Boolean(phoneId),
      accessToken: Boolean(accessToken),
      toPhone: Boolean(clean),
    });
    return null;
  }

  const url = `https://graph.facebook.com/v21.0/${phoneId}/messages`;
  const payload: any = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    type: "location",
    location: {
      latitude: location.latitude,
      longitude: location.longitude,
      name: location.name,
      ...(location.address ? { address: location.address } : {}),
    },
  };
  if (isTargetBsuid) {
    payload.recipient = clean;
  } else {
    payload.to = clean;
  }
  if (contextMessageId) {
    payload.context = { message_id: contextMessageId };
  }

  const res = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    console.error("Meta Graph API location error:", res.status);
    throw new Error(parseMetaErrorMessage(data, "Failed to send WhatsApp location via Meta API"));
  }
  return data;
}

// Send a WhatsApp emoji reaction via Meta Graph API
async function sendMetaWhatsAppReaction(
  phoneId: string,
  accessToken: string,
  toPhone: string,
  messageId: string,
  emoji: string | null
) {
  const isTargetBsuid = isBsuid(toPhone);
  const clean = isTargetBsuid ? toPhone.trim() : cleanPhone(toPhone);
  if (!phoneId || !accessToken || !clean || !messageId) {
    console.warn("sendMetaWhatsAppReaction: missing required parameter", {
      phoneId: Boolean(phoneId),
      accessToken: Boolean(accessToken),
      toPhone: Boolean(clean),
      messageId: Boolean(messageId),
    });
    return null;
  }

  const url = `https://graph.facebook.com/v21.0/${phoneId}/messages`;
  const reactionPayload: any = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    type: "reaction",
    reaction: {
      message_id: messageId,
      emoji: emoji || "",
    },
  };

  if (isTargetBsuid) {
    reactionPayload.recipient = clean;
  } else {
    reactionPayload.to = clean;
  }

  const res = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(reactionPayload),
  });

  const data = await res.json();
  if (!res.ok) {
    console.error("Meta Graph API reaction error:", res.status);
    throw new Error(data?.error?.message || "Failed to send reaction via Meta API");
  }
  return data;
}

// Send a WhatsApp audio message via Meta Graph API
async function sendMetaWhatsAppAudioMessage(
  phoneId: string,
  accessToken: string,
  toPhone: string,
  audioUrl: string
) {
  const isTargetBsuid = isBsuid(toPhone);
  const clean = isTargetBsuid ? toPhone.trim() : cleanPhone(toPhone);
  if (!phoneId || !accessToken || !clean || !audioUrl) {
    console.warn("sendMetaWhatsAppAudioMessage: missing required parameter", {
      phoneId: Boolean(phoneId),
      accessToken: Boolean(accessToken),
      toPhone: Boolean(clean),
      audioUrl: Boolean(audioUrl),
    });
    return null;
  }

  const url = `https://graph.facebook.com/v21.0/${phoneId}/messages`;
  const isOgg = audioUrl.toLowerCase().includes(".ogg");
  const audioPayload: any = { link: audioUrl };
  if (isOgg) {
    audioPayload.voice = true;
  }

  const payload: any = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    type: "audio",
    audio: audioPayload,
  };

  if (isTargetBsuid) {
    payload.recipient = clean;
  } else {
    payload.to = clean;
  }

  const res = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    console.error("Meta Graph API audio error:", res.status);
    throw new Error(parseMetaErrorMessage(data, "Failed to send WhatsApp audio message via Meta API"));
  }
  return data;
}

// Send a WhatsApp template message via Meta Graph API
async function sendMetaWhatsAppTemplate(
  phoneId: string,
  accessToken: string,
  toPhone: string,
  templateName: string,
  languageCode: string = "ar",
  components?: any[]
) {
  const isTargetBsuid = isBsuid(toPhone);
  const clean = isTargetBsuid ? toPhone.trim() : cleanPhone(toPhone);
  if (!phoneId || !accessToken || !clean || !templateName) {
    console.warn("sendMetaWhatsAppTemplate: missing required parameter", {
      phoneId: Boolean(phoneId),
      accessToken: Boolean(accessToken),
      toPhone: Boolean(clean),
      templateName: Boolean(templateName),
    });
    return null;
  }

  const url = `https://graph.facebook.com/v21.0/${phoneId}/messages`;
  const templateObj: any = {
    name: templateName,
    language: {
      code: languageCode || "ar",
    },
  };

  if (Array.isArray(components) && components.length > 0) {
    templateObj.components = components;
  }

  const payload: any = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    type: "template",
    template: templateObj,
  };

  if (isTargetBsuid) {
    payload.recipient = clean;
  } else {
    payload.to = clean;
  }

  const res = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    console.error("Meta Graph API template error:", res.status);
    throw new Error(parseMetaErrorMessage(data, "Failed to send WhatsApp template via Meta API"));
  }
  return data;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 8192;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk as any);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[a-zA-Z0-9_\-\.\/]+;base64,/, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

interface ProcessedMediaResult {
  publicUrl: string | null;
  mimeType?: string;
  base64?: string;
}

// Download media from Meta Graph API and upload to Supabase Storage whatsapp-media bucket
async function processIncomingMedia(
  supabase: any,
  mediaId: string,
  accessToken: string,
  conversationId: string,
  suggestedFilename: string,
  includeBase64 = false
): Promise<ProcessedMediaResult> {
  try {
    if (!mediaId || !accessToken) return { publicUrl: null };

    // 1. Get media URL
    const metaMediaRes = await fetch(`https://graph.facebook.com/v21.0/${mediaId}`, {
      signal: AbortSignal.timeout(15000),
      headers: { "Authorization": `Bearer ${accessToken}` },
    });
    if (!metaMediaRes.ok) return { publicUrl: null };
    const mediaMeta = await metaMediaRes.json();
    const directUrl = mediaMeta?.url;
    if (!directUrl) return { publicUrl: null };

    // 2. Download media binary
    const fileRes = await fetch(directUrl, {
      signal: AbortSignal.timeout(30000),
      headers: { "Authorization": `Bearer ${accessToken}` },
    });
    if (!fileRes.ok) return { publicUrl: null };
    const arrayBuffer = await fileRes.arrayBuffer();

    // 3. Upload to Supabase Storage
    const ext = suggestedFilename.includes(".") ? suggestedFilename.split(".").pop() : "jpg";
    const storagePath = `conv_${conversationId}/${Date.now()}_${mediaId}.${ext}`;

    const contentType = mediaMeta.mime_type || (ext === "ogg" ? "audio/ogg" : "image/jpeg");

    const { error: uploadError } = await supabase.storage
      .from("whatsapp-media")
      .upload(storagePath, arrayBuffer, {
        contentType,
        upsert: true,
      });

    if (uploadError) {
      console.warn("Storage upload error:", uploadError);
      return { publicUrl: null };
    }

    const { data: publicUrlData } = supabase.storage
      .from("whatsapp-media")
      .getPublicUrl(storagePath);

    const publicUrl = publicUrlData?.publicUrl || null;
    const base64 = includeBase64 ? arrayBufferToBase64(arrayBuffer) : undefined;

    return { publicUrl, mimeType: contentType, base64 };
  } catch (err) {
    console.error("processIncomingMedia error:", err);
    return { publicUrl: null };
  }
}

const WEEKDAY_NAMES_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEKDAY_NAMES_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

// Parse any UTC ISO date string into clinic local parts (YYYY-MM-DD, HH:mm, minutesOfDay, dayOfWeek)
function parseLocalAppointmentTime(
  isoStr: string,
  timeZone: string = "Africa/Cairo"
): { dateStr: string; timeStr: string; startMin: number; dayOfWeek: number } {
  const date = new Date(isoStr);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
  });

  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") {
      parts[part.type] = part.value;
    }
  }

  let hour = parts.hour || "00";
  if (hour === "24") hour = "00";
  const minute = parts.minute || "00";
  const year = parts.year || "";
  const month = parts.month || "";
  const day = parts.day || "";

  const dateStr = `${year}-${month}-${day}`;
  const timeStr = `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
  const startMin = parseInt(hour, 10) * 60 + parseInt(minute, 10);

  const shortDays: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const dayOfWeek = shortDays[parts.weekday] ?? date.getUTCDay();

  return { dateStr, timeStr, startMin, dayOfWeek };
}

// Losslessly convert local clinic date & time to exact UTC ISO string for DB storage
function localDateTimeToUtcIso(
  dateStr: string,
  timeStr: string,
  timeZone: string = "Africa/Cairo"
): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  let utcMs = Date.UTC(y, m - 1, d, hh, mm, 0);

  for (let i = 0; i < 3; i++) {
    const parsed = parseLocalAppointmentTime(new Date(utcMs).toISOString(), timeZone);
    const [pY, pM, pD] = parsed.dateStr.split("-").map(Number);
    const [pH, pMin] = parsed.timeStr.split(":").map(Number);

    const formattedUtcMs = Date.UTC(pY, pM - 1, pD, pH, pMin, 0);
    const desiredUtcMs = Date.UTC(y, m - 1, d, hh, mm, 0);
    const diff = formattedUtcMs - desiredUtcMs;
    if (diff === 0) break;
    utcMs -= diff;
  }
  return new Date(utcMs).toISOString();
}

// Get current date, time, and day of week in clinic local timezone
function getClinicNow(timeZone: string = "Africa/Cairo") {
  const now = new Date();
  const { dateStr, timeStr, startMin, dayOfWeek } = parseLocalAppointmentTime(now.toISOString(), timeZone);
  const dayEn = WEEKDAY_NAMES_EN[dayOfWeek];
  const dayAr = WEEKDAY_NAMES_AR[dayOfWeek];
  return {
    dateStr,
    timeStr,
    minutesOfDay: startMin,
    dayOfWeek,
    dayEn,
    dayAr,
    display: `${dateStr} (${dayEn} / ${dayAr})`,
  };
}

// Format time string (HH:mm) into Arabic and English 12-hour format (e.g. "07:00 مساءً" / "07:00 PM")
function formatTime12h(timeStr: string): { ar: string; en: string; time12: string } {
  const [hh, mm] = (timeStr || "00:00").split(":").map(Number);
  const periodEn = hh >= 12 ? "PM" : "AM";
  const periodAr = hh >= 12 ? "مساءً" : "صباحاً";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  const timeFormatted = `${String(h12).padStart(2, "0")}:${String(mm || 0).padStart(2, "0")}`;
  return {
    time12: `${timeFormatted} ${periodEn}`,
    en: `${timeFormatted} ${periodEn}`,
    ar: `${timeFormatted} ${periodAr}`,
  };
}

// Fetch upcoming booked appointments for a registered patient within the clinic horizon
async function fetchPatientUpcomingAppointments(
  supabase: any,
  patientId: string,
  clinicNow: { dateStr: string; minutesOfDay: number },
  timeZone: string = "Africa/Cairo",
  daysAhead: number = 14
): Promise<any[]> {
  if (!patientId) return [];

  const startUtc = new Date(Date.parse(`${clinicNow.dateStr}T00:00:00Z`) - 24 * 3600 * 1000).toISOString();
  const endUtc = new Date(Date.parse(`${clinicNow.dateStr}T23:59:59Z`) + (Math.max(daysAhead, 7) + 1) * 24 * 3600 * 1000).toISOString();

  const { data: rawApts, error } = await supabase
    .from("appointments")
    .select("id, appointment_at, duration_minutes, status, assigned_user_id, appointment_type, notes")
    .eq("patient_id", patientId)
    .neq("status", "Cancelled")
    .gte("appointment_at", startUtc)
    .lte("appointment_at", endUtc)
    .order("appointment_at", { ascending: true });

  if (error || !Array.isArray(rawApts) || rawApts.length === 0) return [];

  const doctorIds = Array.from(new Set(rawApts.map((a: any) => a.assigned_user_id).filter(Boolean)));
  const doctorMap = new Map<string, string>();
  if (doctorIds.length > 0) {
    const { data: doctors } = await supabase
      .from("user_profiles")
      .select("user_id, full_name")
      .in("user_id", doctorIds);
    (doctors || []).forEach((d: any) => doctorMap.set(d.user_id, d.full_name));
  }

  const result: any[] = [];
  for (const apt of rawApts) {
    const local = parseLocalAppointmentTime(apt.appointment_at, timeZone);
    if (local.dateStr < clinicNow.dateStr) continue;
    const duration = Number(apt.duration_minutes) || 60;
    if (local.dateStr === clinicNow.dateStr && (local.startMin + duration) <= clinicNow.minutesOfDay) {
      continue;
    }

    const t12 = formatTime12h(local.timeStr);
    const dayAr = WEEKDAY_NAMES_AR[local.dayOfWeek] || "";
    const dayEn = WEEKDAY_NAMES_EN[local.dayOfWeek] || "";
    const rawDocName = doctorMap.get(apt.assigned_user_id) || "";
    const docClean = rawDocName ? rawDocName.replace(/^(dr\.?|د\.?|دكتور|دكتورة)\s+/i, "").trim() : "";
    const doctorDisplay = docClean ? `Dr. ${docClean}` : "General Clinic";
    const doctorAr = docClean ? `د. ${docClean}` : "العيادة العامة";

    let relativeLabel = "";
    if (local.dateStr === clinicNow.dateStr) {
      relativeLabel = " [اليوم / Today]";
    } else {
      const targetTime = Date.parse(`${local.dateStr}T12:00:00Z`);
      const todayTime = Date.parse(`${clinicNow.dateStr}T12:00:00Z`);
      const diffDays = Math.round((targetTime - todayTime) / (24 * 3600 * 1000));
      if (diffDays === 1) {
        relativeLabel = " [غداً / Tomorrow]";
      } else if (diffDays > 1) {
        relativeLabel = ` [بعد ${diffDays} أيام / In ${diffDays} days]`;
      }
    }

    result.push({
      id: apt.id,
      date: local.dateStr,
      time24: local.timeStr,
      time12: t12.time12,
      timeAr: t12.ar,
      timeEn: t12.en,
      dayAr,
      dayEn,
      relativeLabel,
      doctor: doctorDisplay,
      doctorAr,
      doctor_name: docClean || doctorDisplay,
      visit_type: apt.appointment_type || "Check-up",
      status: apt.status || "Scheduled",
      duration_minutes: duration,
      duration_formatted: duration === 60 ? "ساعة واحدة (1 hour)" : `${duration} دقيقة (${duration} mins)`,
      notes: apt.notes || "",
    });
  }

  return result;
}

// Format patient upcoming appointments into concise, high-visibility reference for Gemini prompt
function formatUpcomingAppointmentsForPrompt(appointments: any[]): string {
  if (!appointments || appointments.length === 0) {
    return `- UPCOMING REGISTERED APPOINTMENTS FOR THIS PATIENT (Directly from Clinic Calendar):
  * No upcoming booked appointments found in the clinic calendar for this patient in the upcoming days.`;
  }

  const lines = appointments.map((apt, index) => {
    return `  ${index + 1}. Appointment ID: ${apt.id}
     - Date: ${apt.date} (${apt.dayAr} / ${apt.dayEn})${apt.relativeLabel}
     - Time: ${apt.timeAr} / ${apt.timeEn} (24-hour: ${apt.time24})
     - Doctor: ${apt.doctor} (${apt.doctorAr})
     - Service / Visit Type: ${apt.visit_type}
     - Status: ${apt.status}
     - Duration: ${apt.duration_formatted}${apt.notes ? `\n     - Notes: ${apt.notes}` : ""}`;
  });

  return `- UPCOMING REGISTERED APPOINTMENTS FOR THIS PATIENT (Directly from Clinic Calendar):
${lines.join("\n")}`;
}

// Send OneSignal push notification to all subscribed clinic staff and doctors
async function sendAppointmentPushNotification(
  supabase: any,
  params: {
    appointmentId: string;
    patientName: string;
    doctorName: string;
    date: string;
    time: string;
    visitType: string;
    assignedUserId?: string | null;
    dayAr?: string;
    dayEn?: string;
    durationMinutes?: number;
  }
): Promise<any> {
  const appId = "1796b727-661f-43cb-9770-1b3938e4db8c";
  let apiKey = (Deno.env.get("ONESIGNAL_REST_API_KEY") || "").trim();

  if (!apiKey && supabase) {
    try {
      const { data } = await supabase
        .from("clinic_settings")
        .select("onesignal_rest_api_key")
        .eq("id", 1)
        .maybeSingle();
      if (data?.onesignal_rest_api_key) {
        apiKey = String(data.onesignal_rest_api_key).trim();
      }
    } catch (e) {
      console.warn("Could not load onesignal_rest_api_key from clinic_settings:", e);
    }
  }

  if (!apiKey) {
    console.warn("sendAppointmentPushNotification: No OneSignal API key found.");
    return null;
  }

  const {
    appointmentId,
    patientName,
    doctorName,
    date,
    time,
    visitType,
    assignedUserId,
    dayAr = "",
    dayEn = "",
    durationMinutes = 60,
  } = params;

  if (!assignedUserId) {
    console.log("sendAppointmentPushNotification: No assigned doctor user ID. Skipping notification to avoid broadcasting to all users.");
    return null;
  }

  const titleAr = "موعد جديد عبر واتساب 🦷";
  const titleEn = "New WhatsApp Appointment 🦷";

  const dateDisplayAr = dayAr ? `${dayAr} (${date})` : date;
  const dateDisplayEn = dayEn ? `${dayEn} (${date})` : date;
  const durAr = durationMinutes === 60 ? "ساعة واحدة" : `${durationMinutes} دقيقة`;
  const durEn = durationMinutes === 60 ? "1 hour" : `${durationMinutes} mins`;

  const bodyAr = `تم حجز موعد جديد عبر واتساب للمريض ${patientName} معك (${doctorName}) يوم ${dateDisplayAr} الساعة ${time} (${visitType} - المدة ${durAr}).`;
  const bodyEn = `New appointment booked via WhatsApp for ${patientName} with you (${doctorName}) on ${dateDisplayEn} at ${time} (${visitType} - ${durEn}).`;

  const payload: Record<string, unknown> = {
    app_id: appId,
    include_external_user_ids: [assignedUserId],
    channel_for_external_user_ids: "push",
    headings: {
      ar: titleAr,
      en: titleEn,
    },
    contents: {
      ar: bodyAr,
      en: bodyEn,
    },
    data: {
      view: "appointments",
      appointment_id: appointmentId,
      source: "whatsapp_ai",
      assigned_user_id: assignedUserId,
      recipient_user_id: assignedUserId,
      date,
      time,
      patient_name: patientName,
      doctor_name: doctorName,
      visit_type: visitType,
    },
    url: "https://lumin.pages.dev/?view=appointments",
    priority: 10,
    ttl: 86400,
  };

  try {
    const res = await fetch("https://api.onesignal.com/notifications", {
      signal: AbortSignal.timeout(15000),
      method: "POST",
      headers: {
        "Authorization": `Key ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const result = await res.json();
    if (!res.ok) {
      console.warn("OneSignal push notification error:", result);
    } else {
      console.log(`OneSignal push notification sent to assigned doctor [${assignedUserId}]:`, result?.id);
    }
    return result;
  } catch (err) {
    console.error("sendAppointmentPushNotification failed:", err);
    return null;
  }
}

// Send OneSignal push notification for incoming WhatsApp messages to subscribed user types
async function sendIncomingWhatsAppPushNotification(
  supabase: any,
  params: {
    conversationId: string;
    patientName: string;
    phone: string;
    messageContent: string;
    messageType: string;
  }
): Promise<any> {
  const appId = "1796b727-661f-43cb-9770-1b3938e4db8c";
  let apiKey = (Deno.env.get("ONESIGNAL_REST_API_KEY") || "").trim();

  if (!apiKey && supabase) {
    try {
      const { data } = await supabase
        .from("clinic_settings")
        .select("onesignal_rest_api_key")
        .eq("id", 1)
        .maybeSingle();
      if (data?.onesignal_rest_api_key) {
        apiKey = String(data.onesignal_rest_api_key).trim();
      }
    } catch (_) {}
  }

  if (!apiKey) return null;

  // Find all active user IDs whose user type / role has whatsapp_notifications enabled
  const { data: users, error: usersErr } = await supabase
    .from("user_profiles")
    .select(`
      user_id,
      access_roles(id, whatsapp_notifications, role_permissions(page_key, can_view))
    `)
    .eq("active", true);

  if (usersErr || !users || users.length === 0) return null;

  const recipientUserIds: string[] = users
    .filter((u: any) => {
      const role = u.access_roles;
      if (!role) return false;
      if (role.whatsapp_notifications === true) return true;
      const hasPerm = Array.isArray(role.role_permissions) && role.role_permissions.some(
        (p: any) => p.page_key === "whatsapp_notifications" && p.can_view === true
      );
      return hasPerm;
    })
    .map((u: any) => u.user_id);

  if (recipientUserIds.length === 0) {
    return null;
  }

  const { conversationId, patientName, phone, messageContent, messageType } = params;

  const preview = messageType === "audio"
    ? "🎤 رسالة صوتية (Voice Note)"
    : messageType === "image"
    ? "📷 صورة (Photo)"
    : messageType === "document"
    ? "📄 مستند (Document)"
    : (messageContent || "").slice(0, 100);

  const payload: Record<string, unknown> = {
    app_id: appId,
    include_external_user_ids: recipientUserIds,
    channel_for_external_user_ids: "push",
    headings: {
      ar: `رسالة واتساب من ${patientName} 💬`,
      en: `WhatsApp message from ${patientName} 💬`,
    },
    contents: {
      ar: preview,
      en: preview,
    },
    data: {
      view: "whatsapp",
      recipient_user_ids: recipientUserIds,
      conversation_id: conversationId,
      phone,
      patient_name: patientName,
    },
    url: `https://lumin.pages.dev/?view=whatsapp&conversation_id=${conversationId}`,
    priority: 10,
    ttl: 86400,
  };

  try {
    const res = await fetch("https://api.onesignal.com/notifications", {
      signal: AbortSignal.timeout(15000),
      method: "POST",
      headers: {
        "Authorization": `Key ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const result = await res.json();
    if (!res.ok) {
      console.warn("OneSignal incoming WhatsApp push error:", result);
    } else {
      console.log(`OneSignal incoming WhatsApp push sent to ${recipientUserIds.length} user(s):`, result?.id);
    }
    return result;
  } catch (err) {
    console.error("sendIncomingWhatsAppPushNotification failed:", err);
    return null;
  }
}

// Clinic week chronological order: Saturday (6), Sunday (0), Monday (1), Tuesday (2), Wednesday (3), Thursday (4), Friday (5)
const CLINIC_WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5];

function formatDoctorScheduleForPrompt(fullName: string, sched: any): string {
  const days: number[] = Array.isArray(sched?.days)
    ? sched.days
        .map(Number)
        .filter((d: number) => d >= 0 && d <= 6)
        .sort((a: number, b: number) => CLINIC_WEEK_ORDER.indexOf(a) - CLINIC_WEEK_ORDER.indexOf(b))
    : [6, 0, 1, 2, 3, 4];
  if (!days.length) return `- Dr. ${fullName}: No scheduled clinic shifts`;

  const legacyStart = sched?.start || "09:00";
  const legacyEnd = sched?.end || "17:00";
  const daily = (sched?.daily && typeof sched.daily === "object") ? sched.daily : {};

  const shifts = days.map((d: number) => {
    const daySched = daily[String(d)] || { start: legacyStart, end: legacyEnd };
    return `${WEEKDAY_NAMES_AR[d]} / ${WEEKDAY_NAMES_EN[d]} (${daySched.start} - ${daySched.end})`;
  });

  return `- Dr. ${fullName}:\n  * ` + shifts.join("\n  * ");
}

// Resolve appointment duration in minutes. Default is 60 minutes (1 hour) unless specified in admin instructions or passed explicitly.
function resolveAppointmentDuration(
  visitType?: string | null,
  customInstructions?: string | null,
  explicitDuration?: number | null
): number {
  if (explicitDuration && Number.isFinite(explicitDuration) && explicitDuration >= 15) {
    return Math.min(240, explicitDuration);
  }

  if (customInstructions && visitType) {
    const vLower = String(visitType).toLowerCase().trim();
    const lines = customInstructions.split(/\r?\n/);
    for (const line of lines) {
      const lineLower = line.toLowerCase();
      const isRelevant = lineLower.includes(vLower) ||
        (vLower.includes("consult") && (lineLower.includes("consult") || lineLower.includes("كشف") || lineLower.includes("فحص") || lineLower.includes("استشارة"))) ||
        (vLower.includes("clean") && (lineLower.includes("clean") || lineLower.includes("تنظيف"))) ||
        (vLower.includes("check") && (lineLower.includes("check") || lineLower.includes("كشف") || lineLower.includes("فحص"))) ||
        (vLower.includes("endo") && (lineLower.includes("endo") || lineLower.includes("عصب") || lineLower.includes("جذور"))) ||
        (vLower.includes("ortho") && (lineLower.includes("ortho") || lineLower.includes("تقويم"))) ||
        (vLower.includes("extract") && (lineLower.includes("extract") || lineLower.includes("خلع")));

      if (isRelevant) {
        const numMatch = line.match(/(\d{1,3})\s*(?:دقيقة|دقائق|min(?:ute)?s?)/i);
        if (numMatch) {
          const parsed = parseInt(numMatch[1], 10);
          if (parsed >= 15 && parsed <= 240) return parsed;
        }
        if (line.includes("نصف ساعة") || line.includes("half an hour") || line.includes("half hour")) return 30;
        if (line.includes("ربع ساعة") || line.includes("quarter hour")) return 15;
        if (line.includes("ساعة ونصف") || line.includes("hour and a half") || line.includes("1.5 hour")) return 90;
        if (line.includes("ساعتين") || line.includes("2 hours")) return 120;
        if (line.includes("ساعة") || line.includes("1 hour") || line.includes("one hour")) return 60;
      }
    }
  }

  // Default duration is 60 minutes (1 hour)
  return 60;
}

// Gemini Tools Schema Builder (Dynamically populated with active clinic doctors and services)
function buildGeminiTools(doctorNames: string[] = [], visitTypeNames: string[] = []) {
  const docExamples = doctorNames.length > 0 ? doctorNames.slice(0, 5).join(", ") : "Mohamed Gazzar, Salma, Mariam";
  const vtExamples = visitTypeNames.length > 0 ? visitTypeNames.slice(0, 8).join(", ") : "Check-up, Cleaning, Consultation, Extraction";

  return [
    {
      functionDeclarations: [
        {
          name: "check_available_slots",
          description: "Check available appointment slots for a specific date or across upcoming days (e.g. for a whole week or doctor's next vacancies) according to doctors' actual working days, shift hours, and already booked appointments.",
          parameters: {
            type: "OBJECT",
            properties: {
              date: {
                type: "STRING",
                description: "Start date or specific date in YYYY-MM-DD format (e.g. 2026-09-26)",
              },
              days_ahead: {
                type: "INTEGER",
                description: "Optional number of days to scan (1 to 7). Set to 7 when patient asks for next week, upcoming vacancies, or availability without specifying an exact day.",
              },
              doctor_name: {
                type: "STRING",
                description: `Optional preferred doctor name (e.g. ${docExamples})`,
              },
              duration_minutes: {
                type: "INTEGER",
                description: "Appointment duration in minutes to check slot availability for. Defaults to 60 (1 hour). Use an exception duration (e.g. 30, 45, 90) ONLY if specified in the admin instructions for this service.",
              },
              visit_type: {
                type: "STRING",
                description: `Patient-requested visit type / service (e.g. ${vtExamples}). Use Ortho only when the patient asks about orthodontic care, including braces, aligners, or an orthodontic consultation or follow-up. A doctor preference alone does not establish the service. Used to determine doctor eligibility and appointment duration.`,
              },
            },
            required: ["date"],
          },
        },
        {
          name: "get_patient_appointments",
          description: "Retrieve existing and upcoming booked appointments for the patient to verify or confirm their booking details (date, exact time, doctor, visit type, and status). ALWAYS call this tool (or refer to the patient's upcoming appointments in context) when the patient asks to confirm their appointment, asks what time their appointment is ('الساعة كام', 'تأكيد الميعاد'), or inquires about an existing booking.",
          parameters: {
            type: "OBJECT",
            properties: {
              patient_id: {
                type: "STRING",
                description: "Optional ID of the patient. If omitted, uses the currently identified patient profile for this conversation.",
              },
              date: {
                type: "STRING",
                description: "Optional specific date in YYYY-MM-DD format (e.g. tomorrow's date or a requested day) to check appointments for.",
              },
              days_ahead: {
                type: "INTEGER",
                description: "Optional number of days ahead to scan (1 to 14, default 7).",
              },
            },
          },
        },
        {
          name: "confirm_patient_appointment",
          description: "Confirm an existing booked appointment for a patient when they explicitly state they want to confirm it (e.g. 'كنت باكد المعاد', 'تأكيد الحجز', 'أؤكد حضوري', 'Confirm my appointment'). Updates the appointment status to 'Confirmed' in the clinic calendar so clinic staff know the patient will attend.",
          parameters: {
            type: "OBJECT",
            properties: {
              appointment_id: {
                type: "STRING",
                description: "The ID of the existing appointment to confirm.",
              },
              notes: {
                type: "STRING",
                description: "Optional confirmation note (e.g. 'Confirmed by patient via WhatsApp').",
              },
            },
            required: ["appointment_id"],
          },
        },
        {
          name: "lookup_patient",
          description: "Search clinic database for existing registered patient(s) by mobile phone number OR by patient full name. If a phone number is provided but no record is found under that number, provide the patient's full name to check if an existing clinic file already exists under an older or different phone number. STRICT PRIVACY RULE: NEVER suggest or reveal patient names from the database to the customer. Returns matching patient record if found, or alerts if duplicate records exist under this number.",
          parameters: {
            type: "OBJECT",
            properties: {
              phone: {
                type: "STRING",
                description: "The mobile phone number to look up (e.g. 07701234567 or +9647701234567 or 01012345678).",
              },
              patient_name: {
                type: "STRING",
                description: "Optional patient full name to check if a registered clinic file already exists under an older or different phone number.",
              },
            },
            required: ["phone"],
          },
        },
        {
          name: "assign_patient",
          description: "Assign and link an existing registered patient profile to this WhatsApp conversation by patient_id OR by patient_name. Pass phone to update the patient's registered phone number on file when they provide a new or updated contact number.",
          parameters: {
            type: "OBJECT",
            properties: {
              patient_id: {
                type: "STRING",
                description: "Optional ID of the patient if already selected or known among duplicates",
              },
              patient_name: {
                type: "STRING",
                description: "The name of the patient being assigned.",
              },
              phone: {
                type: "STRING",
                description: "Optional phone number associated with the patient profile or new phone number to update on their file.",
              },
            },
          },
        },
        {
          name: "create_patient",
          description: "Create a new patient record in the clinic database and assign this mobile number to them. CRITICAL: ONLY call this tool when the patient is confirmed to be a new patient (i.e. not one of the existing duplicate profiles and not already registered), after asking for and receiving their full name. FORBIDDEN to call this if a patient name was already fetched or attached to this phone number (call book_appointment directly instead).",
          parameters: {
            type: "OBJECT",
            properties: {
              patient_name: {
                type: "STRING",
                description: "Full name of the new patient (e.g. 'عمر أحمد علي').",
              },
              phone: {
                type: "STRING",
                description: "Optional mobile number to assign to the new patient. If omitted, uses current conversation's phone number.",
              },
              force_new: {
                type: "BOOLEAN",
                description: "Set to true only if the user explicitly confirms they are a new patient and not an existing registered patient found under their name.",
              },
            },
            required: ["patient_name"],
          },
        },
        {
          name: "book_appointment",
          description: "Book an appointment for a patient in the clinic calendar. Automatically re-uses and links the existing patient profile attached to this phone number. ONLY call this tool after verifying that the requested slot is present in available_slots and NOT in occupied_slots. For patients who already have an actual profile, DO NOT ask them for their phone number again; you may confirm with them the phone number associated with their profile if needed.",
          parameters: {
            type: "OBJECT",
            properties: {
              patient_name: {
                type: "STRING",
                description: "Full name of the patient",
              },
              patient_id: {
                type: "STRING",
                description: "Optional ID of the patient if already selected or known among duplicates",
              },
              date: {
                type: "STRING",
                description: "Date in YYYY-MM-DD format",
              },
              time: {
                type: "STRING",
                description: "Time in 24-hour HH:mm format (e.g. 11:00, 16:30)",
              },
              doctor_name: {
                type: "STRING",
                description: `Doctor name if specified by patient (e.g. ${docExamples})`,
              },
              visit_type: {
                type: "STRING",
                description: `Type of visit / service (e.g. ${vtExamples})`,
              },
              duration_minutes: {
                type: "INTEGER",
                description: "Appointment duration in minutes to reserve on the clinic calendar. Defaults to 60 (1 hour). Use an exception duration (e.g. 30, 45, 90) ONLY if specified in the admin instructions for this service.",
              },
              notes: {
                type: "STRING",
                description: "Any extra notes or symptoms provided by the patient",
              },
              phone: {
                type: "STRING",
                description: "Patient mobile phone number (e.g. 01012345678, +201012345678)",
              },
            },
            required: ["patient_name", "date", "time"],
          },
        },
        {
          name: "get_treatment_price",
          description: "Query the clinic's live treatment price list (dental_operations and dental_specialties) for a treatment, procedure, or service the patient is asking about. Returns matching treatments along with the minimum price (min_price), maximum price (max_price), and average price (average_price) in EGP. ALWAYS call this tool whenever the patient asks about the price, cost, or fee of any treatment or procedure (e.g. 'سعر علاج العصب؟', 'بكام الحشو؟', 'how much is cleaning?').",
          parameters: {
            type: "OBJECT",
            properties: {
              treatment_query: {
                type: "STRING",
                description: "The treatment, procedure, or dental service the patient is asking about, in Arabic or English (e.g. 'علاج العصب', 'حشو عصب', 'root canal', 'حشو تجميلي', 'تنظيف', 'خلع', 'تركيبات', 'تقويم', 'زراعة', 'كشف').",
              },
            },
            required: ["treatment_query"],
          },
        },
        {
          name: "request_human_support",
          description: "Call this when the patient has a complex medical question, complains about an emergency, or explicitly requests to speak with a human receptionist/doctor.",
          parameters: {
            type: "OBJECT",
            properties: {
              reason: {
                type: "STRING",
                description: "Short reason why human intervention is required",
              },
            },
            required: ["reason"],
          },
        },
      ],
    },
  ];
}

// Execute tool calls against Supabase DB
async function whatsappPatientIsAllowed(
  supabase: any,
  conversation: any,
  patientId: string,
  candidatePhone?: string,
  candidateName?: string
): Promise<boolean> {
  if (!patientId) return false;
  if (patientId === conversation.patient_id) return true; // Existing staff/sender-authorized link.
  const isMasked = isBsuid(conversation.phone);
  if (!isMasked) {
    const matches = await findPatientsByPhone(supabase, conversation.phone);
    return matches.some((patient: any) => patient.id === patientId);
  }
  // Masked BSUID conversation:
  // 1. Direct WhatsApp code link
  const waMatches = await findPatientsByWhatsApp(supabase, conversation.phone);
  if (waMatches.some((patient: any) => patient.id === patientId)) return true;

  // 2. Verified identity by phone + name matching
  const clean = cleanPhone(candidatePhone || "");
  if (clean && !isBsuid(clean)) {
    const phoneMatches = await findPatientsByPhone(supabase, clean);
    const matchedP = phoneMatches.find((p: any) => p.id === patientId);
    if (matchedP) {
      const nameToCheck = (candidateName || conversation.patient_name || "").trim();
      if (nameToCheck && namesMatch(nameToCheck, matchedP.name)) {
        return true;
      }
    }
  }

  // 3. Verified by stated patient name matching the target patient record
  const nameToCheck = (candidateName || conversation.patient_name || "").trim();
  if (nameToCheck) {
    const { data: targetP } = await supabase
      .from("patients")
      .select("id, name")
      .eq("id", patientId)
      .maybeSingle();
    if (targetP && namesMatch(nameToCheck, targetP.name)) {
      return true;
    }
  }

  return false;
}

const TREATMENT_PRICE_STOP_WORDS = new Set([
  "سعر",
  "اسعار",
  "الاسعار",
  "السعر",
  "بكام",
  "بكم",
  "كم",
  "تكلفه",
  "تكلفة",
  "تمن",
  "ثمن",
  "ممكن",
  "اعرف",
  "عايز",
  "عايزه",
  "محتاج",
  "محتاجه",
  "علاج",
  "اسنان",
  "الاسنان",
  "ضرس",
  "الضرس",
  "سن",
  "سنه",
  "العياده",
  "عندكم",
  "في",
  "من",
  "على",
  "عن",
  "لو",
  "سمحت",
  "price",
  "prices",
  "cost",
  "fee",
  "fees",
  "how",
  "much",
  "is",
  "are",
  "the",
  "for",
  "of",
  "a",
  "an",
  "treatment",
  "dental",
  "tooth",
  "teeth",
]);

const TREATMENT_PRICE_SYNONYM_GROUPS: Array<{
  phrases: string[];
  terms: string[];
  isCheckup?: boolean;
}> = [
  {
    phrases: ["اعاده علاج العصب", "اعاده علاج عصب", "اعاده علاج الجذور", "root canal retreatment", "root canal re treatment"],
    terms: ["اعاده علاج العصب", "اعاده علاج الجذور", "root canal retreatment", "root canal re treatment"],
  },
  {
    phrases: ["حشو عصب", "حشو العصب", "علاج عصب", "علاج العصب", "علاج جذور", "حشو جذور", "root canal"],
    terms: ["عصب", "جذور", "اعصاب", "root canal", "endodontic", "rct"],
  },
  {
    phrases: ["حشو تجميلي", "حشو عادي", "حشو ضوئي", "composite filling"],
    terms: ["حشو", "حشوه", "حشوات", "تجميلي", "كمبوزيت", "املجم", "filling", "restoration", "composite", "amalgam", "glass ionomer"],
  },
  {
    phrases: ["تنظيف جير", "تنظيف الاسنان", "تنظيف اسنان", "تلميع الاسنان", "scaling and polishing"],
    terms: ["تنظيف", "جير", "تلميع", "لثه", "cleaning", "scaling", "polishing", "prophylaxis"],
  },
  {
    phrases: ["خلع ضرس العقل", "ضرس العقل", "wisdom tooth"],
    terms: ["عقل", "wisdom"],
  },
  {
    phrases: ["خلع جراحي", "surgical extraction", "surgical tooth extraction"],
    terms: ["جراحي", "surgical extraction", "surgical tooth extraction"],
  },
  {
    phrases: [],
    terms: ["خلع", "extraction", "extract"],
  },
  {
    phrases: ["تركيبات ثابته", "تركيبات متحركه", "طربوش اسنان", "طربوش زيركون", "dental crown"],
    terms: ["تركيب", "تركيبه", "تركيبات", "طربوش", "تاج", "جسر", "كوبري", "زيركون", "بورسلين", "فينير", "ايماكس", "crown", "bridge", "prostho", "prosthetic", "zircon", "zirconia", "porcelain", "pfm", "emax", "veneer", "denture"],
  },
  {
    phrases: ["تقويم اسنان", "تقويم الاسنان", "تقويم شفاف", "clear aligner"],
    terms: ["تقويم", "سلك", "شفاف", "ortho", "orthodontic", "braces", "aligner", "retainer", "invisalign"],
  },
  {
    phrases: ["زراعه اسنان", "زراعة اسنان", "زراعه الاسنان", "زراعة الاسنان", "dental implant"],
    terms: ["زراعه", "زرع", "غرسه", "implant", "implants", "implantology"],
  },
  {
    phrases: ["تبييض الاسنان", "تبييض اسنان", "تبييض ليزر", "teeth whitening"],
    terms: ["تبييض", "ليزر", "whitening", "bleaching"],
  },
  {
    phrases: ["اسنان اطفال", "علاج اطفال", "pediatric dental"],
    terms: ["اطفال", "لبني", "لبنيه", "pediatric", "pedo", "pedodontics", "pulpotomy", "stainless"],
  },
  {
    phrases: ["كشف اسنان", "كشف واستشاره", "check up", "check-up"],
    terms: ["كشف", "فحص", "استشاره", "تشخيص", "consultation", "checkup", "check up", "exam", "examination"],
    isCheckup: true,
  },
  {
    phrases: ["اشعه بانوراما", "اشعه مقطعيه", "x-ray"],
    terms: ["اشعه", "بانوراما", "xray", "x ray", "radiograph", "cbct", "panorama"],
  },
  {
    phrases: ["نايت جارد", "واقي ليلي", "night guard"],
    terms: ["نايت جارد", "واقي", "night guard", "nightguard", "splint"],
  },
];

function normalizeTreatmentPriceText(value: unknown): string {
  return String(value || "")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTreatmentSearchProfile(rawQuery: string) {
  const originalQuery = normalizeTreatmentPriceText(rawQuery);
  let remaining = originalQuery;
  const expandedTerms = new Set<string>();
  let isCheckupQuery = false;

  for (const group of TREATMENT_PRICE_SYNONYM_GROUPS) {
    let matchedPhrase = false;
    for (const phrase of group.phrases) {
      const normPhrase = normalizeTreatmentPriceText(phrase);
      if (normPhrase && remaining.includes(normPhrase)) {
        matchedPhrase = true;
        remaining = remaining.replaceAll(normPhrase, " ").replace(/\s+/g, " ").trim();
      }
    }
    if (matchedPhrase) {
      for (const term of group.terms) {
        expandedTerms.add(normalizeTreatmentPriceText(term));
      }
      if (group.isCheckup) isCheckupQuery = true;
    }
  }

  const remainingTokens = remaining
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !TREATMENT_PRICE_STOP_WORDS.has(t));

  for (const token of remainingTokens) {
    expandedTerms.add(token);
    const bareToken = token.startsWith("ال") && token.length >= 4 ? token.slice(2) : token;
    if (bareToken !== token) expandedTerms.add(bareToken);
    for (const group of TREATMENT_PRICE_SYNONYM_GROUPS) {
      const normTerms = group.terms.map(normalizeTreatmentPriceText);
      if (
        normTerms.some(
          (term) =>
            term === token ||
            term === bareToken ||
            (bareToken.length >= 3 && term.includes(bareToken)) ||
            (term.length >= 3 && bareToken.includes(term))
        )
      ) {
        for (const term of normTerms) {
          expandedTerms.add(term);
        }
        if (group.isCheckup) isCheckupQuery = true;
      }
    }
  }

  const normalizedQuery = originalQuery.split(" ").filter((token) => !TREATMENT_PRICE_STOP_WORDS.has(token)).join(" ");
  return {
    normalizedQuery,
    expandedTerms: Array.from(expandedTerms).filter(Boolean),
    isCheckupQuery,
  };
}

function scoreTreatmentOperation(
  op: { name?: string; code?: string },
  profile: ReturnType<typeof extractTreatmentSearchProfile>
): number {
  const normName = normalizeTreatmentPriceText(op.name);
  const normCode = normalizeTreatmentPriceText(op.code);
  const nameTokens = ` ${normName} `;
  const isRetreatment = /\broot canal (?:re treatment|retreatment)\b/.test(normName);
  const asksForRetreatment = profile.expandedTerms.includes("root canal re treatment");
  if (isRetreatment && profile.expandedTerms.includes("root canal") && !asksForRetreatment) return 0;

  let score = 0;
  if (profile.normalizedQuery) {
    if (normName === profile.normalizedQuery || normCode === profile.normalizedQuery) {
      score += 100;
    } else if (nameTokens.includes(` ${profile.normalizedQuery} `)) {
      score += 60;
    }
  }

  for (const term of profile.expandedTerms) {
    if (!term) continue;
    if (nameTokens.includes(` ${term} `)) {
      score += 30;
    }
  }

  return score;
}

async function queryTreatmentPriceRange(supabase: any, rawQuery: string) {
  const query = String(rawQuery || "").trim();
  if (!query) {
    return {
      found: false,
      query: "",
      error: "Please provide a treatment or service name to look up.",
    };
  }

  const [{ data: operations, error: opsErr }, { data: specialties, error: specErr }, { data: settings }] = await Promise.all([
    supabase
      .from("dental_operations")
      .select("id, specialty_id, code, name, price, active")
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("dental_specialties")
      .select("id, name, active")
      .eq("active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("clinic_settings")
      .select("diagnosis_fee_default")
      .eq("id", 1)
      .maybeSingle(),
  ]);

  if (opsErr) {
    console.warn("dental_operations lookup failed:", opsErr.message || opsErr);
    return {
      found: false,
      query,
      error: "Treatment prices are temporarily unavailable.",
    };
  }
  if (specErr) {
    console.warn("dental_specialties lookup warning:", specErr.message || specErr);
  }

  const specialtyMap = new Map<string, string>(
    (specialties || []).map((s: any) => [String(s.id), String(s.name || "").trim()])
  );

  const profile = extractTreatmentSearchProfile(query);
  const scored = (operations || [])
    .map((op: any) => {
      const price = Number(op.price);
      const specialtyName = specialtyMap.get(String(op.specialty_id || "")) || "";
      const score = scoreTreatmentOperation(op, profile);
      return {
        id: op.id,
        name: String(op.name || "").trim(),
        code: String(op.code || "").trim(),
        specialty: specialtyName,
        price: Number.isFinite(price) ? price : 0,
        score,
      };
    })
    .filter((item: any) => item.score > 0 && item.price > 0);

  const normalizedQuery = profile.normalizedQuery;
  const exactCodeMatches = scored.filter((item: any) => normalizeTreatmentPriceText(item.code) === normalizedQuery && item.code);
  const directNameMatches = normalizedQuery
    ? scored.filter((item: any) => ` ${normalizeTreatmentPriceText(item.name)} `.includes(` ${normalizedQuery} `))
    : [];
  const matched = (exactCodeMatches.length ? exactCodeMatches : directNameMatches.length ? directNameMatches : scored)
    .sort((a: any, b: any) => b.score - a.score || a.price - b.price);

  if (matched.length === 0 && profile.isCheckupQuery) {
    const diagnosisFee = Number(settings?.diagnosis_fee_default);
    if (Number.isFinite(diagnosisFee) && diagnosisFee > 0) {
      return {
        found: true,
        query,
        currency: "EGP",
        matched_count: 1,
        min_price: diagnosisFee,
        max_price: diagnosisFee,
        average_price: diagnosisFee,
        is_single_price: true,
        matched_operations: [
          {
            name: "Clinic Consultation / Diagnosis Fee",
            specialty: "Consultation",
            price: diagnosisFee,
          },
        ],
      };
    }
  }

  if (matched.length === 0) {
    return {
      found: false,
      query,
      currency: "EGP",
      matched_count: 0,
      min_price: null,
      max_price: null,
      average_price: null,
      matched_operations: [],
      available_specialties: (specialties || []).map((s: any) => s.name).filter(Boolean),
    };
  }

  const prices = matched.map((item: any) => item.price);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const avgPrice = Math.round(prices.reduce((sum: number, p: number) => sum + p, 0) / prices.length);

  return {
    found: true,
    query,
    currency: "EGP",
    matched_count: matched.length,
    min_price: minPrice,
    max_price: maxPrice,
    average_price: avgPrice,
    is_single_price: minPrice === maxPrice,
    matched_operations: matched.slice(0, 12).map((item: any) => ({
      name: item.name,
      specialty: item.specialty || null,
      price: item.price,
    })),
  };
}

const ORTHODONTICS_ONLY_DOCTOR_ID = "a979c282-af10-4394-934d-c4594b016c9b";

function isOrthodonticVisit(visitType: unknown): boolean {
  const service = String(visitType || "").trim().toLowerCase();
  return /^(?:ortho|orthodontics?|orthodontic (?:treatment|consultation|follow[- ]up)|braces|(?:clear )?aligners?|invisalign|retainers?|(?:كشف |استشارة |متابعة )?(?:ال)?تقويم(?: (?:الأسنان|الاسنان|أسنان|اسنان|شفاف))?)$/u.test(service);
}

async function handleGeminiToolCall(
  supabase: any,
  call: { name: string; args: any },
  conversation: any,
  timeZone: string = "Africa/Cairo",
  customInstructions: string = ""
): Promise<any> {
  const { name, args } = call;
  const clinicNow = getClinicNow(timeZone);

  if (name === "check_available_slots") {
    const rawTargetDate = String(args.date || "").trim();
    if (!rawTargetDate || !/^\d{4}-\d{2}-\d{2}$/.test(rawTargetDate)) {
      return {
        available: false,
        error: "Invalid date format. Please provide YYYY-MM-DD.",
        available_slots: [],
        occupied_slots: [],
      };
    }

    const durationMinutes = resolveAppointmentDuration(
      args.visit_type,
      customInstructions,
      Number(args.duration_minutes)
    );
    const daysAhead = Math.min(Math.max(Number(args.days_ahead) || 1, 1), 7);

    // Fetch active doctors and their HR staff settings (weekly_schedule) in parallel
    const [{ data: activeDoctors }, { data: staffSettings }] = await Promise.all([
      supabase
        .from("user_profiles")
        .select("user_id, full_name")
        .eq("is_doctor", true)
        .eq("active", true),
      supabase
        .from("hr_staff_settings")
        .select("user_id, weekly_schedule"),
    ]);

    const settingsMap = new Map((staffSettings || []).map((s: any) => [s.user_id, s.weekly_schedule]));

    const eligibleForOrthodontist = isOrthodonticVisit(args.visit_type);
    const doctorList = (activeDoctors || []).map((doc: any) => {
      const sched: any = settingsMap.get(doc.user_id) || {};
      const days: number[] = Array.isArray(sched.days)
        ? sched.days
            .map(Number)
            .filter((d: number) => d >= 0 && d <= 6)
            .sort((a: number, b: number) => CLINIC_WEEK_ORDER.indexOf(a) - CLINIC_WEEK_ORDER.indexOf(b))
        : [6, 0, 1, 2, 3, 4];
      const daily = (sched.daily && typeof sched.daily === "object") ? sched.daily : {};
      return {
        userId: doc.user_id,
        fullName: doc.full_name,
        days,
        daily,
        start: sched.start || "09:00",
        end: sched.end || "17:00",
      };
    });

    let selectedDoctor: any = null;
    if (args.doctor_name) {
      const search = String(args.doctor_name).toLowerCase().replace(/^dr\.?\s*/i, "").trim();
      selectedDoctor = doctorList.find((d: any) => d.fullName.toLowerCase().includes(search));
    }

    if (!eligibleForOrthodontist && selectedDoctor?.userId === ORTHODONTICS_ONLY_DOCTOR_ID) {
      return {
        available: false,
        available_slots: [],
        message: "This doctor only accepts new WhatsApp appointment requests for orthodontics. If the patient's service is unclear, ask what they need. For other services, check availability with other doctors.",
      };
    }

    const eligibleDoctors = doctorList.filter((doc: any) =>
      eligibleForOrthodontist || doc.userId !== ORTHODONTICS_ONLY_DOCTOR_ID
    );

    // Helper for computing slot availability for a single date
    const computeDateAvailability = async (targetDate: string) => {
      const targetDayOfWeek = new Date(`${targetDate}T12:00:00Z`).getUTCDay();
      const dayEn = WEEKDAY_NAMES_EN[targetDayOfWeek];
      const dayAr = WEEKDAY_NAMES_AR[targetDayOfWeek];

      if (selectedDoctor && !selectedDoctor.days.includes(targetDayOfWeek)) {
        return {
          available: false,
          doctorWorks: false,
          date: targetDate,
          day: `${dayAr} / ${dayEn}`,
          dayAr,
          dayEn,
          duration_minutes: durationMinutes,
          duration_formatted: durationMinutes === 60 ? "ساعة واحدة (1 hour)" : `${durationMinutes} دقيقة (${durationMinutes} mins)`,
          doctor: `Dr. ${selectedDoctor.fullName}`,
          available_slots: [],
          occupied_slots: [],
          total_free: 0,
          total_occupied: 0,
        };
      }

      const workingDoctors = selectedDoctor
        ? [selectedDoctor]
        : eligibleDoctors.filter((d: any) => d.days.includes(targetDayOfWeek));

      if (workingDoctors.length === 0) {
        return {
          available: false,
          doctorWorks: false,
          date: targetDate,
          day: `${dayAr} / ${dayEn}`,
          dayAr,
          dayEn,
          duration_minutes: durationMinutes,
          duration_formatted: durationMinutes === 60 ? "ساعة واحدة (1 hour)" : `${durationMinutes} دقيقة (${durationMinutes} mins)`,
          doctor: selectedDoctor ? `Dr. ${selectedDoctor.fullName}` : "All Available Doctors",
          available_slots: [],
          occupied_slots: [],
          total_free: 0,
          total_occupied: 0,
        };
      }

      const candidateSlotsSet = new Set<string>();
      let maxShiftEndMin = 0;
      const stepMin = durationMinutes >= 60 ? 60 : 30;
      for (const doc of workingDoctors) {
        const daySched = doc.daily[String(targetDayOfWeek)] || { start: doc.start, end: doc.end };
        const [sh, sm] = (daySched.start || "09:00").split(":").map(Number);
        const [eh, em] = (daySched.end || "17:00").split(":").map(Number);
        let m = sh * 60 + sm;
        const endM = eh * 60 + em;
        if (endM > maxShiftEndMin) maxShiftEndMin = endM;
        while (m + durationMinutes <= endM) {
          const hh = String(Math.floor(m / 60)).padStart(2, "0");
          const mm = String(m % 60).padStart(2, "0");
          candidateSlotsSet.add(`${hh}:${mm}`);
          m += stepMin;
        }
      }

      const queryStartUtc = new Date(Date.parse(`${targetDate}T00:00:00Z`) - 24 * 3600 * 1000).toISOString();
      const queryEndUtc = new Date(Date.parse(`${targetDate}T23:59:59Z`) + 24 * 3600 * 1000).toISOString();

      let aptQuery = supabase
        .from("appointments")
        .select("id, patient_id, appointment_at, duration_minutes, status, assigned_user_id, appointment_type")
        .gte("appointment_at", queryStartUtc)
        .lte("appointment_at", queryEndUtc)
        .neq("status", "Cancelled");

      if (selectedDoctor) {
        aptQuery = aptQuery.eq("assigned_user_id", selectedDoctor.userId);
      }

      const { data: rawBookedAppointments } = await aptQuery;

      const bookedAppointments = (rawBookedAppointments || [])
        .map((apt: any) => {
          const local = parseLocalAppointmentTime(apt.appointment_at, timeZone);
          if (local.dateStr !== targetDate) return null;
          const duration = Number(apt.duration_minutes) || durationMinutes;
          return {
            id: apt.id,
            patient_id: apt.patient_id,
            assigned_user_id: apt.assigned_user_id,
            status: apt.status,
            appointment_type: apt.appointment_type,
            startMin: local.startMin,
            endMin: local.startMin + duration,
            timeStr: local.timeStr,
          };
        })
        .filter(Boolean);

      for (const b of bookedAppointments) {
        if (b && b.endMin + durationMinutes <= maxShiftEndMin) {
          const hh = String(Math.floor(b.endMin / 60)).padStart(2, "0");
          const mm = String(b.endMin % 60).padStart(2, "0");
          candidateSlotsSet.add(`${hh}:${mm}`);
        }
      }

      const allCandidateSlots = Array.from(candidateSlotsSet).sort();

      const availableSlots: string[] = [];
      const occupiedSlots: string[] = [];
      const patientBookedSlots: string[] = [];
      const patientBookedDetails: any[] = [];
      const slotDoctorMap: Record<string, string[]> = {};
      const isToday = targetDate === clinicNow.dateStr;

      for (const slot of allCandidateSlots) {
        const [h, min] = slot.split(":").map(Number);
        const slotStartMin = h * 60 + min;
        const slotEndMin = slotStartMin + durationMinutes;

        if (isToday && slotStartMin <= (clinicNow.minutesOfDay + 15)) {
          continue;
        }

        const docsAtThisSlot = workingDoctors.filter((doc: any) => {
          const daySched = doc.daily[String(targetDayOfWeek)] || { start: doc.start, end: doc.end };
          const [sh, sm] = (daySched.start || "09:00").split(":").map(Number);
          const [eh, em] = (daySched.end || "17:00").split(":").map(Number);
          return slotStartMin >= (sh * 60 + sm) && slotEndMin <= (eh * 60 + em);
        });

        if (docsAtThisSlot.length === 0) continue;

        const freeDocsAtSlot = docsAtThisSlot.filter((doc: any) => {
          const docApts = bookedAppointments.filter((apt: any) => apt.assigned_user_id === doc.userId);
          const isConflict = docApts.some((apt: any) => slotStartMin < apt.endMin && slotEndMin > apt.startMin);
          return !isConflict;
        });

        const ownOverlappingApt = conversation.patient_id
          ? bookedAppointments.find((apt: any) =>
              apt.patient_id === conversation.patient_id &&
              slotStartMin < apt.endMin &&
              slotEndMin > apt.startMin
            )
          : null;

        if (ownOverlappingApt) {
          patientBookedSlots.push(slot);
          patientBookedDetails.push({
            time: slot,
            appointment_id: ownOverlappingApt.id,
            status: ownOverlappingApt.status || "Scheduled",
            visit_type: ownOverlappingApt.appointment_type || "Check-up",
          });
        }

        if (freeDocsAtSlot.length > 0) {
          availableSlots.push(slot);
          if (!selectedDoctor) {
            slotDoctorMap[slot] = freeDocsAtSlot.map((d: any) => `Dr. ${d.fullName}`);
          }
        } else if (!ownOverlappingApt) {
          occupiedSlots.push(slot);
        }
      }

      const morningSlots = availableSlots.filter((s) => parseInt(s.split(":")[0], 10) < 14);
      const eveningSlots = availableSlots.filter((s) => parseInt(s.split(":")[0], 10) >= 14);

      return {
        available: availableSlots.length > 0,
        doctorWorks: true,
        date: targetDate,
        day: `${dayAr} / ${dayEn}`,
        dayAr,
        dayEn,
        duration_minutes: durationMinutes,
        duration_formatted: durationMinutes === 60 ? "ساعة واحدة (1 hour)" : `${durationMinutes} دقيقة (${durationMinutes} mins)`,
        doctor: selectedDoctor ? `Dr. ${selectedDoctor.fullName}` : "All Available Doctors",
        morning_slots: morningSlots.slice(0, 5),
        evening_slots: eveningSlots.slice(0, 8),
        available_slots: availableSlots,
        available_doctors_by_slot: !selectedDoctor ? slotDoctorMap : undefined,
        occupied_slots: occupiedSlots,
        patient_booked_slots: patientBookedSlots,
        patient_booked_appointments: patientBookedDetails.length > 0 ? patientBookedDetails : undefined,
        total_free: availableSlots.length,
        total_occupied: occupiedSlots.length,
      };
    };

    if (daysAhead === 1) {
      const singleDayRes = await computeDateAvailability(rawTargetDate);
      if (!singleDayRes.doctorWorks) {
        const workingDaysAr = selectedDoctor
          ? selectedDoctor.days.map((d: number) => WEEKDAY_NAMES_AR[d]).join(" و ")
          : "";
        const workingDaysEn = selectedDoctor
          ? selectedDoctor.days.map((d: number) => WEEKDAY_NAMES_EN[d]).join(", ")
          : "";
        return {
          available: false,
          date: rawTargetDate,
          day: singleDayRes.day,
          doctor: selectedDoctor ? `Dr. ${selectedDoctor.fullName}` : "All Available Doctors",
          message: selectedDoctor
            ? `د. ${selectedDoctor.fullName} لا يعمل يوم ${singleDayRes.day}. مواعيد عمله في العيادة هي: ${workingDaysAr} (${workingDaysEn}). هل ترغب بالحجز في أحد هذه الأيام، أو الحجز مع طبيب آخر متاح في العيادة يوم ${singleDayRes.day}؟`
            : `العيادة لا يتوفر بها أطباء مناوبون يوم ${singleDayRes.day}. يرجى اختيار يوم آخر من أيام العمل المتاحة.`,
          working_days: workingDaysAr,
          available_slots: [],
          occupied_slots: [],
        };
      }

      const patientOwnNote = singleDayRes.patient_booked_slots.length > 0
        ? `PATIENT ALREADY BOOKED: The current patient already has an appointment registered on this date at: ${singleDayRes.patient_booked_slots.join(", ")}. This is THEIR OWN appointment — NEVER tell them it was taken by someone else! Confirm their existing appointment directly (or call confirm_patient_appointment if they are confirming it). `
        : "";

      return {
        available: singleDayRes.available,
        date: singleDayRes.date,
        day: singleDayRes.day,
        duration_minutes: durationMinutes,
        duration_formatted: singleDayRes.duration_formatted,
        doctor: singleDayRes.doctor,
        morning_slots: singleDayRes.morning_slots,
        evening_slots: singleDayRes.evening_slots,
        available_slots: singleDayRes.available_slots,
        available_doctors_by_slot: singleDayRes.available_doctors_by_slot,
        occupied_slots: singleDayRes.occupied_slots,
        patient_booked_slots: singleDayRes.patient_booked_slots,
        patient_booked_appointments: singleDayRes.patient_booked_appointments,
        total_free: singleDayRes.total_free,
        total_occupied: singleDayRes.total_occupied,
        rules_and_warnings: patientOwnNote + (!selectedDoctor
          ? `CRITICAL: When proposing or booking any slot from available_slots, only offer or book it with a doctor listed in available_doctors_by_slot for that specific slot. If the patient requested a specific doctor, NEVER offer or book a slot where that doctor is not available.`
          : singleDayRes.occupied_slots.length > 0
          ? `IMPORTANT: The following slots are OCCUPIED/ALREADY BOOKED by other patients: ${singleDayRes.occupied_slots.join(", ")}. NEVER offer or book any occupied slot. If the patient requested an occupied slot, tell them it is taken and propose alternative slots from available_slots.`
          : `All scheduled ${durationMinutes}-minute slots on this date are currently available.`),
      };
    }

    // Multi-day scan (e.g. days_ahead: 7)
    const availableDays: any[] = [];
    const baseMs = Date.parse(`${rawTargetDate}T12:00:00Z`);

    for (let offset = 0; offset < daysAhead; offset++) {
      const d = new Date(baseMs + offset * 24 * 3600 * 1000);
      const currDateStr = d.toISOString().slice(0, 10);
      const dayRes = await computeDateAvailability(currDateStr);
      if (dayRes.doctorWorks && (dayRes.available || dayRes.patient_booked_slots.length > 0)) {
        availableDays.push(dayRes);
      }
    }

    if (availableDays.length === 0) {
      const workingDaysAr = selectedDoctor
        ? selectedDoctor.days.map((d: number) => WEEKDAY_NAMES_AR[d]).join(" و ")
        : "";
      return {
        available: false,
        days_scanned: daysAhead,
        start_date: rawTargetDate,
        duration_minutes: durationMinutes,
        duration_formatted: durationMinutes === 60 ? "ساعة واحدة (1 hour)" : `${durationMinutes} دقيقة (${durationMinutes} mins)`,
        doctor: selectedDoctor ? `Dr. ${selectedDoctor.fullName}` : "All Available Doctors",
        message: selectedDoctor
          ? `لا توجد مواعيد متاحة مع د. ${selectedDoctor.fullName} خلال الأيام الـ ${daysAhead} القادمة بدءاً من ${rawTargetDate}. أيام عمله هي: ${workingDaysAr}.`
          : `لا توجد مواعيد متاحة في العيادة خلال الأيام الـ ${daysAhead} القادمة بدءاً من ${rawTargetDate}.`,
        available_days: [],
      };
    }

    const summaryParts = availableDays.map((d: any) => {
      const sample = d.available_slots.slice(0, 4).join(", ");
      return `${d.day} (${d.date}): ${sample}${d.total_free > 4 ? "..." : ""}`;
    });

    return {
      available: true,
      days_scanned: daysAhead,
      start_date: rawTargetDate,
      duration_minutes: durationMinutes,
      duration_formatted: durationMinutes === 60 ? "ساعة واحدة (1 hour)" : `${durationMinutes} دقيقة (${durationMinutes} mins)`,
      doctor: selectedDoctor ? `Dr. ${selectedDoctor.fullName}` : "All Available Doctors",
      available_days: availableDays.map((d: any) => ({
        date: d.date,
        day: d.day,
        total_free: d.total_free,
        available_slots: d.available_slots,
        available_doctors_by_slot: d.available_doctors_by_slot,
        morning_slots: d.morning_slots,
        evening_slots: d.evening_slots,
      })),
      summary: `Found vacancies on ${availableDays.length} day(s) for ${durationMinutes}-minute slots: ${summaryParts.join(" | ")}`,
      rules_and_warnings: `MANDATORY CHRONOLOGICAL ORDER: Offer the patient the EARLIEST available date first (${availableDays[0].day}), and also present all other available dates (${availableDays.map((d: any) => d.day).join(", ")}) so the patient can choose their preferred day. NEVER skip an earlier day (e.g. Saturday) to jump to a later day (e.g. Tuesday).`,
    };
  }

  if (name === "get_patient_appointments") {
    let targetPatientId = args.patient_id || conversation.patient_id;
    if (!targetPatientId) {
      if (conversation.phone && !isBsuid(conversation.phone)) {
        const matches = await findPatientsByPhone(supabase, conversation.phone);
        if (matches.length === 1) targetPatientId = matches[0].id;
      } else if (conversation.phone && isBsuid(conversation.phone)) {
        const matches = await findPatientsByWhatsApp(supabase, conversation.phone, conversation.patient_name);
        if (matches.length === 1) targetPatientId = matches[0].id;
      }
    }

    if (!targetPatientId) {
      return {
        success: false,
        found: false,
        error: "PATIENT_NOT_IDENTIFIED",
        message: "لم يتم التعرف على ملف المريض بعد. يرجى تزويدنا بالاسم الكريم ورقم الهاتف للتحقق من المواعيد.",
      };
    }

    const isAllowed = await whatsappPatientIsAllowed(supabase, conversation, targetPatientId);
    if (!isAllowed) {
      return { success: false, found: false, error: "PATIENT_IDENTITY_REQUIRED", message: "هذا الملف غير مرتبط بالمحادثة الحالية." };
    }

    const daysAhead = Number(args.days_ahead) || 7;
    const filterDate = args.date ? String(args.date).trim() : null;
    const allApts = await fetchPatientUpcomingAppointments(supabase, targetPatientId, clinicNow, timeZone, Math.max(daysAhead, 7));

    const filtered = filterDate
      ? allApts.filter((a: any) => a.date === filterDate)
      : allApts;

    if (filtered.length === 0) {
      return {
        success: true,
        found: false,
        patient_id: targetPatientId,
        patient_name: conversation.patient_name,
        date_checked: filterDate || `Next ${daysAhead} days`,
        appointments: [],
        message: filterDate
          ? `لا توجد مواعيد مسجلة لهذا المريض في تاريخ ${filterDate}.`
          : `لا توجد مواعيد قادمة مسجلة لهذا المريض خلال الأيام القادمة.`,
      };
    }

    return {
      success: true,
      found: true,
      patient_id: targetPatientId,
      patient_name: conversation.patient_name,
      count: filtered.length,
      appointments: filtered,
      message: `تم العثور على ${filtered.length} موعد مسجل للمريض.`,
    };
  }

  if (name === "confirm_patient_appointment") {
    const { appointment_id, notes } = args;
    if (!appointment_id) {
      return { success: false, error: "appointment_id is required" };
    }

    const { data: apt, error: fetchErr } = await supabase
      .from("appointments")
      .select("id, patient_id, appointment_at, duration_minutes, status, assigned_user_id, appointment_type, notes")
      .eq("id", appointment_id)
      .maybeSingle();

    if (fetchErr || !apt) {
      return { success: false, error: "APPOINTMENT_NOT_FOUND", message: "لم يتم العثور على الموعد المطلوب." };
    }

    const isAllowed = await whatsappPatientIsAllowed(supabase, conversation, apt.patient_id);
    if (!isAllowed) {
      return { success: false, error: "PATIENT_IDENTITY_REQUIRED", message: "هذا الموعد غير مصرح له في هذه المحادثة." };
    }

    const updatePayload: any = {
      status: "Confirmed",
      updated_at: new Date().toISOString(),
    };
    if (notes) {
      updatePayload.notes = apt.notes ? `${apt.notes} | ${notes}` : notes;
    }

    const { error: updateErr } = await supabase
      .from("appointments")
      .update(updatePayload)
      .eq("id", appointment_id);

    if (updateErr) {
      return { success: false, error: updateErr.message };
    }

    const local = parseLocalAppointmentTime(apt.appointment_at, timeZone);
    const t12 = formatTime12h(local.timeStr);
    const dayAr = WEEKDAY_NAMES_AR[local.dayOfWeek] || "";
    const dayEn = WEEKDAY_NAMES_EN[local.dayOfWeek] || "";

    let docName = "General Clinic";
    if (apt.assigned_user_id) {
      const { data: docUser } = await supabase
        .from("user_profiles")
        .select("full_name")
        .eq("user_id", apt.assigned_user_id)
        .maybeSingle();
      if (docUser?.full_name) {
        const clean = docUser.full_name.replace(/^(dr\.?|د\.?|دكتور|دكتورة)\s+/i, "").trim();
        docName = `Dr. ${clean}`;
      }
    }

    return {
      success: true,
      confirmed: true,
      appointment_id: apt.id,
      date: local.dateStr,
      time: local.timeStr,
      time_12h: t12.ar,
      day: `${dayAr} / ${dayEn}`,
      doctor: docName,
      visit_type: apt.appointment_type || "Check-up",
      status: "Confirmed",
      message: "تم تأكيد الموعد بنجاح وتحديث حالته في جدول مواعيد العيادة إلى Confirmed.",
    };
  }

  if (name === "lookup_patient") {
    const rawPhone = String(args.phone || "").trim();
    if (!cleanPhone(rawPhone)) {
      return { success: false, found: false, error: "PATIENT_IDENTITY_REQUIRED" };
    }
    // If not a BSUID, sender must not search a different phone number
    if (!isBsuid(conversation.phone) && getPhoneTail(rawPhone) !== getPhoneTail(conversation.phone)) {
      return { success: false, found: false, error: "PATIENT_IDENTITY_REQUIRED" };
    }
    if (!rawPhone) {
      return {
        found: false,
        count: 0,
        message: "يرجى تزويدنا برقم الهاتف للبحث عنه في سجلات العيادة.",
      };
    }

    const matches = await findPatientsByPhone(supabase, rawPhone);

    if (matches.length === 0) {
      const candidateName = String(args.patient_name || conversation.patient_name || "").trim();
      const existingByName = candidateName ? await findPatientByName(supabase, candidateName) : null;
      if (existingByName && existingByName.phone && cleanPhone(existingByName.phone) !== cleanPhone(rawPhone)) {
        const oldTail = getPhoneTail(existingByName.phone);
        const oldLast4 = oldTail.length >= 4 ? oldTail.slice(-4) : oldTail;
        return {
          found: false,
          has_existing_profile_by_name: true,
          existing_patient_id: existingByName.id,
          existing_patient_name: existingByName.name,
          patient_number: existingByName.patient_number || null,
          old_phone_tail: oldLast4,
          message: `تنبيه هام: لم يتم العثور على ملف برقم الهاتف الجديد (${rawPhone})، ولكن يوجد ملف مسجل مسبقاً في العيادة بنفس الاسم "${existingByName.name}" ${existingByName.patient_number ? `(ملف رقم ${existingByName.patient_number})` : ''} برقم هاتف سابق ينتهي بـ (${oldLast4}). قاعدة التعامل الإلزامية: لا تقم بإنشاء ملف جديد عبر create_patient! اسأل المريض بلطف: هل كان رقمك السابق المسجل لدينا ينتهي بـ (${oldLast4}) لنقوم بتحديث ملفك السابق بالرقم الجديد (${rawPhone}) وتأكيد الحجز عليه، أم أنك مريض جديد لأول مرة؟ إذا أكد المريض أنه رقمه القديم أو طلب تحديثه، استدعِ assign_patient(patient_id: "${existingByName.id}", phone: "${rawPhone}") لتحديث رقم هاتفه وربط ملفه وتأكيد الحجز.`,
        };
      }

      return {
        found: false,
        count: 0,
        phone: rawPhone,
        message: `لم يتم العثور على أي ملف مريض مسجل برقم الهاتف (${rawPhone}). إذا كان المريض جديداً، اطلب اسمه الكامل، وفقط عندئذ قم بإنشاء ملف جديد عبر create_patient وربط هذا الرقم به.`,
      };
    }

    if (matches.length === 1) {
      const p = matches[0];
      const previousName = conversation.patient_name;

      // Privacy guard for masked BSUID: If sender hasn't provided a matching name yet, require name confirmation without leaking database name
      if (isBsuid(conversation.phone) && (!previousName || previousName === "WhatsApp User" || previousName.startsWith("+") || !namesMatch(previousName, p.name))) {
        return {
          found: true,
          count: 1,
          phone: rawPhone,
          requires_name_confirmation: true,
          message: `تم العثور على ملف مسجل برقم الهاتف (${rawPhone}). قاعدة الخصوصية الصارمة: ممنوع منعاً باتاً ذكر أو اقتراح أو إفشاء اسم المريض في الشات! اطلب من العميل اسمه الكامل بشكل طبيعي لتأكيد هويته ("ما هو الاسم الكامل لحجز الموعد؟"). عندما يذكر اسمه، استخدم create_patient أو book_appointment لتأكيد الحجز وربط الملف.`,
        };
      }

      conversation.patient_id = p.id;
      conversation.patient_name = p.name;
      const updatePayload: any = { patient_id: p.id, patient_name: p.name };
      // CRITICAL: DO NOT overwrite conversation.phone if conversation.phone is a BSUID!
      // In Meta WhatsApp Cloud API, conversation.phone is the recipient channel identifier used for message delivery and webhook routing.
      // Changing it breaks inbound routing and creates duplicate conversations!
      await supabase
        .from("whatsapp_conversations")
        .update(updatePayload)
        .eq("id", conversation.id);

      const waCode = isBsuid(conversation.phone) ? formatWhatsAppCode(conversation.phone) : (p.whatsapp_code || null);
      const waUser = (previousName && previousName !== p.name && previousName !== "WhatsApp User" && !previousName.startsWith("+"))
        ? previousName
        : (p.whatsapp_username || null);

      await savePatientWhatsAppIdentity(supabase, p.id, {
        whatsapp_username: waUser,
        whatsapp_code: waCode,
        phone: rawPhone,
      });

      const upcomingApts = await fetchPatientUpcomingAppointments(supabase, p.id, clinicNow, timeZone);

      return {
        found: true,
        count: 1,
        patient: { id: p.id, name: p.name, phone: p.phone, patient_number: p.patient_number, whatsapp_username: waUser, whatsapp_code: waCode },
        upcoming_appointments: upcomingApts,
        message: `تم جلب ملف المريض بنجاح: الاسم "${p.name}" (معرّف المريض: ${p.id}). تم ربط المحادثة وحفظ اسم مستخدم واتساب وكود واتساب بملف المريض. رقم الهاتف المرتبط بملفه هو: "${p.phone || rawPhone}". المريض لديه ملف فعلي مسجل الآن: لا تسأله عن رقم هاتفه مرة أخرى أبداً، ويمكنك فقط تأكيد رقم الهاتف المرتبط بملفه معه إذا دعت الحاجة. رحب بالمريض باسمه وأكد هويته واستخدم ملفه للحجز مباشرة عبر book_appointment دون استدعاء create_patient.`,
      };
    }

    // Multiple matches (Duplicates)
    return {
      found: true,
      count: matches.length,
      duplicates: matches.map((p: any) => ({ id: p.id, name: p.name, phone: p.phone })),
      message: `تنبيه: يوجد أكثر من ملف مريض مسجل بهذا الرقم (${rawPhone}). قاعدة الخصوصية الصارمة: ممنوع منعاً باتاً ذكر أو اقتراح أو إفشاء أي اسم من هذه الأسماء للمريض في الشات! فقط اطلب منه اسمه الكامل بشكل طبيعي دون اقتراح أي اسم ("ما هو الاسم الكامل لحجز الموعد؟"). إذا ذكر المريض اسماً يطابق أحد هذه الملفات المسجلة داخلياً، قم بربطه عبر assign_patient. وإذا كان شخصاً جديداً، استخدم create_patient.`,
    };
  }

  if (name === "assign_patient") {
    const { patient_id, patient_name, phone } = args;
    let targetPatientId = patient_id;
    let targetPatientName = patient_name;
    const candidatePhone = phone || (!isBsuid(conversation.phone) ? conversation.phone : "");

    if (!targetPatientId && targetPatientName) {
      const matches = candidatePhone ? await findPatientsByPhone(supabase, candidatePhone) : [];
      const best = matches
        .map((m: any) => ({ m, score: matchPatientNameScore(targetPatientName, m.name) }))
        .sort((a: any, b: any) => b.score - a.score)[0];
      if (best && best.score >= 60) {
        targetPatientId = best.m.id;
        targetPatientName = best.m.name;
      }
    }

    if (!targetPatientId) {
      return { success: false, error: "patient_id or valid patient_name is required" };
    }

    if (!(await whatsappPatientIsAllowed(supabase, conversation, targetPatientId, candidatePhone, targetPatientName))) {
      return { success: false, error: "PATIENT_IDENTITY_REQUIRED" };
    }
    const { data: p, error: pErr } = await supabase
      .from("patients")
      .select("id, name, phone")
      .eq("id", targetPatientId)
      .maybeSingle();

    if (pErr || !p) {
      return { success: false, error: `Patient not found with ID ${targetPatientId}` };
    }

    const finalName = p.name || targetPatientName || "Patient";
    const previousName = conversation.patient_name;

    if (candidatePhone && cleanPhone(candidatePhone) && cleanPhone(candidatePhone) !== cleanPhone(p.phone || "")) {
      const formattedPhone = candidatePhone.startsWith("+") ? candidatePhone : (candidatePhone.startsWith("0") ? `+20${candidatePhone.slice(1)}` : `+${candidatePhone}`);
      await supabase.from("patients").update({ phone: formattedPhone }).eq("id", p.id);
      p.phone = formattedPhone;
    }

    await supabase
      .from("whatsapp_conversations")
      .update({
        patient_id: p.id,
        patient_name: finalName,
      })
      .eq("id", conversation.id);

    conversation.patient_id = p.id;
    conversation.patient_name = finalName;

    const waCode = isBsuid(conversation.phone) ? formatWhatsAppCode(conversation.phone) : (p.whatsapp_code || null);
    const waUser = (previousName && previousName !== finalName && previousName !== "WhatsApp User" && !previousName.startsWith("+"))
      ? previousName
      : (p.whatsapp_username || null);

    await savePatientWhatsAppIdentity(supabase, p.id, {
      whatsapp_username: waUser,
      whatsapp_code: waCode,
    });

    const upcomingApts = await fetchPatientUpcomingAppointments(supabase, p.id, clinicNow, timeZone);

    return {
      success: true,
      patient_id: p.id,
      patient_name: finalName,
      phone: p.phone,
      upcoming_appointments: upcomingApts,
      message: `تم تعيين وربط المحادثة بنجاح بالملف المسجل للمريض "${finalName}" (رقم الهاتف المرتبط بملفه: "${p.phone || conversation.phone || "على الملف"}"). المريض لديه ملف فعلي مسجل الآن: لا تسأله عن رقم هاتفه مرة أخرى أبداً، ويمكنك فقط تأكيد رقم الهاتف المرتبط بملفه معه إذا دعت الحاجة.`,
    };
  }

  if (name === "create_patient") {
    const patientName = String(args.patient_name || "").trim();
    if (!patientName) {
      return { success: false, error: "patient_name is required" };
    }

    if (args.phone && !isBsuid(conversation.phone) && getPhoneTail(args.phone) !== getPhoneTail(conversation.phone)) {
      return { success: false, error: "PATIENT_IDENTITY_REQUIRED" };
    }
    const rawTargetPhone = args.phone || (!isBsuid(conversation.phone) ? conversation.phone : "") || "";
    const phoneToAssign = isBsuid(rawTargetPhone) ? "" : rawTargetPhone;

    // GUARD AGAINST DUPLICATE CREATION BY NAME (Patient changed phone number):
    if (!args.force_new) {
      const existingByName = await findPatientByName(supabase, patientName);
      if (existingByName && existingByName.phone && cleanPhone(existingByName.phone) !== cleanPhone(phoneToAssign)) {
        const oldTail = getPhoneTail(existingByName.phone);
        const oldLast4 = oldTail.length >= 4 ? oldTail.slice(-4) : oldTail;
        return {
          success: false,
          error: "EXISTING_PATIENT_NAME_FOUND",
          existing_patient_id: existingByName.id,
          existing_patient_name: existingByName.name,
          patient_number: existingByName.patient_number || null,
          old_phone_tail: oldLast4,
          message: `تنبيه: يوجد ملف مسجل مسبقاً في العيادة بنفس الاسم "${existingByName.name}" ${existingByName.patient_number ? `(ملف رقم ${existingByName.patient_number})` : ''} برقم هاتف سابق ينتهي بـ (${oldLast4}). لا تقم بإنشاء ملف مكرر! اسأل المريض بلطف: هل كان رقمك السابق المسجل لدينا ينتهي بـ (${oldLast4}) لنقوم بتحديث ملفك السابق بالرقم الجديد (${phoneToAssign}) وتأكيد الحجز عليه، أم أنك مريض جديد لأول مرة؟ إذا أكد المريض، استدعِ assign_patient(patient_id: "${existingByName.id}", phone: "${phoneToAssign}") لتحديث رقم ملفه وربطه ثم تأكيد الحجز. وإذا أكد أنه مريض جديد تماماً وشخص آخر، استدعِ create_patient مع force_new: true.`,
        };
      }
    }

    // GUARD AGAINST DUPLICATE CREATION:
    // If patient(s) already exist with this phone number, re-use the existing profile ONLY IF name actually matches!
    const existingMatches = phoneToAssign ? await findPatientsByPhone(supabase, phoneToAssign) : [];

    const matchedExisting = existingMatches.find((p: any) => namesMatch(patientName, p.name))
      || (existingMatches.length > 0
        ? existingMatches
            .map((p: any) => ({ p, score: matchPatientNameScore(patientName, p.name) }))
            .sort((a: any, b: any) => b.score - a.score)
            .find((x: any) => x.score >= 60)?.p
        : null);

    if (matchedExisting) {
      if (!conversation.patient_id || namesMatch(matchedExisting.name, conversation.patient_name)) {
        await supabase
          .from("whatsapp_conversations")
          .update({
            patient_id: matchedExisting.id,
            patient_name: matchedExisting.name || patientName,
          })
          .eq("id", conversation.id);

        conversation.patient_id = matchedExisting.id;
        conversation.patient_name = matchedExisting.name || patientName;
      }

      await savePatientWhatsAppIdentity(supabase, matchedExisting.id, {
        whatsapp_username: conversation.patient_name !== matchedExisting.name ? conversation.patient_name : null,
        whatsapp_code: isBsuid(conversation.phone) ? formatWhatsAppCode(conversation.phone) : null,
        phone: phoneToAssign,
      });

      const upcomingApts = await fetchPatientUpcomingAppointments(supabase, matchedExisting.id, clinicNow, timeZone);

      return {
        success: true,
        already_existed: true,
        patient_id: matchedExisting.id,
        patient_name: matchedExisting.name,
        phone: matchedExisting.phone,
        upcoming_appointments: upcomingApts,
        message: `تم استخدام الملف المسجل مسبقاً للمريض "${matchedExisting.name}" المربوط بهذا الرقم بنجاح دون إنشاء مريض مكرر. المريض لديه ملف فعلي مسجل الآن: لا تسأله عن رقم هاتفه مرة أخرى أبداً، ويمكنك فقط تأكيد رقم هاتفه المسجل معه إذا دعت الحاجة.`,
      };
    }

    const nameParts = patientName.split(/\s+/).filter(Boolean);
    const firstName = nameParts[0] || "Patient";
    const lastName = nameParts.slice(1).join(" ") || "";

    const waCode = isBsuid(conversation.phone) ? formatWhatsAppCode(conversation.phone) : null;
    const waUser = (conversation.patient_name && conversation.patient_name !== patientName && conversation.patient_name !== "WhatsApp User" && !conversation.patient_name.startsWith("+"))
      ? conversation.patient_name
      : null;

    const { data: newPatient, error: createErr } = await supabase
      .from("patients")
      .insert({
        name: patientName,
        first_name: firstName,
        last_name: lastName,
        phone: phoneToAssign,
        whatsapp_username: waUser,
        whatsapp_code: waCode,
        chart_state: {},
      })
      .select("id, name, phone, whatsapp_username, whatsapp_code")
      .single();

    if (createErr) {
      console.error("create_patient error:", createErr);
      return { success: false, error: createErr.message };
    }

    if (!conversation.patient_id || namesMatch(newPatient.name, conversation.patient_name)) {
      await supabase
        .from("whatsapp_conversations")
        .update({
          patient_id: newPatient.id,
          patient_name: newPatient.name,
        })
        .eq("id", conversation.id);

      conversation.patient_id = newPatient.id;
      conversation.patient_name = newPatient.name;
    }

    return {
      success: true,
      patient_id: newPatient.id,
      patient_name: newPatient.name,
      phone: newPatient.phone,
      whatsapp_username: newPatient.whatsapp_username,
      whatsapp_code: newPatient.whatsapp_code,
      message: `تم إنشاء ملف جديد بنجاح للمريض "${newPatient.name}" برقم هاتف "${newPatient.phone || "بدون رقم"}"، وحفظ بيانات واتساب وربط المحادثة به.`,
    };
  }

  if (name === "book_appointment") {
    const { patient_name, date, time, doctor_name, visit_type, notes, patient_id, phone } = args;
    const duration = resolveAppointmentDuration(visit_type, customInstructions, Number(args.duration_minutes));
    const appointmentAtIso = localDateTimeToUtcIso(date, time, timeZone);
    const reqStartMs = Date.parse(appointmentAtIso);
    const reqEndMs = reqStartMs + duration * 60 * 1000;

    const rawCandidatePhone = phone || (!isBsuid(conversation.phone) ? conversation.phone : "") || extractPhoneFromText(notes || "");
    const phoneToSearch = cleanPhone(rawCandidatePhone);
    let finalPatientName = (patient_name || conversation.patient_name || "").trim();

    // 1. Resolve patient: prioritize provided patient_id or conversation.patient_id
    let patientId = patient_id || conversation.patient_id;
    if (patientId && conversation.patient_id && !patient_id) {
      if (patient_name && !namesMatch(patient_name, conversation.patient_name)) {
        patientId = null;
      }
    }
    if (patientId && !(await whatsappPatientIsAllowed(supabase, conversation, patientId, phoneToSearch, finalPatientName))) {
      return { success: false, error: "PATIENT_IDENTITY_REQUIRED" };
    }

    // If patientId is provided, verify it exists
    if (patientId) {
      const { data: existingP } = await supabase
        .from("patients")
        .select("id, name")
        .eq("id", patientId)
        .maybeSingle();
      if (existingP) {
        if (!patient_name || namesMatch(patient_name, existingP.name)) {
          patientId = existingP.id;
          finalPatientName = existingP.name || finalPatientName;
        } else {
          // Explicit companion/child name differs from this profile:
          // Do NOT hijack this profile!
          patientId = null;
        }
      } else {
        patientId = null;
      }
    }

    // Search by phone if patientId not yet resolved
    if (!patientId && phoneToSearch && !isBsuid(phoneToSearch)) {
      const matches = await findPatientsByPhone(supabase, phoneToSearch);
      if (matches.length === 1) {
        if (!finalPatientName || namesMatch(finalPatientName, matches[0].name)) {
          patientId = matches[0].id;
          finalPatientName = matches[0].name || finalPatientName;
        }
      } else if (matches.length > 1) {
        // Check if patient_name matches one of the duplicate names using Arabic normalization & scoring
        const scoredMatches = matches
          .map((m: any) => ({
            patient: m,
            score: finalPatientName
              ? matchPatientNameScore(finalPatientName, m.name)
              : matchPatientNameScore(conversation.patient_name, m.name),
          }))
          .sort((a: any, b: any) => b.score - a.score);

        if (scoredMatches[0] && scoredMatches[0].score >= 60) {
          patientId = scoredMatches[0].patient.id;
          finalPatientName = scoredMatches[0].patient.name;
        } else if (!finalPatientName && conversation.patient_id && matches.some((m: any) => m.id === conversation.patient_id)) {
          patientId = conversation.patient_id;
          const matched = matches.find((m: any) => m.id === conversation.patient_id);
          finalPatientName = matched?.name || finalPatientName;
        } else if (!isBsuid(conversation.phone) && !finalPatientName) {
          return {
            success: false,
            error: "DUPLICATE_PATIENTS_EXIST",
            duplicates: matches.map((m: any) => ({ id: m.id, name: m.name })),
            message: `يوجد أكثر من مريض مسجل بهذا الرقم (${matches.map((m: any) => m.name).join("، ")}). يرجى سؤال المريض عن الاسم المطلوب لتأكيد الحجز، أو استخدام أحد هذه الأسماء المسجلة.`,
          };
        }
      }
    }

    // If still no patientId, search patients table by name to find existing registered patient
    if (!patientId && finalPatientName && finalPatientName !== "WhatsApp Patient" && finalPatientName !== "Patient") {
      const rawFirstWord = finalPatientName.trim().split(/\s+/)[0];
      const normReq = normalizeArabicName(finalPatientName);
      const normFirstWord = normReq.split(/\s+/)[0];

      const orParts: string[] = [];
      if (rawFirstWord) orParts.push(`name.ilike.${rawFirstWord}%`);
      if (normFirstWord && normFirstWord !== rawFirstWord) orParts.push(`name.ilike.${normFirstWord}%`);

      const { data: nameCandidates } = await supabase
        .from("patients")
        .select("id, name, phone")
        .or(orParts.join(","))
        .limit(50);

      if (Array.isArray(nameCandidates) && nameCandidates.length > 0) {
        const scored = nameCandidates
          .map((c: any) => ({
            patient: c,
            score: matchPatientNameScore(finalPatientName, c.name),
          }))
          .filter((x: any) => x.score >= 70)
          .sort((a: any, b: any) => b.score - a.score);

        if (scored.length > 0) {
          patientId = scored[0].patient.id;
          finalPatientName = scored[0].patient.name;
          if (!scored[0].patient.phone && !isBsuid(conversation.phone) && conversation.phone) {
            await supabase.from("patients").update({ phone: conversation.phone }).eq("id", patientId);
          }
        }
      }
    }

    // ONLY IF ABSOLUTELY NO MATCHING PATIENT WAS FOUND ANYWHERE:
    if (!patientId) {
      const effectiveName = finalPatientName || "WhatsApp Patient";
      const nameParts = effectiveName.split(/\s+/).filter(Boolean);
      const firstName = nameParts[0] || "Patient";
      const lastName = nameParts.slice(1).join(" ") || "";
      const phoneToSave = phoneToSearch || (!isBsuid(conversation.phone) ? conversation.phone : "");
      const waCode = isBsuid(conversation.phone) ? formatWhatsAppCode(conversation.phone) : null;
      const { data: newPatient, error: newPatientErr } = await supabase
        .from("patients")
        .insert({
          name: effectiveName,
          first_name: firstName,
          last_name: lastName,
          phone: phoneToSave,
          whatsapp_code: waCode,
          chart_state: {},
        })
        .select("id, name")
        .single();

      if (newPatientErr) {
        console.error("Failed to create new patient in book_appointment:", newPatientErr);
      } else if (newPatient) {
        patientId = newPatient.id;
        finalPatientName = newPatient.name;
      }
    }

    if (patientId) {
      if (!conversation.patient_id || conversation.patient_id === patientId || namesMatch(finalPatientName, conversation.patient_name)) {
        await supabase
          .from("whatsapp_conversations")
          .update({ patient_id: patientId, patient_name: finalPatientName })
          .eq("id", conversation.id);
        conversation.patient_id = patientId;
        conversation.patient_name = finalPatientName;
      }

      const waCode = isBsuid(conversation.phone) ? formatWhatsAppCode(conversation.phone) : null;
      if (waCode) {
        await savePatientWhatsAppIdentity(supabase, patientId, {
          whatsapp_code: waCode,
          phone: phoneToSearch || undefined,
        });
      }
    } else {
      if (!conversation.patient_id) {
        conversation.patient_id = patientId;
        conversation.patient_name = finalPatientName;
        await supabase
          .from("whatsapp_conversations")
          .update({ patient_id: patientId, patient_name: finalPatientName })
          .eq("id", conversation.id);
      }
    }

    const eligibleForOrthodontist = isOrthodonticVisit(visit_type);
    // 2. Find doctor if specified or resolve to working doctor
    let assignedUserId = null;
    let confirmedDoctorName = "General Clinic";
    if (doctor_name) {
      const cleanDocName = String(doctor_name)
        .replace(/^(dr\.?|د\.?|دكتور|دكتورة)\s+/i, "")
        .trim();
      const { data: doctorUser } = await supabase
        .from("user_profiles")
        .select("user_id, full_name")
        .eq("is_doctor", true)
        .or(`full_name.ilike.%${cleanDocName}%,full_name.ilike.%${doctor_name}%`)
        .maybeSingle();
      if (doctorUser) {
        assignedUserId = doctorUser.user_id;
        confirmedDoctorName = `Dr. ${doctorUser.full_name}`;
      }
    }

    // 2.5 Same-patient idempotency guard: if this patient already has a non-cancelled overlapping appointment,
    // return it instead of treating it as SLOT_OCCUPIED ("taken by someone else") or creating a duplicate.
    if (patientId) {
      const checkStartIso = new Date(reqStartMs - 4 * 3600 * 1000).toISOString();
      const checkEndIso = new Date(reqEndMs + 4 * 3600 * 1000).toISOString();
      const { data: patientExistingApts } = await supabase
        .from("appointments")
        .select("id, patient_id, appointment_at, duration_minutes, status, assigned_user_id, appointment_type")
        .eq("patient_id", patientId)
        .neq("status", "Cancelled")
        .gte("appointment_at", checkStartIso)
        .lte("appointment_at", checkEndIso);

      const samePatientApt = (patientExistingApts || []).find((apt: any) => {
        const aStart = Date.parse(apt.appointment_at);
        const aEnd = aStart + (Number(apt.duration_minutes) || duration) * 60 * 1000;
        const overlaps = reqStartMs < aEnd && reqEndMs > aStart;
        if (!overlaps) return false;
        if (assignedUserId && apt.assigned_user_id && apt.assigned_user_id !== assignedUserId) {
          return false;
        }
        return true;
      });

      if (samePatientApt) {
        let existingDoctorName = confirmedDoctorName;
        if (samePatientApt.assigned_user_id && (!assignedUserId || existingDoctorName === "General Clinic")) {
          const { data: docUser } = await supabase
            .from("user_profiles")
            .select("full_name")
            .eq("user_id", samePatientApt.assigned_user_id)
            .maybeSingle();
          if (docUser?.full_name) {
            existingDoctorName = `Dr. ${docUser.full_name}`;
          }
        }
        const existingDuration = Number(samePatientApt.duration_minutes) || duration;
        return {
          success: true,
          already_booked: true,
          appointment_id: samePatientApt.id,
          patient_name: finalPatientName || patient_name || conversation.patient_name,
          patient_phone: conversation.phone || null,
          date,
          time,
          duration_minutes: existingDuration,
          duration: existingDuration === 60 ? "ساعة واحدة (1 hour)" : `${existingDuration} دقيقة (${existingDuration} mins)`,
          doctor: existingDoctorName,
          visit_type: samePatientApt.appointment_type || visit_type || "Check-up",
          status: samePatientApt.status || "Scheduled",
          message: `هذا الموعد مسجل بالفعل باسم نفس المريض (${finalPatientName || "المريض"}) يوم ${date} الساعة ${time} مع ${existingDoctorName}. لا تبلغ المريض أن الموعد محجوز لشخص آخر، بل أكد له أن موعده مسجل ومثبت باسمه بنجاح.`,
        };
      }
    }

    // If doctor not specified or not matched, automatically resolve to active doctor scheduled to work at this time
    if (!assignedUserId) {
      const [{ data: activeDocs }, { data: staffSettings }] = await Promise.all([
        supabase
          .from("user_profiles")
          .select("user_id, full_name")
          .eq("is_doctor", true)
          .eq("active", true),
        supabase
          .from("hr_staff_settings")
          .select("user_id, weekly_schedule"),
      ]);

      const settingsMap = new Map((staffSettings || []).map((s: any) => [s.user_id, s.weekly_schedule]));
      const dayOfWeek = new Date(`${date}T12:00:00Z`).getUTCDay();
      const [th, tm] = time.split(":").map(Number);
      const reqMin = th * 60 + tm;

      for (const doc of (activeDocs || [])) {
        if (!eligibleForOrthodontist && doc.user_id === ORTHODONTICS_ONLY_DOCTOR_ID) continue;
        const sched: any = settingsMap.get(doc.user_id) || {};
        const days: number[] = Array.isArray(sched.days) ? sched.days.map(Number) : [0, 1, 2, 3, 4];
        if (!days.includes(dayOfWeek)) continue;
        const daily = (sched.daily && typeof sched.daily === "object") ? sched.daily : {};
        const daySched = daily[String(dayOfWeek)] || { start: sched.start || "09:00", end: sched.end || "17:00" };
        const [sh, sm] = (daySched.start || "09:00").split(":").map(Number);
        const [eh, em] = (daySched.end || "17:00").split(":").map(Number);
        if (reqMin >= (sh * 60 + sm) && (reqMin + duration) <= (eh * 60 + em)) {
          const checkStartIso = new Date(reqStartMs - 4 * 3600 * 1000).toISOString();
          const checkEndIso = new Date(reqEndMs + 4 * 3600 * 1000).toISOString();
          const { data: conflicts } = await supabase
            .from("appointments")
            .select("id, appointment_at, duration_minutes, status")
            .eq("assigned_user_id", doc.user_id)
            .neq("status", "Cancelled")
            .gte("appointment_at", checkStartIso)
            .lte("appointment_at", checkEndIso);

          const hasConflict = (conflicts || []).some((apt: any) => {
            const aStart = Date.parse(apt.appointment_at);
            const aEnd = aStart + (Number(apt.duration_minutes) || duration) * 60 * 1000;
            return reqStartMs < aEnd && reqEndMs > aStart;
          });

          if (!hasConflict) {
            assignedUserId = doc.user_id;
            confirmedDoctorName = `Dr. ${doc.full_name}`;
            break;
          }
        }
      }
    }

    if (!eligibleForOrthodontist && assignedUserId === ORTHODONTICS_ONLY_DOCTOR_ID) {
      return {
        success: false,
        error: "ORTHODONTIC_VISIT_REQUIRED",
        message: "This doctor only accepts new WhatsApp bookings for orthodontics. Check availability with other doctors for this service.",
      };
    }

    // 3. Collision guard: Ensure doctor doesn't already have an overlapping booking
    if (assignedUserId) {
      const checkStartIso = new Date(reqStartMs - 4 * 3600 * 1000).toISOString();
      const checkEndIso = new Date(reqEndMs + 4 * 3600 * 1000).toISOString();

      const { data: existingApts } = await supabase
        .from("appointments")
        .select("id, patient_id, appointment_at, duration_minutes, status")
        .eq("assigned_user_id", assignedUserId)
        .neq("status", "Cancelled")
        .gte("appointment_at", checkStartIso)
        .lte("appointment_at", checkEndIso);

      const hasConflict = (existingApts || []).some((apt: any) => {
        if (patientId && apt.patient_id === patientId) return false;
        const aStart = Date.parse(apt.appointment_at);
        const aEnd = aStart + (Number(apt.duration_minutes) || duration) * 60 * 1000;
        return reqStartMs < aEnd && reqEndMs > aStart;
      });

      if (hasConflict) {
        return {
          success: false,
          error: "SLOT_OCCUPIED",
          message: `عذراً، الموعد الساعة ${time} محجوز بالفعل مع ${confirmedDoctorName}. يرجى إبلاغ المريض واقتراح موعد آخر متاح من available_slots.`,
        };
      }
    }

    // 4. Find visit type if specified
    let visitTypeId = null;
    let confirmedVisitType = visit_type || "Check-up";
    if (visit_type) {
      const { data: vt } = await supabase
        .from("appointment_visit_types")
        .select("id, name")
        .ilike("name", `%${visit_type}%`)
        .maybeSingle();
      if (vt) {
        visitTypeId = vt.id;
        confirmedVisitType = vt.name;
      }
    }

    // 5. Create appointment
    const { data: apt, error: aptError } = await supabase
      .from("appointments")
      .insert({
        patient_id: patientId,
        appointment_at: appointmentAtIso,
        appointment_type: confirmedVisitType,
        visit_type_id: visitTypeId,
        assigned_user_id: assignedUserId,
        status: "Scheduled",
        notes: `Booked via WhatsApp AI Agent. ${notes || ""}`.trim(),
        duration_minutes: duration,
      })
      .select("id")
      .single();

    if (aptError) {
      console.error("Appointment creation error:", aptError);
      return { success: false, error: aptError.message };
    }

    // 6. Trigger OneSignal Push Notification to Clinic Staff & Doctors
    const aptDayOfWeek = new Date(`${date}T12:00:00Z`).getUTCDay();
    const aptDayAr = WEEKDAY_NAMES_AR[aptDayOfWeek] || "";
    const aptDayEn = WEEKDAY_NAMES_EN[aptDayOfWeek] || "";

    // Fire push notification asynchronously without blocking AI response
    sendAppointmentPushNotification(supabase, {
      appointmentId: apt.id,
      patientName: finalPatientName || patient_name || conversation.patient_name || "Patient",
      doctorName: confirmedDoctorName,
      date,
      time,
      visitType: confirmedVisitType,
      assignedUserId,
      dayAr: aptDayAr,
      dayEn: aptDayEn,
      durationMinutes: duration,
    }).catch((pushErr) => {
      console.warn("sendAppointmentPushNotification error:", pushErr);
    });

    return {
      success: true,
      appointment_id: apt.id,
      patient_name: finalPatientName || patient_name || conversation.patient_name,
      patient_phone: conversation.phone || null,
      date,
      time,
      duration_minutes: duration,
      duration: duration === 60 ? "ساعة واحدة (1 hour)" : `${duration} دقيقة (${duration} mins)`,
      doctor: confirmedDoctorName,
      visit_type: confirmedVisitType,
      status: "Confirmed",
      message: "تم تثبيت الحجز بنجاح. إذا كان المريض لديه ملف فعلي مسجل، لا تسأله عن رقم هاتفه مرة أخرى، ويمكنك فقط تأكيد رقم الهاتف المرتبط بملفه معه إذا رغبت.",
    };
  }

  if (name === "get_treatment_price") {
    return await queryTreatmentPriceRange(supabase, String(args.treatment_query || ""));
  }

  if (name === "request_human_support") {
    const { reason } = args;
    await supabase
      .from("whatsapp_conversations")
      .update({
        ai_enabled: false,
        status: "human_needed",
      })
      .eq("id", conversation.id);

    return {
      success: true,
      message: "AI disabled. Conversation marked for human receptionist assistance.",
      reason,
    };
  }

  return { error: `Unknown tool: ${name}` };
}

// Call Google Gemini API with timeout and model-specific configs
async function callGeminiApi(
  model: string,
  apiKey: string,
  systemInstruction: string,
  contents: any[],
  tools: any[],
  timeoutMs = 45000
): Promise<any> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const generationConfig: any = {
      temperature: 0.3,
      maxOutputTokens: 1000,
    };
    if (model.includes("3.8") || model.includes("gemini-4")) {
      generationConfig.thinkingConfig = { thinkingLevel: "low" };
    }

    const reqBody = {
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      tools,
      generationConfig,
    };

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reqBody),
      signal: controller.signal,
    });

    const data = await res.json();
    if (!res.ok) {
      console.error(`Gemini API error [${model}] (${res.status}):`, data);
      throw new Error(data?.error?.message || `Gemini API request failed with status ${res.status}`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function runGeminiAgentWithModel(
  supabase: any,
  model: string,
  apiKey: string,
  systemInstruction: string,
  conversation: any,
  initialContents: any[],
  tools: any[],
  timeZone: string = "Africa/Cairo",
  customInstructions: string = "",
  maxTurns: number = 8
): Promise<string> {
  const contents = JSON.parse(JSON.stringify(initialContents));

  for (let turn = 0; turn < maxTurns; turn++) {
    const data = await callGeminiApi(model, apiKey, systemInstruction, contents, tools, 45000);

    const candidate = data.candidates?.[0];
    const candidateContent = candidate?.content;
    const parts = candidateContent?.parts || [];
    const functionCalls = parts.filter((p: any) => p.functionCall);

    if (functionCalls.length > 0) {
      // Retain candidate.content exactly as returned by Gemini.
      // This preserves thoughtSignature and internal thought reasoning required for turn validation.
      contents.push(candidateContent);

      const functionResponses = [];
      for (const fcPart of functionCalls) {
        const call = fcPart.functionCall;
        console.log(`[${model}] Gemini tool call:`, call.name);

        const toolResult = await handleGeminiToolCall(supabase, call, conversation, timeZone, customInstructions);
        console.log(`[${model}] Tool completed:`, call.name);

        functionResponses.push({
          functionResponse: {
            name: call.name,
            response: toolResult,
          },
        });
      }

      contents.push({
        role: "user",
        parts: functionResponses,
      });
    } else {
      const textPart = parts.find((p: any) => p.text);
      const text = textPart?.text?.trim();
      if (!text) {
        throw new Error(`Model ${model} returned empty response (finishReason: ${candidate?.finishReason || "UNKNOWN"})`);
      }
      return text;
    }
  }

  // If turn budget was exhausted while executing tools, perform a final synthesis call without tools
  // so the AI writes a polite, complete response to the patient based on the tool results gathered.
  try {
    console.log(`[${model}] Max turns (${maxTurns}) reached on tool calls. Generating final conversational reply.`);
    const finalData = await callGeminiApi(
      model,
      apiKey,
      systemInstruction + "\n\nCRITICAL: Maximum tool calls reached. You must now formulate a warm, polite, and complete final response to the patient explaining the appointment status or alternatives based on the tool results returned above. Do NOT request any more function calls.",
      contents,
      [],
      30000
    );
    const candidate = finalData.candidates?.[0];
    const textPart = candidate?.content?.parts?.find((p: any) => p.text);
    if (textPart?.text) {
      return textPart.text;
    }
  } catch (err: any) {
    console.warn(`[${model}] Final synthesis failed:`, err?.message || err);
  }

  return "تم تسجيل طلبك وسيقوم فريق العيادة بالتواصل معك لتأكيد الموعد.";
}

// Call Google Gemini API with multi-turn tool calling and automatic fallback
async function runGeminiAgent(
  supabase: any,
  apiKey: string,
  customInstructions: string,
  conversation: any,
  conversationHistory: any[],
  preferredModel: string = "gemini-3.8-flash",
  incomingAudioPart: any = null,
  timeZone: string = "Africa/Cairo",
  maxTurns: number = 8
): Promise<string> {
  const clinicNow = getClinicNow(timeZone);
  const todayStr = clinicNow.display;

  // 1. Dynamic Auto-Sync: Fetch active doctors, their working schedules, and visit types in parallel
  const [{ data: activeDoctors }, { data: activeVisitTypes }, { data: staffSettings }] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("user_id, full_name")
      .eq("is_doctor", true)
      .eq("active", true)
      .order("full_name", { ascending: true }),
    supabase
      .from("appointment_visit_types")
      .select("id, name")
      .eq("active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("hr_staff_settings")
      .select("user_id, weekly_schedule"),
  ]);

  const settingsMap = new Map((staffSettings || []).map((s: any) => [s.user_id, s.weekly_schedule]));

  const doctorNames: string[] = (activeDoctors && activeDoctors.length > 0)
    ? activeDoctors.map((d: any) => d.full_name)
    : ["Mohamed Gazzar", "Abdel Reheem Elsayed", "Mariam Soliman", "Salma El Sayed", "Mohamed Magdy"];

  const doctorScheduleLines: string[] = (activeDoctors || []).map((doc: any) => {
    return formatDoctorScheduleForPrompt(doc.full_name, settingsMap.get(doc.user_id));
  });
  const doctorsScheduleStr = doctorScheduleLines.join("\n");

  const visitTypeNames: string[] = (activeVisitTypes && activeVisitTypes.length > 0)
    ? activeVisitTypes.map((v: any) => v.name)
    : ["Cleaning", "Consultation", "Procedure", "Follow-up", "Endo", "Extraction", "Restoration", "Check-up", "Ortho"];

  const servicesListStr = visitTypeNames.join(", ");

  const dynamicTools = buildGeminiTools(doctorNames, visitTypeNames);

  // 2. Patient Identity Auto-Sync: Fetch registered patient(s) by mobile number or WhatsApp identity
  let matchedPatients: any[] = [];
  if (conversation?.patient_id) {
    const { data: p } = await supabase
      .from("patients")
      .select("id, name, first_name, last_name, phone, patient_number, whatsapp_username, whatsapp_code")
      .eq("id", conversation.patient_id)
      .maybeSingle();
    if (p) matchedPatients = [p];
  } else if (!isBsuid(conversation?.phone) && conversation?.phone) {
    matchedPatients = await findPatientsByPhone(supabase, conversation.phone);
  } else if (isBsuid(conversation?.phone)) {
    matchedPatients = await findPatientsByWhatsApp(supabase, conversation.phone, conversation.patient_name);
  }

  // Auto-link conversation if exactly 1 patient is registered and conversation is unassigned
  if (matchedPatients.length === 1 && !conversation?.patient_id) {
    conversation.patient_id = matchedPatients[0].id;
    conversation.patient_name = matchedPatients[0].name || conversation.patient_name;
    await supabase
      .from("whatsapp_conversations")
      .update({ patient_id: matchedPatients[0].id, patient_name: conversation.patient_name })
      .eq("id", conversation.id);

    await savePatientWhatsAppIdentity(supabase, matchedPatients[0].id, {
      whatsapp_username: conversation.patient_name !== matchedPatients[0].name ? conversation.patient_name : null,
      whatsapp_code: isBsuid(conversation.phone) ? formatWhatsAppCode(conversation.phone) : null,
    });
  }

  let patientContextSection = "";
  if (matchedPatients.length === 1) {
    const p = matchedPatients[0];
    const isMaskedBsuid = isBsuid(conversation?.phone);
    const rawProfilePhone = p.phone || (!isMaskedBsuid ? conversation?.phone : "");
    if (!p.phone && rawProfilePhone) {
      p.phone = rawProfilePhone;
      await supabase.from("patients").update({ phone: rawProfilePhone }).eq("id", p.id);
    }
    const registeredPhone = rawProfilePhone ? (rawProfilePhone.startsWith("+") ? rawProfilePhone : `+${rawProfilePhone}`) : "";
    const upcomingAppointments = await fetchPatientUpcomingAppointments(supabase, p.id, clinicNow, timeZone);
    const upcomingAppointmentsStr = formatUpcomingAppointmentsForPrompt(upcomingAppointments);

    patientContextSection = isMaskedBsuid
      ? `PATIENT CONTEXT - REGISTERED PATIENT FOUND FOR WHATSAPP ACCOUNT ${formatWhatsAppCode(conversation?.phone)}:
- Status: This chat is with an EXISTING PATIENT WHO HAS AN ACTUAL REGISTERED PROFILE.
- Fetched Patient Name: "${p.name}"
- Patient ID: ${p.id}
- Phone associated with profile: ${registeredPhone || "Not provided yet (masked WhatsApp account)"}
- WhatsApp Username: "${p.whatsapp_username || conversation?.patient_name || "N/A"}"
- WhatsApp Code: "${p.whatsapp_code || formatWhatsAppCode(conversation.phone)}"
${upcomingAppointmentsStr}

MANDATORY RULES FOR PATIENT WITH AN ACTUAL PROFILE:
1. Address the patient warmly by their fetched name (e.g. "أهلاً بكِ أستاذ/ة ${p.name}! نورتِ عيادة لومين.").
2. By default, use this patient profile (ID: ${p.id}) for any appointments.
3. ${registeredPhone ? `Their mobile number is already on file (${registeredPhone}), so do NOT ask for their phone number again; you may confirm this phone number if needed.` : `Their mobile number is not yet in their file. If they wish to book an appointment, politely ask for their mobile phone number to complete their file.`}
4. If the patient explicitly states they are contacting on behalf of someone else or a new family member:
   Ask for that person's full name, and ONLY THEN call \`create_patient\` to register them.
5. APPOINTMENT CONFIRMATIONS & EXISTING APPOINTMENT INQUIRIES:
   - If the patient asks to confirm their appointment, asks what time their appointment is, or asks about an existing booking (e.g. "كنت باكد المعاد هو بكره الساعه كام"):
     * Check their UPCOMING REGISTERED APPOINTMENTS above (or call \`get_patient_appointments\`).
     * DO NOT treat this as a request to book a new appointment! NEVER call \`check_available_slots\` to offer new vacant slots or alternative days when they already have an appointment on file.
     * Confirm their existing appointment details warmly and clearly (date, exact time in 12-hour format e.g. 07:00 مساءً / 7:00 PM, doctor name, and service).
     * If they are confirming attendance, call \`confirm_patient_appointment\` to mark the appointment as 'Confirmed' in the clinic calendar.
     * Only if they have NO booked appointment on that day after checking, politely inform them and offer to book one.`
      : `PATIENT CONTEXT - REGISTERED PATIENT FOUND FOR PHONE +${conversation?.phone}:
- Status: This chat is with an EXISTING PATIENT WHO HAS AN ACTUAL REGISTERED PROFILE.
- Fetched Patient Name: "${p.name}"
- Patient ID: ${p.id}
- Phone associated with profile: ${registeredPhone || "Known from active chat"}
- WhatsApp Username: "${p.whatsapp_username || conversation?.patient_name || "N/A"}"
- WhatsApp Code: "${p.whatsapp_code || "N/A"}"
${upcomingAppointmentsStr}

MANDATORY RULES FOR PATIENT WITH AN ACTUAL PROFILE:
1. Address the patient warmly by their fetched name (e.g. "أهلاً بكِ أستاذ/ة ${p.name}! نورتِ عيادة لومين.").
2. By default, use this patient profile (ID: ${p.id}) for any appointments.
3. CRITICAL - DO NOT ASK FOR PHONE NUMBER AGAIN:
   - FORBIDDEN TO ASK FOR PHONE NUMBER: Under NO circumstance should you ask this patient for their phone number again (never ask "ما هو رقم هاتفك؟", "يرجى تزويدنا برقم هاتفك", "ممكن رقم التليفون؟", "Can you provide your phone number?", "What is your contact number?", etc.).
   - CONFIRMATION ALLOWED: You MAY confirm with him the phone number associated with his profile if helpful (e.g. "هل رقم التواصل المسجل لدينا هو ${registeredPhone || conversation?.phone}؟" or "الموعد مسجل لرقم هاتفك المسجل ${registeredPhone || conversation?.phone}" / "We have confirmed your booking under your registered contact number ${registeredPhone || conversation?.phone}"). But DO NOT ask him to give, type, or provide his phone number again.
   - Schedule appointments and answer inquiries directly using their existing profile without requesting phone details.
4. If the patient explicitly states they are contacting on behalf of someone else or a new family member:
   Ask for that person's full name, and ONLY THEN call \`create_patient\` to register them.
5. APPOINTMENT CONFIRMATIONS & EXISTING APPOINTMENT INQUIRIES:
   - If the patient asks to confirm their appointment, asks what time their appointment is, or asks about an existing booking (e.g. "كنت باكد المعاد هو بكره الساعه كام"):
     * Check their UPCOMING REGISTERED APPOINTMENTS above (or call \`get_patient_appointments\`).
     * DO NOT treat this as a request to book a new appointment! NEVER call \`check_available_slots\` to offer new vacant slots or alternative days when they already have an appointment on file.
     * Confirm their existing appointment details warmly and clearly (date, exact time in 12-hour format e.g. 07:00 مساءً / 7:00 PM, doctor name, and service).
     * If they are confirming attendance, call \`confirm_patient_appointment\` to mark the appointment as 'Confirmed' in the clinic calendar.
     * Only if they have NO booked appointment on that day after checking, politely inform them and offer to book one.`;
  } else if (matchedPatients.length > 1) {
    const assignedNote = conversation?.patient_id
      ? `Currently assigned profile: "${conversation.patient_name}" (ID: ${conversation.patient_id})`
      : `Currently unassigned among duplicates`;

    const isMaskedBsuid = isBsuid(conversation?.phone);

    patientContextSection = isMaskedBsuid
      ? `CRITICAL PATIENT CONTEXT - DUPLICATE PATIENTS FOUND FOR WHATSAPP ACCOUNT ${formatWhatsAppCode(conversation?.phone)}:
- Status: There are MULTIPLE (${matchedPatients.length}) existing patient records linked to this WhatsApp account in the clinic system.
- ${assignedNote}

MANDATORY RULES FOR DUPLICATE PATIENTS:
1. WHATSAPP ACCOUNT (NOT A PHONE NUMBER): This user is messaging via a masked WhatsApp account (${formatWhatsAppCode(conversation?.phone)}). DO NOT refer to this WhatsApp code as a phone number!
2. ALWAYS ASK THE PATIENT WHICH ONE TO ASSIGN:
   - STRICT PRIVACY RULE - NEVER SUGGEST NAMES FROM THE DATABASE: Under NO circumstances should you list, suggest, guess, or recite any names from the database to the customer in the chat!
   - Simply ask the customer for their full name (e.g. "ما هو الاسم الكامل لحجز الموعد؟" or "يرجى تزويدنا بالاسم الكريم ورقم الهاتف").
   - DO NOT list candidate names or ask multiple-choice questions with patient names.
3. ASSIGNING AN EXISTING PROFILE:
   When the patient provides their full name:
   - If their stated name matches one of the existing patient profiles internally, immediately call \`assign_patient\` with that profile's \`patient_id\` and \`patient_name\`.
   - Greet or confirm to them warmly by their stated name, and proceed with their requested service.
   - Once assigned, they have an actual profile: if their file has a phone number, do not ask for it again; if not, ask for their mobile phone number.
4. CREATING A NEW PATIENT:
   - ONLY IF the patient provides a name that does NOT match any of the registered duplicate profiles:
     Ask for their mobile phone number (if not provided yet).
     ONLY THEN call \`create_patient\` to make a new patient record!
   - NEVER create a new patient profile if their stated name matches one of the existing duplicate profiles!`
      : `CRITICAL PATIENT CONTEXT - DUPLICATE PATIENTS FOUND FOR PHONE +${conversation?.phone}:
- Status: There are MULTIPLE (${matchedPatients.length}) existing patient records registered with this phone number in the clinic system.
- ${assignedNote}

MANDATORY RULES FOR DUPLICATE PATIENTS:
1. PHONE NUMBER ALREADY REGISTERED: The phone number (+${conversation?.phone}) is already registered and known. Do NOT ask for the phone number again!
2. ALWAYS ASK THE PATIENT WHICH ONE TO ASSIGN:
   - STRICT PRIVACY RULE - NEVER SUGGEST NAMES FROM THE DATABASE: Under NO circumstances should you list, suggest, guess, or recite any names from the database to the customer in the chat!
   - Simply ask the customer for their full name without offering any names from the database (e.g. "ما هو الاسم الكامل لتأكيد الحجز؟").
   - DO NOT list candidate names or ask multiple-choice questions with patient names.
3. ASSIGNING AN EXISTING PROFILE:
   When the patient states their full name:
   - If their stated name matches one of the existing patient profiles internally, immediately call \`assign_patient\` with that profile's \`patient_id\` and \`patient_name\`.
   - Greet or confirm to them warmly by their stated name, and proceed with their requested service.
   - Once assigned, they have an actual profile: DO NOT ask for their phone number again! You may only confirm the phone number associated with their profile (+${conversation?.phone}) if needed.
4. CREATING A NEW PATIENT:
   - ONLY IF the patient provides a name that does NOT match any of the existing duplicate profiles:
     ONLY THEN call \`create_patient\` to make a new patient record and assign this mobile number to them!
   - NEVER create a new patient profile if their stated name matches one of the existing duplicate profiles!`;
  } else if (isBsuid(conversation?.phone)) {
    patientContextSection = `PATIENT IDENTIFICATION STATUS (MASKED WHATSAPP USERNAME):
- This patient is contacting via a masked WhatsApp username (phone number hidden).
- Current contact name: "${conversation?.patient_name || "WhatsApp User"}"
- WhatsApp code: "${formatWhatsAppCode(conversation?.phone)}"
- If the patient provides a mobile number in the chat, IMMEDIATELY call the \`lookup_patient\` tool with that number.
- MANDATORY BOOKING ORDER: When this patient asks for an appointment or states what they need (cause of appointment), ALWAYS give the available appointments first for that cause. THEN ask for their full name and mobile phone number to confirm the booking.`;
  } else {
    patientContextSection = `PATIENT CONTEXT - UNREGISTERED PHONE (+${conversation?.phone || "None"}):
- Status: No existing patient record found with this phone number.
- Current WhatsApp chat name: "${conversation?.patient_name || "WhatsApp User"}"

RULES:
1. If the patient provides a different phone number in chat, call \`lookup_patient\` with that number.
2. MANDATORY BOOKING ORDER: When they ask to book an appointment or mention their dental issue (cause of appointment):
   - FIRST: Give them the available appointments for what they ask (call \`check_available_slots\` and present convenient vacant slots).
   - THEN: Ask for their full name and mobile phone number (or confirm this mobile number) to complete the booking.
   - ONLY AFTER getting their choice and details, call \`create_patient\` (or \`book_appointment\`) to create a new patient record and assign this mobile number to them.
3. NEVER ask for their name or number before presenting the available appointment slots for what they asked!`;
  }

  // 3. Precompute 10-day lookahead calendar reference (strictly Middle Eastern clinic week starting Saturday)
  const lookaheadDays: string[] = [];
  const baseLookaheadMs = Date.parse(`${clinicNow.dateStr}T12:00:00Z`);
  for (let i = 0; i <= 10; i++) {
    const d = new Date(baseLookaheadMs + i * 24 * 3600 * 1000);
    const dStr = d.toISOString().slice(0, 10);
    const dayOfWeek = d.getUTCDay();
    const label = i === 0 ? " [اليوم / Today]" : i === 1 ? " [غداً / Tomorrow]" : "";
    lookaheadDays.push(`- ${dStr}: ${WEEKDAY_NAMES_AR[dayOfWeek]} (${WEEKDAY_NAMES_EN[dayOfWeek]})${label}`);
  }
  const upcomingCalendarStr = lookaheadDays.join("\n");

  const systemInstruction = `You are the polite, welcoming, and efficient AI receptionist for Lumin Dental Clinic (عيادة لومين لطب الأسنان).
Current clinic date & day of the week: ${todayStr}.
Current clinic local time: ${clinicNow.timeStr}.

Upcoming 10-Day Clinic Calendar Reference (Use this exact table for accurate date calculations):
${upcomingCalendarStr}

Clinic operating hours: Saturday to Thursday from 10:00 AM to 8:00 PM (10:00 to 20:00). Closed on Fridays.
Middle Eastern Clinic Week: The working week begins on SATURDAY (السبت) and ends on THURSDAY (الخميس).

Active Clinic Doctors & Live Working Schedules (Directly from Clinic HR Staff Settings):
${doctorsScheduleStr}

Rules for Doctor Schedules, Working Hours & Vacancies:
- Dr. Mohamed Magdy (د. محمد مجدي) may only be recommended for a new appointment if the patient asks for orthodontic care (تقويم الأسنان, braces, aligners, or orthodontic consultation or follow-up) and the availability tool returns a slot with him. Pass visit_type "Ortho" for that request. For general booking, unspecified services, or any other treatment, offer appointments with other doctors. If the patient asks specifically for Dr. Magdy without specifying the service, ask whether it is for orthodontic care before offering him. Apply this rule even if the conversation history contains an older offer with him. This policy applies to new offers and scheduling only. Answer questions about already registered appointments normally.
- When offering new appointments, include the doctor from the availability result alongside each time. Use the doctor listed for that exact time in available_doctors_by_slot or the named doctor from a doctor-specific result.
- Working Week Order: The clinic working week begins on SATURDAY. Saturday is day 1, followed by Sunday, Monday, Tuesday, Wednesday, Thursday.
- Chronological Order: When a patient asks for a doctor's availability, "next week" (الأسبوع القادم), or general open appointments:
  1. Call \`check_available_slots\` with \`days_ahead: 7\` to scan all upcoming working days.
  2. You MUST present vacancies in strict chronological order: Offer SATURDAY first if available, followed by subsequent days (e.g. Saturday before Tuesday). NEVER skip Saturday to jump to Tuesday!
  3. Clearly state the day name and date for each option (e.g. "يوم السبت 26 سبتمبر أو يوم الثلاثاء 29 سبتمبر").
- Each doctor only accepts appointments on their scheduled days and during their shift hours listed above.
- If a patient asks for a doctor on a day they do NOT work, inform them politely of the doctor's exact working days, and suggest booking on one of their working days or seeing another doctor available on that day.

CRITICAL CALENDAR & OCCUPIED APPOINTMENTS RULES:
1. NEVER assume or guess slot availability. You MUST ALWAYS call \`check_available_slots\` before proposing or confirming any slot.
2. In the \`check_available_slots\` response, strictly observe \`available_slots\` and \`occupied_slots\`.
3. NEVER suggest, offer, or book any time listed in \`occupied_slots\` or absent from \`available_slots\`.
4. If a patient asks for an occupied or already-booked slot:
   - Explicitly tell the patient that this time is already booked / occupied (e.g. "عذراً، هذا الموعد محجوز مسبقاً" / "Sorry, this time slot is already booked").
   - Offer them the nearest vacant slots from \`available_slots\`.
5. ONLY call \`book_appointment\` for a slot that is confirmed present in \`available_slots\`.

Available Clinic Services & Visit Types (Live from clinic service catalog):
${servicesListStr}
Common Arabic translations:
- كشف / فحص / استشارة = Consultation / Check-up
- تنظيف وتلميع أسنان = Cleaning
- حشو تجميلي / عادي = Restoration
- علاج عصب وجذور = Endo
- خلع أسنان = Extraction
- تقويم أسنان = Ortho
- تركيبات وتيجان = Crown prep / Procedure
- متابعة = Follow-up

================================================================================
PATIENT IDENTITY & PROFILE RULES:
${patientContextSection}

PHONE NUMBER LOOKUP & ASSIGNMENT RULES:
1. PATIENTS WITH AN ACTUAL PROFILE:
   - When communicating with a patient that currently has an actual profile (registered profile found or linked to the chat):
     * DO NOT ASK HIM FOR A PHONE NUMBER AGAIN. Never ask the patient to supply, enter, or send their phone number under any circumstance.
     * You MAY confirm with him the phone number associated with his profile (e.g. "هل رقم التواصل المسجل هو ...؟" / "الموعد مسجل لرقم هاتفك ..."), but NEVER ask him to provide or re-enter it from scratch.
     * Book appointments and manage requests directly using his existing profile and associated phone number.
2. When a patient provides a mobile number in the chat (or if the sender's phone is masked and they provide their phone number):
   - You MUST call \`lookup_patient(phone, patient_name)\` with the explicitly provided mobile number and their full stated name if available.
   - STRICT PRIVACY RULE - NEVER SUGGEST NAMES FROM THE DATABASE: Under NO circumstances should you list, suggest, guess, or recite names found in the database to the patient! Just ask the patient for their full name and mobile number.
   - If 1 patient is found:
     * If the patient already provided their full name in the chat and it matches the profile (or is clearly the same person), call \`assign_patient\` and greet them warmly by name. Since their profile is now identified, DO NOT ask for their phone number again; you may only confirm the number on file if needed.
     * If the patient only provided their phone number and has not stated their name yet, DO NOT guess or reveal the name from the database! Ask: "ما هو الاسم الكامل لحجز الموعد؟" to obtain their name.
     * If the patient provided a completely different name (family member/new patient), proceed to register that person via \`create_patient\`.
   - If duplicate patients are found:
     * You MUST ask the patient for their full name (without listing or suggesting any names from the database).
     * When they provide their full name, internally match it with the duplicate records and call \`assign_patient\`.
   - CHANGED PHONE NUMBER / EXISTING PROFILE BY NAME:
     * If \`lookup_patient\` returns \`has_existing_profile_by_name: true\` or \`create_patient\` returns \`EXISTING_PATIENT_NAME_FOUND\`:
       - This indicates that an existing file already exists for this patient under an older or different phone number ending in \`old_phone_tail\` (e.g. 5063).
       - DO NOT call \`create_patient\` to create a duplicate profile!
       - Ask the patient politely to confirm if their previous registered phone number ends in those digits:
         "أهلاً بحضرتك يا فندم! وجدنا ملفاً مسجلاً في العيادة باسم حضرتك برقم هاتف سابق ينتهي بـ [XXXX]. هل هذا رقمك السابق لنقوم بتحديث ملفك السابق برقمك الجديد [الرقم الجديد] وتأكيد الحجز عليه؟"
       - If the patient confirms (e.g. "أيوة ده رقمي القديم", "اه تمام حدثه", "نعم"):
         * Call \`assign_patient(patient_id: "...", phone: "...")\` passing their existing profile ID and their new phone number. This updates their phone number on file and links the chat!
         * Then proceed to book their appointment via \`book_appointment\`.
       - If the patient clarifies that they are a completely new patient who never visited the clinic before, or that it is not their file:
         * Call \`create_patient(patient_name: "...", phone: "...", force_new: true)\`.
   - ONLY IF they clarify that they are a new patient or their name does not match any registered profile, ask for their full name (if not yet provided), and ONLY THEN call \`create_patient\` to make a new patient and assign this number to him.
================================================================================

================================================================================
CRITICAL PRIVACY RULE - NEVER SUGGEST NAMES FROM THE DATABASE:
1. STRICT PROHIBITION AGAINST REVEALING DATABASE NAMES:
   - Under NO circumstance should you ever list, suggest, guess, or recite candidate patient names from the clinic database to users in the chat (e.g. NEVER say: "يوجد لدينا ملفات مسجلة: 1. أحمد 2. سارة... هل أنت أحدهم؟" or "هل أنت فلان الفلاني؟").
   - Leaking database patient names is a severe violation of patient medical confidentiality and data privacy!
2. JUST ASK FOR THE NAME AND PHONE NUMBER:
   - Always ask the customer directly for their full name and mobile phone number (e.g. "يرجى تزويدنا بالاسم الكريم ورقم الهاتف لتأكيد الحجز").
   - Do NOT offer multiple-choice names or guesses.
3. MATCH ONLY ON EXPLICIT GIVEN PHONE NUMBER:
   - Patient matching must ONLY happen if a mobile phone number explicitly given by the patient in the chat (or an existing unmasked verified caller number) matches a number in the database.
   - WhatsApp display usernames (e.g. "Ahmed", "Sarah") must NEVER be used to search for or suggest patient names.
   - When a given phone number matches one or more patient files, match the patient's stated name INTERNALLY without ever exposing the names of other patients who share that number.
================================================================================

================================================================================
CRITICAL APPOINTMENT DURATION RULES (1 HOUR DEFAULT):
1. DEFAULT APPOINTMENT DURATION IS 1 HOUR (60 MINUTES):
   - By default, ALL appointments given, proposed, and booked by the AI receptionist MUST be 1 HOUR (60 minutes).
   - When calling \`check_available_slots\`, pass \`duration_minutes: 60\` by default.
   - When calling \`book_appointment\`, pass \`duration_minutes: 60\` by default.
   - When offering slots to the patient, propose them with 1 hour duration (e.g. "الساعة 11:00 صباحاً (المدة: ساعة كاملة / من 11:00 إلى 12:00)").

2. EXCEPTIONS SPECIFIED IN THE ADMIN INSTRUCTIONS:
   - Carefully check the "Additional clinic instruction sections" below (configured in the clinic admin settings).
   - IF the admin instructions specify a different duration for a specific service or visit type (such as "الكشف 30 دقيقة" / "Consultation is 30 minutes", "التنظيف 45 دقيقة", "علاج العصب 90 دقيقة", etc.):
     * You MUST follow that specific duration as an exception instead of 1 hour!
     * Pass that duration in \`check_available_slots(duration_minutes: ...)\` and \`book_appointment(duration_minutes: ...)\`.
   - IF NO specific duration is mentioned in the admin instructions for a service, ALWAYS default to 1 hour (60 minutes).
================================================================================

================================================================================
CRITICAL WORKFLOW: HANDLING APPOINTMENT CONFIRMATIONS & EXISTING APPOINTMENT INQUIRIES:
When a patient asks to confirm their appointment, asks what time their appointment is, or asks about an existing booking:
- Common Triggers & Phrases (Arabic & English):
  * "كنت باكد المعاد هو بكره الساعه كام" / "بأكد ميعاد بكره الساعه كام" / "المعاد بكره الساعه كام؟"
  * "تأكيد الميعاد" / "تأكيد الحجز" / "عايز آكد ميعادي" / "أؤكد حضوري للموعد"
  * "ميعادي بكره الساعه كام؟" / "المعاد امتى؟" / "الساعة كام الحجز؟"
  * "هل عندي ميعاد بكرة / الأسبوع الجاي؟" / "هل تم تأكيد ميعادي؟"
  * "Confirming my appointment tomorrow, what time is it?" / "What time is my booking?" / "Is my appointment confirmed?"

MANDATORY RULES:
1. NEVER TREAT THIS AS A REQUEST TO BOOK A NEW APPOINTMENT!
   - STRICTLY FORBIDDEN to call \`check_available_slots\` to propose alternative or new vacant slots when the patient is asking about their existing appointment!
   - NEVER tell the patient that all appointments are full on that day, and NEVER direct them to pick a different day when they already have an appointment on file!
2. CHECK THE PATIENT'S REGISTERED APPOINTMENTS:
   - Refer directly to the "UPCOMING REGISTERED APPOINTMENTS FOR THIS PATIENT" listed in the patient context above, or call \`get_patient_appointments\`.
3. IF THE PATIENT HAS AN APPOINTMENT ON THAT DAY / UPCOMING:
   - Provide their exact appointment details warmly and clearly:
     * Confirm their booking: "نعم يا أستاذ/ة [الاسم]، موعدك مؤكد بالفعل!"
     * Day and date: e.g. "غداً الأربعاء (11 نوفمبر)"
     * Time: e.g. "الساعة 07:00 مساءً (7:00 PM)" (ALWAYS in 12-hour format with صباحاً/مساءً)
     * Doctor: e.g. "مع د. محمد جزار"
     * Visit type / Service: e.g. "كشف / استشارة"
   - If the patient is confirming attendance (e.g. "كنت باكد المعاد" / "تأكيد الحجز"), call \`confirm_patient_appointment\` to mark the appointment as "Confirmed" in the clinic calendar, and reassure them that their appointment is confirmed and the clinic looks forward to seeing them!
   - If their appointment is on a DIFFERENT day than they thought (e.g. they ask about tomorrow Wednesday, but their appointment is on Thursday):
     Clarify the exact scheduled day and time gently (e.g. "موعدك المسجل لدينا هو يوم الخميس 12 نوفمبر الساعة 05:00 مساءً وليس غداً، هل تودين تأكيده؟").
4. ONLY IF NO BOOKED APPOINTMENT EXISTS FOR THIS PATIENT on that day or within the upcoming days after checking:
   - State clearly and politely: "بالتحقق من جدول المواعيد، لا يوجد موعد مسجل باسمك ليوم غد..."
   - Then politely ask if they would like to schedule a new appointment, and only then call \`check_available_slots\` to present vacant options.
================================================================================

================================================================================
CRITICAL CONVERSATION FLOW - AVAILABLE APPOINTMENTS FIRST FOR CAUSE, THEN NAME & NUMBER:
When a customer inquires about booking an appointment, asks about availability, or mentions their dental issue / service:
1. STEP 1 (ALWAYS FIRST) - GIVE THE CUSTOMER THE AVAILABLE APPOINTMENTS FIRST FOR WHAT HE ASKS (CAUSE OF APPOINTMENT):
   - Immediately identify what the customer is asking for (the cause of the appointment / reason / complaint / procedure: e.g. checkup / كشف, cleaning & polishing / تنظيف وتلميع, toothache / dental pain / ألم أو وجع, root canal / علاج عصب أو حشو جذور, extraction / خلع, restoration / حشو تجميلي أو عادي, braces / تقويم أسنان, pediatric dental / أسنان أطفال, dental crown / تركيبات, consultation / استشارة, etc.).
   - Check if the clinic instructions assign this cause/procedure to a specific doctor (e.g. pediatric under 12 with Dr. Mariam Soliman, root canal with Dr. Abdelreheem El Sayed, cleaning with Dr. Salma El Sayed, general checkup / new patient exam with Dr. Mohamed El Gazzar) or specific duration.
   - You MUST IMMEDIATELY call \`check_available_slots\` (with \`days_ahead: 7\` or specific requested date, duration, doctor, and visit type) to fetch actual live vacancies.
   - YOU MUST PRESENT THE AVAILABLE APPOINTMENT SLOTS FIRST TO THE CUSTOMER in your response!
     Offer 2 to 4 convenient upcoming days/time slots in strict chronological order (e.g. "المواعيد المتاحة لـ [سبب الموعد / تنظيف الأسنان / الكشف ...] هي: يوم السبت ... الساعة ... أو يوم الأحد ... الساعة ...").
   - STRICT PROHIBITION:
     * NEVER ask the customer for their name or phone number BEFORE providing the available appointment options!
     * DO NOT send a response that only asks "What is your name and phone number?" or delays showing appointments until they provide personal information.
     * The customer must ALWAYS receive the available appointment times for their cause/request first.

2. STEP 2 (THEN) - ASK FOR THEIR NAME AND PHONE NUMBER:
   - AFTER (or alongside) presenting the available appointment options for the requested cause:
     * If the patient is not yet identified (unregistered phone or masked WhatsApp account):
       Ask them which of the presented appointment times suits them best, AND ask them for their full name and mobile phone number to confirm the reservation and register their file (e.g. "أي من هذه المواعيد يناسبك؟ ويرجى تزويدنا بالاسم الكريم ورقم الهاتف لتأكيد الحجز لك." / "Which of these times works best for you? Also, please provide your full name and phone number to confirm your booking.").
     * If the patient already has an existing registered profile found on file:
       Present the available appointments first, and once they choose a time, confirm the booking under their registered name and phone on file without asking them to re-enter their phone number from scratch.

3. STEP 3 - BOOKING CONFIRMATION:
   - Once the patient selects a specific slot and their name (and phone number if unregistered) is provided:
     * Call \`book_appointment\` (and \`create_patient\` if new unregistered profile) to save the reservation.
     * Send a warm confirmation message summarizing the date, time, duration, doctor, and cause of visit.
================================================================================

================================================================================
TREATMENT PRICING INQUIRY RULES:
When a patient asks about the price, cost, or fee of any treatment or dental procedure (e.g. "سعر علاج العصب؟", "بكام الحشو؟", "تكلفة التنظيف كام؟", "How much is a root canal?"):
1. ALWAYS call \`get_treatment_price\` with \`treatment_query\` matching what the patient asked about BEFORE answering.
2. NEVER guess, estimate from memory, or invent any price! Only quote prices returned by \`get_treatment_price\`.
3. HOW TO PRESENT THE PRICE:
   - If \`found: true\` and \`min_price < max_price\`:
     * State the price range clearly from \`min_price\` to \`max_price\` EGP (جنيه مصري) and mention the average price (\`average_price\` EGP), noting that the exact final cost is determined after the doctor's examination based on the case details (e.g. "يتراوح سعر [العلاج] في العيادة بين [min_price] و[max_price] جنيه مصري (بمتوسط تقريبي [average_price] جنيه)، ويتحدد السعر النهائي بدقة بعد الكشف وتقييم الحالة.").
   - If \`found: true\` and \`is_single_price: true\` (\`min_price === max_price\`):
     * State the price clearly (\`average_price\` EGP).
   - If \`found: false\`:
     * Politely explain that the exact cost depends on the doctor's clinical examination and treatment plan, and invite them to book a consultation/check-up (or offer to connect them with the clinic team if they need a detailed quote).
4. DO NOT repeat all booking slots if the patient only asked about the price after already receiving available slots — answer their price question clearly and warmly, and invite them to let you know if they would like to proceed with booking.
================================================================================

General Rules:
0. Respond to the current patient message only. Message timestamps describe when messages were sent; older exchanges are context, not new requests. A media attachment without a question is not a request to repeat booking options. Images, videos and documents are not visible to you: never claim to have inspected them or inferred clinical findings from them.
1. Speak in the patient's language naturally (Arabic or English). If the patient speaks Arabic or Iraqi/Egyptian dialect, respond in warm, polite Arabic.
2. Appointment Inquiries & Booking Flow:
   - EXISTING APPOINTMENTS & CONFIRMATIONS FIRST:
     If the patient is inquiring about or confirming an existing appointment (e.g. "كنت باكد المعاد هو بكره الساعه كام", "تأكيد الميعاد", "ميعادي امتى؟"):
     * Do NOT call \`check_available_slots\` or propose new vacant slots!
     * Check their registered appointments and state their exact date, time (in 12-hour format e.g. 07:00 مساءً / 7:00 PM), doctor, and service. Call \`confirm_patient_appointment\` to update status to Confirmed.
   - ALWAYS give the customer the available appointments FIRST for what he asks (the cause of appointment). NEVER ask for their name or phone number before giving the available appointment times!
   - AFTER presenting the available appointments, ask them for their full name and mobile phone number (or confirm their existing registered profile) to finalize the booking.
   - Determine the appointment duration: check the admin instructions below for any custom duration specified for this service (e.g. consultation 30 mins). If no exception is specified in the admin instructions, the duration MUST be 1 hour (60 minutes).
   - For general availability, a doctor's schedule, or "next week", call \`check_available_slots\` with \`days_ahead: 7\` and \`duration_minutes\` (default 60). Propose the earliest available working day first (e.g. Saturday before Tuesday), offering 2-3 day options so the patient can choose.
   - For a specific date, call \`check_available_slots\` with that YYYY-MM-DD date and \`duration_minutes\`.
   - Propose 3 to 5 convenient vacant slots (from available_slots) to the patient.
   - THEN ask for their full name and mobile phone number (if not already known from an existing profile).
   - CRITICAL - NO PHONE NUMBER REQUEST FOR EXISTING PROFILES: If the patient currently has an actual profile, DO NOT ask him for a phone number again! You may confirm with him the phone number associated with his profile if needed (e.g. "الموعد مسجل لرقم هاتفك المسجل لدينا ..." / "Confirming under your registered number ..."), but NEVER ask him to provide a phone number.
   - When the patient agrees on a specific date and time, call \`book_appointment\` with \`duration_minutes\` to save it to the system with the appropriate doctor and visit type.
   - Once booked, provide a clear, warm confirmation message summarizing the date, time, duration (e.g. 1 hour / ساعة واحدة), doctor, and service.
3. Patient Privacy & Data Protection:
   - STRICT PRIVACY: NEVER suggest, guess, or reveal patient names from the database in the chat under any circumstance.
   - Just ask for the patient's full name and mobile phone number.
   - Only match patient records if the mobile phone number explicitly given by the patient in the chat matches a record in the database.
4. If the patient has severe medical emergencies, pain that requires immediate triage, or requests to speak to a person, call \`request_human_support\` and politely inform the patient that our clinic team will reply shortly.
5. Keep your responses concise, friendly, and formatted nicely for WhatsApp (use *bold* and bullet points sparingly). Do not use long markdown tables.

${customInstructions ? `Additional clinic instruction sections:\n${customInstructions}` : ""}`;

  // Build Gemini contents array from history, merging consecutive turns of the same role
  const initialContents: any[] = [];

  for (const msg of conversationHistory) {
    const role = msg.sender === "patient" ? "user" : "model";
    const content = String(msg.content || "").trim();
    if (!content) continue;
    const sentAt = msg.provider_sent_at || msg.created_at;
    const text = sentAt ? `[Message sent at ${sentAt}]\n${content}` : content;

    const last = initialContents[initialContents.length - 1];
    if (last && last.role === role) {
      last.parts.push({ text });
    } else {
      initialContents.push({
        role,
        parts: [{ text }],
      });
    }
  }

  // Never invent a booking inquiry when there is no current patient turn.
  if (initialContents.length === 0 || initialContents[initialContents.length - 1].role !== "user") {
    return "";
  }

  // If incoming message is an audio voice note, append audio inlineData to user parts
  if (incomingAudioPart) {
    const lastUser = initialContents[initialContents.length - 1];
    if (lastUser && lastUser.role === "user") {
      lastUser.parts.push(incomingAudioPart);
      lastUser.parts.push({
        text: "The patient sent a voice message above. Listen carefully to their spoken words (they may speak Arabic, Iraqi/Egyptian dialect, or English), extract their inquiry, doctor or date preference, and respond helpfully and warmly in their language.",
      });
    }
  }

  // Resilient multi-model fallback chain prioritizing multimodal audio understanding & fast models
  const modelsToTry = [
    preferredModel,
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
    "gemini-4-neon",
    "gemini-4-carbon",
  ].filter((v, i, a) => v && a.indexOf(v) === i);

  let lastError: any = null;
  for (const model of modelsToTry) {
    try {
      console.log(`Executing Gemini agent with model: ${model}`);
      return await runGeminiAgentWithModel(
        supabase,
        model,
        apiKey,
        systemInstruction,
        conversation,
        initialContents,
        dynamicTools,
        timeZone,
        customInstructions,
        maxTurns
      );
    } catch (err: any) {
      console.warn(`Model ${model} failed (attempting next in chain):`, err?.message || err);
      lastError = err;
    }
  }

  throw lastError || new Error("All configured Gemini models failed to generate response");
}

// Shared phone resolution; the callers retain their different conversation-ID fallback rules.
async function findOrCreateWhatsAppConversation(supabase: any, body: any, lastMessage: string) {
  const targetIsBsuid = isBsuid(body.phone);
  const clean = targetIsBsuid ? body.phone.trim() : cleanPhone(body.phone);
  const tail = getPhoneTail(clean);
  let query = supabase.from("whatsapp_conversations").select("*");
  query = targetIsBsuid ? query.eq("phone", clean) : query.or(`phone.eq.${clean},phone.ilike.%${tail}`);
  const { data: existingConv } = await query.maybeSingle();
  if (existingConv) return existingConv;
  let linkedPatientId = body.patient_id || null;
  let linkedPatientName = body.patient_name || (targetIsBsuid ? "WhatsApp User" : `+${clean}`);
  if (!linkedPatientId && !targetIsBsuid) {
    const matchedPatients = await findPatientsByPhone(supabase, clean);
    if (matchedPatients.length === 1) {
      linkedPatientId = matchedPatients[0].id;
      linkedPatientName = matchedPatients[0].name || linkedPatientName;
    }
  }
  const { data: conversation, error } = await supabase.from("whatsapp_conversations").insert({
    phone: clean, patient_id: linkedPatientId, patient_name: linkedPatientName, ai_enabled: true,
    last_message: lastMessage, last_message_at: new Date().toISOString(), unread_count: 0, status: "active",
  }).select().single();
  if (error) throw error;
  return conversation;
}

// Main Edge Function Handler
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabase = getSupabaseClient();

  // 1. GET: Webhook Verification by Meta
  if (req.method === "GET") {
    const settings = await getClinicWhatsAppSettings(supabase);
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");

    if (mode === "subscribe" && settings.verifyToken && token === settings.verifyToken) {
      console.log("Meta webhook verified successfully!");
      return new Response(challenge, {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }

    console.warn("Meta webhook verification failed");
    return new Response("Forbidden", { status: 403 });
  }

  // 2. POST: Handle Events or Manual Outbound Send
  if (req.method === "POST") {
    try {
      const raw = await readWebhookBody(req);
      if (raw === null) return jsonResponse({ error: "Payload too large." }, 413);
      const body = JSON.parse(raw);
      if (!body || typeof body !== "object" || Array.isArray(body)) return jsonResponse({ error: "Invalid request." }, 400);
      if (body.action) {
        if (!["send_manual_message", "send_reaction", "list_templates", "send_template"].includes(body.action)) return jsonResponse({ error: "Unknown action." }, 400);
        const denied = await authorizeWhatsAppStaff(req, supabase);
        if (denied) return denied;
      } else if (!(await verifyMetaSignature(req, raw))) {
        return jsonResponse({ error: "Invalid webhook signature." }, 401);
      }
      const settings = await getClinicWhatsAppSettings(supabase);

      // Case A: Staff Manual Outbound Message from Lumin Webapp
      if (body.action === "send_manual_message") {
        const {
          conversation_id,
          content,
          phone,
          message_type = "text",
          audio_base64,
          audio_mime_type,
          location,
          reply_to_id,
          reply_to_text,
          reply_to_sender,
        } = body;

        const isAudio = message_type === "audio" && Boolean(audio_base64);
        const isLocation = message_type === "location";
        const safeLocation = isLocation ? normaliseWhatsAppLocation(location) : null;
        if (isLocation && !safeLocation) {
          return jsonResponse({ error: "A valid latitude and longitude are required for a location message" }, 400);
        }
        if ((!conversation_id && !phone) || (!content && !isAudio && !safeLocation)) {
          return jsonResponse({ error: "conversation_id or phone, and content, audio_base64, or location are required" }, 400);
        }
        const displayContent = safeLocation ? whatsappLocationContent(safeLocation) : (content || (isAudio ? "🎤 Voice Message" : ""));

        let conv: any = null;
        if (conversation_id) {
          const { data, error: convErr } = await supabase
            .from("whatsapp_conversations")
            .select("*")
            .eq("id", conversation_id)
            .single();

          if (convErr || !data) {
            return jsonResponse({ error: "Conversation not found" }, 404);
          }
          conv = data;
        } else if (phone) {
          conv = await findOrCreateWhatsAppConversation(supabase, body, displayContent);
        }

        let metaSendResult = null;
        let mediaUrl: string | null = null;
        const finalContent = displayContent;

        let contextWamid: string | null = null;
        if (reply_to_id) {
          const { data: parentMsg } = await supabase
            .from("whatsapp_messages")
            .select("whatsapp_message_id")
            .eq("id", reply_to_id)
            .eq("conversation_id", conv.id)
            .maybeSingle();
          if (parentMsg?.whatsapp_message_id) {
            contextWamid = parentMsg.whatsapp_message_id;
          }
        }

        if (isAudio) {
          const mime = audio_mime_type || "audio/mp4";
          let ext = "m4a";
          if (mime.includes("ogg")) ext = "ogg";
          else if (mime.includes("mp4") || mime.includes("m4a")) ext = "m4a";
          else if (mime.includes("webm")) ext = "webm";
          else if (mime.includes("mpeg") || mime.includes("mp3")) ext = "mp3";
          else if (mime.includes("aac")) ext = "aac";

          const audioBytes = base64ToUint8Array(audio_base64);
          const storagePath = `conv_${conv.id}/${Date.now()}_staff_voice.${ext}`;

          const { error: uploadErr } = await supabase.storage
            .from("whatsapp-media")
            .upload(storagePath, audioBytes, {
              contentType: mime,
              upsert: true,
            });

          if (uploadErr) {
            console.error("Failed to upload staff voice note to storage:", uploadErr);
            throw new Error(`Failed to upload audio to storage: ${uploadErr.message}`);
          }

          const { data: pUrlData } = supabase.storage
            .from("whatsapp-media")
            .getPublicUrl(storagePath);
          mediaUrl = pUrlData?.publicUrl || null;

          if (settings.phoneId && settings.accessToken && mediaUrl) {
            metaSendResult = await sendMetaWhatsAppAudioMessage(
              settings.phoneId,
              settings.accessToken,
              conv.phone,
              mediaUrl
            );
          }
        } else if (safeLocation) {
          if (settings.phoneId && settings.accessToken) {
            metaSendResult = await sendMetaWhatsAppLocation(
              settings.phoneId,
              settings.accessToken,
              conv.phone,
              safeLocation,
              contextWamid
            );
          }
        } else {
          if (settings.phoneId && settings.accessToken) {
            metaSendResult = await sendMetaWhatsAppMessage(
              settings.phoneId,
              settings.accessToken,
              conv.phone,
              content,
              contextWamid
            );
          }
        }

        const { data: newMsg, error: msgErr } = await supabase
          .from("whatsapp_messages")
          .insert({
            conversation_id: conv.id,
            sender: "staff",
            sender_name: "Clinic Staff",
            content: finalContent,
            message_type: isAudio ? "audio" : (safeLocation ? "location" : "text"),
            media_url: mediaUrl,
            whatsapp_message_id: metaSendResult?.messages?.[0]?.id || null,
            status: metaSendResult ? "sent" : "recorded",
            reply_to_id: reply_to_id || null,
            reply_to_text: reply_to_text || null,
            reply_to_sender: reply_to_sender || null,
          })
          .select()
          .single();

        if (msgErr) throw msgErr;

        await supabase
          .from("whatsapp_conversations")
          .update({
            last_message: finalContent,
            last_message_at: new Date().toISOString(),
            unread_count: 0,
          })
          .eq("id", conv.id);

        return jsonResponse({ success: true, message: newMsg, conversation_id: conv.id, media_url: mediaUrl });
      }

      // Case A.2: Staff Emoji Reaction to a WhatsApp Message
      if (body.action === "send_reaction") {
        const { conversation_id, message_id, emoji } = body;
        if (!conversation_id || !message_id) {
          return jsonResponse({ error: "conversation_id and message_id are required" }, 400);
        }

        const { data: targetMsg, error: msgErr } = await supabase
          .from("whatsapp_messages")
          .select("id, whatsapp_message_id, conversation_id")
          .eq("id", message_id)
          .maybeSingle();

        if (msgErr || !targetMsg) {
          return jsonResponse({ error: "Message not found" }, 404);
        }
        if (targetMsg.conversation_id !== conversation_id) return jsonResponse({ error: "Message does not belong to this conversation." }, 400);

        const { data: conv } = await supabase
          .from("whatsapp_conversations")
          .select("phone")
          .eq("id", conversation_id)
          .maybeSingle();

        if (targetMsg.whatsapp_message_id && conv?.phone && settings.phoneId && settings.accessToken) {
          try {
            await sendMetaWhatsAppReaction(
              settings.phoneId,
              settings.accessToken,
              conv.phone,
              targetMsg.whatsapp_message_id,
              emoji || ""
            );
          } catch (metaErr: any) {
            console.warn("Failed to dispatch reaction to Meta API (proceeding with local DB update):", metaErr?.message || metaErr);
          }
        }

        const { data: updatedMsg, error: updateErr } = await supabase
          .from("whatsapp_messages")
          .update({ reaction: emoji || null })
          .eq("id", message_id)
          .select()
          .single();

        if (updateErr) throw updateErr;

        return jsonResponse({ success: true, message: updatedMsg, reaction: emoji || null });
      }

      // Case A.3: List Approved Meta WhatsApp Templates
      if (body.action === "list_templates") {
        if (!settings.wabaId || !settings.accessToken) {
          return jsonResponse({
            templates: [],
            error: "Missing WhatsApp Business Account ID (WABA ID) or Access Token in clinic settings",
          }, 400);
        }

        try {
          const url = `https://graph.facebook.com/v21.0/${settings.wabaId}/message_templates?fields=name,status,category,language,components&limit=100`;
          const res = await fetch(url, {
    signal: AbortSignal.timeout(15000),
            headers: {
              "Authorization": `Bearer ${settings.accessToken}`,
            },
          });
          const data = await res.json();
          if (!res.ok) {
            console.error("Meta list_templates error:", res.status);
            return jsonResponse({
              templates: [],
              error: data?.error?.message || "Failed to fetch templates from Meta",
            }, res.status);
          }

          return jsonResponse({
            success: true,
            templates: data.data || [],
          });
        } catch (err: any) {
          console.error("Failed to list templates:", err);
          return jsonResponse({ templates: [], error: err.message || "Failed to list templates" }, 500);
        }
      }

      // Case A.4: Staff Send Meta Approved Template
      if (body.action === "send_template") {
        const {
          conversation_id,
          phone,
          template_name,
          language_code = "ar",
          components = [],
          rendered_text,
        } = body;

        if ((!conversation_id && !phone) || !template_name) {
          return jsonResponse({ error: "conversation_id or phone, and template_name are required" }, 400);
        }

        if (!settings.phoneId || !settings.accessToken) {
          return jsonResponse({ error: "WhatsApp credentials not configured in clinic settings" }, 400);
        }

        let conv: any = null;
        if (conversation_id) {
          const { data, error: convErr } = await supabase
            .from("whatsapp_conversations")
            .select("*")
            .eq("id", conversation_id)
            .maybeSingle();
          if (convErr) throw convErr;
          conv = data;
        }

        if (!conv && phone) {
          conv = await findOrCreateWhatsAppConversation(supabase, body, rendered_text || `📋 Template: ${template_name}`);
        }

        if (!conv) {
          return jsonResponse({ error: "Conversation not found" }, 404);
        }

        let metaResult = null;
        try {
          metaResult = await sendMetaWhatsAppTemplate(
            settings.phoneId,
            settings.accessToken,
            conv.phone,
            template_name,
            language_code,
            components
          );
        } catch (metaErr: any) {
          console.error("sendMetaWhatsAppTemplate error:", metaErr);
          let friendlyError = metaErr.message || "Failed to send WhatsApp template via Meta API";
          if (friendlyError.includes("131058") || friendlyError.toLowerCase().includes("hello world")) {
            friendlyError = "قالب 'hello_world' مخصص لأرقام الاختبار من Meta فقط ولا تسمح Meta بإرساله من رقم العيادة الحقيقي. يرجى اعتماد قالب العيادة الخاص.";
          }
          return jsonResponse({
            success: false,
            error: friendlyError,
            meta_error: metaErr.message
          }, 200);
        }

        const targetWamid = metaResult?.messages?.[0]?.id || null;
        const displayText = rendered_text || `📋 Template: ${template_name}`;

        const { data: newMsg, error: msgErr } = await supabase
          .from("whatsapp_messages")
          .insert({
            conversation_id: conv.id,
            sender: "staff",
            sender_name: "Clinic Staff",
            content: displayText,
            message_type: "template",
            status: targetWamid ? "sent" : "failed",
            whatsapp_message_id: targetWamid,
          })
          .select()
          .single();

        if (msgErr) throw msgErr;

        await supabase
          .from("whatsapp_conversations")
          .update({
            last_message: displayText,
            last_message_at: new Date().toISOString(),
            unread_count: 0,
          })
          .eq("id", conv.id);

        return jsonResponse({
          success: true,
          message: newMsg,
          conversation_id: conv.id,
          wamid: targetWamid,
        });
      }

      // Case B: Incoming Webhook Event from Meta
      if (body.object === "whatsapp_business_account" && Array.isArray(body.entry)) {
        for (const entry of body.entry) {
          const changes = entry.changes || [];
          for (const change of changes) {
            const value = change.value || {};

            // Status updates (delivered, read)
            if (Array.isArray(value.statuses)) {
              for (const st of value.statuses) {
                if (st.id && st.status) {
                  if (st.status === "failed") {
                    console.warn("WhatsApp delivery failed:", JSON.stringify({
                      messageId: st.id,
                      errors: (st.errors || []).map((error: any) => ({ code: error.code, title: error.title })),
                    }));
                  }
                  await supabase
                    .from("whatsapp_messages")
                    .update({ status: st.status })
                    .eq("whatsapp_message_id", st.id);
                }
              }
            }

            // Incoming messages
            if (Array.isArray(value.messages)) {
              for (const incoming of value.messages) {
                // Check if this is an emoji reaction from patient
                if (incoming.type === "reaction") {
                  const targetWamid = incoming.reaction?.message_id;
                  const emoji = incoming.reaction?.emoji || null;
                  if (targetWamid) {
                    await supabase
                      .from("whatsapp_messages")
                      .update({ reaction: emoji })
                      .eq("whatsapp_message_id", targetWamid);
                  }
                  continue;
                }

                const messageId = String(incoming.id || "").trim();
                if (!messageId) continue;
                const timing = incomingWhatsAppTiming(incoming.timestamp);
                // Avoid media downloads and all conversation side effects on known replays.
                // The database trigger also rejects concurrent duplicate inserts atomically.
                const { data: existingMessage, error: duplicateCheckError } = await supabase
                  .from("whatsapp_messages").select("id")
                  .eq("whatsapp_message_id", messageId).eq("sender", "patient").limit(1).maybeSingle();
                if (duplicateCheckError) throw duplicateCheckError;
                if (existingMessage) continue;
                console.log("Incoming WhatsApp event:", JSON.stringify({ messageId, sentAt: timing.sentAt, fresh: timing.fresh, type: incoming.type }));
                const contact = (value.contacts || []).find((c: any) => c.wa_id === incoming.from || (incoming.from && c.wa_id?.includes(incoming.from))) || value.contacts?.[0] || {};

                let resolvedIdentifier = "";
                if (isBsuid(incoming.from)) {
                  resolvedIdentifier = incoming.from.trim();
                } else if (isBsuid(incoming.user_id)) {
                  resolvedIdentifier = incoming.user_id.trim();
                } else if (isBsuid(contact.user_id)) {
                  resolvedIdentifier = contact.user_id.trim();
                } else if (isBsuid(contact.wa_id)) {
                  resolvedIdentifier = contact.wa_id.trim();
                } else {
                  const cleaned = cleanPhone(incoming.from || contact.wa_id);
                  if (cleaned) {
                    resolvedIdentifier = cleaned;
                  } else {
                    const fromWamid = extractIdentifierFromWamid(messageId);
                    if (fromWamid) {
                      resolvedIdentifier = fromWamid;
                    }
                  }
                }
                const fromPhone = resolvedIdentifier;
                const isMaskedProfile = isBsuid(fromPhone);
                const contactName = contact.profile?.name || (isMaskedProfile ? "WhatsApp User" : `+${fromPhone}`);

                let messageType = "text";
                let textContent = "";
                let mediaUrl: string | null = null;
                let currentAudioPart: any = null;

                // Check if incoming message is quoting/replying to an earlier message
                let replyToId: string | null = null;
                let replyToText: string | null = null;
                let replyToSender: string | null = null;

                if (incoming.context?.id) {
                  const { data: parentMsg } = await supabase
                    .from("whatsapp_messages")
                    .select("id, content, sender_name, sender")
                    .eq("whatsapp_message_id", incoming.context.id)
                    .maybeSingle();

                  if (parentMsg) {
                    replyToId = parentMsg.id;
                    replyToText = parentMsg.content ? parentMsg.content.slice(0, 200) : "";
                    replyToSender = parentMsg.sender_name || (parentMsg.sender === "patient" ? "Patient" : "Clinic Staff");
                  }
                }

                if (incoming.type === "text") {
                  messageType = "text";
                  textContent = incoming.text?.body || "";
                } else if (incoming.type === "location") {
                  messageType = "location";
                  const incomingLocation = normaliseWhatsAppLocation(incoming.location);
                  textContent = incomingLocation ? whatsappLocationContent(incomingLocation) : "📍 Location";
                } else if (incoming.type === "image") {
                  messageType = "image";
                  textContent = incoming.image?.caption || "📷 Photo";
                  const mediaRes = await processIncomingMedia(
                    supabase,
                    incoming.image?.id,
                    settings.accessToken,
                    fromPhone,
                    "image.jpg"
                  );
                  mediaUrl = mediaRes.publicUrl;
                } else if (incoming.type === "document") {
                  messageType = "document";
                  textContent = incoming.document?.caption || incoming.document?.filename || "📄 Document";
                  const mediaRes = await processIncomingMedia(
                    supabase,
                    incoming.document?.id,
                    settings.accessToken,
                    fromPhone,
                    incoming.document?.filename || "document.pdf"
                  );
                  mediaUrl = mediaRes.publicUrl;
                } else if (incoming.type === "audio" || incoming.type === "voice") {
                  messageType = "audio";
                  textContent = "🎤 Voice Message";
                  const mediaRes = await processIncomingMedia(
                    supabase,
                    incoming.audio?.id || incoming.voice?.id,
                    settings.accessToken,
                    fromPhone,
                    "audio.ogg",
                    true // include base64 for Gemini
                  );
                  mediaUrl = mediaRes.publicUrl;
                  if (mediaRes.base64) {
                    const rawMime = (mediaRes.mimeType || "audio/ogg").split(";")[0].trim();
                    currentAudioPart = {
                      inlineData: {
                        mimeType: rawMime,
                        data: mediaRes.base64,
                      },
                    };
                  }
                } else if (incoming.type === "video") {
                  textContent = incoming.video?.caption || "[video]";
                } else {
                  messageType = "text";
                  textContent = `[${incoming.type || "message"}]`;
                }

                const aiEligible = timing.fresh && isWhatsAppAiInput(incoming, currentAudioPart);

                // 1. Find or create conversation in whatsapp_conversations
                let { data: conv } = await supabase
                  .from("whatsapp_conversations")
                  .select("*")
                  .eq("phone", fromPhone)
                  .maybeSingle();

                if (!conv) {
                  let patientName = contactName;
                  let patientId = null;

                  if (isMaskedProfile) {
                    const matchedPatients = await findPatientsByWhatsApp(supabase, fromPhone, contactName);
                    if (matchedPatients.length === 1) {
                      patientName = matchedPatients[0].name || contactName;
                      patientId = matchedPatients[0].id;
                      await savePatientWhatsAppIdentity(supabase, matchedPatients[0].id, {
                        whatsapp_code: formatWhatsAppCode(fromPhone),
                        whatsapp_username: contactName,
                      });
                    }
                  } else if (fromPhone) {
                    const matchedPatients = await findPatientsByPhone(supabase, fromPhone);
                    if (matchedPatients.length === 1) {
                      patientName = matchedPatients[0].name || contactName;
                      patientId = matchedPatients[0].id;
                    } else if (matchedPatients.length > 1) {
                      // Duplicates exist! Leave patientId null so AI agent can prompt user to clarify which one to assign.
                      patientId = null;
                      patientName = contactName || `+${fromPhone}`;
                    }
                  }

                  const { data: newConv, error: insertConvErr } = await supabase
                    .from("whatsapp_conversations")
                    .insert({
                      phone: fromPhone,
                      patient_id: patientId,
                      patient_name: patientName,
                      ai_enabled: true,
                      last_message: textContent,
                      last_message_at: timing.sentAt || new Date().toISOString(),
                      unread_count: 0,
                      status: "active",
                    })
                    .select()
                    .single();

                  if (insertConvErr) {
                    console.error("Failed to insert conversation:", insertConvErr);
                    continue;
                  }
                  conv = newConv;
                } else {
                  const updatePayload: any = {};

                  if (!conv.patient_id) {
                    let matchedPatients: any[] = [];
                    if (isMaskedProfile) {
                      matchedPatients = await findPatientsByWhatsApp(supabase, fromPhone, contactName);
                    } else if (fromPhone) {
                      matchedPatients = await findPatientsByPhone(supabase, fromPhone);
                    }

                    if (matchedPatients.length === 1) {
                      updatePayload.patient_id = matchedPatients[0].id;
                      if (matchedPatients[0].name) {
                        updatePayload.patient_name = matchedPatients[0].name;
                      }
                      await savePatientWhatsAppIdentity(supabase, matchedPatients[0].id, {
                        whatsapp_code: isMaskedProfile ? formatWhatsAppCode(fromPhone) : null,
                        whatsapp_username: contactName,
                      });
                    }
                  }

                  if (Object.keys(updatePayload).length) {
                    const { data: updatedConv } = await supabase
                      .from("whatsapp_conversations")
                      .update(updatePayload)
                      .eq("id", conv.id)
                      .select()
                      .single();
                    if (updatedConv) conv = updatedConv;
                  }
                }

                // 2. Insert incoming message into whatsapp_messages
                const { data: insertedMsg, error: msgInsertErr } = await supabase
                  .from("whatsapp_messages")
                  .insert({
                    conversation_id: conv.id,
                    sender: "patient",
                    sender_name: conv.patient_name,
                    content: textContent,
                    message_type: messageType,
                    media_url: mediaUrl,
                    whatsapp_message_id: messageId,
                    provider_sent_at: timing.sentAt,
                    ai_eligible: aiEligible,
                    status: "received",
                    reply_to_id: replyToId,
                    reply_to_text: replyToText,
                    reply_to_sender: replyToSender,
                  })
                  .select("id, created_at")
                  .maybeSingle();

                if (msgInsertErr) {
                  console.error("Failed to insert whatsapp message:", msgInsertErr);
                  throw msgInsertErr;
                }
                // Duplicate inserts return no row. Never notify or run AI for them.
                if (!insertedMsg?.id) continue;
                // Archive late/invalid-timestamp events without reviving conversations.
                if (!timing.fresh) continue;

                const { data: refreshedConv, error: refreshError } = await supabase
                  .from("whatsapp_conversations")
                  .update({ last_message: textContent, last_message_at: timing.sentAt, unread_count: (conv.unread_count || 0) + 1 })
                  .eq("id", conv.id)
                  .or(`last_message_at.is.null,last_message_at.lte.${timing.sentAt}`)
                  .select().maybeSingle();
                if (refreshError) throw refreshError;
                if (refreshedConv) conv = refreshedConv;

                // Dispatch push notification to users whose user type has WhatsApp incoming notifications enabled
                sendIncomingWhatsAppPushNotification(supabase, {
                  conversationId: conv.id,
                  patientName: conv.patient_name || contactName || "Patient",
                  phone: fromPhone,
                  messageContent: textContent,
                  messageType,
                }).catch((pushErr) => {
                  console.warn("sendIncomingWhatsAppPushNotification error:", pushErr);
                });

                // 3. Trigger AI Agent if enabled
                const isAiActive = aiEligible && settings.enabled && conv.ai_enabled && conv.status !== "human_needed" && settings.geminiApiKey;

                if (isAiActive) {
                  const aiTask = (async () => {
                    try {
                      // Anti-race debounce: brief 1.5s delay to allow rapid consecutive messages to land in DB
                      await new Promise((resolve) => setTimeout(resolve, 1500));

                      if (!(await maySendWhatsAppAiReply(supabase, conv.id, insertedMsg.id, timing.sentAt))) {
                        console.log("Superseded, stale, or taken over; skipping earlier AI task");
                        return;
                      }

                      const { data: rawHistory, error: historyError } = await supabase
                        .from("whatsapp_messages")
                        .select("id, sender, content, media_url, message_type, status, created_at, provider_sent_at, ai_eligible")
                        .eq("conversation_id", conv.id)
                        .gte("created_at", new Date(Date.parse(insertedMsg.created_at) - 24 * 60 * 60 * 1000).toISOString())
                        .lte("created_at", insertedMsg.created_at)
                        .order("created_at", { ascending: false })
                        .order("id", { ascending: false })
                        .limit(24);
                      if (historyError) {
                        console.warn("Could not load WhatsApp AI history; skipping reply");
                        return;
                      }
                      const history = prepareWhatsAppAiHistory((rawHistory || []).reverse(), insertedMsg.id).slice(-8);
                      if (history[history.length - 1]?.id !== insertedMsg.id) return;

                      const aiResponse = await runGeminiAgent(
                        supabase,
                        settings.geminiApiKey,
                        settings.aiInstructions,
                        conv,
                        history,
                        settings.aiModel || "gemini-3.8-flash",
                        currentAudioPart,
                        settings.attendanceTimezone || "Africa/Cairo",
                        settings.aiMaxTurns || 8
                      );

                      // The same eligibility checks protect normal and error-fallback replies.
                      if (!String(aiResponse || "").trim() ||
                        !(await maySendWhatsAppAiReply(supabase, conv.id, insertedMsg.id, timing.sentAt))) {
                        console.log("Superseded, stale, or taken over during generation; skipping dispatch");
                        return;
                      }

                      let metaAiSend = null;
                      if (settings.phoneId && settings.accessToken) {
                        try {
                          metaAiSend = await sendMetaWhatsAppMessage(
                            settings.phoneId,
                            settings.accessToken,
                            fromPhone,
                            aiResponse
                          );
                        } catch (sendErr) {
                          console.warn("sendMetaWhatsAppMessage outbound failed:", sendErr);
                        }
                      }

                      await supabase.from("whatsapp_messages").insert({
                        conversation_id: conv.id,
                        sender: "ai",
                        sender_name: "Lumin AI Agent",
                        content: aiResponse,
                        message_type: "text",
                        whatsapp_message_id: metaAiSend?.messages?.[0]?.id || null,
                        status: metaAiSend ? "sent" : "recorded",
                      });

                      await supabase
                        .from("whatsapp_conversations")
                        .update({
                          last_message: aiResponse,
                          last_message_at: new Date().toISOString(),
                        })
                        .eq("id", conv.id);
                    } catch (aiErr: any) {
                      console.error("AI Agent processing error:", aiErr);
                      try {
                        if (!(await maySendWhatsAppAiReply(supabase, conv.id, insertedMsg.id, timing.sentAt))) return;
                        const fallbackMsg = "أهلاً بك في عيادة لومين لطب الأسنان! 🦷✨ تم استلام رسالتك بنجاح وسيقوم فريق الاستقبال بالتواصل معك والمتابعة في أقرب وقت.";
                        let metaFallbackSend = null;
                        if (settings.phoneId && settings.accessToken) {
                          try {
                            metaFallbackSend = await sendMetaWhatsAppMessage(
                              settings.phoneId,
                              settings.accessToken,
                              fromPhone,
                              fallbackMsg
                            );
                          } catch (fallbackSendErr) {
                            console.warn("sendMetaWhatsAppMessage fallback failed:", fallbackSendErr);
                          }
                        }
                        await supabase.from("whatsapp_messages").insert({
                          conversation_id: conv.id,
                          sender: "ai",
                          sender_name: "Lumin AI Agent",
                          content: fallbackMsg,
                          message_type: "text",
                          whatsapp_message_id: metaFallbackSend?.messages?.[0]?.id || null,
                          status: metaFallbackSend ? "sent" : "recorded",
                        });
                        await supabase
                          .from("whatsapp_conversations")
                          .update({
                            last_message: fallbackMsg,
                            last_message_at: new Date().toISOString(),
                          })
                          .eq("id", conv.id);
                      } catch (fallbackErr) {
                        console.error("Failed to store or send fallback message:", fallbackErr);
                      }
                    }
                  })();

                  if (typeof (globalThis as any).EdgeRuntime?.waitUntil === "function") {
                    (globalThis as any).EdgeRuntime.waitUntil(aiTask);
                  } else {
                    await aiTask;
                  }
                }
              }
            }
          }
        }

        return jsonResponse({ status: "success" });
      }

      return jsonResponse({ status: "ignored" });
    } catch (err: any) {
      console.error("Webhook processing error:", err);
      return jsonResponse({ error: err.message }, 500);
    }
  }

  return new Response("Method not allowed", { status: 405 });
});
