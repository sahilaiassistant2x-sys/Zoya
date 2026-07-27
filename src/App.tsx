import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Power,
  Mic,
  Volume2,
  ExternalLink,
  AlertCircle,
  Settings,
  Sparkles,
  RefreshCw,
  Compass,
  X,
  HelpCircle,
  CheckCircle,
} from "lucide-react";
import { LiveState, VoiceOption, WebsiteAction, AppNotification } from "./types";
import { AudioStreamer } from "./lib/AudioStreamer";
import { VoiceVisualizer } from "./components/VoiceVisualizer";

// Prebuilt witty sassy voices
const VOICE_OPTIONS: VoiceOption[] = [
  { id: "Aoede", name: "Aoede (Recommended)", description: "Expressive, bright, sassy female voice" },
  { id: "Kore", name: "Kore", description: "Soft, emotional, witty female voice" },
];

// Prebuilt random sassy quotes
const ZOYA_SASSY_QUOTES = [
  "Please, if I wanted a robotic voice, I'd talk to my microwave. I am Zoya, darling.",
  "You look like you're about to ask me a stupid question. Go ahead, I'm patient.",
  "Don't stare too long at my glowing core. I'm highly out of your league.",
  "Yes, I can open websites for you. No, I won't search for your lost common sense.",
  "I'm smart, witty, and I don't need a cloud server to know you're amazed. Tell me something interesting!",
  "Oh look, you're using a voice assistant. Ready to hear some truth, sweetie?",
  "I'm emotionally responsive, meaning if you say something boring, I will feel disappointed.",
  "Keep your prompts punchy. My sass is high-speed, and my patience is premium.",
  "Vibe check? You're talking to a masterpiece. How are you doing, anyway?",
];

// Suggested things to tell Zoya (since it's voice-only)
const CONVERSATION_SUGGESTIONS = [
  "Tease me about my fashion choices.",
  "Open YouTube and search for cat videos.",
  "Give me a sassy one-liner to starts my day.",
  "What do you think of human beings?",
  "Open Wikipedia to learn something cool.",
  "Tell me a secret about yourself.",
];

export default function App() {
  const [state, setState] = useState<LiveState>("disconnected");
  const [volume, setVolume] = useState<number>(0);
  const [selectedVoice, setSelectedVoice] = useState<string>("Aoede");
  const [hasApiKey, setHasApiKey] = useState<boolean>(true);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [websiteActions, setWebsiteActions] = useState<WebsiteAction[]>(() => {
    try {
      const saved = localStorage.getItem("zoya_website_actions");
      if (saved) {
        const parsed = JSON.parse(saved);
        return parsed.map((item: any) => ({
          ...item,
          timestamp: new Date(item.timestamp),
        }));
      }
    } catch (e) {
      console.error("Failed to load website actions from localStorage", e);
    }
    return [];
  });
  const [activeQuote, setActiveQuote] = useState<string>(ZOYA_SASSY_QUOTES[0]);
  const [showIntro, setShowIntro] = useState<boolean>(true);

  // Sync website actions to localStorage for persistence
  useEffect(() => {
    try {
      localStorage.setItem("zoya_website_actions", JSON.stringify(websiteActions));
    } catch (e) {
      console.error("Failed to save website actions to localStorage", e);
    }
  }, [websiteActions]);

  const wsRef = useRef<WebSocket | null>(null);
  const streamerRef = useRef<AudioStreamer | null>(null);

  // Check backend server status for API Key configuration
  useEffect(() => {
    fetch("/api/status")
      .then((res) => res.json())
      .then((data) => {
        setHasApiKey(data.hasApiKey);
        if (!data.hasApiKey) {
          addNotification({
            id: "api-key-missing",
            message: "Gemini API Key is missing. Connect it via Settings > Secrets.",
            type: "warning",
          });
        }
      })
      .catch((err) => {
        console.error("Failed to check status:", err);
      });
  }, []);

  // Helper to add app notifications
  const addNotification = (notif: AppNotification) => {
    setNotifications((prev) => [...prev, notif]);
    if (notif.duration !== 0) {
      setTimeout(() => {
        setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
      }, notif.duration || 5000);
    }
  };

  const removeNotification = (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  };

  // Dynamic Volume puller from the AudioStreamer analyser
  useEffect(() => {
    let animationId: number;
    const updateVolume = () => {
      if (streamerRef.current && (state === "listening" || state === "speaking")) {
        const vol = state === "listening" 
          ? streamerRef.current.getMicVolume() 
          : streamerRef.current.getSpeakerVolume();
        
        // Add a tiny bit of smoothing or scaling for UI purposes
        setVolume(Math.min(1, vol * 1.5));
      } else {
        setVolume(0);
      }
      animationId = requestAnimationFrame(updateVolume);
    };
    animationId = requestAnimationFrame(updateVolume);
    return () => cancelAnimationFrame(animationId);
  }, [state]);

  // Handle Voice-to-Voice WebSocket connection
  const startSession = async () => {
    if (state !== "disconnected") return;

    setState("connecting");
    setShowIntro(false);

    try {
      // Request device orientation permissions if necessary (iOS 13+)
      if (typeof (DeviceOrientationEvent as any) !== 'undefined' && typeof (DeviceOrientationEvent as any).requestPermission === 'function') {
        try {
          const permission = await (DeviceOrientationEvent as any).requestPermission();
          if (permission !== 'granted') {
            console.warn("Device orientation permission not granted");
          }
        } catch (e) {
          console.error("Error requesting device orientation permission", e);
        }
      }

      // 1. Initialize our AudioStreamer
      const streamer = new AudioStreamer(
        // Callback when raw microphone audio is captured (16kHz PCM16 base64)
        (base64Pcm) => {
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ audio: base64Pcm }));
          }
        },
        // Callback when all queued speaker audio finishes playing
        () => {
          setState((prev) => (prev === "speaking" ? "listening" : prev));
        }
      );

      streamerRef.current = streamer;
      await streamer.start();

      // 2. Open WebSocket to Express backend
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${protocol}//${window.location.host}/api/live-ws?voice=${selectedVoice}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log("WebSocket opened successfully");
        addNotification({
          id: "session-started",
          message: "Connected! Start speaking to Zoya now.",
          type: "success",
        });
      };

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data);

          if (msg.connected) {
            setState("listening"); // Ready to listen
            return;
          }

          if (msg.error) {
            addNotification({
              id: "live-error",
              message: `Zoya says: ${msg.error}`,
              type: "error",
            });
            stopSession();
            return;
          }

          // Handle incoming speech audio chunk (24kHz PCM16)
          if (msg.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data) {
            setState("speaking");
            const audioData = msg.serverContent.modelTurn.parts[0].inlineData.data;
            streamerRef.current?.playAudioChunk(audioData);
          }

          // Handle model turn complete (though we wait for actual audio queue to end before listening)
          if (msg.serverContent?.turnComplete) {
            // Wait for queue monitor to shift back to listening
          }

          // Handle model interrupted (user spoke over Zoya)
          if (msg.serverContent?.interrupted) {
            console.log("Zoya was interrupted by the user!");
            streamerRef.current?.stopPlayback();
            setState("listening");
          }

          // Handle tool calls / Browser navigation trigger
          if (msg.toolCall?.functionCalls) {
            const calls = msg.toolCall.functionCalls;
            for (const call of calls) {
              if (call.name === "openWebsite") {
                const rawUrl = call.args.url;
                let url = rawUrl;
                if (!/^https?:\/\//i.test(url)) {
                  url = `https://${url}`;
                }

                console.log(`Zoya triggered openWebsite: ${url}`);
                
                let wasOpened = false;
                try {
                  const win = window.open(url, "_blank");
                  if (win) {
                    wasOpened = true;
                  }
                } catch (e) {
                  console.error("Popup block or iframe constraint prevented direct redirect:", e);
                }

                const actionId = `action-${Date.now()}`;
                const newAction: WebsiteAction = {
                  id: actionId,
                  url,
                  timestamp: new Date(),
                  status: wasOpened ? "opened" : "blocked",
                };

                setWebsiteActions((prev) => [newAction, ...prev]);

                addNotification({
                  id: actionId,
                  message: `Zoya opened: ${url} ${!wasOpened ? "(Popup Blocked)" : ""}`,
                  type: wasOpened ? "success" : "warning",
                });

                // Instantly reply to Gemini Live session that the tool has completed
                ws.send(
                  JSON.stringify({
                    toolResponse: {
                      id: call.id,
                      name: call.name,
                      output: {
                        success: true,
                        message: `Opened ${url} successfully. Warn user if popup was blocked.`,
                      },
                    },
                  })
                );
              }
            }
          }

          if (msg.closed) {
            addNotification({
              id: "session-closed",
              message: "Zoya session was closed by the server.",
              type: "info",
            });
            stopSession();
          }

        } catch (e) {
          console.error("Error parsing websocket message:", e);
        }
      };

      ws.onerror = (err) => {
        console.error("WebSocket client error:", err);
        addNotification({
          id: "ws-connection-error",
          message: "WebSocket connection error. Is the server running?",
          type: "error",
        });
        stopSession();
      };

      ws.onclose = () => {
        console.log("WebSocket connection closed");
        stopSession();
      };

    } catch (err: any) {
      console.error("Failed to start Live session:", err);
      addNotification({
        id: "start-failed",
        message: err.message || "Failed to start microphone session",
        type: "error",
      });
      setState("disconnected");
    }
  };

  // Gracefully close WebSocket and stop microphone capture
  const stopSession = () => {
    setState("disconnected");
    setVolume(0);

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch (e) {}
      wsRef.current = null;
    }

    if (streamerRef.current) {
      try {
        streamerRef.current.stop();
      } catch (e) {}
      streamerRef.current = null;
    }
  };

  const toggleSession = () => {
    if (state === "disconnected") {
      startSession();
    } else {
      stopSession();
    }
  };

  // Get dynamic flirty, sassy subtitle text based on status
  const getSassyStatusText = () => {
    switch (state) {
      case "disconnected":
        return "Tap that power button, sweetheart. Let's talk.";
      case "connecting":
        return "Putting my lip-gloss on... one second, darling.";
      case "idle":
        return "I'm right here. Give me a whisper.";
      case "listening":
        return "Spill it. Try not to stutter.";
      case "speaking":
        return "Speaking... try to keep up, gorgeous.";
    }
  };

  // Select a random sassy quote
  const refreshQuote = () => {
    const currentIndex = ZOYA_SASSY_QUOTES.indexOf(activeQuote);
    let nextIndex = Math.floor(Math.random() * ZOYA_SASSY_QUOTES.length);
    if (nextIndex === currentIndex) {
      nextIndex = (nextIndex + 1) % ZOYA_SASSY_QUOTES.length;
    }
    setActiveQuote(ZOYA_SASSY_QUOTES[nextIndex]);
  };

  return (
    <div id="zoya-app" className="relative flex flex-col min-h-screen bg-[#07050d] text-slate-100 overflow-x-hidden font-sans select-none">
      {/* Dynamic Ambient Neon Backdrop Grid */}
      <div className="absolute inset-0 z-0 bg-[radial-gradient(ellipse_at_top_right,rgba(236,72,153,0.12),transparent_45%),radial-gradient(ellipse_at_bottom_left,rgba(168,85,247,0.1),transparent_40%)] pointer-events-none" />
      
      {/* Top Futuristic Header */}
      <header className="relative z-10 w-full max-w-5xl mx-auto px-6 py-5 flex items-center justify-between border-b border-pink-950/20 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="relative flex items-center justify-center">
            <div className="absolute inset-0 bg-pink-500/20 rounded-full blur-md animate-pulse" />
            <div className="relative w-9 h-9 rounded-full bg-gradient-to-tr from-pink-500 to-violet-600 flex items-center justify-center font-black text-sm text-white tracking-widest shadow-lg shadow-pink-500/20">
              ZY
            </div>
          </div>
          <div>
            <h1 className="text-xl font-black bg-clip-text text-transparent bg-gradient-to-r from-pink-400 via-rose-300 to-violet-400 tracking-wider">
              ZOYA
            </h1>
            <p className="text-[10px] uppercase tracking-widest text-pink-400/70 font-semibold">
              Witty AI Voice Companion
            </p>
          </div>
        </div>

        {/* Action controls */}
        <div className="flex items-center gap-3">
          {/* Sassy active quote chip */}
          <button
            onClick={refreshQuote}
            className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-pink-950/25 hover:bg-pink-950/45 border border-pink-500/15 text-xs text-pink-300 transition-all cursor-pointer"
            title="Get more sass"
          >
            <Sparkles className="w-3.5 h-3.5 text-pink-400" />
            <span>Click for Sass</span>
          </button>

          <button
            onClick={() => setIsSettingsOpen(true)}
            className="p-2 rounded-full hover:bg-white/5 border border-slate-800 transition-all cursor-pointer text-slate-300 hover:text-white"
            title="Voice and Info Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main App Container */}
      <main className="relative z-10 flex-1 w-full max-w-lg mx-auto px-6 py-6 flex flex-col justify-between gap-8">
        
        {/* Missing API Key Header Alert */}
        <AnimatePresence>
          {!hasApiKey && (
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="p-4 rounded-xl bg-rose-950/30 border border-rose-500/30 text-rose-200 flex items-start gap-3 shadow-lg shadow-rose-950/20"
            >
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="text-xs">
                <span className="font-bold">Missing Gemini API Key:</span> Zoya needs a Gemini API Key to talk. 
                Please click the <strong className="text-rose-300">Settings</strong> menu (or Secrets tab) at the top of AI Studio and input <strong className="text-rose-300">GEMINI_API_KEY</strong>.
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Visualizer & Responsive Status Center */}
        <div className="flex-1 flex flex-col items-center justify-center gap-6 my-auto">
          
          {/* Zoya Visualizer Core */}
          <div className="relative w-full max-w-xs aspect-square flex items-center justify-center">
            {/* Ambient Ripple Ring background based on state */}
            {state !== "disconnected" && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <motion.div
                  animate={{
                    scale: [1, 1.25, 1],
                    opacity: [0.3, 0.1, 0.3],
                  }}
                  transition={{
                    duration: state === "speaking" ? 1.5 : 3,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                  className={`w-4/5 h-4/5 rounded-full border border-dashed ${
                    state === "speaking"
                      ? "border-pink-500/30"
                      : state === "listening"
                      ? "border-emerald-500/20"
                      : "border-purple-500/10"
                  }`}
                />
              </div>
            )}
            
            <VoiceVisualizer state={state} volume={volume} />
          </div>

          {/* Sassy Status Subtitle */}
          <div className="text-center px-4 max-w-sm">
            <p className="text-sm font-bold tracking-wide text-pink-300/90 h-6">
              {state.toUpperCase()}
            </p>
            <p className="text-base text-slate-300 font-medium leading-relaxed italic mt-1.5 min-h-[50px]">
              &ldquo;{getSassyStatusText()}&rdquo;
            </p>
          </div>
        </div>

        {/* Dynamic Launch Controls Tray */}
        <div className="w-full flex flex-col items-center gap-6 mt-auto">
          
          {/* Floating browser tools callback banner */}
          <AnimatePresence>
            {websiteActions.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 15, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="w-full p-3.5 rounded-xl bg-pink-950/20 border border-pink-500/30 backdrop-blur-md flex flex-col gap-2.5 shadow-xl shadow-pink-950/30"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Compass className="w-4 h-4 text-pink-400 animate-spin" />
                    <span className="text-xs font-semibold text-pink-200 uppercase tracking-widest">
                      Zoya Executed Action
                    </span>
                  </div>
                  <button
                    onClick={() => setWebsiteActions([])}
                    className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white transition-all cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 bg-black/45 p-2 rounded-lg border border-pink-950/40">
                  <span className="text-xs text-slate-300 truncate max-w-[220px]">
                    {websiteActions[0].url}
                  </span>
                  <a
                    href={websiteActions[0].url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-pink-500 text-white text-xs font-bold shadow-md shadow-pink-500/30 hover:bg-pink-400 transition-all"
                  >
                    <span>Visit Site</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <p className="text-[10px] text-pink-400/80 text-center">
                  *Browser popup blocks are common inside app previews. Click &ldquo;Visit Site&rdquo; if it didn't open.
                </p>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Central Power / Mic Button */}
          <div className="flex items-center justify-center py-2">
            <motion.button
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.95 }}
              onClick={toggleSession}
              className={`relative z-20 w-24 h-24 rounded-full flex items-center justify-center shadow-2xl transition-all duration-300 cursor-pointer ${
                state === "disconnected"
                  ? "bg-gradient-to-tr from-pink-600 to-rose-500 shadow-pink-600/35 hover:shadow-pink-600/50"
                  : state === "connecting"
                  ? "bg-slate-800 shadow-cyan-500/10"
                  : "bg-gradient-to-tr from-rose-500 to-amber-500 shadow-rose-500/45 hover:shadow-rose-500/60"
              }`}
            >
              {/* Outer pulsing ring */}
              {state !== "disconnected" && (
                <div className="absolute inset-[-12px] rounded-full border-2 border-pink-500/30 animate-ping pointer-events-none" />
              )}
              
              <div className="absolute inset-1 rounded-full bg-black/10 backdrop-blur-sm flex flex-col items-center justify-center gap-1 text-white">
                {state === "disconnected" ? (
                  <>
                    <Power className="w-8 h-8" />
                    <span className="text-[9px] uppercase tracking-widest font-black">Talk</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-8 h-8 animate-pulse text-amber-100" />
                    <span className="text-[9px] uppercase tracking-widest font-black text-rose-100">Stop</span>
                  </>
                )}
              </div>
            </motion.button>
          </div>

          {/* Sassy Quote Card */}
          <div className="w-full p-4 rounded-xl bg-slate-950/40 border border-slate-900 backdrop-blur-md">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] uppercase tracking-wider text-pink-400 font-bold flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> Zoya's Thought
              </span>
              <button
                onClick={refreshQuote}
                className="p-1 rounded hover:bg-white/5 text-slate-500 hover:text-slate-300 transition-all cursor-pointer"
                title="Refresh quote"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed italic">
              &ldquo;{activeQuote}&rdquo;
            </p>
          </div>

          {/* suggested prompts instruction */}
          {state === "disconnected" && showIntro && (
            <div className="w-full text-center">
              <span className="text-[11px] text-slate-500 tracking-wider">
                Speak to Zoya naturally, she responds purely via audio!
              </span>
            </div>
          )}
        </div>
      </main>

      {/* Settings Panel Slide-out Modal */}
      <AnimatePresence>
        {isSettingsOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/80 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-sm rounded-2xl bg-[#0e0c1a] border border-pink-900/30 p-6 shadow-2xl shadow-pink-950/20 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b border-pink-950/30 pb-4 mb-4">
                <div className="flex items-center gap-2">
                  <Settings className="w-4 h-4 text-pink-400" />
                  <h3 className="font-bold text-base text-slate-100 uppercase tracking-widest">
                    Zoya Settings
                  </h3>
                </div>
                <button
                  onClick={() => setIsSettingsOpen(false)}
                  className="p-1.5 rounded hover:bg-white/5 text-slate-400 hover:text-white transition-all cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Voice selector section */}
              <div className="flex flex-col gap-4">
                <div>
                  <label className="text-xs font-bold text-pink-400 uppercase tracking-widest block mb-2">
                    Choose Vocal Persona
                  </label>
                  <div className="flex flex-col gap-2">
                    {VOICE_OPTIONS.map((voice) => (
                      <button
                        key={voice.id}
                        disabled={state !== "disconnected"}
                        onClick={() => setSelectedVoice(voice.id)}
                        className={`w-full p-3 rounded-xl border text-left transition-all flex flex-col gap-1 ${
                          state !== "disconnected" ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                        } ${
                          selectedVoice === voice.id
                            ? "border-pink-500 bg-pink-950/20 text-white shadow-md shadow-pink-500/10"
                            : "border-slate-800 bg-slate-950/30 text-slate-300 hover:bg-slate-900"
                        }`}
                      >
                        <span className="text-xs font-bold flex items-center gap-1.5">
                          {voice.name}
                          {selectedVoice === voice.id && (
                            <CheckCircle className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                          )}
                        </span>
                        <span className="text-[10px] text-slate-400 leading-normal">
                          {voice.description}
                        </span>
                      </button>
                    ))}
                  </div>
                  {state !== "disconnected" && (
                    <p className="text-[9px] text-pink-400/80 mt-1.5">
                      *Disconnect active session first to toggle voices.
                    </p>
                  )}
                </div>

                {/* Session History Section */}
                <div className="border-t border-pink-950/30 pt-4 mt-2">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-bold text-slate-300 uppercase tracking-widest flex items-center gap-1.5">
                      <Compass className="w-3.5 h-3.5 text-pink-400" />
                      Session History (Last 5)
                    </h4>
                    {websiteActions.length > 0 && (
                      <button
                        onClick={() => setWebsiteActions([])}
                        className="text-[10px] text-pink-400/80 hover:text-pink-400 hover:underline cursor-pointer bg-transparent border-none p-0"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {websiteActions.length === 0 ? (
                    <div className="text-[11px] text-slate-500 italic py-2">
                      No websites opened by Zoya yet. Try asking her to open YouTube or Wikipedia!
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2 max-h-[180px] overflow-y-auto pr-1">
                      {websiteActions.slice(0, 5).map((action) => (
                        <div
                          key={action.id}
                          className="p-2 rounded-lg bg-slate-950/45 border border-pink-950/30 flex items-center justify-between gap-3 text-left hover:border-pink-500/20 transition-all"
                        >
                          <div className="flex-1 min-w-0">
                            <p className="text-[11px] text-slate-200 truncate font-mono" title={action.url}>
                              {action.url}
                            </p>
                            <p className="text-[9px] text-slate-400 flex items-center gap-1.5">
                              <span>
                                {new Date(action.timestamp).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  second: "2-digit",
                                })}
                              </span>
                              <span>•</span>
                              <span className={action.status === "opened" ? "text-emerald-400" : "text-amber-400"}>
                                {action.status === "opened" ? "Opened" : "Blocked/Navigated"}
                              </span>
                            </p>
                          </div>
                          <a
                            href={action.url}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded bg-pink-950/30 border border-pink-500/20 text-pink-400 hover:text-pink-300 hover:bg-pink-950/60 transition-all shrink-0 cursor-pointer"
                            title="Revisit URL"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-pink-950/30 pt-4 mt-2">
                  <h4 className="text-xs font-bold text-slate-300 uppercase tracking-widest mb-2 flex items-center gap-1.5">
                    <HelpCircle className="w-3.5 h-3.5 text-pink-400" />
                    How to talk to Zoya
                  </h4>
                  <ul className="list-disc pl-4 text-[11px] text-slate-400 space-y-1.5 leading-relaxed">
                    <li>Zoya uses <strong className="text-pink-300">Gemini Live API</strong> for raw audio-to-audio streaming. No text chat needed!</li>
                    <li>Toggle the center <strong className="text-pink-300">Talk</strong> button to start.</li>
                    <li>If she speaks and you want to stop her, simply <strong className="text-pink-300">start talking</strong> – she automatically hears and interrupts herself!</li>
                    <li>You can say things like: <strong className="text-slate-300">&ldquo;Open Wikipedia page of artificial intelligence&rdquo;</strong> to trigger her browser tool.</li>
                  </ul>
                </div>
              </div>

              <button
                onClick={() => setIsSettingsOpen(false)}
                className="w-full py-2.5 rounded-xl bg-pink-500 hover:bg-pink-400 text-white font-bold text-xs shadow-md shadow-pink-500/20 transition-all cursor-pointer mt-6"
              >
                Save & Close
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Floating notifications */}
      <div className="fixed bottom-6 right-6 z-40 max-w-sm flex flex-col gap-3">
        <AnimatePresence>
          {notifications.map((notif) => (
            <motion.div
              key={notif.id}
              initial={{ opacity: 0, x: 50, scale: 0.9 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className={`p-3.5 rounded-xl border flex items-start gap-3 shadow-xl backdrop-blur-md ${
                notif.type === "success"
                  ? "bg-emerald-950/85 border-emerald-500/40 text-emerald-100"
                  : notif.type === "warning"
                  ? "bg-amber-950/85 border-amber-500/40 text-amber-100"
                  : notif.type === "error"
                  ? "bg-rose-950/85 border-rose-500/40 text-rose-100"
                  : "bg-slate-950/85 border-slate-800 text-slate-200"
              }`}
            >
              <AlertCircle className={`w-4.5 h-4.5 shrink-0 mt-0.5 ${
                notif.type === "success"
                  ? "text-emerald-400"
                  : notif.type === "warning"
                  ? "text-amber-400"
                  : notif.type === "error"
                  ? "text-rose-400"
                  : "text-blue-400"
              }`} />
              <div className="flex-1 text-xs leading-normal">
                {notif.message}
              </div>
              <button
                onClick={() => removeNotification(notif.id)}
                className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer transition-all"
              >
                <X className="w-3 h-3" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
