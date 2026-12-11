import React, { useState, useEffect, useRef, useMemo } from "react";
import { 
  Radio, 
  Plus, 
  Trash2, 
  Activity, 
  AlertTriangle, 
  CheckCircle2, 
  Clock, 
  Volume2, 
  VolumeX,
  List,
  Bell,
  BellOff,
  Pause,
  Play,
  Sun,
  Moon,
  ChevronDown,
  ChevronUp,
  Info,
  BarChart3,
  Cpu,
  Zap,
  Layers,
  LogOut,
  Users,
  Shield,
  Key,
  Mail,
  User,
  Phone,
  LayoutDashboard,
  BellRing,
  MoreVertical,
  Edit2,
  X,
  UserPlus,
  MessageSquare,
  Settings,
  Tv,
  MonitorOff,
  Download,
  Upload,
  FileJson,
  Search,
  Maximize2
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { cn } from "./lib/utils";
import { format } from "date-fns";
import axios from "axios";
import { APP_BASE_PATH } from "../basePath";

axios.defaults.baseURL = APP_BASE_PATH;
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  Tooltip as ChartTooltip,
  ResponsiveContainer
} from 'recharts';

// Removed Firebase imports

const APP_VERSION = import.meta.env.VITE_APP_VERSION || "1.0.0";

interface AppUser {
  id: string;
  email: string;
  role: "admin" | "user";
  monitorLimit: number;
}

interface NotificationContact {
  id: string;
  userId: string;
  name: string;
  email: string;
  pushoverKey: string;
  whatsappNumber: string;
}

interface AlertSettings {
  pushover?: { contactIds: string[]; enabled: boolean };
  email?: { contactIds: string[]; enabled: boolean };
  whatsapp?: { contactIds: string[]; enabled: boolean };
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

interface Stream {
  id: string;
  userId: string;
  name: string;
  url: string;
  interval: number;
  sampleDuration?: number;
  volumeThreshold?: number;
  blackScreenDetection?: boolean;
  blackThreshold?: number;
  status: "online" | "silent" | "black" | "offline" | "checking" | "error" | "paused";
  lastChecked?: string;
  lastError?: string;
  lastVolume?: number;
  lastLeftVolume?: number;
  lastRightVolume?: number;
  lastBlackPercent?: number | null;
  hasVideo?: boolean;
  volumeHistory?: { timestamp: string; volume: number; leftVolume?: number; rightVolume?: number; blackPercent?: number }[];
  metadata?: {
    codec?: string;
    bitrate?: string;
    format?: string;
    sampleRate?: string;
    channels?: number;
    videoCodec?: string;
    resolution?: string;
  };
  alertSettings: AlertSettings;
  lastAlertSent?: string;
  paused?: boolean;
  failureCount?: number;
  failureThreshold?: number;
  forceCheck?: boolean;
}

export default function App() {
  const [token, setToken] = useState<string | null>(localStorage.getItem("token"));
  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  
  const [streams, setStreams] = useState<Stream[]>([]);
  const [contacts, setContacts] = useState<NotificationContact[]>([]);
  const [allUsers, setAllUsers] = useState<AppUser[]>([]);
  
  const [isAdding, setIsAdding] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isUserMgmtOpen, setIsUserMgmtOpen] = useState(false);
  const [isContactsOpen, setIsContactsOpen] = useState(false);
  const [isLogsOpen, setIsLogsOpen] = useState(false);
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [editingStream, setEditingStream] = useState<Stream | null>(null);
  
  // WhatsApp Web State
  const [wwbStatus, setWwbStatus] = useState<any>({ status: 'disconnected', hasQr: false, qr: null });
  const [isWwbLoading, setIsWwbLoading] = useState(false);
  const [activeLogs, setActiveLogs] = useState<any[]>([]);
  const [isEventLogExpanded, setIsEventLogExpanded] = useState(true);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('theme');
      if (saved === 'light' || saved === 'dark') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'dark';
  });

  const api = useMemo(() => {
    return axios.create({
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
  }, [token]);

  useEffect(() => {
    let interval: any;
    if (isSettingsOpen || isLogsOpen) {
      const fetchData = async () => {
        try {
          if (isSettingsOpen) {
            const res = await axios.get("/api/whatsapp/status", {
              headers: { Authorization: `Bearer ${token}` }
            });
            setWwbStatus(res.data);
          }
          if (isLogsOpen) {
            const res = await api.get("/api/logs");
            if (Array.isArray(res.data)) {
              setActiveLogs(res.data);
            }
          }
        } catch (e) {}
      };
      fetchData();
      interval = setInterval(fetchData, 3000);
    }
    return () => clearInterval(interval);
  }, [isSettingsOpen, isLogsOpen, token, api]);

  const handleWwbInit = async () => {
    setIsWwbLoading(true);
    try {
      await axios.post("/api/whatsapp/init", {}, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const res = await axios.get("/api/whatsapp/status", {
        headers: { Authorization: `Bearer ${token}` }
      });
      setWwbStatus(res.data);
    } catch (e) {}
    setIsWwbLoading(false);
  };

  const handleWwbLogout = async () => {
    try {
      await axios.post("/api/whatsapp/logout", {}, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setWwbStatus({ status: 'disconnected', hasQr: false, qr: null, loadingPercent: null });
    } catch (e) {}
  };

  const [expandedStream, setExpandedStream] = useState<string | null>(null);
  const [streamToDelete, setStreamToDelete] = useState<string | null>(null);

  // Auth Initialization
  useEffect(() => {
    if (!token) {
      setAuthLoading(false);
      return;
    }
    api.get("/api/auth/me")
      .then(res => {
        if (res.data && typeof res.data === "object" && res.data.id) {
          setAppUser(res.data);
        } else {
          throw new Error("Invalid user payload");
        }
      })
      .catch(() => {
        setToken(null);
        localStorage.removeItem("token");
      })
      .finally(() => setAuthLoading(false));
  }, [token, api]);

  // Data Polling
  useEffect(() => {
    if (!appUser) return;

    const fetchData = async () => {
      try {
        const [streamsRes, contactsRes, logsRes] = await Promise.all([
          api.get("/api/streams"),
          api.get("/api/contacts"),
          api.get("/api/logs")
        ]);
        if (Array.isArray(streamsRes.data)) setStreams(streamsRes.data);
        if (Array.isArray(contactsRes.data)) setContacts(contactsRes.data);
        if (Array.isArray(logsRes.data)) setActiveLogs(logsRes.data);

        if (appUser.role === "admin") {
          const usersRes = await api.get("/api/admin/users");
          if (Array.isArray(usersRes.data)) setAllUsers(usersRes.data);
          const settingsRes = await api.get("/api/settings");
          if (settingsRes.data && typeof settingsRes.data === "object" && !Array.isArray(settingsRes.data)) {
            setSettings(settingsRes.data);
          }
        }
      } catch (error) {
        console.error("Polling error:", error);
      }
    };

    fetchData(); // Initial load
    const interval = setInterval(fetchData, 5000); // Poll every 5s
    return () => clearInterval(interval);
  }, [appUser, api]);

  const handleClearLogs = async () => {
    try {
      await api.delete("/api/logs");
      setActiveLogs([]);
    } catch (error) {
      console.error("Clear logs error:", error);
    }
  };

  const openEdit = (stream: Stream) => {
    setIsAdding(false);
    setEditingStream(stream);
  };

  const openAdd = () => {
    setEditingStream(null);
    setIsAdding(true);
  };

  const handleAddUser = async (data: any) => {
    try {
      await api.post("/api/admin/users", data);
      setIsUserMgmtOpen(false);
    } catch (error: any) {
      alert("Error adding user: " + (error.response?.data?.error || error.message));
    }
  };

  const handleSaveSettings = async (newSettings: GlobalSettings) => {
    try {
      await api.post("/api/settings", newSettings);
      setSettings(newSettings);
      setIsSettingsOpen(false);
    } catch (error: any) {
      alert("Error saving settings: " + (error.response?.data?.error || error.message));
    }
  };

  const handleExportBackup = async () => {
    const res = await api.get("/api/backup/export");
    const json = JSON.stringify(res.data, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `rto-monitor-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return res.data;
  };

  const handleImportBackup = async (
    payload: any,
    options: { mode: "merge" | "replace"; includeSettings: boolean; includeContacts: boolean; includeStreams: boolean }
  ) => {
    const res = await api.post("/api/backup/import", {
      ...payload,
      mode: options.mode,
      includeSettings: options.includeSettings,
      includeContacts: options.includeContacts,
      includeStreams: options.includeStreams,
    });

    const [streamsRes, contactsRes] = await Promise.all([
      api.get("/api/streams"),
      api.get("/api/contacts"),
    ]);
    if (Array.isArray(streamsRes.data)) setStreams(streamsRes.data);
    if (Array.isArray(contactsRes.data)) setContacts(contactsRes.data);

    if (appUser?.role === "admin") {
      const settingsRes = await api.get("/api/settings");
      if (settingsRes.data && typeof settingsRes.data === "object" && !Array.isArray(settingsRes.data)) {
        setSettings(settingsRes.data);
      }
    }
    return res.data;
  };

  const handleAddContact = async (data: Omit<NotificationContact, 'id' | 'userId'>) => {
    try {
      const res = await api.post("/api/contacts", data);
      if (res.data?.contact) {
        setContacts(prev => [...prev, res.data.contact]);
      } else {
        const contactsRes = await api.get("/api/contacts");
        if (Array.isArray(contactsRes.data)) setContacts(contactsRes.data);
      }
    } catch (error) {
      console.error("Error adding contact:", error);
    }
  };

  const handleUpdateContact = async (id: string, data: Omit<NotificationContact, 'id' | 'userId'>) => {
    try {
      const res = await api.put(`/api/contacts/${id}`, data);
      if (res.data?.contact) {
        setContacts(prev => prev.map(c => c.id === id ? res.data.contact : c));
      } else {
        const contactsRes = await api.get("/api/contacts");
        if (Array.isArray(contactsRes.data)) setContacts(contactsRes.data);
      }
    } catch (error) {
      console.error("Error updating contact:", error);
    }
  };

  const handleDeleteContact = async (id: string) => {
    try {
      await api.delete(`/api/contacts/${id}`);
      setContacts(prev => prev.filter(c => c.id !== id));
    } catch (error) {
      console.error("Error deleting contact:", error);
    }
  };

  const [alarmEnabled, setAlarmEnabled] = useState(true);
  const [activePlayer, setActivePlayer] = useState<string | null>(null);
  
  const audioRef = useRef<HTMLAudioElement>(null);
  const streamPlayerRef = useRef<HTMLAudioElement>(null);

  const [settings, setSettings] = useState<GlobalSettings>({
    ffmpegPath: "ffmpeg",
    ffprobePath: "ffprobe",
  });

  useEffect(() => {
    const root = window.document.documentElement;
    const body = window.document.body;
    if (theme === 'dark') {
      root.classList.add('dark');
      body.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      body.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
    localStorage.setItem('theme', theme);
  }, [theme]);

  // Alarm Logic — ignore paused streams
  useEffect(() => {
    const hasIssue = streams.some(
      s => !s.paused && (s.status === "offline" || s.status === "silent" || s.status === "black" || s.status === "error")
    );
    if (hasIssue && alarmEnabled) {
      if (audioRef.current) {
        audioRef.current.play().catch(e => console.log("Audio play blocked", e));
      }
    } else {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
    }
  }, [streams, alarmEnabled]);

  const handleAddStream = async (data: any) => {
    if (!appUser) return;
    try {
      await api.post("/api/streams", data);
      setIsAdding(false);
      const streamsRes = await api.get("/api/streams");
      if (Array.isArray(streamsRes.data)) setStreams(streamsRes.data);
    } catch (e) {
      console.error("Add stream error:", e);
    }
  };

  const handleUpdateStream = async (data: any) => {
    if (!editingStream) return;
    try {
      await api.put(`/api/streams/${editingStream.id}`, data);
      setEditingStream(null);
      const streamsRes = await api.get("/api/streams");
      if (Array.isArray(streamsRes.data)) setStreams(streamsRes.data);
    } catch (e) {
      console.error("Update stream error:", e);
    }
  };

  const handleDeleteStream = async (id: string) => {
    try {
      await api.delete(`/api/streams/${id}`);
      setStreamToDelete(null);
      setStreams(prev => prev.filter(s => s.id !== id));
    } catch (e) {
      console.error("Delete stream error:", e);
    }
  };

  const handleCheckNow = async (id: string) => {
    try {
      setStreams(prev => prev.map(s => s.id === id ? { ...s, status: "checking" } : s));
      await api.put(`/api/streams/${id}`, { forceCheck: Date.now(), status: "checking" });
    } catch (e) {
      console.error("Force check error:", e);
    }
  };

  const handleTogglePause = async (id: string, currentPaused: boolean) => {
    try {
      const nextPaused = !currentPaused;
      setStreams(prev => prev.map(s => s.id === id ? { ...s, paused: nextPaused } : s));
      await api.put(`/api/streams/${id}`, { paused: nextPaused });
    } catch (e) {
      console.error("Toggle pause error:", e);
    }
  };

  const handleTogglePauseAll = async (pause: boolean) => {
    try {
      setStreams(prev => prev.map(s => ({ ...s, paused: pause })));
      await api.put("/api/streams/bulk/pause", { paused: pause });
    } catch (e) {
      console.error("Pause all error:", e);
    }
  };

  const toggleListen = (stream: Stream) => {
    if (activePlayer === stream.id) {
      setActivePlayer(null);
      if (streamPlayerRef.current) {
        streamPlayerRef.current.pause();
        streamPlayerRef.current.src = "";
      }
    } else {
      setActivePlayer(stream.id);
      if (streamPlayerRef.current) {
        streamPlayerRef.current.src = stream.url;
        streamPlayerRef.current.play().catch(e => console.error("Stream playback failed", e));
      }
    }
  };

  const getStatusColor = (status: Stream["status"]) => {
    switch (status) {
      case "online": return "text-emerald-500 bg-emerald-500/10 border-emerald-500/20 shadow-emerald-500/5";
      case "silent": return "text-amber-500 bg-amber-500/10 border-amber-500/20 shadow-amber-500/5";
      case "black": return "text-purple-500 bg-purple-500/10 border-purple-500/20 shadow-purple-500/5";
      case "offline": return "text-rose-500 bg-rose-500/10 border-rose-500/20 shadow-rose-500/5";
      case "checking": return "text-blue-500 bg-blue-500/10 border-blue-500/20";
      case "paused": return "text-slate-400 bg-slate-400/10 border-slate-400/20";
      default: return "text-slate-500 bg-slate-500/10 border-slate-500/20";
    }
  };

  const getStatusIcon = (status: Stream["status"]) => {
    switch (status) {
      case "online": return <CheckCircle2 className="w-4 h-4" />;
      case "silent": return <VolumeX className="w-4 h-4" />;
      case "black": return <MonitorOff className="w-4 h-4" />;
      case "offline": return <AlertTriangle className="w-4 h-4" />;
      case "checking": return <Clock className="w-4 h-4 animate-spin" />;
      case "paused": return <Pause className="w-4 h-4" />;
      default: return <Activity className="w-4 h-4" />;
    }
  };

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError("");
    try {
      const res = await axios.post("/api/auth/login", { email: loginEmail, password: loginPassword });
      const { token, user } = res.data;
      localStorage.setItem("token", token);
      setToken(token);
      setAppUser(user);
    } catch (err: any) {
      console.error("Login Error:", err);
      setLoginError("Invalid email or password. " + (err.response?.data?.error || err.message || ""));
    } finally {
      setLoginLoading(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0a0a0a] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-blue-600 flex items-center justify-center animate-bounce shadow-lg shadow-blue-500/20">
            <Radio className="text-white w-6 h-6" />
          </div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 animate-pulse tracking-widest uppercase">Initializing System...</p>
        </div>
      </div>
    );
  }

  if (!appUser) {
    return (
      <Login 
        onLogin={handleLogin}
        loading={loginLoading}
        error={loginError}
        setError={setLoginError}
        email={loginEmail}
        setEmail={setLoginEmail}
        password={loginPassword}
        setPassword={setLoginPassword}
      />
    );
  }

  return (
    <div className={cn(theme, "min-h-screen bg-slate-50 dark:bg-[#0a0a0a] text-slate-900 dark:text-slate-300 font-sans selection:bg-blue-500/30 transition-colors duration-300")}>
      {/* Alarm Audio */}
      <audio ref={audioRef} loop src="https://assets.mixkit.co/active_storage/sfx/2568/2568-preview.mp3" />
      <audio ref={streamPlayerRef} />
      
      {/* Header */}
      <header className="border-b border-slate-200 dark:border-white/5 bg-white/80 dark:bg-black/50 backdrop-blur-xl sticky top-0 z-50 transition-colors">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center shadow-lg shadow-blue-900/20">
              <Radio className="text-white w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold text-slate-900 dark:text-white tracking-tight">RTO Stream Monitor</h1>
                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-white/10">
                  v{APP_VERSION}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className={cn(
                  "text-[9px] px-1.5 py-0.5 rounded font-bold tracking-tight uppercase",
                  appUser.role === 'admin' ? "bg-amber-500/10 text-amber-500 border border-amber-500/20" : "bg-blue-500/10 text-blue-500 border border-blue-500/20"
                )}>
                  {appUser.role}
                </span>
                <p className="text-[10px] text-slate-500 truncate max-w-[150px]">{appUser.email}</p>
              </div>
            </div>
          </div>
 
          <div className="flex items-center gap-3">
            <div className="hidden md:flex items-center gap-1 mr-4">
              <button 
                onClick={() => handleTogglePauseAll(!streams.every(s => s.paused))}
                className={cn(
                  "p-2 rounded-lg border transition-all duration-200",
                  streams.every(s => s.paused) && streams.length > 0 ? "bg-amber-500/10 border-amber-500/20 text-amber-500" : "bg-slate-200 dark:bg-slate-800/50 border-slate-300 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-300 dark:hover:bg-slate-800"
                )}
                title={streams.every(s => s.paused) && streams.length > 0 ? "Resume All" : "Pause All"}
              >
                {streams.every(s => s.paused) && streams.length > 0 ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
              <button 
                onClick={() => setAlarmEnabled(!alarmEnabled)}
                className={cn(
                  "p-2 rounded-lg border transition-all duration-200",
                  alarmEnabled ? "bg-rose-500/10 border-rose-500/20 text-rose-500" : "bg-slate-200 dark:bg-slate-800/50 border-slate-300 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-300 dark:hover:bg-slate-800"
                )}
              >
                {alarmEnabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button 
                onClick={() => setTheme(prev => prev === 'dark' ? 'light' : 'dark')}
                className="p-2 rounded-lg border bg-slate-200 dark:bg-slate-800/50 border-slate-300 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all flex items-center justify-center min-w-[40px]"
                title={theme === 'dark' ? "Açık Tema" : "Koyu Tema"}
              >
                <AnimatePresence mode="wait">
                  <motion.div
                    key={theme}
                    initial={{ opacity: 0, rotate: -90, scale: 0.5 }}
                    animate={{ opacity: 1, rotate: 0, scale: 1 }}
                    exit={{ opacity: 0, rotate: 90, scale: 0.5 }}
                    transition={{ duration: 0.2 }}
                  >
                    {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  </motion.div>
                </AnimatePresence>
              </button>

              {appUser.role === 'admin' && (
                <>
                  <button 
                    onClick={() => setIsUserMgmtOpen(true)}
                    className="p-2 rounded-lg border bg-slate-200 dark:bg-slate-800/50 border-slate-300 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all"
                    title="User Management"
                  >
                    <Users className="w-4 h-4" />
                  </button>
                  <button 
                    onClick={() => setIsSettingsOpen(true)}
                    className="p-2 rounded-lg border bg-slate-200 dark:bg-slate-800/50 border-slate-300 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all"
                    title="System Settings"
                  >
                    <Settings className="w-4 h-4" />
                  </button>
                </>
              )}

              <button 
                onClick={() => setIsContactsOpen(true)}
                className="p-2 rounded-lg border bg-slate-200 dark:bg-slate-800/50 border-slate-300 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all"
                title="Notification Accounts"
              >
                <BellRing className="w-4 h-4" />
              </button>

              <button 
                onClick={() => setIsBackupOpen(true)}
                className="p-2 rounded-lg border bg-slate-200 dark:bg-slate-800/50 border-slate-300 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all"
                title="Export / Import Settings"
              >
                <Download className="w-4 h-4" />
              </button>

              <button 
                onClick={() => setIsLogsOpen(true)}
                className="relative p-2 rounded-lg border bg-slate-200 dark:bg-slate-800/50 border-slate-300 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all"
                title="Event Log"
              >
                <List className="w-4 h-4" />
                {activeLogs.length > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white text-[9px] font-bold flex items-center justify-center">
                    {activeLogs.length > 99 ? "99+" : activeLogs.length}
                  </span>
                )}
              </button>

              <button 
                onClick={() => {
                  setToken(null);
                  localStorage.removeItem("token");
                  setAppUser(null);
                }}
                className="p-2 rounded-lg border bg-slate-200 dark:bg-slate-800/50 border-slate-300 dark:border-white/5 text-rose-600 dark:text-rose-500 hover:bg-rose-500/10 transition-all ml-1"
                title="Log Out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8">
        {/* Main Dashboard Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-3">
              <LayoutDashboard className="w-7 h-7 text-blue-600" />
              Stream Dashboard
            </h2>
            <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">
              Monitoring {streams.length} of {appUser.monitorLimit} allocated streams
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {streams.length > 0 && (() => {
              const allPaused = streams.every(s => s.paused);
              return (
                <button
                  type="button"
                  onClick={() => handleTogglePauseAll(!allPaused)}
                  className={cn(
                    "flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border transition-all active:scale-95",
                    allPaused
                      ? "bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                      : "bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/30 text-amber-600 dark:text-amber-400"
                  )}
                >
                  {allPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                  {allPaused ? "Resume All Monitors" : "Pause All Monitors"}
                </button>
              );
            })()}
            <button 
              onClick={openAdd}
              disabled={streams.length >= appUser.monitorLimit && appUser.role !== 'admin'}
              className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:hover:bg-blue-600 text-white px-6 py-2.5 rounded-xl text-sm font-semibold transition-all shadow-lg shadow-blue-500/20 active:scale-95"
            >
              <Plus className="w-4 h-4" />
              Add New Stream
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <AnimatePresence mode="popLayout">
            {streams.map((stream) => (
              <StreamCard 
                key={stream.id} 
                stream={stream} 
                onEdit={() => openEdit(stream)}
                onDelete={() => setStreamToDelete(stream.id)}
                onCheck={() => handleCheckNow(stream.id)}
                onPause={() => handleTogglePause(stream.id, !!stream.paused)}
                onListen={() => toggleListen(stream)}
                isActivePlayer={activePlayer === stream.id}
                isExpanded={expandedStream === stream.id}
                onToggleExpand={() => setExpandedStream(expandedStream === stream.id ? null : stream.id)}
                appUser={appUser}
                theme={theme}
              />
            ))}
          </AnimatePresence>

          {streams.length === 0 && (
            <div className="py-24 text-center bg-white/30 dark:bg-white/5 border border-dashed border-slate-300 dark:border-white/10 rounded-[2.5rem] backdrop-blur-sm">
              <div className="w-16 h-16 rounded-full bg-slate-200 dark:bg-white/5 flex items-center justify-center mx-auto mb-6">
                <Radio className="w-8 h-8 text-slate-400 dark:text-slate-600" />
              </div>
              <h3 className="text-slate-900 dark:text-white font-semibold text-lg">No Active Monitors</h3>
              <p className="text-slate-500 dark:text-slate-400 text-sm max-w-xs mx-auto mt-2">
                Start by adding a stream URL to begin real-time monitoring and silence detection.
              </p>
              <button 
                onClick={openAdd}
                className="mt-6 text-blue-600 dark:text-blue-500 text-sm font-bold hover:underline underline-offset-4"
              >
                Add your first stream now
              </button>
            </div>
          )}
        </div>

        <EventLogPanel
          logs={activeLogs}
          isExpanded={isEventLogExpanded}
          onToggleExpand={() => setIsEventLogExpanded(prev => !prev)}
          onOpenModal={() => setIsLogsOpen(true)}
          isAdmin={appUser.role === 'admin'}
          onClear={handleClearLogs}
        />
      </main>

      {/* Modals & Dialogs */}
      <AnimatePresence>
        {isAdding && <StreamDialog key="add-monitor-dialog" onClose={() => setIsAdding(false)} onSave={handleAddStream} contacts={contacts} />}
        {editingStream && <StreamDialog key={`edit-monitor-${editingStream.id}`} stream={editingStream} onClose={() => setEditingStream(null)} onSave={handleUpdateStream} contacts={contacts} />}
        {streamToDelete && <DeleteConfirm key="delete-confirm-dialog" id={streamToDelete} onClose={() => setStreamToDelete(null)} onConfirm={handleDeleteStream} />}
        {isUserMgmtOpen && <UserMgmtDialog key="user-mgmt-dialog" onClose={() => setIsUserMgmtOpen(false)} onSave={handleAddUser} />}
        {isContactsOpen && (
          <ContactsDialog
            key="contacts-mgmt-dialog"
            onClose={() => setIsContactsOpen(false)}
            contacts={contacts}
            onAdd={handleAddContact}
            onUpdate={handleUpdateContact}
            onDelete={handleDeleteContact}
            onOpenBackup={() => {
              setIsContactsOpen(false);
              setIsBackupOpen(true);
            }}
          />
        )}
        {isBackupOpen && (
          <BackupDialog
            key="backup-restore-dialog"
            onClose={() => setIsBackupOpen(false)}
            isAdmin={appUser.role === 'admin'}
            streamsCount={streams.length}
            contactsCount={contacts.length}
            onExport={handleExportBackup}
            onImport={handleImportBackup}
          />
        )}
        {isLogsOpen && (
          <LogsDialog
            key="system-logs-dialog"
            onClose={() => setIsLogsOpen(false)}
            logs={activeLogs}
            isAdmin={appUser.role === 'admin'}
            onClear={handleClearLogs}
          />
        )}
        {isSettingsOpen && (
          <SettingsModal 
            key="global-settings-modal"
            settings={settings} 
            onClose={() => setIsSettingsOpen(false)} 
            onSave={handleSaveSettings}
            wwbStatus={wwbStatus}
            handleWwbInit={handleWwbInit}
            handleWwbLogout={handleWwbLogout}
            isWwbLoading={isWwbLoading}
            streamsCount={streams.length}
            contactsCount={contacts.length}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// --- Components ---

function StreamCard({ 
  stream, 
  onEdit, 
  onDelete, 
  onCheck, 
  onPause, 
  onListen, 
  isActivePlayer,
  isExpanded,
  onToggleExpand,
  appUser,
  theme
}: { 
  stream: Stream; 
  onEdit: () => void; 
  onDelete: () => void; 
  onCheck: () => void; 
  onPause: () => void;
  onListen: () => void;
  isActivePlayer: boolean;
  isExpanded: boolean;
  onToggleExpand: () => void;
  appUser: AppUser;
  theme: "light" | "dark";
  key?: React.Key;
}) {
  const getStatusColor = (status: Stream["status"]) => {
    switch (status) {
      case "online": return "text-emerald-500 bg-emerald-500/10 border-emerald-500/20 shadow-emerald-500/5";
      case "silent": return "text-amber-500 bg-amber-500/10 border-amber-500/20 shadow-amber-500/5";
      case "black": return "text-purple-500 bg-purple-500/10 border-purple-500/20 shadow-purple-500/5";
      case "offline": return "text-rose-500 bg-rose-500/10 border-rose-500/20 shadow-rose-500/5";
      case "checking": return "text-blue-500 bg-blue-500/10 border-blue-500/20";
      case "paused": return "text-slate-400 bg-slate-400/10 border-slate-400/20";
      default: return "text-slate-500 bg-slate-500/10 border-slate-500/20";
    }
  };

  const getStatusIcon = (status: Stream["status"]) => {
    switch (status) {
      case "online": return <CheckCircle2 className="w-4 h-4" />;
      case "silent": return <VolumeX className="w-4 h-4" />;
      case "black": return <MonitorOff className="w-4 h-4" />;
      case "offline": return <AlertTriangle className="w-4 h-4" />;
      case "checking": return <Clock className="w-4 h-4 animate-spin" />;
      case "paused": return <Pause className="w-4 h-4" />;
      default: return <Activity className="w-4 h-4" />;
    }
  };

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  const channelHistory = useMemo(() => {
    return (stream.volumeHistory || []).slice(-100).map((p) => ({
      ...p,
      leftVolume: p.leftVolume ?? p.volume,
      rightVolume: p.rightVolume ?? p.volume,
    }));
  }, [stream.volumeHistory]);

  return (
    <motion.div 
      layout
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.98 }}
      className={cn(
        "bg-white dark:bg-[#111] border border-slate-200 dark:border-white/5 rounded-3xl transition-all shadow-sm hover:shadow-xl hover:shadow-blue-500/5 group relative",
        menuOpen ? "z-30" : "z-10"
      )}
    >
      <div className="p-5 flex flex-col md:flex-row items-start md:items-center gap-6">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 mb-1">
            <h3 className="font-bold text-slate-900 dark:text-white truncate">{stream.name}</h3>
            <span className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border",
              getStatusColor(stream.status)
            )}>
              {getStatusIcon(stream.status)}
              {stream.status === "black" ? "BLACK SCREEN" : stream.status}
            </span>
            {stream.paused && (
              <span className="bg-slate-500/10 text-slate-500 border border-slate-500/20 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                <Pause className="w-3 h-3" />
                Paused
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mb-1 flex items-center gap-2">
            {stream.hasVideo ? <Tv className="w-3 h-3 shrink-0 text-indigo-500" /> : <Radio className="w-3 h-3 shrink-0" />}
            {stream.url}
          </p>
          <div className="flex flex-wrap items-center gap-4 mt-2">
            <div className="flex items-center gap-1.5 text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-widest">
              <Clock className="w-3 h-3" />
              {stream.lastChecked ? format(new Date(stream.lastChecked), "HH:mm:ss") : "N/A"}
            </div>
            {(stream.lastLeftVolume !== undefined && stream.lastRightVolume !== undefined) ? (
              <div className="flex items-center gap-2 text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-widest">
                <Volume2 className="w-3 h-3" />
                <span className="text-blue-500">L {stream.lastLeftVolume.toFixed(1)}</span>
                <span className="opacity-40">/</span>
                <span className="text-emerald-500">R {stream.lastRightVolume.toFixed(1)} dB</span>
              </div>
            ) : stream.lastVolume !== undefined && (
              <div className="flex items-center gap-1.5 text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-widest">
                <Volume2 className="w-3 h-3" />
                {stream.lastVolume.toFixed(1)} dB
              </div>
            )}
            {stream.hasVideo && stream.lastBlackPercent !== undefined && stream.lastBlackPercent !== null && (
              <div className={cn(
                "flex items-center gap-1.5 text-[10px] uppercase font-bold tracking-widest",
                stream.lastBlackPercent >= (stream.blackThreshold ?? 90) ? "text-purple-500" : "text-slate-400 dark:text-slate-500"
              )}>
                <MonitorOff className="w-3 h-3" />
                Black: {stream.lastBlackPercent.toFixed(0)}%
              </div>
            )}
          </div>
        </div>

        {/* Mini Sparkline Graph */}
        <div className="hidden lg:block w-32 h-10 shrink-0 opacity-60 group-hover:opacity-100 transition-opacity">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={channelHistory.slice(-20)}>
              <Area 
                type="monotone" 
                dataKey="leftVolume" 
                stroke="#3b82f6" 
                fill="#3b82f6" 
                fillOpacity={0.08} 
                strokeWidth={1.5}
                isAnimationActive={false}
              />
              <Area 
                type="monotone" 
                dataKey="rightVolume" 
                stroke="#10b981" 
                fill="#10b981" 
                fillOpacity={0.08} 
                strokeWidth={1.5}
                isAnimationActive={false}
              />
              <YAxis domain={[-100, 0]} hide />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto shrink-0">
          <button 
            onClick={onListen}
            className={cn(
              "flex-1 md:flex-none p-2.5 rounded-2xl border transition-all flex items-center justify-center gap-2",
              isActivePlayer 
                ? "bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-500/20" 
                : "bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
            )}
            title={isActivePlayer ? "Mute" : "Listen"}
          >
            {isActivePlayer ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span className="text-[10px] font-bold uppercase md:hidden tracking-wider">{isActivePlayer ? "Muting" : "Listen"}</span>
          </button>
          
          <button 
            onClick={onCheck}
            disabled={stream.status === 'checking' || stream.paused}
            className="flex-1 md:flex-none p-2.5 rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-500 transition-all disabled:opacity-30 flex items-center justify-center gap-2"
            title="Check Now"
          >
            <Zap className={cn("w-4 h-4", stream.status === 'checking' && "animate-pulse")} />
            <span className="text-[10px] font-bold uppercase md:hidden tracking-wider">Check</span>
          </button>

          <div className="h-8 w-px bg-slate-200 dark:bg-white/10 mx-1 hidden md:block" />

          <button 
            onClick={onToggleExpand}
            className="p-2.5 rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/5 text-slate-600 dark:text-slate-400 transition-all flex items-center justify-center"
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          <div className="relative" ref={menuRef}>
            <button 
              type="button"
              onClick={() => setMenuOpen(prev => !prev)}
              className={cn(
                "p-2.5 rounded-2xl border transition-all flex items-center justify-center",
                menuOpen
                  ? "bg-blue-600 border-blue-600 text-white"
                  : "bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              )}
              title="Monitor Options"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -4 }}
                  transition={{ duration: 0.12 }}
                  className="absolute right-0 top-full mt-2 w-48 bg-white dark:bg-[#161616] border border-slate-200 dark:border-white/10 rounded-2xl shadow-2xl overflow-hidden z-50"
                >
                  <button 
                    type="button"
                    onClick={() => { setMenuOpen(false); onEdit(); }}
                    className="w-full px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:bg-blue-600 hover:text-white flex items-center gap-3 transition-colors"
                  >
                    <Edit2 className="w-3.5 h-3.5" /> Edit Monitor
                  </button>
                  <button 
                    type="button"
                    onClick={() => { setMenuOpen(false); onPause(); }}
                    className="w-full px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5 flex items-center gap-3 transition-colors"
                  >
                    {stream.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    {stream.paused ? "Resume Monitor" : "Pause Monitor"}
                  </button>
                  <button 
                    type="button"
                    onClick={() => { setMenuOpen(false); onDelete(); }}
                    className="w-full px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-rose-600 hover:bg-rose-500/10 flex items-center gap-3 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {isExpanded && (
          <motion.div 
            initial={{ height: 0 }}
            animate={{ height: "auto" }}
            exit={{ height: 0 }}
            className="overflow-hidden rounded-b-3xl border-t border-slate-100 dark:border-white/5 bg-slate-50/50 dark:bg-white/[0.02]"
          >
            <div className="p-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <div className="space-y-6">
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h4 className="text-[10px] font-bold uppercase tracking-[0.2em] text-blue-600 dark:text-blue-500 flex items-center gap-2">
                        <BarChart3 className="w-3 h-3" />
                        Volume History (Last 100)
                      </h4>
                      <span className="text-[9px] font-bold uppercase tracking-widest text-slate-400 font-mono">
                        Thres: {stream.volumeThreshold || -50}dB
                      </span>
                    </div>

                    <div className="space-y-3">
                      {/* Left Channel Chart */}
                      <div className="h-36 w-full bg-white dark:bg-black/20 border border-slate-100 dark:border-white/5 rounded-2xl p-4 shadow-inner relative overflow-hidden">
                        <div className="flex items-center justify-between mb-1 px-1">
                          <div className="flex items-center gap-2">
                            <div className="w-2 h-2 rounded-full bg-blue-500" />
                            <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                              Left Channel (L)
                            </span>
                          </div>
                          <span className="text-[10px] font-bold font-mono text-blue-600 dark:text-blue-400">
                            {(stream.lastLeftVolume ?? stream.lastVolume) !== undefined
                              ? `${(stream.lastLeftVolume ?? stream.lastVolume)!.toFixed(1)} dB`
                              : "N/A"}
                          </span>
                        </div>
                        <div className="h-24 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={channelHistory} margin={{ top: 6, right: 6, left: -4, bottom: 0 }}>
                              <defs>
                                <linearGradient id={`colorLeft-${stream.id}`} x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.25} />
                                  <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={theme === 'dark' ? 'rgba(255,255,255,0.05)' : '#f1f5f9'} />
                              <XAxis dataKey="timestamp" hide />
                              <YAxis
                                domain={[-100, 0]}
                                tick={{ fontSize: 9, fill: '#94a3b8', fontWeight: 600 }}
                                width={42}
                                axisLine={false}
                                tickLine={false}
                                tickFormatter={(v) => `${v}dB`}
                              />
                              <ReferenceLine y={stream.volumeThreshold || -50} stroke="#f43f5e" strokeDasharray="3 3" strokeOpacity={0.45} />
                              <ChartTooltip
                                content={({ active, payload }) => {
                                  if (active && payload && payload.length) {
                                    const pt = payload[0].payload;
                                    return (
                                      <div className="bg-white dark:bg-[#161616] border border-slate-200 dark:border-white/10 rounded-xl p-2.5 shadow-2xl backdrop-blur-md">
                                        <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500 mb-1">
                                          {format(new Date(pt.timestamp), "HH:mm:ss")}
                                        </p>
                                        <p className="text-xs font-bold text-blue-600 dark:text-blue-400">
                                          Left: {Number(pt.leftVolume).toFixed(1)} <span className="text-[10px] opacity-60">dB</span>
                                        </p>
                                      </div>
                                    );
                                  }
                                  return null;
                                }}
                              />
                              <Area
                                type="monotone"
                                dataKey="leftVolume"
                                stroke="#3b82f6"
                                strokeWidth={2}
                                fillOpacity={1}
                                fill={`url(#colorLeft-${stream.id})`}
                                isAnimationActive={false}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      {/* Right Channel Chart */}
                      <div className="h-36 w-full bg-white dark:bg-black/20 border border-slate-100 dark:border-white/5 rounded-2xl p-4 shadow-inner relative overflow-hidden">
                        <div className="flex items-center justify-between mb-1 px-1">
                          <div className="flex items-center gap-2">
                            <div className="w-2 h-2 rounded-full bg-emerald-500" />
                            <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                              Right Channel (R)
                            </span>
                          </div>
                          <span className="text-[10px] font-bold font-mono text-emerald-600 dark:text-emerald-400">
                            {(stream.lastRightVolume ?? stream.lastVolume) !== undefined
                              ? `${(stream.lastRightVolume ?? stream.lastVolume)!.toFixed(1)} dB`
                              : "N/A"}
                          </span>
                        </div>
                        <div className="h-24 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={channelHistory} margin={{ top: 6, right: 6, left: -4, bottom: 0 }}>
                              <defs>
                                <linearGradient id={`colorRight-${stream.id}`} x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                                  <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={theme === 'dark' ? 'rgba(255,255,255,0.05)' : '#f1f5f9'} />
                              <XAxis dataKey="timestamp" hide />
                              <YAxis
                                domain={[-100, 0]}
                                tick={{ fontSize: 9, fill: '#94a3b8', fontWeight: 600 }}
                                width={42}
                                axisLine={false}
                                tickLine={false}
                                tickFormatter={(v) => `${v}dB`}
                              />
                              <ReferenceLine y={stream.volumeThreshold || -50} stroke="#f43f5e" strokeDasharray="3 3" strokeOpacity={0.45} />
                              <ChartTooltip
                                content={({ active, payload }) => {
                                  if (active && payload && payload.length) {
                                    const pt = payload[0].payload;
                                    return (
                                      <div className="bg-white dark:bg-[#161616] border border-slate-200 dark:border-white/10 rounded-xl p-2.5 shadow-2xl backdrop-blur-md">
                                        <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500 mb-1">
                                          {format(new Date(pt.timestamp), "HH:mm:ss")}
                                        </p>
                                        <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                          Right: {Number(pt.rightVolume).toFixed(1)} <span className="text-[10px] opacity-60">dB</span>
                                        </p>
                                      </div>
                                    );
                                  }
                                  return null;
                                }}
                              />
                              <Area
                                type="monotone"
                                dataKey="rightVolume"
                                stroke="#10b981"
                                strokeWidth={2}
                                fillOpacity={1}
                                fill={`url(#colorRight-${stream.id})`}
                                isAnimationActive={false}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className={cn("grid gap-4", stream.hasVideo ? "grid-cols-3" : "grid-cols-2")}>
                    <div className="p-4 rounded-2xl bg-white dark:bg-black/20 border border-slate-100 dark:border-white/5">
                      <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 block mb-1">Interval</span>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{stream.interval}s</p>
                    </div>
                    <div className="p-4 rounded-2xl bg-white dark:bg-black/20 border border-slate-100 dark:border-white/5">
                      <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 block mb-1">Silence Thres.</span>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{stream.volumeThreshold || -50} dB</p>
                    </div>
                    {stream.hasVideo && (
                      <div className="p-4 rounded-2xl bg-white dark:bg-black/20 border border-slate-100 dark:border-white/5">
                        <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 block mb-1">Black Thres.</span>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          {stream.blackScreenDetection === false ? "Off" : `${stream.blackThreshold ?? 90}%`}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-6">
                  <div>
                    <h4 className="text-[10px] font-bold uppercase tracking-[0.2em] text-blue-600 dark:text-blue-500 mb-4 flex items-center gap-2">
                      <Info className="w-3 h-3" />
                      Stream Properties
                    </h4>
                    <div className="grid grid-cols-2 gap-3">
                      <PropertyItem label="Codec" value={stream.metadata?.codec} icon={<Cpu className="w-3 h-3" />} />
                      <PropertyItem label="Format" value={stream.metadata?.format} icon={<Layers className="w-3 h-3" />} />
                      <PropertyItem label="Bitrate" value={stream.metadata?.bitrate} icon={<Zap className="w-3 h-3" />} />
                      <PropertyItem label="Channels" value={stream.metadata?.channels?.toString()} icon={<Activity className="w-3 h-3" />} />
                      {stream.hasVideo && (
                        <>
                          <PropertyItem
                            label="Video"
                            value={[stream.metadata?.resolution, stream.metadata?.videoCodec].filter(Boolean).join(" • ") || "Detected"}
                            icon={<Tv className="w-3 h-3" />}
                          />
                          <PropertyItem
                            label="Black Level"
                            value={stream.lastBlackPercent !== undefined && stream.lastBlackPercent !== null ? `${stream.lastBlackPercent.toFixed(1)}%` : "Measuring..."}
                            icon={<MonitorOff className="w-3 h-3" />}
                          />
                        </>
                      )}
                    </div>
                  </div>

                  <div>
                    <h4 className="text-[10px] font-bold uppercase tracking-[0.2em] text-blue-600 dark:text-blue-500 mb-4 flex items-center gap-2">
                      <BellRing className="w-3 h-3" />
                      Alert Destinations
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      <AlertBadge enabled={stream.alertSettings.pushover?.enabled} count={stream.alertSettings.pushover?.contactIds?.length} label="Pushover" />
                      <AlertBadge enabled={stream.alertSettings.email?.enabled} count={stream.alertSettings.email?.contactIds?.length} label="Email" />
                      <AlertBadge enabled={stream.alertSettings.whatsapp?.enabled} count={stream.alertSettings.whatsapp?.contactIds?.length} label="WhatsApp" />
                    </div>
                    {stream.lastAlertSent && (
                      <p className="mt-3 text-[10px] text-rose-500 font-bold uppercase tracking-wider flex items-center gap-2">
                        <AlertTriangle className="w-3 h-3" />
                        Last Alert: {format(new Date(stream.lastAlertSent), "MMM dd, HH:mm")}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function PropertyItem({ label, value, icon }: { label: string; value?: string; icon: React.ReactNode }) {
  return (
    <div className="bg-white dark:bg-black/20 border border-slate-100 dark:border-white/5 rounded-2xl p-4 flex items-start gap-3">
      <div className="mt-1 text-slate-400 shrink-0">{icon}</div>
      <div>
        <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 block mb-0.5">{label}</span>
        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{value || "Detecting..."}</p>
      </div>
    </div>
  );
}

function AlertBadge({ enabled, count, label }: { enabled?: boolean; count?: number; label: string }) {
  if (!enabled) return null;
  return (
    <span className="px-3 py-1.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 text-[10px] font-bold uppercase tracking-wider flex items-center gap-2">
      <div className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
      {label} ({count || 0})
    </span>
  );
}

function StreamDialog({ stream, onClose, onSave, contacts }: { key?: React.Key; stream?: Stream; onClose: () => void; onSave: (data: any) => void; contacts: NotificationContact[] }) {
  const [formData, setFormData] = useState({
    name: stream?.name || "",
    url: stream?.url || "",
    interval: stream?.interval?.toString() || "60",
    sampleDuration: stream?.sampleDuration?.toString() || "5",
    volumeThreshold: stream?.volumeThreshold?.toString() || "-50",
    blackScreenDetection: stream?.blackScreenDetection ?? true,
    blackThreshold: (stream?.blackThreshold ?? 90).toString(),
    failureThreshold: (stream?.failureThreshold || 1).toString(),
    alertSettings: {
      pushover: {
        contactIds: stream?.alertSettings?.pushover?.contactIds || [],
        enabled: stream?.alertSettings?.pushover?.enabled || false
      },
      email: {
        contactIds: stream?.alertSettings?.email?.contactIds || [],
        enabled: stream?.alertSettings?.email?.enabled || false
      },
      whatsapp: {
        contactIds: stream?.alertSettings?.whatsapp?.contactIds || [],
        enabled: stream?.alertSettings?.whatsapp?.enabled || false
      }
    }
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...formData,
      interval: parseInt(formData.interval),
      sampleDuration: parseInt(formData.sampleDuration),
      volumeThreshold: parseInt(formData.volumeThreshold),
      blackScreenDetection: formData.blackScreenDetection,
      blackThreshold: Math.min(100, Math.max(10, parseInt(formData.blackThreshold) || 90)),
      failureThreshold: parseInt(formData.failureThreshold)
    });
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/40 dark:bg-black/80 backdrop-blur-sm"
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto custom-scrollbar bg-white dark:bg-[#161616] border border-slate-200 dark:border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {stream ? `Edit Monitor: ${stream.name}` : "Launch New Monitor"}
          </h2>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-white/5 rounded-full transition-colors text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Monitor Tag</label>
              <input 
                required
                type="text"
                placeholder="e.g. London Master Stream"
                className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all font-medium"
                value={formData.name}
                onChange={e => setFormData({...formData, name: e.target.value})}
              />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Stream URL</label>
              <input 
                required
                type="url"
                placeholder="https://..."
                className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all font-mono"
                value={formData.url}
                onChange={e => setFormData({...formData, url: e.target.value})}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Scan Interval (s)</label>
              <div className="relative">
                <input 
                  required
                  type="number"
                  min="10"
                  className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl pl-4 pr-10 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all"
                  value={formData.interval}
                  onChange={e => setFormData({...formData, interval: e.target.value})}
                />
                <Clock className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Sample Duration (s)</label>
              <div className="relative">
                <input 
                  required
                  type="number"
                  min="1"
                  max="30"
                  className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl pl-4 pr-10 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all font-mono"
                  value={formData.sampleDuration}
                  onChange={e => setFormData({...formData, sampleDuration: e.target.value})}
                />
                <Activity className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Silence Limit (dB)</label>
              <div className="relative">
                <input 
                  required
                  type="number"
                  max="0"
                  className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl pl-4 pr-10 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all font-mono"
                  value={formData.volumeThreshold}
                  onChange={e => setFormData({...formData, volumeThreshold: e.target.value})}
                />
                <VolumeX className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Failure Threshold</label>
              <div className="relative">
                <input 
                  required
                  type="number"
                  min="1"
                  className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl pl-4 pr-10 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all"
                  value={formData.failureThreshold}
                  onChange={e => setFormData({...formData, failureThreshold: e.target.value})}
                />
                <AlertTriangle className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              </div>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-black/30 border border-slate-200 dark:border-white/10 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-purple-500/10 text-purple-500">
                  <Tv className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">TV / Video Black Screen Alert</p>
                  <p className="text-[10px] text-slate-500">Auto-activates on video/m3u8 streams</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFormData({ ...formData, blackScreenDetection: !formData.blackScreenDetection })}
                className={cn(
                  "px-3 py-1.5 rounded-xl text-[10px] font-bold uppercase tracking-wider border transition-all",
                  formData.blackScreenDetection
                    ? "bg-purple-600 border-purple-600 text-white"
                    : "bg-slate-200 dark:bg-white/5 border-slate-300 dark:border-white/10 text-slate-500"
                )}
              >
                {formData.blackScreenDetection ? "Enabled" : "Disabled"}
              </button>
            </div>
            {formData.blackScreenDetection && (
              <div className="space-y-2">
                <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Black Screen Threshold (%)</label>
                <div className="relative">
                  <input
                    required
                    type="number"
                    min="10"
                    max="100"
                    className="w-full bg-white dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl pl-4 pr-10 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-purple-500 transition-all font-mono"
                    value={formData.blackThreshold}
                    onChange={e => setFormData({ ...formData, blackThreshold: e.target.value })}
                  />
                  <MonitorOff className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Alert Notifications</label>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <AlertDestinationPanel 
                type="Pushover" 
                icon={<Bell className="w-4 h-4" />}
                enabled={formData.alertSettings.pushover?.enabled}
                onToggle={(v) => setFormData({...formData, alertSettings: {...formData.alertSettings, pushover: {...formData.alertSettings.pushover!, enabled: v}}})}
                contacts={contacts.filter(c => c.pushoverKey)}
                selectedIds={formData.alertSettings.pushover!.contactIds}
                onContactToggle={(id, active) => {
                  const ids = active ? [...formData.alertSettings.pushover!.contactIds, id] : formData.alertSettings.pushover!.contactIds.filter(i => i !== id);
                  setFormData({...formData, alertSettings: {...formData.alertSettings, pushover: {...formData.alertSettings.pushover!, contactIds: ids}}});
                }}
              />
              <AlertDestinationPanel 
                type="Email" 
                icon={<Mail className="w-4 h-4" />}
                enabled={formData.alertSettings.email?.enabled}
                onToggle={(v) => setFormData({...formData, alertSettings: {...formData.alertSettings, email: {...formData.alertSettings.email!, enabled: v}}})}
                contacts={contacts.filter(c => c.email)}
                selectedIds={formData.alertSettings.email!.contactIds}
                onContactToggle={(id, active) => {
                  const ids = active ? [...formData.alertSettings.email!.contactIds, id] : formData.alertSettings.email!.contactIds.filter(i => i !== id);
                  setFormData({...formData, alertSettings: {...formData.alertSettings, email: {...formData.alertSettings.email!, contactIds: ids}}});
                }}
              />
              <AlertDestinationPanel 
                type="WhatsApp" 
                icon={<MessageSquare className="w-4 h-4" />}
                enabled={formData.alertSettings.whatsapp?.enabled}
                onToggle={(v) => setFormData({...formData, alertSettings: {...formData.alertSettings, whatsapp: {...formData.alertSettings.whatsapp!, enabled: v}}})}
                contacts={contacts.filter(c => c.whatsappNumber)}
                selectedIds={formData.alertSettings.whatsapp!.contactIds}
                onContactToggle={(id, active) => {
                  const ids = active ? [...formData.alertSettings.whatsapp!.contactIds, id] : formData.alertSettings.whatsapp!.contactIds.filter(i => i !== id);
                  setFormData({...formData, alertSettings: {...formData.alertSettings, whatsapp: {...formData.alertSettings.whatsapp!, contactIds: ids}}});
                }}
              />
            </div>
          </div>

          <div className="flex gap-3 pt-4">
            <button 
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-3 rounded-xl border border-slate-200 dark:border-white/5 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 transition-all text-sm font-medium"
            >
              Cancel
            </button>
            <button 
              type="submit"
              className="flex-1 bg-blue-600 hover:bg-blue-500 text-white px-4 py-3 rounded-xl text-sm font-medium transition-all shadow-lg shadow-blue-900/20"
            >
              {stream ? "Save Changes" : "Register Stream"}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

function AlertToggle({ label, enabled, onToggle }: { label: string; enabled?: boolean; onToggle: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onToggle(!enabled)}
      className={cn(
        "px-2.5 py-1.5 rounded-lg border text-[10px] font-bold uppercase tracking-tight transition-all",
        enabled ? "bg-blue-600 border-blue-600 text-white" : "bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/5 text-slate-500"
      )}
    >
      {label}
    </button>
  );
}

function ContactCheck({ active, onToggle, label }: { active: boolean; onToggle: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      onClick={() => onToggle(!active)}
      className={cn(
        "w-8 h-8 rounded-lg border flex items-center justify-center text-[8px] font-bold uppercase transition-all",
        active ? "bg-blue-600 border-blue-600 text-white" : "bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-400"
      )}
    >
      {label}
    </button>
  );
}

function AlertDestinationPanel({ type, icon, enabled, onToggle, contacts, selectedIds, onContactToggle }: { type: string; icon: React.ReactNode; enabled: boolean; onToggle: (v: boolean) => void; contacts: NotificationContact[]; selectedIds: string[]; onContactToggle: (id: string, active: boolean) => void }) {
  return (
    <div className={cn(
      "flex flex-col border rounded-2xl transition-all h-full",
      enabled ? "bg-blue-500/5 border-blue-500/30" : "bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/5"
    )}>
      <button 
        type="button" 
        onClick={() => onToggle(!enabled)}
        className={cn(
          "flex items-center gap-2 p-3 border-b transition-colors",
          enabled ? "border-blue-500/20" : "border-transparent"
        )}
      >
        <div className={cn(
          "w-8 h-8 rounded-lg flex items-center justify-center transition-colors",
          enabled ? "bg-blue-600 text-white" : "bg-slate-200 dark:bg-white/10 text-slate-500"
        )}>
          {icon}
        </div>
        <div className="flex-1 text-left">
          <p className={cn("text-[9px] font-bold uppercase tracking-wider", enabled ? "text-blue-600" : "text-slate-500")}>
            {type}
          </p>
          <span className="text-[8px] opacity-70">{enabled ? "Enabled" : "Disabled"}</span>
        </div>
        <div className={cn(
          "w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all",
          enabled ? "border-blue-600 bg-blue-600" : "border-slate-300 dark:border-white/20"
        )}>
          {enabled && <CheckCircle2 className="w-2.5 h-2.5 text-white" />}
        </div>
      </button>

      {enabled && (
        <div className="p-2 space-y-1 max-h-32 overflow-y-auto">
          {contacts.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onContactToggle(c.id, !selectedIds.includes(c.id))}
              className={cn(
                "w-full flex items-center justify-between p-2 rounded-lg text-[9px] font-semibold transition-all",
                selectedIds.includes(c.id) ? "bg-blue-600 text-white" : "hover:bg-blue-500/10 text-slate-600 dark:text-slate-400"
              )}
            >
              <span className="truncate max-w-[80px]">{c.name}</span>
              {selectedIds.includes(c.id) && <CheckCircle2 className="w-2 h-2" />}
            </button>
          ))}
          {contacts.length === 0 && <p className="text-[8px] text-slate-500 italic text-center py-2">No valid contacts</p>}
        </div>
      )}
    </div>
  );
}

function getEventBadgeStyle(type: string) {
  switch (type) {
    case "alert":
      return "bg-rose-500/15 text-rose-500 border border-rose-500/20";
    case "error":
      return "bg-rose-500/10 text-rose-400 border border-rose-500/20";
    case "warning":
      return "bg-amber-500/15 text-amber-500 border border-amber-500/20";
    case "recovery":
      return "bg-emerald-500/15 text-emerald-500 border border-emerald-500/20";
    case "system":
    case "info":
    default:
      return "bg-blue-500/10 text-blue-500 border border-blue-500/20";
  }
}

function filterEventLogs(logs: any[], filter: string, query: string) {
  const q = query.trim().toLowerCase();
  return logs.filter((log) => {
    const t = String(log.type || "info").toLowerCase();
    const matchesFilter =
      filter === "all" ||
      (filter === "alerts" && t === "alert") ||
      (filter === "errors" && (t === "error" || t === "warning")) ||
      (filter === "recovery" && t === "recovery") ||
      (filter === "system" && (t === "system" || t === "info"));
    if (!matchesFilter) return false;
    if (!q) return true;
    const msg = String(log.message || "").toLowerCase();
    const name = String(log.streamName || "").toLowerCase();
    return msg.includes(q) || name.includes(q) || t.includes(q);
  });
}

function EventLogPanel({
  logs,
  isExpanded,
  onToggleExpand,
  onOpenModal,
  isAdmin,
  onClear,
}: {
  logs: any[];
  isExpanded: boolean;
  onToggleExpand: () => void;
  onOpenModal: () => void;
  isAdmin: boolean;
  onClear: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "alerts" | "errors" | "recovery" | "system">("all");
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => filterEventLogs(logs, filter, search), [logs, filter, search]);

  return (
    <section className="mt-8 bg-white dark:bg-[#141414]/80 border border-slate-200 dark:border-white/5 rounded-2xl shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-white/5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center">
            <List className="w-4 h-4 text-blue-500" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">Event Log</h3>
              <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-white/10">
                {logs.length}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Live stream status changes, alerts, recoveries, and system events
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && logs.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10 transition-all flex items-center gap-1.5"
              title="Clear Event Log"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onOpenModal}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-all flex items-center gap-1.5"
            title="Open Full Event Log Window"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Pop Out
          </button>
          <button
            type="button"
            onClick={onToggleExpand}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 transition-all"
            title={isExpanded ? "Collapse Event Log" : "Expand Event Log"}
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "alerts", "errors", "recovery", "system"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-all",
                    filter === tab
                      ? "bg-blue-600 border-blue-600 text-white"
                      : "bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  )}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by stream or message..."
                className="w-full bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
            {filtered.map((log) => (
              <div
                key={log.id}
                className="px-3.5 py-2.5 rounded-xl border border-slate-100 dark:border-white/5 bg-slate-50/80 dark:bg-white/[0.02] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                  <span className={cn("text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded shrink-0", getEventBadgeStyle(log.type))}>
                    {log.type}
                  </span>
                  {log.streamName && (
                    <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 shrink-0 truncate max-w-[160px]">
                      {log.streamName}
                    </span>
                  )}
                  <span className="text-xs text-slate-600 dark:text-slate-300 truncate sm:whitespace-normal">
                    {log.message}
                  </span>
                </div>
                <span className="text-[10px] text-slate-400 font-mono shrink-0">
                  {format(new Date(log.timestamp), "MMM dd, HH:mm:ss")}
                </span>
              </div>
            ))}
            {filtered.length === 0 && (
              <div className="py-10 text-center opacity-50">
                <Clock className="w-7 h-7 mx-auto mb-2" />
                <p className="text-[11px] uppercase tracking-widest font-bold">No matching events</p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function LogsDialog({
  onClose,
  logs,
  isAdmin,
  onClear,
}: {
  key?: React.Key;
  onClose: () => void;
  logs: any[];
  isAdmin: boolean;
  onClear: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "alerts" | "errors" | "recovery" | "system">("all");
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => filterEventLogs(logs, filter, search), [logs, filter, search]);

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-6">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className="absolute inset-0 bg-slate-900/60 dark:bg-black/90 backdrop-blur-md" />
      <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="relative w-full max-w-3xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-white/10 rounded-3xl p-8 shadow-2xl flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-500/10 rounded-2xl"><List className="w-6 h-6 text-blue-500" /></div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">Event Log</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{logs.length} recorded events</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && logs.length > 0 && (
              <button
                type="button"
                onClick={onClear}
                className="px-3 py-1.5 rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-500 text-xs font-semibold hover:bg-rose-500/20 transition-all flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
            <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-white/5 rounded-full transition-colors text-slate-400"><X className="w-5 h-5" /></button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(["all", "alerts", "errors", "recovery", "system"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={cn(
                  "px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-all",
                  filter === tab
                    ? "bg-blue-600 border-blue-600 text-white"
                    : "bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400"
                )}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search events..."
              className="w-full bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2.5 pr-2 custom-scrollbar">
          {filtered.map((log) => (
            <div key={log.id} className="p-4 rounded-xl border border-slate-100 dark:border-white/5 bg-slate-50 dark:bg-white/[0.02]">
              <div className="flex items-center justify-between mb-1.5 gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={cn("text-[9px] font-bold uppercase tracking-[0.15em] px-2 py-0.5 rounded shrink-0", getEventBadgeStyle(log.type))}>
                    {log.type}
                  </span>
                  {log.streamName && (
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {log.streamName}
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-slate-400 font-mono shrink-0">{format(new Date(log.timestamp), "MMM dd, HH:mm:ss")}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium whitespace-pre-wrap">{log.message}</p>
            </div>
          ))}
          {filtered.length === 0 && (
            <div className="py-20 text-center opacity-40">
              <Clock className="w-10 h-10 mx-auto mb-3" />
              <p className="text-xs uppercase tracking-widest font-bold">No event logs found</p>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

function DeleteConfirm({ id, onClose, onConfirm }: { key?: React.Key; id: string; onClose: () => void; onConfirm: (id: string) => void }) {
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-6">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/60 dark:bg-black/90 backdrop-blur-md"
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="relative w-full max-w-sm bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-white/10 rounded-3xl p-8 shadow-2xl text-center"
      >
        <div className="w-16 h-16 bg-rose-500/10 rounded-2xl flex items-center justify-center mx-auto mb-6">
          <AlertTriangle className="w-8 h-8 text-rose-500" />
        </div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-white mb-2">Are you sure?</h2>
        <p className="text-slate-500 dark:text-slate-400 text-sm mb-8">
          This will stop monitoring this stream and remove all associated data.
        </p>
        <div className="flex gap-3">
          <button 
            onClick={onClose}
            className="flex-1 px-4 py-3 rounded-xl border border-slate-200 dark:border-white/5 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 transition-all text-sm font-medium"
          >
            Cancel
          </button>
          <button 
            onClick={() => onConfirm(id)}
            className="flex-1 bg-rose-600 hover:bg-rose-500 text-white px-4 py-3 rounded-xl text-sm font-medium transition-all shadow-lg shadow-rose-900/20"
          >
            Delete
          </button>
        </div>
      </motion.div>
    </div>
  );
}

function UserMgmtDialog({ onClose, onSave }: { key?: React.Key; onClose: () => void; onSave: (data: any) => void }) {
  const [formData, setFormData] = useState({
    email: "",
    password: "",
    monitorLimit: 5,
    role: "user" as const
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(formData);
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-6">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/60 dark:bg-black/90 backdrop-blur-md"
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="relative w-full max-w-md bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-white/10 rounded-3xl p-8 shadow-2xl"
      >
        <div className="flex items-center gap-3 mb-6">
          <div className="p-3 bg-blue-500/10 rounded-2xl">
            <UserPlus className="w-6 h-6 text-blue-500" />
          </div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Create New User</h2>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Email Address</label>
            <input 
              required
              type="email"
              className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all font-mono"
              value={formData.email}
              onChange={e => setFormData({...formData, email: e.target.value})}
              placeholder="user@example.com"
            />
          </div>

          <div className="space-y-2">
            <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Initial Password</label>
            <input 
              required
              type="password"
              className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all font-mono"
              value={formData.password}
              onChange={e => setFormData({...formData, password: e.target.value})}
              placeholder="••••••••"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Monitor Limit</label>
              <input 
                required
                type="number"
                min="1"
                max="100"
                className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all"
                value={formData.monitorLimit}
                onChange={e => setFormData({...formData, monitorLimit: parseInt(e.target.value)})}
              />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Role</label>
              <select 
                className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all appearance-none"
                value={formData.role}
                onChange={e => setFormData({...formData, role: e.target.value as "admin" | "user"})}
              >
                <option value="user">Standard User</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
          </div>

          <div className="pt-4 flex gap-3">
            <button 
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-3 rounded-xl border border-slate-200 dark:border-white/5 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 transition-all text-sm font-medium"
            >
              Cancel
            </button>
            <button 
              type="submit"
              className="flex-1 bg-blue-600 hover:bg-blue-500 text-white px-4 py-3 rounded-xl text-sm font-medium transition-all shadow-lg shadow-blue-900/20"
            >
              Create Account
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

function ContactsDialog({ contacts, onClose, onAdd, onUpdate, onDelete, onOpenBackup }: { 
  key?: React.Key;
  contacts: NotificationContact[]; 
  onClose: () => void; 
  onAdd: (c: Omit<NotificationContact, 'id' | 'userId'>) => void;
  onUpdate: (id: string, c: Omit<NotificationContact, 'id' | 'userId'>) => void;
  onDelete: (id: string) => void;
  onOpenBackup?: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pushoverKey, setPushoverKey] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setEmail("");
    setPushoverKey("");
    setWhatsappNumber("");
  };

  const startEdit = (c: NotificationContact) => {
    setEditingId(c.id);
    setName(c.name || "");
    setEmail(c.email || "");
    setPushoverKey(c.pushoverKey || "");
    setWhatsappNumber(c.whatsappNumber || "");
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name: name.trim(),
      email: email.trim(),
      pushoverKey: pushoverKey.trim(),
      whatsappNumber: whatsappNumber.trim()
    };
    if (editingId) {
      onUpdate(editingId, payload);
    } else {
      onAdd(payload);
    }
    resetForm();
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-6">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/60 dark:bg-black/90 backdrop-blur-md"
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="relative w-full max-w-3xl max-h-[90vh] overflow-y-auto custom-scrollbar bg-white dark:bg-[#161616] border border-slate-200 dark:border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col md:flex-row gap-8"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-6 right-6 p-2 hover:bg-slate-100 dark:hover:bg-white/5 rounded-full transition-colors text-slate-400"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-3 mb-6 pr-8 md:pr-0">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-indigo-500/10 rounded-2xl">
                <Users className="w-6 h-6 text-indigo-500" />
              </div>
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Alert Contacts</h2>
            </div>
            {onOpenBackup && (
              <button
                type="button"
                onClick={onOpenBackup}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-all"
                title="Export or Import Settings & Alert Contacts"
              >
                <FileJson className="w-3.5 h-3.5 text-indigo-500" />
                Export / Import
              </button>
            )}
          </div>

          <div className="space-y-3 max-h-96 overflow-y-auto pr-2 custom-scrollbar">
            {contacts.map((c) => (
              <div
                key={c.id}
                className={cn(
                  "p-4 border rounded-2xl flex items-start justify-between gap-3 transition-all",
                  editingId === c.id
                    ? "bg-indigo-500/5 border-indigo-500/40"
                    : "bg-slate-50 dark:bg-black/20 border-slate-200 dark:border-white/5"
                )}
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">{c.name}</h4>
                  <div className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    {c.email && (
                      <div className="flex items-center gap-1.5 truncate">
                        <Mail className="w-3 h-3 text-indigo-500 shrink-0" />
                        <span className="truncate">{c.email}</span>
                      </div>
                    )}
                    {c.pushoverKey && (
                      <div className="flex items-center gap-1.5 truncate">
                        <Bell className="w-3 h-3 text-blue-500 shrink-0" />
                        <span className="truncate">{c.pushoverKey}</span>
                      </div>
                    )}
                    {c.whatsappNumber && (
                      <div className="flex items-center gap-1.5 truncate">
                        <Phone className="w-3 h-3 text-emerald-500 shrink-0" />
                        <span className="truncate">{c.whatsappNumber}</span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(c)}
                    className="p-2 text-indigo-500 hover:bg-indigo-500/10 rounded-xl transition-all"
                    title="Edit Contact"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button 
                    type="button"
                    onClick={() => {
                      if (editingId === c.id) resetForm();
                      onDelete(c.id);
                    }}
                    className="p-2 text-rose-500 hover:bg-rose-500/10 rounded-xl transition-all"
                    title="Delete Contact"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
            {contacts.length === 0 && (
              <div className="text-center py-10 opacity-30 italic text-sm">No contacts created yet.</div>
            )}
          </div>
        </div>

        <div className="w-full md:w-80 border-t md:border-t-0 md:border-l border-slate-100 dark:border-white/5 pt-8 md:pt-0 md:pl-8">
          <h3 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-6 underline decoration-blue-500 underline-offset-4">
            {editingId ? "Edit Contact" : "Add New Contact"}
          </h3>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Name</label>
              <input 
                required
                placeholder="Contact Name"
                className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 transition-all"
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Email</label>
              <input 
                type="email"
                placeholder="Email (Optional)"
                className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 transition-all font-mono"
                value={email}
                onChange={e => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">Pushover User Key</label>
              <input 
                placeholder="Pushover User Key (Optional)"
                className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 transition-all font-mono"
                value={pushoverKey}
                onChange={e => setPushoverKey(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">WhatsApp Number</label>
              <input 
                placeholder="WhatsApp Number (Optional)"
                className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 transition-all font-mono"
                value={whatsappNumber}
                onChange={e => setWhatsappNumber(e.target.value)}
              />
            </div>
            <div className="flex gap-2 pt-2">
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-4 py-3.5 rounded-2xl border border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 text-xs font-bold uppercase tracking-widest transition-all"
                >
                  Cancel
                </button>
              )}
              <button 
                type="submit"
                className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white p-3.5 font-bold rounded-2xl transition-all shadow-lg shadow-indigo-900/20 text-xs uppercase tracking-widest"
              >
                {editingId ? "Save Changes" : "Add Contact"}
              </button>
            </div>
          </form>
          <button 
            type="button"
            onClick={onClose}
            className="w-full mt-4 p-3 text-xs font-bold uppercase tracking-widest text-slate-400 hover:text-slate-600 dark:hover:text-white transition-colors"
          >
            Close
          </button>
        </div>
      </motion.div>
    </div>
  );
}

function BackupRestorePanel({
  isAdmin,
  streamsCount,
  contactsCount,
  onExport,
  onImport,
  onImportedSuccess,
}: {
  isAdmin: boolean;
  streamsCount: number;
  contactsCount: number;
  onExport: () => Promise<any>;
  onImport: (
    payload: any,
    options: { mode: "merge" | "replace"; includeSettings: boolean; includeContacts: boolean; includeStreams: boolean }
  ) => Promise<any>;
  onImportedSuccess?: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [includeSettings, setIncludeSettings] = useState(true);
  const [includeContacts, setIncludeContacts] = useState(true);
  const [includeStreams, setIncludeStreams] = useState(true);
  const [parsedBackup, setParsedBackup] = useState<any | null>(null);
  const [fileName, setFileName] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const handleExportClick = async () => {
    setExporting(true);
    setFeedback(null);
    try {
      const exported = await onExport();
      setFeedback({
        type: "success",
        text: `Exported ${exported.contacts?.length ?? 0} alert contacts, ${exported.streams?.length ?? 0} monitors${exported.settings ? ", and global settings" : ""}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err?.response?.data?.error || err?.message || "Export failed",
      });
    } finally {
      setExporting(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setFeedback(null);
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const json = JSON.parse(String(reader.result || ""));
        let normalized: any = json;
        if (Array.isArray(json)) {
          normalized = { streams: json };
        } else if (json && typeof json === "object") {
          const isLegacySettings =
            !json.settings &&
            !json.contacts &&
            !json.streams &&
            (json.pushoverApiToken !== undefined ||
              json.smtpHost !== undefined ||
              json.twilioAccountSid !== undefined ||
              Array.isArray(json.notificationContacts));
          if (isLegacySettings) {
            normalized = {
              settings: {
                pushoverAppToken: json.pushoverApiToken || "",
                smtp: {
                  host: json.smtpHost || "",
                  port: Number(json.smtpPort) || 587,
                  user: json.smtpUser || "",
                  pass: json.smtpPass || "",
                },
                twilio: {
                  accountSid: json.twilioAccountSid || "",
                  authToken: json.twilioAuthToken || "",
                  fromNumber: json.twilioFromNumber || "",
                },
              },
              contacts: Array.isArray(json.notificationContacts) ? json.notificationContacts : [],
            };
          }
        } else {
          throw new Error("Invalid backup JSON structure");
        }

        if (!normalized.settings && !Array.isArray(normalized.contacts) && !Array.isArray(normalized.streams)) {
          throw new Error("Backup file has no settings, alert contacts, or monitors");
        }
        setParsedBackup(normalized);
      } catch (err: any) {
        setParsedBackup(null);
        setFeedback({
          type: "error",
          text: err?.message || "Could not parse JSON file",
        });
      }
    };
    reader.readAsText(file);
  };

  const handleImportClick = async () => {
    if (!parsedBackup) return;
    setImporting(true);
    setFeedback(null);
    try {
      const res = await onImport(parsedBackup, {
        mode,
        includeSettings: isAdmin && includeSettings,
        includeContacts,
        includeStreams,
      });
      const imp = res?.imported || {};
      setFeedback({
        type: "success",
        text: `Imported ${imp.contacts ?? 0} alert contacts, ${imp.streams ?? 0} monitors${imp.settingsUpdated ? ", and global settings" : ""}.`,
      });
      setParsedBackup(null);
      setFileName("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      onImportedSuccess?.();
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err?.response?.data?.error || err?.message || "Import failed",
      });
    } finally {
      setImporting(false);
    }
  };

  const previewContacts = Array.isArray(parsedBackup?.contacts) ? parsedBackup.contacts.length : 0;
  const previewStreams = Array.isArray(parsedBackup?.streams) ? parsedBackup.streams.length : 0;
  const previewHasSettings = Boolean(parsedBackup?.settings && typeof parsedBackup.settings === "object");

  return (
    <div className="space-y-6">
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Download className="w-4 h-4 text-blue-500" />
              Export All Settings
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Downloads a JSON backup containing {isAdmin ? "Global Settings (SMTP, Pushover, Twilio), " : ""}
              {contactsCount} Alert Contacts, and {streamsCount} Stream Monitors.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportClick}
            disabled={exporting}
            className="shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider transition-all shadow-lg shadow-blue-900/20"
          >
            <Download className="w-4 h-4" />
            {exporting ? "Exporting..." : "Export JSON"}
          </button>
        </div>
      </div>

      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] space-y-4">
        <div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Upload className="w-4 h-4 text-indigo-500" />
            Import Settings & Alert Contacts
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Restore a previously exported JSON backup file. Linked alert contacts stay connected to monitors automatically.
          </p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/10 bg-white dark:bg-black/40 hover:bg-slate-100 dark:hover:bg-white/5 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-all"
          >
            <FileJson className="w-4 h-4 text-indigo-500" />
            {fileName ? fileName : "Choose Backup JSON File..."}
          </button>
        </div>

        {parsedBackup && (
          <div className="p-4 rounded-xl border border-indigo-500/20 bg-indigo-500/5 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700 dark:text-slate-200 font-medium">
              <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 font-bold">
                Ready to import
              </span>
              <span>• {previewContacts} Alert Contacts</span>
              <span>• {previewStreams} Monitors</span>
              {isAdmin && previewHasSettings && <span>• Global Settings</span>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">Import Mode</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setMode("merge")}
                    className={cn(
                      "flex-1 py-2 px-3 rounded-lg text-xs font-semibold border transition-all",
                      mode === "merge"
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-white dark:bg-black/30 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10"
                    )}
                  >
                    Merge / Update
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("replace")}
                    className={cn(
                      "flex-1 py-2 px-3 rounded-lg text-xs font-semibold border transition-all",
                      mode === "replace"
                        ? "bg-rose-600 text-white border-rose-600"
                        : "bg-white dark:bg-black/30 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10"
                    )}
                  >
                    Replace All
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">Include</label>
                <div className="flex flex-wrap gap-3 pt-1 text-xs text-slate-700 dark:text-slate-300">
                  {isAdmin && previewHasSettings && (
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={includeSettings} onChange={e => setIncludeSettings(e.target.checked)} className="rounded" />
                      Settings
                    </label>
                  )}
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={includeContacts} onChange={e => setIncludeContacts(e.target.checked)} className="rounded" />
                    Alert Contacts
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={includeStreams} onChange={e => setIncludeStreams(e.target.checked)} className="rounded" />
                    Monitors
                  </label>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleImportClick}
              disabled={importing || (!includeContacts && !includeStreams && !(isAdmin && includeSettings))}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider transition-all shadow-lg shadow-indigo-900/20"
            >
              <Upload className="w-4 h-4" />
              {importing ? "Importing..." : mode === "replace" ? "Replace & Import Backup" : "Merge & Import Backup"}
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={cn(
            "p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2",
            feedback.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
              : "bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400"
          )}
        >
          {feedback.type === "success" ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
}

function BackupDialog({
  onClose,
  isAdmin,
  streamsCount,
  contactsCount,
  onExport,
  onImport,
}: {
  key?: React.Key;
  onClose: () => void;
  isAdmin: boolean;
  streamsCount: number;
  contactsCount: number;
  onExport: () => Promise<any>;
  onImport: (
    payload: any,
    options: { mode: "merge" | "replace"; includeSettings: boolean; includeContacts: boolean; includeStreams: boolean }
  ) => Promise<any>;
}) {
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-6">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/60 dark:bg-black/90 backdrop-blur-md"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 12 }}
        className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto custom-scrollbar bg-white dark:bg-[#161616] border border-slate-200 dark:border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-500/10 rounded-2xl">
              <FileJson className="w-6 h-6 text-blue-500" />
            </div>
            <div>
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Export / Import Settings</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Backup & restore settings, alert contacts, and monitors</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 hover:bg-slate-100 dark:hover:bg-white/5 rounded-full transition-colors text-slate-400"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <BackupRestorePanel
          isAdmin={isAdmin}
          streamsCount={streamsCount}
          contactsCount={contactsCount}
          onExport={onExport}
          onImport={onImport}
        />
      </motion.div>
    </div>
  );
}

function SettingsModal({ 
  settings, 
  onClose, 
  onSave,
  wwbStatus,
  handleWwbInit,
  handleWwbLogout,
  isWwbLoading,
  streamsCount,
  contactsCount,
  onExportBackup,
  onImportBackup,
}: { 
  key?: React.Key;
  settings: GlobalSettings; 
  onClose: () => void; 
  onSave: (s: GlobalSettings) => void;
  wwbStatus: any;
  handleWwbInit: () => void;
  handleWwbLogout: () => void;
  isWwbLoading: boolean;
  streamsCount: number;
  contactsCount: number;
  onExportBackup: () => Promise<any>;
  onImportBackup: (
    payload: any,
    options: { mode: "merge" | "replace"; includeSettings: boolean; includeContacts: boolean; includeStreams: boolean }
  ) => Promise<any>;
}) {
  const [data, setData] = useState(settings);
  const [activeTab, setActiveTab] = useState<'system' | 'smtp' | 'whatsapp' | 'pushover' | 'backup'>('system');

  useEffect(() => {
    setData(settings);
  }, [settings]);

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-6">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/60 dark:bg-black/90 backdrop-blur-md"
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.98 }}
        className="relative w-full max-w-3xl bg-white dark:bg-[#111] border border-slate-200 dark:border-white/10 rounded-[2.5rem] shadow-2xl flex flex-col md:flex-row h-[80vh] overflow-hidden"
      >
        <div className="w-full md:w-64 bg-slate-50 dark:bg-black/20 border-r border-slate-200 dark:border-white/5 p-8 flex flex-col">
          <div className="mb-8">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Global Settings</h2>
            <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold">Admin Only</p>
          </div>
          
          <nav className="space-y-2 flex-1">
            <SettingsTab active={activeTab === 'system'} onClick={() => setActiveTab('system')} icon={<Cpu className="w-4 h-4" />} label="System" />
            <SettingsTab active={activeTab === 'smtp'} onClick={() => setActiveTab('smtp')} icon={<Mail className="w-4 h-4" />} label="SMTP Email" />
            <SettingsTab active={activeTab === 'pushover'} onClick={() => setActiveTab('pushover')} icon={<Bell className="w-4 h-4" />} label="Pushover" />
            <SettingsTab active={activeTab === 'whatsapp'} onClick={() => setActiveTab('whatsapp')} icon={<MessageSquare className="w-4 h-4" />} label="WhatsApp" />
            <SettingsTab active={activeTab === 'backup'} onClick={() => setActiveTab('backup')} icon={<FileJson className="w-4 h-4" />} label="Backup / Import" />
          </nav>

          {activeTab !== 'backup' && (
            <button 
              onClick={() => onSave(data)}
              className="mt-auto bg-blue-600 hover:bg-blue-500 text-white font-bold py-3.5 rounded-2xl transition-all shadow-lg shadow-blue-900/20 text-xs uppercase tracking-widest"
            >
              Save All Changes
            </button>
          )}
        </div>

        <div className="flex-1 p-10 overflow-y-auto custom-scrollbar">
          {activeTab === 'system' && (
            <motion.div initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className="space-y-6">
              <SectionTitle title="Executable Paths" />
              <div className="space-y-4">
                <InputGroup label="FFmpeg Path" value={data.ffmpegPath} onChange={v => setData({...data, ffmpegPath: v})} placeholder="Internal FFmpeg path detected..." />
                <InputGroup label="FFprobe Path" value={data.ffprobePath} onChange={v => setData({...data, ffprobePath: v})} placeholder="Internal FFprobe path detected..." />
              </div>
            </motion.div>
          )}

          {activeTab === 'smtp' && (
            <motion.div initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className="space-y-6">
              <SectionTitle title="Email Configuration (SMTP)" />
              <div className="grid grid-cols-2 gap-4">
                <InputGroup label="SMTP Host" value={data.smtp?.host || ""} onChange={v => setData({...data, smtp: {...data.smtp!, host: v}})} placeholder="smtp.gmail.com" />
                <InputGroup label="SMTP Port" value={data.smtp?.port?.toString() || ""} onChange={v => setData({...data, smtp: {...data.smtp!, port: parseInt(v)}})} placeholder="587" />
              </div>
              <InputGroup label="User" value={data.smtp?.user || ""} onChange={v => setData({...data, smtp: {...data.smtp!, user: v}})} placeholder="user@gmail.com" />
              <InputGroup label="Password" value={data.smtp?.pass || ""} type="password" onChange={v => setData({...data, smtp: {...data.smtp!, pass: v}})} />
            </motion.div>
          )}

          {activeTab === 'pushover' && (
            <motion.div initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className="space-y-6">
              <SectionTitle title="Pushover Service" />
              <InputGroup label="App API Token" value={data.pushoverAppToken || ""} onChange={v => setData({...data, pushoverAppToken: v})} />
              <p className="text-[10px] text-slate-500 leading-relaxed">
                Create an application at <a href="https://pushover.net" className="text-blue-500 underline" target="_blank" rel="noreferrer">pushover.net</a> to get a token. Individual user keys are managed in Alert Contacts.
              </p>
            </motion.div>
          )}

          {activeTab === 'whatsapp' && (
            <motion.div initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className="space-y-6">
              <div className="bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/5 rounded-3xl p-6 mb-4">
                <div className="flex items-center justify-between mb-4">
                  <SectionTitle title="Direct WhatsApp Web" />
                  <span className={cn(
                    "px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider",
                    wwbStatus.status === 'ready' ? "bg-emerald-500/10 text-emerald-500" : 
                    wwbStatus.status === 'authenticated' ? "bg-indigo-500/10 text-indigo-500" :
                    wwbStatus.status === 'qr' ? "bg-amber-500/10 text-amber-500" :
                    wwbStatus.status === 'connecting' ? "bg-blue-500/10 text-blue-500" :
                    "bg-slate-500/10 text-slate-500"
                  )}>
                    {wwbStatus.status === 'authenticated' ? 'syncing' : wwbStatus.status}
                  </span>
                </div>
                
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
                  Send messages from your <strong>own WhatsApp account</strong>. Scan the QR code below using WhatsApp on your phone (Linked Devices).
                </p>

                {wwbStatus.status === 'disconnected' && (
                  <button 
                    onClick={handleWwbInit}
                    disabled={isWwbLoading}
                    className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-4 rounded-2xl transition-all shadow-lg shadow-indigo-900/20 text-xs uppercase tracking-widest disabled:opacity-50"
                  >
                    {isWwbLoading ? "Starting Engine..." : "Initialize WhatsApp Web"}
                  </button>
                )}

                {wwbStatus.status === 'qr' && wwbStatus.qr && (
                  <div className="flex flex-col items-center gap-6 p-6 bg-white rounded-3xl border border-slate-100">
                    <img src={wwbStatus.qr} alt="WhatsApp QR" className="w-48 h-48" />
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em] animate-pulse">Waiting for scan...</p>
                  </div>
                )}

                {wwbStatus.status === 'authenticated' && (
                  <div className="space-y-4">
                    <div className="flex flex-col items-center justify-center py-8 gap-3 bg-indigo-500/5 rounded-2xl border border-indigo-500/10">
                      <Clock className="w-8 h-8 text-indigo-500 animate-spin" />
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        Authenticated — Syncing WhatsApp Web{typeof wwbStatus.loadingPercent === 'number' ? ` (${wwbStatus.loadingPercent}%)` : '...'}
                      </p>
                      <p className="text-[10px] text-slate-500">Preparing message engine, please wait a moment.</p>
                    </div>
                    <button 
                      onClick={handleWwbLogout}
                      className="w-full py-3 text-xs font-bold uppercase tracking-widest text-rose-500 hover:bg-rose-500/10 rounded-xl transition-all"
                    >
                      Cancel / Logout
                    </button>
                  </div>
                )}

                {wwbStatus.status === 'ready' && (
                  <div className="space-y-4">
                    <div className="flex items-center gap-4 bg-emerald-500/5 p-4 rounded-2xl border border-emerald-500/10">
                      <div className="w-10 h-10 rounded-full bg-emerald-500 flex items-center justify-center text-white">
                        <CheckCircle2 className="w-6 h-6" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">Connected</p>
                        <p className="text-[10px] text-slate-500">Your phone is linked and ready to send alerts.</p>
                      </div>
                    </div>
                    <button 
                      onClick={handleWwbLogout}
                      className="w-full py-3 text-xs font-bold uppercase tracking-widest text-rose-500 hover:bg-rose-500/10 rounded-xl transition-all"
                    >
                      Logout Account
                    </button>
                  </div>
                )}

                {wwbStatus.status === 'connecting' && (
                  <div className="flex flex-col items-center justify-center py-10 gap-3">
                    <Clock className="w-8 h-8 text-blue-500 animate-spin" />
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Launching Chrome...</p>
                  </div>
                )}
              </div>

              <div className="relative">
                <div className="absolute inset-0 flex items-center" aria-hidden="true">
                  <div className="w-full border-t border-slate-200 dark:border-white/5"></div>
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-white dark:bg-[#111] px-4 text-slate-400 font-bold tracking-[0.3em]">OR USE TWILIO</span>
                </div>
              </div>

              <SectionTitle title="Twilio WhatsApp API" />
              <InputGroup label="Account SID" value={data.twilio?.accountSid || ""} onChange={v => setData({...data, twilio: {...data.twilio!, accountSid: v}})} />
              <InputGroup label="Auth Token" value={data.twilio?.authToken || ""} type="password" onChange={v => setData({...data, twilio: {...data.twilio!, authToken: v}})} />
              <InputGroup label="From Number" value={data.twilio?.fromNumber || ""} onChange={v => setData({...data, twilio: {...data.twilio!, fromNumber: v}})} placeholder="whatsapp:+14155238886" />
              
              <div className="pt-4 border-t border-slate-100 dark:border-white/5">
                <SectionTitle title="Message Templates (Optional)" />
                <p className="text-[10px] text-slate-500 mb-4 bg-amber-500/5 p-3 rounded-lg border border-amber-500/10">
                  <span className="text-amber-500 font-bold block mb-1">WhatsApp Rule:</span>
                  Free-form messages (body) fail if the user hasn't messaged you in 24h. You <strong>must</strong> use an approved Template.
                </p>
                
                <InputGroup 
                  label="Content SID (New Content API)" 
                  value={data.twilio?.whatsappContentSid || ""} 
                  onChange={v => setData({...data, twilio: {...data.twilio!, whatsappContentSid: v}})} 
                  placeholder="HXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX" 
                />
                
                <div className="space-y-2 mt-4">
                  <InputGroup 
                    label="Traditional Template Body" 
                    value={data.twilio?.whatsappTemplate || ""} 
                    onChange={v => setData({...data, twilio: {...data.twilio!, whatsappTemplate: v}})} 
                    placeholder="Stream Alert: {{1}} is {{2}}! URL: {{3}}" 
                  />
                  <p className="text-[9px] text-slate-400 px-1 italic">
                    Placeholders: &#123;&#123;1&#125;&#125;=Name, &#123;&#123;2&#125;&#125;=Status, &#123;&#123;3&#125;&#125;=URL, &#123;&#123;4&#125;&#125;=Type
                  </p>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'backup' && (
            <motion.div initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className="space-y-6">
              <SectionTitle title="Backup & Restore (All Settings + Alert Contacts)" />
              <BackupRestorePanel
                isAdmin={true}
                streamsCount={streamsCount}
                contactsCount={contactsCount}
                onExport={onExportBackup}
                onImport={onImportBackup}
              />
            </motion.div>
          )}
        </div>

        <button onClick={onClose} className="absolute top-8 right-8 p-3 text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors">
          <X className="w-6 h-6" />
        </button>
      </motion.div>
    </div>
  );
}

function SettingsTab({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "w-full px-4 py-3.5 rounded-2xl flex items-center gap-3 text-sm font-bold transition-all",
        active 
          ? "bg-white dark:bg-white/10 text-blue-600 dark:text-blue-400 shadow-sm border border-slate-200 dark:border-white/5" 
          : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
      )}
    >
      {icon}
      {label}
    </button>
  );
}

function SectionTitle({ title }: { title: string }) {
  return <h3 className="text-[10px] font-bold uppercase tracking-[0.3em] text-slate-400 dark:text-slate-500 border-b border-slate-100 dark:border-white/5 pb-4 mb-6">{title}</h3>;
}

function InputGroup({ label, value, onChange, placeholder, type = "text" }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string }) {
  return (
    <div className="space-y-2">
      <label className="text-[10px] uppercase tracking-widest text-slate-500 font-bold ml-1">{label}</label>
      <input 
        type={type}
        className="w-full bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-2xl px-5 py-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all font-mono"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

function Login({ onLogin, loading, error, setError, email, setEmail, password, setPassword }: any) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0a0a0a] flex items-center justify-center p-6 transition-colors font-sans">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-white dark:bg-[#111] border border-slate-200 dark:border-white/5 rounded-[2rem] p-10 shadow-2xl relative overflow-hidden"
      >
        <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-blue-600 to-indigo-700" />
        
        <div className="flex flex-col items-center mb-10">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-600/10 to-indigo-700/10 flex items-center justify-center mb-6 border border-blue-500/10">
            <Radio className="text-blue-600 w-8 h-8" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Welcome Back</h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">Sign in to manage your streams</p>
        </div>

        <form onSubmit={onLogin} className="space-y-6">
          <div className="space-y-2">
            <label className="text-[10px] font-bold uppercase tracking-widest text-slate-500 px-1 ml-1">Email Address</label>
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-11 pr-4 py-3.5 bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/5 rounded-2xl text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all outline-none"
                placeholder="name@example.com"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-bold uppercase tracking-widest text-slate-500 px-1 ml-1">Password</label>
            <div className="relative">
              <Key className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-11 pr-4 py-3.5 bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/5 rounded-2xl text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all outline-none"
                placeholder="••••••••"
              />
            </div>
          </div>

          {error && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center gap-3 text-rose-600 dark:text-rose-400 text-sm"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {error}
            </motion.div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-4 rounded-2xl transition-all shadow-lg shadow-blue-500/20 disabled:opacity-50 flex items-center justify-center gap-2 active:scale-[0.98]"
          >
            {loading ? (
              <Clock className="w-5 h-5 animate-spin" />
            ) : (
              <>
                Sign In
                <Zap className="w-4 h-4 fill-white" />
              </>
            )}
          </button>
        </form>

        <div className="mt-10 pt-8 border-t border-slate-100 dark:border-white/5 text-center space-y-2">
          <p className="text-xs text-slate-500 dark:text-slate-600">
            Forgot credentials? Contact system administrator.
          </p>
          <p className="text-[10px] font-mono text-slate-400 dark:text-slate-600">
            RTO Stream Monitor v{APP_VERSION}
          </p>
        </div>
      </motion.div>
    </div>
  );
}
