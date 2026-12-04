import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import fs from "fs";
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

function validateAndFixSettings() {
  const staticFfprobe = (ffprobePath as any).path || ffprobePath;
  const isPathValid = (p: string) => p && p.includes("/") && fs.existsSync(p);

  let changed = false;
  if (!isPathValid(db.settings.ffmpegPath)) {
    console.log(`[System] FFmpeg path invalid (${db.settings.ffmpegPath}), resetting to static binary`);
    db.settings.ffmpegPath = ffmpegPath;
    changed = true;
  }
  if (!isPathValid(db.settings.ffprobePath)) {
    console.log(`[System] FFprobe path invalid (${db.settings.ffprobePath}), resetting to static binary`);
    db.settings.ffprobePath = staticFfprobe;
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

function logActivity(type: string, message: string, streamId?: string) {
  const stream = db.streams.find(s => s.id === streamId);
  db.logs.unshift({
    id: Date.now().toString() + "_" + Math.random().toString(36).substr(2, 5),
    type,
    message,
    streamId,
    streamName: stream?.name || "System",
    timestamp: new Date().toISOString()
  });
  // Keep last 200 logs
  if (db.logs.length > 200) db.logs = db.logs.slice(0, 200);
  saveDB();
}

const JWT_SECRET = process.env.JWT_SECRET || "fallback_secret_change_this";

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());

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
}

interface VolumePoint {
  timestamp: string;
  volume: number;
}

interface Stream {
  id: string;
  userId: string;
  name: string;
  url: string;
  interval: number; // in seconds
  sampleDuration?: number; // duration to sample in seconds
  volumeThreshold?: number; // dB threshold for silence
  failureThreshold?: number; // Number of consecutive failures before alert
  failureCount?: number; // Current consecutive failure count
  status: "online" | "silent" | "offline" | "checking" | "error" | "paused";
  lastVolume?: number;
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

// --- Global State ---
let streams: Stream[] = [];
let globalSettings: any = {};
let ffmpegAvailable = false;
let wwbClient: any = null;
let wwbQrCode: string | null = null;
let wwbStatus: "disconnected" | "connecting" | "qr" | "ready" = "disconnected";

// WhatsApp Web Initializer
async function initWhatsAppWeb() {
  if (wwbClient) return;
  
  console.log("[WhatsApp] Initializing WhatsApp Web...");
  wwbStatus = "connecting";
  
  wwbClient = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
      handleSIGINT: false,
    }
  });

  wwbClient.on('qr', async (qr) => {
    console.log("[WhatsApp] QR Received");
    wwbStatus = "qr";
    wwbQrCode = await qrcode.toDataURL(qr);
  });

  wwbClient.on('ready', () => {
    console.log("[WhatsApp] Client is ready!");
    wwbStatus = "ready";
    wwbQrCode = null;
  });

  wwbClient.on('authenticated', () => {
    console.log("[WhatsApp] Authenticated");
  });

  wwbClient.on('auth_failure', (msg) => {
    console.error("[WhatsApp] Auth failure", msg);
    wwbStatus = "disconnected";
    wwbClient = null;
  });

  wwbClient.on('disconnected', (reason) => {
    console.log("[WhatsApp] Disconnected", reason);
    wwbStatus = "disconnected";
    wwbClient = null;
  });

  try {
    await wwbClient.initialize();
  } catch (e: any) {
    console.error("[WhatsApp] Initialization error", e.message);
    wwbStatus = "disconnected";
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
    const token = creds.pushoverApiToken || process.env.PUSHOVER_API_TOKEN;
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
        }
      }
    }
  }

  // Email
  if (stream.alertSettings?.email?.enabled && stream.alertSettings.email.contactIds?.length) {
    const { smtpHost, smtpUser, smtpPass, smtpPort } = creds;
    if (smtpHost && smtpUser && smtpPass) {
      const transporter = nodemailer.createTransport({
        host: smtpHost, port: parseInt(smtpPort || "587"),
        secure: smtpPort === "465", auth: { user: smtpUser, pass: smtpPass }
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
        }
      }
    }
  }

  // WhatsApp
  if (stream.alertSettings?.whatsapp?.enabled && stream.alertSettings.whatsapp.contactIds?.length) {
    const selectedContacts = contacts.filter((c: any) => stream.alertSettings!.whatsapp!.contactIds.includes(c.id) && c.whatsappNumber);
    
    // Method 1: WhatsApp Web (Priority if ready)
    if (wwbStatus === "ready" && wwbClient) {
      for (const contact of selectedContacts) {
        try {
          // Format number for whatsapp-web.js (usually 905xxxxxxxxx@c.us)
          let cleanNum = contact.whatsappNumber.replace(/\D/g, "");
          if (!cleanNum.includes("@")) cleanNum += "@c.us";
          await wwbClient.sendMessage(cleanNum, message);
          console.log(`[Alert] WhatsApp Web sent to ${contact.whatsappNumber}`);
        } catch (e: any) {
          console.error(`[Alert] WhatsApp Web failed for ${contact.whatsappNumber}:`, e.message);
        }
      }
    } else {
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
}

async function updateStreamStatus(streamId: string, data: Partial<Stream>) {
  const sIdx = db.streams.findIndex(s => s.id.toString() === streamId.toString());
  if (sIdx !== -1) {
    db.streams[sIdx] = { ...db.streams[sIdx], ...data };
    saveDB();
  }
}

async function checkStream(stream: Stream) {
  if (stream.paused) {
    console.log(`[Monitor] Skipping check for paused stream: ${stream.name}`);
    return;
  }
  console.log(`[Monitor] Starting check for: ${stream.name}`);
  stream.lastChecked = new Date().toISOString();
  await updateStreamStatus(stream.id, { 
    status: "checking", 
    lastChecked: stream.lastChecked 
  });

  const tempFile = path.join(process.cwd(), `temp_${stream.id}.bin`);

  try {
    // 0. Get Metadata if not already present or every few checks
    if (!stream.metadata || Math.random() > 0.9) {
      console.log(`[Monitor] Fetching metadata for: ${stream.name}`);
      ffmpeg.ffprobe(stream.url, [
        '-headers', 'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36\r\n',
        '-timeout', '5000000', // 5 seconds in microseconds
        '-rw_timeout', '5000000'
      ], (err, metadata) => {
        if (err) {
          console.error(`[Metadata] FFprobe error for ${stream.name}:`, err.message);
          return;
        }
        if (metadata && metadata.streams) {
          const audioStream = metadata.streams.find(s => s.codec_type === 'audio');
          if (audioStream) {
            const meta = {
              codec: audioStream.codec_name || "Unknown",
              bitrate: audioStream.bit_rate ? `${(parseInt(audioStream.bit_rate) / 1000).toFixed(0)} kbps` : (audioStream.sample_rate ? "Variable" : "Unknown"),
              format: metadata.format?.format_long_name?.split(',')[0] || "Unknown",
              sampleRate: audioStream.sample_rate ? `${audioStream.sample_rate} Hz` : "Unknown",
              channels: audioStream.channels ? audioStream.channels.toString() : "Unknown"
            };
            console.log(`[Metadata] Updated for ${stream.name}:`, meta.codec);
            updateStreamStatus(stream.id, { metadata: meta });
          }
        }
      });
    }

    // 1. Detect stream type (HLS vs Direct)
    // We'll check the URL extension or try a HEAD request
    let isHls = stream.url.toLowerCase().includes(".m3u8");
    
    if (!isHls) {
      try {
        const head = await axios.head(stream.url, { 
          timeout: 5000, 
          headers: { 
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36' 
          } 
        });
        const contentType = head.headers['content-type'] || "";
        if (contentType.includes("mpegurl") || contentType.includes("apple.mpegurl")) {
          isHls = true;
        }
      } catch (e) {
        // Fallback to URL check if HEAD fails
      }
    }

    if (isHls) {
      // --- HLS Logic (Existing) ---
      let currentUrl = stream.url;
      let m3u8Content = "";
      let isMediaPlaylist = false;
      let attempts = 0;
      const maxAttempts = 3;

      while (!isMediaPlaylist && attempts < maxAttempts) {
        attempts++;
        const response = await axios.get(currentUrl, { 
          timeout: 10000,
          headers: { 
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36' 
          } 
        });
        m3u8Content = response.data;

        if (m3u8Content.includes("#EXT-X-STREAM-INF")) {
          const lines = m3u8Content.split("\n");
          let variantUrl = "";
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (line && !line.startsWith("#")) {
              variantUrl = line;
              break;
            }
          }
          if (!variantUrl) throw new Error("No variant found in master playlist");
          if (!variantUrl.startsWith("http")) {
            const baseUrl = currentUrl.substring(0, currentUrl.lastIndexOf("/") + 1);
            currentUrl = new URL(variantUrl, baseUrl).toString();
          } else {
            currentUrl = variantUrl;
          }
        } else if (m3u8Content.includes("#EXTINF")) {
          isMediaPlaylist = true;
        } else {
          throw new Error("Invalid M3U8 content");
        }
      }

      if (!isMediaPlaylist) throw new Error("Could not resolve media playlist");

      const lines = m3u8Content.split("\n");
      let chunkUrl = "";
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i].trim();
        if (line && !line.startsWith("#")) {
          chunkUrl = line;
          break;
        }
      }
      if (!chunkUrl) throw new Error("No chunks found in media playlist");
      if (!chunkUrl.startsWith("http")) {
        const baseUrl = currentUrl.substring(0, currentUrl.lastIndexOf("/") + 1);
        chunkUrl = new URL(chunkUrl, baseUrl).toString();
      }

      const chunkResponse = await axios.get(chunkUrl, { 
        responseType: "arraybuffer", 
        timeout: 15000,
        headers: { 
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36' 
        } 
      });
      fs.writeFileSync(tempFile, Buffer.from(chunkResponse.data));
    } else {
      // --- Direct Stream Logic (Icecast/Shoutcast) ---
      const duration = stream.sampleDuration || 5;
      console.log(`[Monitor] Sampling direct stream (${duration}s): ${stream.url}`);
      
      await new Promise<void>((resolve, reject) => {
        ffmpeg(stream.url)
          .inputOptions([
            '-headers', 'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36\r\n',
            '-timeout', '10000000', // 10s
            '-reconnect', '1',
            '-reconnect_streamed', '1',
            '-reconnect_delay_max', '2',
            `-t ${duration}`, 
            '-threads 1'
          ])
          .output(tempFile)
          .on("error", (err) => {
            console.error(`[Monitor] FFmpeg sampling error for ${stream.name}:`, err.message);
            reject(err);
          })
          .on("end", () => resolve())
          .run();
      });
    }

    // --- Analyze the captured file (tempFile) ---
    if (fs.existsSync(tempFile)) {
      // 1. Analyze Metadata (Codec, Bitrate, Channels)
      await new Promise<void>((resolve) => {
        ffmpeg.ffprobe(tempFile, (err, metadata) => {
          if (!err && metadata && metadata.streams) {
            const audioStream = metadata.streams.find(s => s.codec_type === 'audio');
            if (audioStream) {
              const meta = {
                codec: audioStream.codec_name || "Unknown",
                bitrate: audioStream.bit_rate ? `${(parseInt(audioStream.bit_rate) / 1000).toFixed(0)} kbps` : "Unknown",
                format: metadata.format?.format_long_name?.split(',')[0] || "Unknown",
                sampleRate: audioStream.sample_rate ? `${audioStream.sample_rate} Hz` : "Unknown",
                channels: audioStream.channels || 0
              };
              updateStreamStatus(stream.id, { metadata: meta });
            }
          }
          resolve();
        });
      });

      // 2. Analyze Volume
      const volumeResult = await new Promise<{ maxVolume: number } | null>((resolve) => {
        ffmpeg(tempFile)
          .audioFilters("volumedetect")
          .format("null")
          .on("error", () => resolve(null))
          .on("end", (stdout, stderr) => {
            const match = stderr.match(/max_volume: ([\-\d\.]+) dB/);
            if (match) {
              resolve({ maxVolume: parseFloat(match[1]) });
            } else {
              resolve(null);
            }
          })
          .save("null");
      });

      if (volumeResult) {
        const threshold = stream.volumeThreshold || -50;
        const failureThreshold = stream.failureThreshold || 1;
        const maxVolume = volumeResult.maxVolume;

        // Update history
        const history = [...(stream.volumeHistory || [])];
        history.push({ timestamp: new Date().toISOString(), volume: maxVolume });
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const filteredHistory = history.filter(p => new Date(p.timestamp) > oneDayAgo).slice(-100);

        if (maxVolume < threshold) {
          const newCount = (stream.failureCount || 0) + 1;
          await updateStreamStatus(stream.id, {
            status: "silent",
            lastVolume: maxVolume,
            volumeHistory: filteredHistory,
            failureCount: newCount
          });
          
          if (newCount >= failureThreshold) {
            sendAlert(stream, "SILENT");
          }
        } else {
          const wasInError = !!stream.lastAlertSent;
          await updateStreamStatus(stream.id, {
            status: "online",
            lastVolume: maxVolume,
            volumeHistory: filteredHistory,
            failureCount: 0
          });
          if (wasInError) {
            sendAlert(stream, "RESOLVED");
          }
        }
      } else {
        const wasInError = !!stream.lastAlertSent;
        await updateStreamStatus(stream.id, { status: "online", failureCount: 0 });
        if (wasInError) {
          sendAlert(stream, "RESOLVED");
        }
      }
    }

  } catch (error: any) {
    const threshold = stream.failureThreshold || 1;
    const newFailureCount = (stream.failureCount || 0) + 1;
    await updateStreamStatus(stream.id, { 
      status: "offline", 
      lastError: error.message, 
      failureCount: newFailureCount 
    });
    
    if (newFailureCount >= threshold) {
      sendAlert(stream, "OFFLINE");
    }
  } finally {
    if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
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
      failureThreshold: data.failureThreshold || 1,
      alertSettings: data.alertSettings || {},
      status: "checking",
      created_at: new Date().toISOString()
    };
    db.streams.push(newStream);
    saveDB();
    res.json({ success: true, id: newStream.id });
    syncStreams();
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

    const fields = ['name', 'url', 'interval', 'sampleDuration', 'volumeThreshold', 'failureThreshold', 'alertSettings', 'paused', 'forceCheck'];
    fields.forEach(f => {
      if (data[f] !== undefined) {
        db.streams[sIdx][f] = data[f];
      }
    });

    saveDB();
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

    db.streams.splice(sIdx, 1);
    saveDB();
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
    res.json({ success: true, id: newContact.id });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.delete("/api/contacts/:id", authenticateToken, async (req: any, res) => {
  const { id } = req.params;
  try {
    const cIdx = db.contacts.findIndex(c => c.id.toString() === id.toString() && c.userId.toString() === req.user.id.toString());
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

// WhatsApp Web API
app.get("/api/logs", authenticateToken, async (req, res) => {
  res.json(db.logs);
});

app.get("/api/whatsapp/status", authenticateToken, isAdmin, (req, res) => {
  res.json({ status: wwbStatus, hasQr: !!wwbQrCode, qr: wwbQrCode });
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
    wwbStatus = "disconnected";
    wwbQrCode = null;
  }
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

// Vite middleware setup
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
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
  });
}

startServer();
