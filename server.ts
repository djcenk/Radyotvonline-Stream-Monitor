import express from "express";
import path from "path";
import fs from "fs";
import os from "os";
import { execFile } from "child_process";
import axios from "axios";
import ffmpeg from "fluent-ffmpeg";
import cors from "cors";
import nodemailer from "nodemailer";
import twilio from "twilio";
import pkg from "whatsapp-web.js";
const Client = (pkg as any).Client || (pkg as any).default?.Client;
const LocalAuth = (pkg as any).LocalAuth || (pkg as any).default?.LocalAuth;
import qrcode from "qrcode";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import ffmpegPath from "ffmpeg-static";
import ffprobePath from "ffprobe-static";
import "dotenv/config";
import { APP_BASE_PATH } from "./basePath.ts";
import { ownerForImport, stringId, textField } from "./backupImport.ts";

if (ffmpegPath) {
  ffmpeg.setFfmpegPath(ffmpegPath);
}
// ffprobe-static can be an object with .path or just the path string
const ffPath = (ffprobePath as any).path || ffprobePath;
if (ffPath) {
  ffmpeg.setFfprobePath(ffPath);
}

// JSON Storage
const DB_FILE = path.join(process.cwd(), "db.json");

interface DB {
  users: any[];
  streams: any[];
  contacts: any[];
  settings: any;
  logs: any[];
}

let db: DB = {
  users: [],
  streams: [],
  contacts: [],
  settings: {},
  logs: []
};

// --- Global State ---
let streams: any[] = [];
let globalSettings: any = {};
let ffmpegAvailable = false;
let wwbClient: any = null;
let wwbQrCode: string | null = null;
let wwbStatus: "disconnected" | "connecting" | "qr" | "authenticated" | "ready" = "disconnected";
let wwbLoadingPercent: number | null = null;

function validateAndFixSettings() {
  const staticFfprobe = (ffprobePath as any).path || ffprobePath;
  const sysFfmpeg = "/usr/bin/ffmpeg";
  const sysFfprobe = "/usr/bin/ffprobe";
  const preferredFfmpeg = fs.existsSync(sysFfmpeg) ? sysFfmpeg : ffmpegPath;
  const preferredFfprobe = fs.existsSync(sysFfprobe) ? sysFfprobe : staticFfprobe;
  const isPathValid = (p: string) => p && p.includes("/") && fs.existsSync(p);

  let changed = false;
  if (!isPathValid(db.settings.ffmpegPath) || (db.settings.ffmpegPath === ffmpegPath && fs.existsSync(sysFfmpeg))) {
    console.log(`[System] FFmpeg path updated (${db.settings.ffmpegPath}) -> ${preferredFfmpeg}`);
    db.settings.ffmpegPath = preferredFfmpeg;
    changed = true;
  }
  if (!isPathValid(db.settings.ffprobePath) || (db.settings.ffprobePath === staticFfprobe && fs.existsSync(sysFfprobe))) {
    console.log(`[System] FFprobe path updated (${db.settings.ffprobePath}) -> ${preferredFfprobe}`);
    db.settings.ffprobePath = preferredFfprobe;
    changed = true;
  }

  if (changed) {
    saveDB();
    refreshGlobalSettings();
  }
}

function loadDB() {
  if (fs.existsSync(DB_FILE)) {
    try {
      db = JSON.parse(fs.readFileSync(DB_FILE, "utf-8"));
      // Ensure properties exist
      if (!db.logs) db.logs = [];
      if (!db.users) db.users = [];
      if (!db.streams) db.streams = [];
      if (!db.contacts) db.contacts = [];
      if (!db.settings) db.settings = {};
      
      validateAndFixSettings();
      
      // Sync global state
      streams = db.streams;
      globalSettings = db.settings;
    } catch (e) {
      console.error("Error loading db.json", e);
    }
  }
}

function saveDB() {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch (e) {
    console.error("Error saving db.json", e);
  }
}

loadDB();

// Ensure Admin User
async function ensureAdmin() {
  const adminEmail = "cenkelgin@gmail.com";
  const existingAdmin = db.users.find(u => u.email === adminEmail);
  if (!existingAdmin) {
    const hashedPassword = await bcrypt.hash("251066", 10);
    db.users.push({
      id: "admin_" + Date.now(),
      email: adminEmail,
      password: hashedPassword,
      role: "admin",
      monitorLimit: 100
    });
    saveDB();
    console.log("[Setup] Admin user created: cenkelgin@gmail.com");
  }
}
ensureAdmin();

function logActivity(type: string, message: string, streamId?: string, streamNameOverride?: string) {
  const stream = streamId ? db.streams.find(s => s.id.toString() === streamId.toString()) : undefined;
  if (!Array.isArray(db.logs)) db.logs = [];
  db.logs.unshift({
    id: Date.now().toString() + "_" + Math.random().toString(36).substr(2, 5),
    type,
    message,
    streamId,
    streamName: streamNameOverride || stream?.name || "System",
    timestamp: new Date().toISOString()
  });
  // Keep last 200 logs
  if (db.logs.length > 200) db.logs = db.logs.slice(0, 200);
  saveDB();
}

const JWT_SECRET = process.env.JWT_SECRET || "fallback_secret_change_this";

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json({ limit: "2mb" }));

// Traefik keeps the /monitor prefix. Rewrite it so existing /api routes and dist assets match.
app.use((req, _res, next) => {
  const prefix = APP_BASE_PATH;
  if (req.url === prefix || req.url.startsWith(`${prefix}/`) || req.url.startsWith(`${prefix}?`)) {
    const rest = req.url.slice(prefix.length);
    req.url = rest.startsWith("/") || rest.startsWith("?") ? rest || "/" : `/${rest}`;
    if (req.url === "") req.url = "/";
  }
  next();
});

// --- Auth Middleware ---
const authenticateToken = (req: any, res: any, next: any) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.sendStatus(401);

  jwt.verify(token, JWT_SECRET, (err: any, user: any) => {
    if (err) return res.sendStatus(403);
    req.user = user;
    next();
  });
};

const isAdmin = (req: any, res: any, next: any) => {
  if (req.user && req.user.role === 'admin') {
    next();
  } else {
    res.status(403).json({ error: "Admin access required" });
  }
};

interface NotificationContact {
  id: string;
  userId: string;
  name: string;
  email: string;
  pushoverKey: string;
  whatsappNumber: string;
}

interface AlertSettings {
  pushover?: {
    contactIds: string[];
    enabled: boolean;
  };
  email?: {
    contactIds: string[];
    enabled: boolean;
  };
  whatsapp?: {
    contactIds: string[];
    enabled: boolean;
  };
}

interface StreamMetadata {
  codec?: string;
  bitrate?: string;
  format?: string;
  sampleRate?: string;
  channels?: number;
  videoCodec?: string;
  resolution?: string;
}

interface VolumePoint {
  timestamp: string;
  volume: number;
  leftVolume?: number;
  rightVolume?: number;
  blackPercent?: number;
}

interface Stream {
  id: string;
  userId: string;
  name: string;
  url: string;
  interval: number; // in seconds
  sampleDuration?: number; // duration to sample in seconds
  volumeThreshold?: number; // dB threshold for silence
  blackScreenDetection?: boolean; // enable black screen detection for video streams
  blackThreshold?: number; // % of black pixels to trigger alarm (default 90)
  failureThreshold?: number; // Number of consecutive failures before alert
  failureCount?: number; // Current consecutive failure count
  status: "online" | "silent" | "black" | "offline" | "checking" | "error" | "paused";
  lastVolume?: number;
  lastLeftVolume?: number;
  lastRightVolume?: number;
  lastBlackPercent?: number | null;
  hasVideo?: boolean;
  volumeHistory?: VolumePoint[];
  paused?: boolean;
  lastChecked?: string;
  lastError?: string;
  metadata?: StreamMetadata;
  alertSettings?: AlertSettings;
  lastAlertSent?: string;
  forceCheck?: boolean;
}

interface Log {
  timestamp: string;
  streamId: string;
  streamName: string;
  status: string;
  message: string;
}

interface GlobalSettings {
  ffmpegPath: string;
  ffprobePath: string;
  pushoverAppToken?: string;
  smtp?: {
    host: string;
    port: number;
    user: string;
    pass: string;
  };
  twilio?: {
    accountSid: string;
    authToken: string;
    fromNumber: string;
    whatsappTemplate?: string;
    whatsappContentSid?: string;
  };
}

async function ensureWwbReady(waitMs = 1000): Promise<boolean> {
  if (!wwbClient?.pupPage) return false;
  const deadline = Date.now() + waitMs;
  while (Date.now() <= deadline) {
    try {
      const hasWWebJS = await wwbClient.pupPage.evaluate(
        () => typeof (window as any).WWebJS?.getChat === "function"
      );
      if (hasWWebJS) {
        if (wwbStatus !== "ready") {
          wwbStatus = "ready";
          wwbQrCode = null;
        }
        return true;
      }
    } catch {
      return false;
    }
    if (Date.now() >= deadline) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// WhatsApp Web Initializer
async function initWhatsAppWeb() {
  if (wwbClient) return;
  
  console.log("[WhatsApp] Initializing WhatsApp Web...");
  wwbStatus = "connecting";
  wwbLoadingPercent = null;
  
  const wwbDataPath = process.env.WWEBJS_DATA_PATH || path.join(os.tmpdir(), "rto-wwebjs-auth");
  // Remove stale Chromium singleton locks left behind by prior containers/crashes
  const sessionDir = path.join(wwbDataPath, "session");
  for (const lockName of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
    const lockPath = path.join(sessionDir, lockName);
    try {
      fs.lstatSync(lockPath);
      fs.unlinkSync(lockPath);
    } catch {}
  }

  wwbClient = new Client({
    authStrategy: new LocalAuth({ dataPath: wwbDataPath }),
    authTimeoutMs: 60000,
    puppeteer: {
      ...(process.env.PUPPETEER_EXECUTABLE_PATH
        ? { executablePath: process.env.PUPPETEER_EXECUTABLE_PATH }
        : {}),
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-extensions',
        '--no-first-run'
      ],
      handleSIGINT: false,
    }
  });

  wwbClient.on('qr', async (qr: string) => {
    console.log("[WhatsApp] QR Received");
    wwbStatus = "qr";
    wwbLoadingPercent = null;
    wwbQrCode = await qrcode.toDataURL(qr);
    logActivity("system", "WhatsApp Web QR code generated — waiting for scan");
  });

  wwbClient.on('loading_screen', (percent: number, message: string) => {
    console.log(`[WhatsApp] Loading ${percent}% (${message})`);
    wwbLoadingPercent = typeof percent === 'number' ? percent : null;
    if (wwbStatus === "qr" || wwbStatus === "connecting") {
      wwbStatus = "authenticated";
      wwbQrCode = null;
    }
  });

  wwbClient.on('authenticated', () => {
    console.log("[WhatsApp] Authenticated, waiting for client ready...");
    if (wwbStatus !== "ready") {
      wwbStatus = "authenticated";
    }
    wwbQrCode = null;
    logActivity("system", "WhatsApp Web authenticated, loading session...");
  });

  wwbClient.on('ready', () => {
    console.log("[WhatsApp] Client is ready!");
    wwbStatus = "ready";
    wwbLoadingPercent = 100;
    wwbQrCode = null;
    logActivity("system", "WhatsApp Web client connected and ready");
  });

  wwbClient.on('auth_failure', (msg: string) => {
    console.error("[WhatsApp] Auth failure", msg);
    wwbStatus = "disconnected";
    wwbLoadingPercent = null;
    wwbQrCode = null;
    wwbClient = null;
    logActivity("error", `WhatsApp Web authentication failed: ${msg}`);
  });

  wwbClient.on('disconnected', (reason: string) => {
    console.log("[WhatsApp] Disconnected", reason);
    wwbStatus = "disconnected";
    wwbLoadingPercent = null;
    wwbQrCode = null;
    wwbClient = null;
    logActivity("warning", `WhatsApp Web disconnected (${reason || "unknown reason"})`);
  });

  try {
    await wwbClient.initialize();
  } catch (e: any) {
    console.error("[WhatsApp] Initialization error", e?.message || e);
    wwbStatus = "disconnected";
    wwbLoadingPercent = null;
    wwbQrCode = null;
    wwbClient = null;
  }
}

// Refresh streams periodically
async function syncStreams() {
  streams = db.streams.map((r: any) => ({
    ...r,
    id: r.id.toString(),
    userId: r.userId.toString(),
    alertSettings: r.alertSettings || {},
    paused: !!r.paused,
    volumeHistory: r.volumeHistory || [],
    metadata: r.metadata || {},
  }));
}

// Initial load
syncStreams();
setInterval(syncStreams, 10000); // Sync every 10s

// Global system settings
globalSettings = db.settings || {};

// Refresh settings
function refreshGlobalSettings() {
  globalSettings = db.settings || {};
  if (globalSettings.ffmpegPath) ffmpeg.setFfmpegPath(globalSettings.ffmpegPath);
  if (globalSettings.ffprobePath) ffmpeg.setFfprobePath(globalSettings.ffprobePath);
}
refreshGlobalSettings();

// --- Alert Logic ---
async function getUserSettings(userId: string) {
  return db.users.find(u => u.id.toString() === userId.toString());
}

async function getContacts(userId: string): Promise<NotificationContact[]> {
  return db.contacts
    .filter(c => c.userId.toString() === userId.toString())
    .map((r: any) => ({ ...r, id: r.id.toString(), userId: r.userId.toString() }));
}

// Helper to record logs in MySQL
async function addLog(streamId: string, streamName: string, status: string, message: string) {
  try {
    // Note: We might need a logs table, currently we'll just console log or skip if table doesn't exist.
    // Let's assume a basic logs table exists or just skip it to avoid errors if not in schema.
    console.log(`[Log] [${streamName}] [${status}] ${message}`);
  } catch (error) {
    console.error("Error adding log:", error);
  }
}

async function sendAlert(stream: Stream, issue: string) {
  const now = new Date();
  const isRecovery = issue === "RESOLVED";
  const lastAlert = stream.lastAlertSent ? new Date(stream.lastAlertSent) : null;
  
  if (!isRecovery && lastAlert && (now.getTime() - lastAlert.getTime()) < 30 * 60 * 1000) return;

  const userSettings = await getUserSettings(stream.userId);
  if (!userSettings) return;

  const contacts = await getContacts(stream.userId);
  const emoji = isRecovery ? "✅" : "🚨";
  const message = `${emoji} ${isRecovery ? "RESOLVED" : "ALERT"}: Stream "${stream.name}" is ${issue}!\nTime: ${now.toISOString()}\nURL: ${stream.url}`;

  // Use either global or per-user credentials
  // For this implementation, we'll assume the user settings contain the credentials needed
  // or they are defined in global settings if common.
  // The prompt says "kendi hesabında ayarlar olsun", so we prioritize user settings.
  
  const creds = { ...globalSettings, ...userSettings };

  // Pushover
  if (stream.alertSettings?.pushover?.enabled && stream.alertSettings.pushover.contactIds?.length) {
    const token = creds.pushoverAppToken || creds.pushoverApiToken || process.env.PUSHOVER_API_TOKEN;
    if (token) {
      const selectedContacts = contacts.filter((c: any) => stream.alertSettings!.pushover!.contactIds.includes(c.id) && c.pushoverKey);
      for (const contact of selectedContacts) {
        try {
          await axios.post("https://api.pushover.net/1/messages.json", {
            token: token,
            user: contact.pushoverKey,
            message: message,
            title: isRecovery ? "Stream Recovered" : "Stream Monitor Alert",
            priority: isRecovery ? 0 : 1
          }, { timeout: 5000 });
        } catch (e: any) {
          console.error(`[Alert] Pushover failed for ${contact.name}:`, e.message);
          logActivity("error", `Pushover delivery failed for ${contact.name}: ${e.message}`, stream.id);
        }
      }
    }
  }

  // Email
  if (stream.alertSettings?.email?.enabled && stream.alertSettings.email.contactIds?.length) {
    const smtpHost = creds.smtp?.host || creds.smtpHost;
    const smtpPort = creds.smtp?.port || creds.smtpPort || "587";
    const smtpUser = creds.smtp?.user || creds.smtpUser;
    const smtpPass = creds.smtp?.pass || creds.smtpPass;
    if (smtpHost && smtpUser && smtpPass) {
      const transporter = nodemailer.createTransport({
        host: smtpHost, port: parseInt(smtpPort.toString()),
        secure: smtpPort.toString() === "465", auth: { user: smtpUser, pass: smtpPass }
      });
      const selectedContacts = contacts.filter((c: any) => stream.alertSettings!.email!.contactIds.includes(c.id) && c.email);
      for (const contact of selectedContacts) {
        try {
          await transporter.sendMail({
            from: `"Stream Monitor" <${smtpUser}>`,
            to: contact.email,
            subject: `${isRecovery ? "✅ RESOLVED" : "🚨 ALERT"}: ${stream.name} is ${issue}`,
            text: message
          });
        } catch (e: any) {
          console.error(`[Alert] Email failed for ${contact.email}:`, e.message);
          logActivity("error", `Email delivery failed for ${contact.email}: ${e.message}`, stream.id);
        }
      }
    }
  }

  // WhatsApp
  if (stream.alertSettings?.whatsapp?.enabled && stream.alertSettings.whatsapp.contactIds?.length) {
    const selectedContacts = contacts.filter((c: any) => stream.alertSettings!.whatsapp!.contactIds.includes(c.id) && c.whatsappNumber);
    
    // Method 1: WhatsApp Web (Priority if ready & WWebJS injected)
    const canUseWwb =
      wwbClient &&
      (wwbStatus === "ready" || wwbStatus === "authenticated") &&
      (await ensureWwbReady(wwbStatus === "authenticated" ? 8000 : 1000));

    if (canUseWwb) {
      for (const contact of selectedContacts) {
        try {
          const digits = contact.whatsappNumber.replace(/\D/g, "");
          let targetId = contact.whatsappNumber.includes("@")
            ? contact.whatsappNumber
            : `${digits}@c.us`;
          if (!contact.whatsappNumber.includes("@") && typeof wwbClient.getNumberId === "function") {
            const numberDetails = await wwbClient.getNumberId(digits).catch(() => null);
            if (numberDetails?._serialized) {
              targetId = numberDetails._serialized;
            }
          }
          await wwbClient.sendMessage(targetId, message, { sendSeen: false });
          console.log(`[Alert] WhatsApp Web sent to ${contact.whatsappNumber}`);
        } catch (e: any) {
          console.error(`[Alert] WhatsApp Web failed for ${contact.whatsappNumber}:`, e?.message || e);
          logActivity("error", `WhatsApp Web delivery failed for ${contact.name || contact.whatsappNumber}: ${e?.message || e}`, stream.id);
        }
      }
    } else {
      if (wwbClient && wwbStatus !== "disconnected") {
        console.warn(`[Alert] WhatsApp Web not ready yet (status: ${wwbStatus}), skipping direct send.`);
      }
    // Method 2: Twilio Fallback
    const twilioConf = creds.twilio || {};
    const { accountSid, authToken, fromNumber, whatsappContentSid, whatsappTemplate } = twilioConf;
    
    if (accountSid && authToken && fromNumber) {
      const client = twilio(accountSid, authToken);
      for (const contact of selectedContacts) {
        try {
          const to = contact.whatsappNumber.startsWith("whatsapp:") ? contact.whatsappNumber : `whatsapp:${contact.whatsappNumber}`;
          const from = fromNumber.startsWith("whatsapp:") ? fromNumber : `whatsapp:${fromNumber}`;
          
          if (whatsappContentSid) {
            await client.messages.create({
              from,
              to,
              contentSid: whatsappContentSid,
              contentVariables: JSON.stringify({
                "1": stream.name,
                "2": issue,
                "3": stream.url,
                "4": isRecovery ? "RESOLVED" : "ALERT"
              })
            });
          } else if (whatsappTemplate) {
            // Traditional template replacement
            let tplMessage = whatsappTemplate
              .replace("{{1}}", stream.name)
              .replace("{{2}}", issue)
              .replace("{{3}}", stream.url)
              .replace("{{4}}", isRecovery ? "RESOLVED" : "ALERT");
            await client.messages.create({ body: tplMessage, from, to });
          } else {
            await client.messages.create({ body: message, from, to });
          }
        } catch (e: any) {
          console.error(`[Alert] WhatsApp Twilio failed for ${contact.whatsappNumber}:`, e.message);
          logActivity("error", `WhatsApp Twilio delivery failed for ${contact.name || contact.whatsappNumber}: ${e.message}`, stream.id);
        }
      }
    }
    }
  }

  // Activity
  logActivity(isRecovery ? "recovery" : "alert", message, stream.id);

  const updateData = { lastAlertSent: isRecovery ? null : now.toISOString() };
  const sIdx = db.streams.findIndex(s => s.id.toString() === stream.id.toString());
  if (sIdx !== -1) {
    db.streams[sIdx].lastAlertSent = updateData.lastAlertSent;
    saveDB();
  }
  const memIdx = streams.findIndex(s => s.id.toString() === stream.id.toString());
  if (memIdx !== -1) {
    streams[memIdx].lastAlertSent = updateData.lastAlertSent || undefined;
  }
}

async function updateStreamStatus(streamId: string, data: Partial<Stream>) {
  const sIdx = db.streams.findIndex(s => s.id.toString() === streamId.toString());
  if (sIdx !== -1) {
    db.streams[sIdx] = { ...db.streams[sIdx], ...data };
    saveDB();
  }
  const memIdx = streams.findIndex(s => s.id.toString() === streamId.toString());
  if (memIdx !== -1) {
    streams[memIdx] = { ...streams[memIdx], ...data };
  }
}

const BROWSER_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

async function sampleDirectStream(url: string, durationSec: number, destPath: string): Promise<{ icyBitrate?: string; contentType?: string }> {
  const controller = new AbortController();
  const response = await axios.get(url, {
    responseType: "stream",
    timeout: 12000,
    signal: controller.signal,
    maxRedirects: 5,
    headers: {
      'User-Agent': BROWSER_USER_AGENT,
      'Icy-MetaData': '0',
      'Accept': '*/*'
    }
  });

  const icyBitrate = response.headers['icy-br'] ? `${response.headers['icy-br']} kbps` : undefined;
  const contentType = response.headers['content-type'] as string | undefined;

  let bytesWritten = 0;
  await new Promise<void>((resolve, reject) => {
    const fileStream = fs.createWriteStream(destPath);
    const dataStream = response.data;
    let settled = false;

    const cleanup = () => {
      clearTimeout(sampleTimer);
      clearTimeout(inactivityTimer);
      try { dataStream.destroy(); } catch {}
      try { fileStream.end(); } catch {}
    };

    const finishSuccess = () => {
      if (settled) return;
      settled = true;
      cleanup();
      controller.abort();
      if (bytesWritten < 256) {
        reject(new Error("Stream returned insufficient audio data"));
      } else {
        resolve();
      }
    };

    const fail = (err: any) => {
      if (settled) return;
      settled = true;
      cleanup();
      controller.abort();
      reject(err);
    };

    const sampleTimer = setTimeout(() => {
      finishSuccess();
    }, Math.max(1, durationSec) * 1000);

    let inactivityTimer = setTimeout(() => {
      fail(new Error("Stream timed out waiting for audio data"));
    }, 10000);

    dataStream.on('data', (chunk: Buffer) => {
      bytesWritten += chunk.length;
      clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => {
        finishSuccess();
      }, 5000);
    });

    dataStream.on('end', () => {
      if (bytesWritten >= 256) finishSuccess();
      else fail(new Error("Stream closed unexpectedly with no audio data"));
    });

    dataStream.on('error', (err: any) => {
      if (settled) return;
      if (bytesWritten >= 256 && (err?.code === 'ERR_CANCELED' || err?.name === 'AbortError' || err?.name === 'CanceledError')) {
        finishSuccess();
      } else {
        fail(err);
      }
    });

    fileStream.on('error', fail);
    dataStream.pipe(fileStream);
  });

  return { icyBitrate, contentType };
}

async function checkStream(stream: Stream) {
  if (stream.paused) {
    console.log(`[Monitor] Skipping check for paused stream: ${stream.name}`);
    return;
  }
  const previousStatus = stream.status;
  console.log(`[Monitor] Starting check for: ${stream.name}`);
  stream.lastChecked = new Date().toISOString();
  await updateStreamStatus(stream.id, { 
    status: "checking", 
    lastChecked: stream.lastChecked 
  });

  const tempFile = path.join(os.tmpdir(), `rto_temp_${stream.id}.bin`);
  let headerHints: { icyBitrate?: string; contentType?: string } = {};

  try {
    // 1. Detect stream type (HLS vs Direct)
    let isHls = stream.url.toLowerCase().includes(".m3u8");
    
    if (!isHls) {
      try {
        const head = await axios.head(stream.url, { 
          timeout: 5000, 
          headers: { 'User-Agent': BROWSER_USER_AGENT } 
        });
        const contentType = (head.headers['content-type'] || "").toLowerCase();
        if (contentType.includes("mpegurl") || contentType.includes("apple.mpegurl")) {
          isHls = true;
        }
      } catch {
        // Many Icecast/Shoutcast servers reject HEAD; fall back to direct stream GET
      }
    }

    if (isHls) {
      // --- HLS Logic ---
      let currentUrl = stream.url;
      let m3u8Content = "";
      let isMediaPlaylist = false;
      let attempts = 0;
      const maxAttempts = 3;

      while (!isMediaPlaylist && attempts < maxAttempts) {
        attempts++;
        const response = await axios.get(currentUrl, { 
          timeout: 10000,
          headers: { 'User-Agent': BROWSER_USER_AGENT } 
        });
        m3u8Content = response.data;

        if (typeof m3u8Content === "string" && m3u8Content.includes("#EXT-X-STREAM-INF")) {
          const lines = m3u8Content.split("\n");
          const variants: { inf: string; uri: string }[] = [];
          let lastInf = "";
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (line.startsWith("#EXT-X-STREAM-INF")) {
              lastInf = line;
            } else if (line && !line.startsWith("#")) {
              variants.push({ inf: lastInf, uri: line });
              lastInf = "";
            }
          }
          // Prefer a variant with RESOLUTION= so TV streams don't pick audio-only tracks
          const videoVariant = variants.find(v => /RESOLUTION=\d+x\d+/i.test(v.inf));
          const variantUrl = (videoVariant || variants[0])?.uri || "";
          if (!variantUrl) throw new Error("No variant found in master playlist");
          if (!variantUrl.startsWith("http")) {
            const baseUrl = currentUrl.substring(0, currentUrl.lastIndexOf("/") + 1);
            currentUrl = new URL(variantUrl, baseUrl).toString();
          } else {
            currentUrl = variantUrl;
          }
        } else if (typeof m3u8Content === "string" && m3u8Content.includes("#EXTINF")) {
          isMediaPlaylist = true;
        } else {
          throw new Error("Invalid M3U8 content");
        }
      }

      if (!isMediaPlaylist) throw new Error("Could not resolve media playlist");

      const lines = m3u8Content.split("\n");
      let chunkUrl = "";
      let mapUrl = "";
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i].trim();
        if (!chunkUrl && line && !line.startsWith("#")) {
          chunkUrl = line;
        }
        if (!mapUrl && line.startsWith("#EXT-X-MAP:")) {
          const uriMatch = line.match(/URI="([^"]+)"/i);
          if (uriMatch) mapUrl = uriMatch[1];
        }
        if (chunkUrl && mapUrl) break;
      }
      if (!chunkUrl) throw new Error("No chunks found in media playlist");
      const baseUrl = currentUrl.substring(0, currentUrl.lastIndexOf("/") + 1);
      if (!chunkUrl.startsWith("http")) {
        chunkUrl = new URL(chunkUrl, baseUrl).toString();
      }

      const buffers: Buffer[] = [];
      if (mapUrl) {
        if (!mapUrl.startsWith("http")) {
          mapUrl = new URL(mapUrl, baseUrl).toString();
        }
        try {
          const mapRes = await axios.get(mapUrl, {
            responseType: "arraybuffer",
            timeout: 10000,
            headers: { 'User-Agent': BROWSER_USER_AGENT }
          });
          buffers.push(Buffer.from(mapRes.data));
        } catch {
          // Proceed with media chunk if init map fails
        }
      }

      const chunkResponse = await axios.get(chunkUrl, { 
        responseType: "arraybuffer", 
        timeout: 15000,
        headers: { 'User-Agent': BROWSER_USER_AGENT } 
      });
      buffers.push(Buffer.from(chunkResponse.data));
      fs.writeFileSync(tempFile, Buffer.concat(buffers));
    } else {
      // --- Direct Stream Logic (Icecast/Shoutcast) via Node.js HTTP stream ---
      const duration = stream.sampleDuration || 5;
      console.log(`[Monitor] Sampling direct stream (${duration}s): ${stream.url}`);
      headerHints = await sampleDirectStream(stream.url, duration, tempFile);
    }

    // Check if paused mid-sampling
    const latestBeforeAnalyze = db.streams.find(s => s.id.toString() === stream.id.toString());
    if (latestBeforeAnalyze?.paused) {
      console.log(`[Monitor] Stream ${stream.name} was paused mid-check, aborting result update.`);
      return;
    }

    // --- Analyze the captured file (tempFile) ---
    if (fs.existsSync(tempFile)) {
      // 1. Analyze Metadata (Audio & Video)
      const probeInfo = await new Promise<{ hasAudio: boolean; hasVideo: boolean }>((resolve) => {
        ffmpeg.ffprobe(tempFile, (err, metadata) => {
          if (!err && metadata && metadata.streams) {
            const audioStream = metadata.streams.find(s => s.codec_type === 'audio');
            const imageCodecs = new Set(['mjpeg', 'png', 'bmp', 'gif', 'webp']);
            const videoStream = metadata.streams.find(
              s => s.codec_type === 'video' && !s.disposition?.attached_pic && !imageCodecs.has((s.codec_name || '').toLowerCase())
            );

            if (audioStream || videoStream) {
              const rawBitrate = audioStream?.bit_rate || videoStream?.bit_rate || metadata.format?.bit_rate;
              const meta: StreamMetadata = {
                codec: audioStream?.codec_name || videoStream?.codec_name || "Unknown",
                bitrate: rawBitrate ? `${(parseInt(rawBitrate.toString()) / 1000).toFixed(0)} kbps` : (headerHints.icyBitrate || "Unknown"),
                format: metadata.format?.format_long_name?.split(',')[0] || headerHints.contentType || "Unknown",
                sampleRate: audioStream?.sample_rate ? `${audioStream.sample_rate} Hz` : "N/A",
                channels: audioStream?.channels || 0,
                ...(videoStream ? {
                  videoCodec: videoStream.codec_name || "Unknown",
                  resolution: videoStream.width && videoStream.height ? `${videoStream.width}x${videoStream.height}` : undefined
                } : {})
              };
              updateStreamStatus(stream.id, { metadata: meta, hasVideo: !!videoStream });
            }
            resolve({ hasAudio: !!audioStream, hasVideo: !!videoStream });
            return;
          }
          resolve({ hasAudio: true, hasVideo: false });
        });
      });

      const ffmpegBin = globalSettings.ffmpegPath || ffmpegPath || "ffmpeg";

      // 2. Analyze Volume (Left & Right channels separately)
      const parseDb = (raw: string) => (raw === "-inf" ? -100 : Math.max(-100, parseFloat(raw)));

      const volumeResult = probeInfo.hasAudio
        ? await new Promise<{ maxVolume: number; leftVolume: number; rightVolume: number } | null>((resolve) => {
            execFile(
              ffmpegBin,
              [
                "-y",
                "-i",
                tempFile,
                "-filter_complex",
                "[0:a]aformat=channel_layouts=stereo,channelsplit=channel_layout=stereo[L][R];[L]volumedetect[outL];[R]volumedetect[outR]",
                "-map",
                "[outL]",
                "-f",
                "null",
                "-",
                "-map",
                "[outR]",
                "-f",
                "null",
                "-"
              ],
              { timeout: 20000, maxBuffer: 1024 * 1024 * 4 },
              (err, _stdout, stderr) => {
                const output = stderr || "";
                const regex = /\[Parsed_volumedetect_(\d+)[^\]]*\]\s*max_volume:\s*([-\d\.]+|-inf)\s*dB/g;
                const channelMap = new Map<number, number>();
                let m: RegExpExecArray | null;
                while ((m = regex.exec(output)) !== null) {
                  channelMap.set(parseInt(m[1], 10), parseDb(m[2]));
                }

                if (channelMap.size >= 2) {
                  const sorted = Array.from(channelMap.entries()).sort((a, b) => a[0] - b[0]);
                  const leftVolume = sorted[0][1];
                  const rightVolume = sorted[1][1];
                  const maxVolume = Math.max(leftVolume, rightVolume);
                  resolve({ maxVolume, leftVolume, rightVolume });
                  return;
                }

                if (err) {
                  console.error(`[Monitor] Stereo volume detect fallback for ${stream.name}:`, err.message);
                }

                // Fallback to single volumedetect
                let stderrData = "";
                ffmpeg(tempFile)
                  .audioFilters("volumedetect")
                  .format("null")
                  .output("-")
                  .on("stderr", (line: string) => {
                    stderrData += line + "\n";
                  })
                  .on("error", (fbErr) => {
                    console.error(`[Monitor] Volume detect error for ${stream.name}:`, fbErr.message);
                    resolve(null);
                  })
                  .on("end", () => {
                    const match = stderrData.match(/max_volume:\s*([-\d\.]+|-inf)\s*dB/);
                    if (match) {
                      const v = parseDb(match[1]);
                      resolve({ maxVolume: v, leftVolume: v, rightVolume: v });
                    } else {
                      resolve(null);
                    }
                  })
                  .run();
              }
            );
          })
        : null;

      // 3. Analyze Video Black Screen (for video/TV streams when enabled)
      const blackThreshold = stream.blackThreshold ?? 90;
      const shouldCheckBlack = probeInfo.hasVideo && stream.blackScreenDetection !== false;
      const blackResult = shouldCheckBlack
        ? await new Promise<{ avgBlackPercent: number; isBlack: boolean } | null>((resolve) => {
            execFile(
              ffmpegBin,
              [
                "-y",
                "-i",
                tempFile,
                "-an",
                "-vf",
                "fps=2,scale=320:-2,blackframe=amount=0:threshold=32",
                "-f",
                "null",
                "-"
              ],
              { timeout: 20000, maxBuffer: 1024 * 1024 * 4 },
              (err, _stdout, stderr) => {
                const output = stderr || "";
                const values: number[] = [];
                const regex = /pblack:\s*(\d+)/g;
                let m: RegExpExecArray | null;
                while ((m = regex.exec(output)) !== null) {
                  values.push(parseInt(m[1], 10));
                }

                if (values.length > 0) {
                  const avgBlackPercent = Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
                  const blackFrames = values.filter(v => v >= blackThreshold).length;
                  const isBlack = avgBlackPercent >= blackThreshold || (blackFrames / values.length >= 0.8);
                  resolve({ avgBlackPercent, isBlack });
                  return;
                }

                if (err) {
                  console.error(`[Monitor] Black screen detect error for ${stream.name}:`, err.message);
                }
                resolve(null);
              }
            );
          })
        : null;

      const latestBeforeSave = db.streams.find(s => s.id.toString() === stream.id.toString());
      if (latestBeforeSave?.paused) return;

      const threshold = stream.volumeThreshold ?? -50;
      const failureThreshold = stream.failureThreshold || 1;
      const isSilent = volumeResult ? volumeResult.maxVolume < threshold : false;
      const isBlack = blackResult ? blackResult.isBlack : false;

      // Update history (last 100) if we have volume or black measurements
      let filteredHistory = stream.volumeHistory || [];
      if (volumeResult) {
        const history = [...filteredHistory];
        history.push({
          timestamp: new Date().toISOString(),
          volume: volumeResult.maxVolume,
          leftVolume: volumeResult.leftVolume,
          rightVolume: volumeResult.rightVolume,
          ...(blackResult ? { blackPercent: blackResult.avgBlackPercent } : {})
        });
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        filteredHistory = history.filter(p => new Date(p.timestamp) > oneDayAgo).slice(-100);
      }

      const commonUpdates: Partial<Stream> = {
        hasVideo: probeInfo.hasVideo,
        lastBlackPercent: blackResult ? blackResult.avgBlackPercent : (probeInfo.hasVideo ? stream.lastBlackPercent ?? null : null),
        ...(volumeResult ? {
          lastVolume: volumeResult.maxVolume,
          lastLeftVolume: volumeResult.leftVolume,
          lastRightVolume: volumeResult.rightVolume,
          volumeHistory: filteredHistory,
        } : {})
      };

      if (isBlack) {
        const newCount = (stream.failureCount || 0) + 1;
        const issueLabel = isSilent
          ? `BLACK SCREEN (${blackResult!.avgBlackPercent}% black) & SILENT`
          : `BLACK SCREEN (${blackResult!.avgBlackPercent}% black)`;
        await updateStreamStatus(stream.id, {
          ...commonUpdates,
          status: "black",
          failureCount: newCount,
          lastError: `Screen is ${blackResult!.avgBlackPercent}% black (threshold: ${blackThreshold}%)`
        });

        if (previousStatus !== "black") {
          logActivity(
            "error",
            `${issueLabel} detected (failure ${newCount}/${failureThreshold})`,
            stream.id
          );
        }

        if (newCount >= failureThreshold) {
          sendAlert(stream, issueLabel);
        }
      } else if (isSilent) {
        const newCount = (stream.failureCount || 0) + 1;
        await updateStreamStatus(stream.id, {
          ...commonUpdates,
          status: "silent",
          failureCount: newCount,
          lastError: undefined
        });

        if (previousStatus !== "silent") {
          logActivity(
            "warning",
            `Audio silence detected (${volumeResult ? `${volumeResult.maxVolume} dB` : "no audio"} < ${threshold} dB, failure ${newCount}/${failureThreshold})`,
            stream.id
          );
        }

        if (newCount >= failureThreshold) {
          sendAlert(stream, "SILENT");
        }
      } else {
        const wasInError = !!stream.lastAlertSent;
        await updateStreamStatus(stream.id, {
          ...commonUpdates,
          status: "online",
          failureCount: 0,
          lastError: undefined
        });
        if (previousStatus !== "online" && !wasInError) {
          logActivity(
            "recovery",
            `Stream is online${volumeResult ? ` (${volumeResult.maxVolume} dB)` : ""}`,
            stream.id
          );
        }
        if (wasInError) {
          sendAlert(stream, "RESOLVED");
        }
      }
    }

  } catch (error: any) {
    const latestOnErr = db.streams.find(s => s.id.toString() === stream.id.toString());
    if (latestOnErr?.paused) return;

    const threshold = stream.failureThreshold || 1;
    const newFailureCount = (stream.failureCount || 0) + 1;
    console.warn(`[Monitor] Stream offline/unreachable for ${stream.name}:`, error.message);
    await updateStreamStatus(stream.id, { 
      status: "offline", 
      lastError: error.message, 
      failureCount: newFailureCount 
    });

    if (previousStatus !== "offline") {
      logActivity(
        "error",
        `Stream offline: ${error.message} (failure ${newFailureCount}/${threshold})`,
        stream.id
      );
    }
    
    if (newFailureCount >= threshold) {
      sendAlert(stream, "OFFLINE");
    }
  } finally {
    if (fs.existsSync(tempFile)) {
      try { fs.unlinkSync(tempFile); } catch {}
    }
    console.log(`[Monitor] Finished check for: ${stream.name}`);
  }
}

// Monitoring Loop (Sequential)
let isProcessingQueue = false;

async function runSequentialMonitor() {
  if (isProcessingQueue) return;
  isProcessingQueue = true;

  try {
    const now = Date.now();
    const dueStreams = streams.filter(s => {
      if (s.paused) return false;
      if (s.forceCheck) return true; // Priority
      if (!s.lastChecked) return true;
      const lastCheckTime = new Date(s.lastChecked).getTime();
      return (now - lastCheckTime) >= (s.interval * 1000);
    });

    // Priority to forceCheck, then oldest lastChecked
    dueStreams.sort((a, b) => {
      if (a.forceCheck && !b.forceCheck) return -1;
      if (!a.forceCheck && b.forceCheck) return 1;
      const aTime = a.lastChecked ? new Date(a.lastChecked).getTime() : 0;
      const bTime = b.lastChecked ? new Date(b.lastChecked).getTime() : 0;
      return aTime - bTime;
    });

    for (const stream of dueStreams) {
      const currentStream = streams.find(s => s.id === stream.id);
      if (currentStream && !currentStream.paused) {
        if (currentStream.forceCheck) {
          // Clear before checking
          updateStreamStatus(currentStream.id, { forceCheck: false });
        }
        await checkStream(currentStream);
      }
    }
  } catch (e) {
    console.error("[Monitor] Global loop error:", e);
  } finally {
    isProcessingQueue = false;
  }
}

// Run the scheduler every second to check for due tasks
setInterval(runSequentialMonitor, 1000);

function checkFfmpeg() {
  if (globalSettings.ffmpegPath) ffmpeg.setFfmpegPath(globalSettings.ffmpegPath);
  if (globalSettings.ffprobePath) ffmpeg.setFfprobePath(globalSettings.ffprobePath);
  
  ffmpeg.getAvailableFormats((err) => {
    ffmpegAvailable = !err;
    if (err) console.error("FFmpeg not found! Silence detection will not work.");
    else console.log("FFmpeg is available. Silence detection enabled.");
  });
}

// --- API Routes ---
app.get("/api/health", (req, res) => res.json({ status: "ok" }));

// Auth
app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;
  try {
    const user = db.users.find(u => u.email === email);
    if (!user) return res.status(401).json({ error: "Invalid credentials" });
    
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(401).json({ error: "Invalid credentials" });

    const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '24h' });
    res.json({ token, user: { id: user.id.toString(), email: user.email, role: user.role, monitorLimit: user.monitorLimit } });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/auth/register-initial", async (req, res) => {
  const { email, password } = req.body;
  // This is just to bootstrap the first admin
  if (email !== "cenkelgin@gmail.com") return res.status(403).json({ error: "Unauthorized" });
  
  try {
    const existing = db.users.find(u => u.email === email);
    if (existing) return res.status(400).json({ error: "User already exists" });

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = {
      id: Date.now().toString(),
      email,
      password: hashedPassword,
      role: 'admin',
      monitorLimit: 999,
      created_at: new Date().toISOString()
    };
    db.users.push(newUser);
    saveDB();
    res.json({ success: true, id: newUser.id });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/auth/me", authenticateToken, async (req: any, res) => {
  try {
    const user = db.users.find(u => u.id.toString() === req.user.id.toString());
    if (!user) return res.status(404).json({ error: "User not found" });
    const { password, ...rest } = user;
    res.json({ ...rest, id: rest.id.toString() });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Streams
app.get("/api/streams", authenticateToken, async (req: any, res) => {
  try {
    let filtered = db.streams.filter(s => s.userId.toString() === req.user.id.toString());
    if (req.user.role === 'admin') {
      filtered = db.streams;
    }
    res.json(filtered.map((r: any) => ({
      ...r,
      id: r.id.toString(),
      userId: r.userId.toString(),
      alertSettings: r.alertSettings || {},
      volumeHistory: r.volumeHistory || [],
      metadata: r.metadata || {},
    })));
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/streams", authenticateToken, async (req: any, res) => {
  const data = req.body;
  try {
    const newStream = {
      id: Date.now().toString() + "_" + Math.random().toString(36).substr(2, 5),
      userId: req.user.id.toString(),
      name: data.name,
      url: data.url,
      interval: data.interval,
      sampleDuration: data.sampleDuration || 5,
      volumeThreshold: data.volumeThreshold || -50,
      blackScreenDetection: data.blackScreenDetection !== false,
      blackThreshold: data.blackThreshold ?? 90,
      failureThreshold: data.failureThreshold || 1,
      alertSettings: data.alertSettings || {},
      status: "checking",
      created_at: new Date().toISOString()
    };
    db.streams.push(newStream);
    saveDB();
    logActivity("system", `Monitor added: ${newStream.name}`, newStream.id);
    res.json({ success: true, id: newStream.id });
    syncStreams();
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.put("/api/streams/bulk/pause", authenticateToken, async (req: any, res) => {
  const paused = !!req.body?.paused;
  try {
    let affected = 0;
    db.streams.forEach((s: any) => {
      if (req.user.role === 'admin' || s.userId.toString() === req.user.id.toString()) {
        s.paused = paused;
        s.status = paused ? "paused" : (s.status === "paused" ? "checking" : s.status);
        if (paused) {
          s.forceCheck = false;
        }
        affected++;
      }
    });
    saveDB();
    await syncStreams();
    logActivity("system", `${paused ? "Paused" : "Resumed"} all monitors (${affected} streams)`);
    res.json({ success: true, paused });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.put("/api/streams/:id", authenticateToken, async (req: any, res) => {
  const { id } = req.params;
  const data = req.body;
  try {
    const sIdx = db.streams.findIndex(s => s.id.toString() === id.toString());
    if (sIdx === -1) return res.status(404).json({ error: "Stream not found" });
    
    if (db.streams[sIdx].userId.toString() !== req.user.id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ error: "Forbidden" });
    }

    const wasPaused = !!db.streams[sIdx].paused;
    const fields = ['name', 'url', 'interval', 'sampleDuration', 'volumeThreshold', 'blackScreenDetection', 'blackThreshold', 'failureThreshold', 'alertSettings', 'paused', 'forceCheck'];
    fields.forEach(f => {
      if (data[f] !== undefined) {
        db.streams[sIdx][f] = data[f];
      }
    });
    if (data.paused === true) {
      db.streams[sIdx].forceCheck = false;
      db.streams[sIdx].status = "paused";
    } else if (data.paused === false && wasPaused) {
      db.streams[sIdx].status = "checking";
    }

    saveDB();
    if (data.paused !== undefined && Boolean(data.paused) !== wasPaused) {
      logActivity(
        "system",
        `${data.paused ? "Paused" : "Resumed"} monitor: ${db.streams[sIdx].name}`,
        id
      );
    }
    res.json({ success: true });
    syncStreams();
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.delete("/api/streams/:id", authenticateToken, async (req: any, res) => {
  const { id } = req.params;
  try {
    const sIdx = db.streams.findIndex(s => s.id.toString() === id.toString());
    if (sIdx === -1) return res.status(404).json({ error: "Stream not found" });
    
    if (db.streams[sIdx].userId.toString() !== req.user.id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ error: "Forbidden" });
    }

    const deletedName = db.streams[sIdx].name;
    db.streams.splice(sIdx, 1);
    saveDB();
    logActivity("system", `Monitor removed: ${deletedName}`, id, deletedName);
    res.json({ success: true });
    syncStreams();
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Contacts
app.get("/api/contacts", authenticateToken, async (req: any, res) => {
  try {
    const filtered = db.contacts.filter(c => c.userId.toString() === req.user.id.toString());
    res.json(filtered.map((r: any) => ({ ...r, id: r.id.toString(), userId: r.userId.toString() })));
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/contacts", authenticateToken, async (req: any, res) => {
  const { name, email, pushoverKey, whatsappNumber } = req.body;
  try {
    const newContact = {
      id: Date.now().toString() + "_" + Math.random().toString(36).substr(2, 5),
      userId: req.user.id.toString(),
      name,
      email,
      pushoverKey,
      whatsappNumber,
      created_at: new Date().toISOString()
    };
    db.contacts.push(newContact);
    saveDB();
    res.json({ success: true, id: newContact.id, contact: newContact });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.put("/api/contacts/:id", authenticateToken, async (req: any, res) => {
  const { id } = req.params;
  const { name, email, pushoverKey, whatsappNumber } = req.body;
  try {
    const cIdx = db.contacts.findIndex(c => c.id.toString() === id.toString() && (c.userId.toString() === req.user.id.toString() || req.user.role === 'admin'));
    if (cIdx === -1) return res.status(404).json({ error: "Contact not found" });

    if (name !== undefined) db.contacts[cIdx].name = name;
    if (email !== undefined) db.contacts[cIdx].email = email;
    if (pushoverKey !== undefined) db.contacts[cIdx].pushoverKey = pushoverKey;
    if (whatsappNumber !== undefined) db.contacts[cIdx].whatsappNumber = whatsappNumber;

    saveDB();
    res.json({ success: true, contact: db.contacts[cIdx] });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.delete("/api/contacts/:id", authenticateToken, async (req: any, res) => {
  const { id } = req.params;
  try {
    const cIdx = db.contacts.findIndex(c => c.id.toString() === id.toString() && (c.userId.toString() === req.user.id.toString() || req.user.role === 'admin'));
    if (cIdx === -1) return res.status(404).json({ error: "Contact not found" });
    
    db.contacts.splice(cIdx, 1);
    saveDB();
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Admin - Users
app.get("/api/admin/users", authenticateToken, isAdmin, async (req, res) => {
  try {
    res.json(db.users.map((r: any) => {
      const { password, ...rest } = r;
      return { ...rest, id: rest.id.toString() };
    }));
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/admin/users", authenticateToken, isAdmin, async (req, res) => {
  const { email, password, role, monitorLimit } = req.body;
  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = {
      id: Date.now().toString(),
      email,
      password: hashedPassword,
      role: role || 'user',
      monitorLimit: monitorLimit || 5,
      created_at: new Date().toISOString()
    };
    db.users.push(newUser);
    saveDB();
    res.json({ success: true, id: newUser.id });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// System settings
app.get("/api/settings", authenticateToken, isAdmin, async (req, res) => {
  res.json(globalSettings);
});

// Event Logs API
app.get("/api/logs", authenticateToken, async (req: any, res) => {
  const logs = Array.isArray(db.logs) ? db.logs : [];
  if (req.user?.role === "admin") {
    return res.json(logs);
  }
  const ownedIds = new Set(
    db.streams
      .filter((s: any) => s.userId?.toString() === req.user.id.toString())
      .map((s: any) => s.id.toString())
  );
  res.json(logs.filter((l: any) => l.streamId && ownedIds.has(l.streamId.toString())));
});

app.delete("/api/logs", authenticateToken, isAdmin, async (_req, res) => {
  db.logs = [];
  saveDB();
  res.json({ success: true });
});

app.get("/api/whatsapp/status", authenticateToken, isAdmin, (req, res) => {
  res.json({
    status: wwbStatus,
    hasQr: !!wwbQrCode,
    qr: wwbQrCode,
    loadingPercent: wwbLoadingPercent
  });
});

app.post("/api/whatsapp/init", authenticateToken, isAdmin, async (req, res) => {
  initWhatsAppWeb();
  res.json({ success: true });
});

app.post("/api/whatsapp/logout", authenticateToken, isAdmin, async (req, res) => {
  if (wwbClient) {
    try {
      await wwbClient.logout();
      await wwbClient.destroy();
    } catch (e) {}
    wwbClient = null;
  }
  wwbStatus = "disconnected";
  wwbLoadingPercent = null;
  wwbQrCode = null;
  res.json({ success: true });
});

app.post("/api/settings", authenticateToken, isAdmin, async (req, res) => {
  try {
    db.settings = { ...db.settings, ...req.body };
    saveDB();
    validateAndFixSettings();
    refreshGlobalSettings();
    checkFfmpeg();
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Backup: Export & Import All Settings (Global Settings, Alert Contacts, Streams)
app.get("/api/backup/export", authenticateToken, (req: any, res) => {
  try {
    const isUserAdmin = req.user?.role === "admin";
    const userId = req.user.id.toString();

    const contacts = (isUserAdmin
      ? db.contacts
      : db.contacts.filter((c: any) => c.userId?.toString() === userId)
    ).map((c: any) => ({
      id: c.id.toString(),
      userId: c.userId?.toString() || userId,
      name: String(c.name || ""),
      email: String(c.email || ""),
      pushoverKey: String(c.pushoverKey || ""),
      whatsappNumber: String(c.whatsappNumber || ""),
      created_at: c.created_at || new Date().toISOString(),
    }));

    const streamsToExport = (isUserAdmin
      ? db.streams
      : db.streams.filter((s: any) => s.userId?.toString() === userId)
    ).map((s: any) => ({
      id: s.id.toString(),
      userId: s.userId?.toString() || userId,
      name: String(s.name || ""),
      url: String(s.url || ""),
      interval: Number(s.interval) || 60,
      sampleDuration: Number(s.sampleDuration) || 5,
      volumeThreshold: s.volumeThreshold ?? -50,
      blackScreenDetection: s.blackScreenDetection !== false,
      blackThreshold: s.blackThreshold ?? 90,
      failureThreshold: Number(s.failureThreshold) || 1,
      alertSettings: s.alertSettings || {},
      paused: Boolean(s.paused),
      created_at: s.created_at || new Date().toISOString(),
    }));

    const payload: any = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      scope: isUserAdmin ? "full" : "user",
      contacts,
      streams: streamsToExport,
    };

    if (isUserAdmin) {
      payload.settings = db.settings || {};
    }

    res.json(payload);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/backup/import", authenticateToken, async (req: any, res) => {
  try {
    const rawBody = req.body;
    if (!rawBody || typeof rawBody !== "object") {
      return res.status(400).json({ error: "Invalid backup payload" });
    }

    // Normalize legacy formats:
    // 1) Legacy streams.json / streams_cleaned.json (top-level Array of streams)
    // 2) Legacy settings.json (flat pushoverApiToken, smtpHost, notificationContacts, etc.)
    let body: any = rawBody;
    if (Array.isArray(rawBody)) {
      body = { streams: rawBody };
    } else if (
      !rawBody.settings &&
      !rawBody.contacts &&
      !rawBody.streams &&
      (rawBody.pushoverApiToken !== undefined ||
        rawBody.smtpHost !== undefined ||
        rawBody.twilioAccountSid !== undefined ||
        Array.isArray(rawBody.notificationContacts))
    ) {
      const legacyPort = Number(rawBody.smtpPort);
      body = {
        mode: rawBody.mode,
        includeSettings: rawBody.includeSettings,
        includeContacts: rawBody.includeContacts,
        includeStreams: rawBody.includeStreams,
        settings: {
          pushoverAppToken: typeof rawBody.pushoverApiToken === "string" ? rawBody.pushoverApiToken : undefined,
          smtp:
            rawBody.smtpHost || rawBody.smtpUser || rawBody.smtpPass || rawBody.smtpPort
              ? {
                  host: typeof rawBody.smtpHost === "string" ? rawBody.smtpHost : "",
                  port: Number.isFinite(legacyPort) && legacyPort > 0 ? legacyPort : 587,
                  user: typeof rawBody.smtpUser === "string" ? rawBody.smtpUser : "",
                  pass: typeof rawBody.smtpPass === "string" ? rawBody.smtpPass : "",
                }
              : undefined,
          twilio:
            rawBody.twilioAccountSid || rawBody.twilioAuthToken || rawBody.twilioFromNumber
              ? {
                  accountSid: typeof rawBody.twilioAccountSid === "string" ? rawBody.twilioAccountSid : "",
                  authToken: typeof rawBody.twilioAuthToken === "string" ? rawBody.twilioAuthToken : "",
                  fromNumber: typeof rawBody.twilioFromNumber === "string" ? rawBody.twilioFromNumber : "",
                }
              : undefined,
        },
        contacts: Array.isArray(rawBody.notificationContacts) ? rawBody.notificationContacts : [],
      };
    }

    const isUserAdmin = req.user?.role === "admin";
    const reqUserId = req.user.id.toString();
    const mode: "merge" | "replace" = body.mode === "replace" ? "replace" : "merge";
    const includeSettings = body.includeSettings !== false;
    const includeContacts = body.includeContacts !== false;
    const includeStreams = body.includeStreams !== false;

    const rawContacts = includeContacts && Array.isArray(body.contacts) ? body.contacts : [];
    const rawStreams = includeStreams && Array.isArray(body.streams) ? body.streams : [];

    if (rawContacts.length > 500 || rawStreams.length > 500) {
      return res.status(400).json({ error: "Backup exceeds maximum 500 contacts or streams" });
    }

    const clampNum = (val: any, fallback: number, min: number, max: number) => {
      const n = Number(val);
      if (!Number.isFinite(n)) return fallback;
      return Math.min(max, Math.max(min, n));
    };

    const isValidStreamUrl = (url: any) => {
      if (typeof url !== "string") return false;
      const trimmed = url.trim();
      return /^(https?|rtsps?|rtmp):\/\/\S+$/i.test(trimmed);
    };

    // Check monitor limit for non-admin users before mutating
    if (!isUserAdmin && includeStreams && rawStreams.length > 0) {
      const userRecord = db.users.find((u: any) => u.id.toString() === reqUserId);
      const monitorLimit = Number(userRecord?.monitorLimit) || 5;
      const existingOwnedIds = new Set(
        mode === "replace"
          ? []
          : db.streams.filter((s: any) => s.userId?.toString() === reqUserId).map((s: any) => s.id.toString())
      );
      let projectedCount = existingOwnedIds.size;
      for (const s of rawStreams) {
        if (!s || typeof s !== "object" || !isValidStreamUrl(s.url)) continue;
        const sid = typeof s.id === "string" && s.id.trim() ? s.id.trim() : "";
        if (!sid || !existingOwnedIds.has(sid)) {
          projectedCount++;
        }
      }
      if (projectedCount > monitorLimit) {
        return res.status(400).json({ error: `Import exceeds your monitor limit (${monitorLimit})` });
      }
    }

    // 1. Import Global Settings (Admin only)
    let settingsUpdated = false;
    if (isUserAdmin && includeSettings && body.settings && typeof body.settings === "object" && !Array.isArray(body.settings)) {
      const src = body.settings;
      const nextSettings: any = { ...(db.settings || {}) };

      if (typeof src.ffmpegPath === "string" && src.ffmpegPath.trim() && fs.existsSync(src.ffmpegPath.trim())) {
        nextSettings.ffmpegPath = src.ffmpegPath.trim();
      }
      if (typeof src.ffprobePath === "string" && src.ffprobePath.trim() && fs.existsSync(src.ffprobePath.trim())) {
        nextSettings.ffprobePath = src.ffprobePath.trim();
      }
      if (typeof src.pushoverAppToken === "string") {
        nextSettings.pushoverAppToken = src.pushoverAppToken;
      }
      if (src.smtp && typeof src.smtp === "object" && !Array.isArray(src.smtp)) {
        nextSettings.smtp = {
          host: typeof src.smtp.host === "string" ? src.smtp.host : (nextSettings.smtp?.host || ""),
          port: clampNum(src.smtp.port, nextSettings.smtp?.port || 587, 1, 65535),
          user: typeof src.smtp.user === "string" ? src.smtp.user : (nextSettings.smtp?.user || ""),
          pass: typeof src.smtp.pass === "string" ? src.smtp.pass : (nextSettings.smtp?.pass || ""),
        };
      }
      if (src.twilio && typeof src.twilio === "object" && !Array.isArray(src.twilio)) {
        nextSettings.twilio = {
          accountSid: typeof src.twilio.accountSid === "string" ? src.twilio.accountSid : (nextSettings.twilio?.accountSid || ""),
          authToken: typeof src.twilio.authToken === "string" ? src.twilio.authToken : (nextSettings.twilio?.authToken || ""),
          fromNumber: typeof src.twilio.fromNumber === "string" ? src.twilio.fromNumber : (nextSettings.twilio?.fromNumber || ""),
          whatsappTemplate: typeof src.twilio.whatsappTemplate === "string" ? src.twilio.whatsappTemplate : (nextSettings.twilio?.whatsappTemplate || ""),
          whatsappContentSid: typeof src.twilio.whatsappContentSid === "string" ? src.twilio.whatsappContentSid : (nextSettings.twilio?.whatsappContentSid || ""),
        };
      }

      db.settings = nextSettings;
      settingsUpdated = true;
    }

    // 2. Import Alert Contacts
    const contactIdMap = new Map<string, string>();
    let importedContactsCount = 0;
    const knownUserIds = new Set<string>(
      (db.users || []).map((u: any) => (u?.id == null ? "" : String(u.id))).filter(Boolean)
    );

    if (includeContacts && Array.isArray(body.contacts)) {
      if (mode === "replace") {
        db.contacts = isUserAdmin
          ? []
          : db.contacts.filter((c: any) => c.userId?.toString() !== reqUserId);
      }

      for (const raw of rawContacts) {
        if (!raw || typeof raw !== "object") continue;
        const name = typeof raw.name === "string" ? raw.name.trim() : "";
        if (!name) continue;

        const originalId = stringId(raw.id);
        const targetUserId = ownerForImport(isUserAdmin, reqUserId, raw.userId, knownUserIds);

        const existingIdx = originalId
          ? db.contacts.findIndex((c: any) => c.id.toString() === originalId)
          : -1;

        const canUpdateExisting =
          existingIdx !== -1 &&
          (isUserAdmin || db.contacts[existingIdx].userId?.toString() === reqUserId);

        const cleanFields = {
          name,
          email: textField(raw, ["email", "mail"]),
          pushoverKey: textField(raw, ["pushoverKey", "pushoverUserKey", "userKey"]),
          whatsappNumber: textField(raw, ["whatsappNumber", "whatsapp", "phone"]),
        };

        if (canUpdateExisting) {
          db.contacts[existingIdx] = {
            ...db.contacts[existingIdx],
            ...cleanFields,
            userId: targetUserId,
          };
          contactIdMap.set(originalId, db.contacts[existingIdx].id.toString());
        } else {
          const finalId =
            originalId && existingIdx === -1
              ? originalId
              : `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          db.contacts.push({
            id: finalId,
            userId: targetUserId,
            ...cleanFields,
            created_at: typeof raw.created_at === "string" ? raw.created_at : new Date().toISOString(),
          });
          if (originalId) contactIdMap.set(originalId, finalId);
        }
        importedContactsCount++;
      }
    }

    // 3. Import Stream Monitors
    let importedStreamsCount = 0;

    const remapAlertChannel = (ch: any) => {
      if (!ch || typeof ch !== "object") return undefined;
      const rawIds = Array.isArray(ch.contactIds) ? ch.contactIds : [];
      const mappedIds = rawIds
        .map((id: unknown) => stringId(id))
        .filter(Boolean)
        .map((id: string) => contactIdMap.get(id) || id);
      return {
        contactIds: Array.from(new Set(mappedIds)),
        enabled: Boolean(ch.enabled),
      };
    };

    if (includeStreams && Array.isArray(body.streams)) {
      if (mode === "replace") {
        db.streams = isUserAdmin
          ? []
          : db.streams.filter((s: any) => s.userId?.toString() !== reqUserId);
      }

      for (const raw of rawStreams) {
        if (!raw || typeof raw !== "object") continue;
        const name = typeof raw.name === "string" ? raw.name.trim() : "";
        if (!name || !isValidStreamUrl(raw.url)) continue;

        const originalId = stringId(raw.id);
        const targetUserId = ownerForImport(isUserAdmin, reqUserId, raw.userId, knownUserIds);

        const existingIdx = originalId
          ? db.streams.findIndex((s: any) => s.id.toString() === originalId)
          : -1;

        const canUpdateExisting =
          existingIdx !== -1 &&
          (isUserAdmin || db.streams[existingIdx].userId?.toString() === reqUserId);

        const paused = Boolean(raw.paused);
        const alertSrc = raw.alertSettings && typeof raw.alertSettings === "object" ? raw.alertSettings : {};
        const cleanAlertSettings: any = {};
        const po = remapAlertChannel(alertSrc.pushover);
        const em = remapAlertChannel(alertSrc.email);
        const wa = remapAlertChannel(alertSrc.whatsapp);
        if (po) cleanAlertSettings.pushover = po;
        if (em) cleanAlertSettings.email = em;
        if (wa) cleanAlertSettings.whatsapp = wa;

        const cleanStreamConfig = {
          name,
          url: raw.url.trim(),
          interval: clampNum(raw.interval, 60, 5, 86400),
          sampleDuration: clampNum(raw.sampleDuration, 5, 1, 30),
          volumeThreshold: clampNum(raw.volumeThreshold, -50, -100, 0),
          blackScreenDetection: raw.blackScreenDetection !== false,
          blackThreshold: clampNum(raw.blackThreshold, 90, 1, 100),
          failureThreshold: clampNum(raw.failureThreshold, 1, 1, 20),
          alertSettings: cleanAlertSettings,
          paused,
        };

        if (canUpdateExisting) {
          db.streams[existingIdx] = {
            ...db.streams[existingIdx],
            ...cleanStreamConfig,
            userId: targetUserId,
            status: paused ? "paused" : db.streams[existingIdx].status || "checking",
          };
        } else {
          const finalId =
            originalId && existingIdx === -1
              ? originalId
              : `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          db.streams.push({
            id: finalId,
            userId: targetUserId,
            ...cleanStreamConfig,
            status: paused ? "paused" : "checking",
            created_at: typeof raw.created_at === "string" ? raw.created_at : new Date().toISOString(),
          });
        }
        importedStreamsCount++;
      }
    }

    saveDB();
    if (settingsUpdated) {
      validateAndFixSettings();
      refreshGlobalSettings();
      checkFfmpeg();
    }
    await syncStreams();

    logActivity(
      "info",
      `Settings backup imported (${mode}): ${importedContactsCount} contacts, ${importedStreamsCount} streams${settingsUpdated ? ", global settings updated" : ""}`
    );

    res.json({
      success: true,
      imported: {
        settingsUpdated,
        contacts: importedContactsCount,
        streams: importedStreamsCount,
      },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Vite middleware setup
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
    checkFfmpeg();
    const wwbDataPath = process.env.WWEBJS_DATA_PATH || path.join(os.tmpdir(), "rto-wwebjs-auth");
    const sessionDir = path.join(wwbDataPath, "session");
    if (fs.existsSync(sessionDir)) {
      console.log("[WhatsApp] Existing session found, auto-initializing...");
      initWhatsAppWeb();
    }
  });
}

startServer();
