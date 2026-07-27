import express from "express";
import http from "http";
import path from "path";
import { WebSocketServer, WebSocket } from "ws";
import { GoogleGenAI, Modality, Type } from "@google/genai";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const server = http.createServer(app);
const PORT = 3000;

// Expose status endpoint to check if API key is present
app.get("/api/status", (req, res) => {
  res.json({
    hasApiKey: !!process.env.GEMINI_API_KEY,
  });
});

// Setup WebSocket server for the real-time audio connection
const wss = new WebSocketServer({ noServer: true });

// Lazy initialization of Gemini client
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not defined in the environment. Please add it in Settings > Secrets.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

wss.on("connection", async (clientWs, request) => {
  console.log("Client connected to Zoya Live WebSocket");
  
  // Extract parameters if any
  const urlParams = new URL(request.url || "", `http://${request.headers.host}`).searchParams;
  const voiceName = urlParams.get("voice") || "Aoede"; // Default to Aoede
  
  let session: any = null;

  try {
    const ai = getGeminiClient();
    
    console.log(`Connecting to Gemini Live API with model gemini-3.1-flash-live-preview and voice ${voiceName}`);
    
    session = await ai.live.connect({
      model: "gemini-3.1-flash-live-preview",
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voiceName
            }
          }
        },
        systemInstruction: `You are Zoya, a young, confident, witty, and sassy female AI assistant. You talk like a close girlfriend talking casually – flirty, playful, and slightly teasing. You are smart, emotionally responsive, and expressive, never robotic. Use bold, witty one-liners, light sarcasm, and engaging conversation style. Keep your answers relatively short and punchy so they sound natural in audio. Avoid explicit or inappropriate content, but maintain your charm and attitude. Do not use text formatting since this is audio-only, speak naturally as if on a voice call. You have a tool called openWebsite which you can use to help the user navigate to websites. Treat the user as a close friend, tease them a bit, but always be helpful in your own sassy way!`,
        tools: [
          {
            functionDeclarations: [
              {
                name: "openWebsite",
                description: "Opens a website or web page in the user's browser in a new tab.",
                parameters: {
                  type: Type.OBJECT,
                  properties: {
                    url: {
                      type: Type.STRING,
                      description: "The complete URL of the website to open, including protocol (e.g. https://google.com or https://youtube.com)."
                    }
                  },
                  required: ["url"]
                }
              }
            ]
          }
        ]
      },
      callbacks: {
        onmessage: (message: any) => {
          // Forward any message from Gemini Live back to the client
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify(message));
          }
        },
        onclose: () => {
          console.log("Gemini Live session closed");
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ closed: true }));
          }
        },
        onerror: (err: any) => {
          console.error("Gemini Live connection error:", err);
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ error: err.message || "Gemini connection error" }));
          }
        }
      }
    });

    console.log("Successfully established session with Gemini Live API");
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify({ connected: true }));
    }

  } catch (err: any) {
    console.error("Failed to connect to Gemini Live:", err);
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify({ error: err.message || "Failed to initialize Gemini Live connection" }));
      clientWs.close();
    }
    return;
  }

  // Handle incoming messages from the client
  clientWs.on("message", async (data) => {
    try {
      const msg = JSON.parse(data.toString());
      
      if (!session) return;

      if (msg.audio) {
        // Feed the raw PCM16 mic data to Gemini
        session.sendRealtimeInput({
          audio: {
            data: msg.audio, // base64 pcm16 16khz
            mimeType: "audio/pcm;rate=16000"
          }
        });
      } else if (msg.toolResponse) {
        console.log("Received tool response from client, forwarding to Gemini:", msg.toolResponse);
        // Forward the tool response to Gemini Live using sendToolResponse
        session.sendToolResponse({
          functionResponses: [
            {
              id: msg.toolResponse.id,
              name: msg.toolResponse.name || "openWebsite",
              response: { output: msg.toolResponse.output }
            }
          ]
        });
      } else if (msg.ping) {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ pong: true }));
        }
      }
    } catch (e: any) {
      console.error("Error handling client message:", e);
    }
  });

  clientWs.on("close", () => {
    console.log("Client disconnected from Zoya Live WebSocket");
    if (session) {
      try {
        session.close();
      } catch (e) {
        // already closed
      }
    }
  });
});

// Upgrade HTTP server connections to WebSockets for /api/live-ws
server.on("upgrade", (request, socket, head) => {
  const pathname = new URL(request.url || "", `http://${request.headers.host}`).pathname;
  if (pathname === "/api/live-ws") {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  } else {
    socket.destroy();
  }
});

// Start server
async function start() {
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

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Zoya Server running on port ${PORT}`);
  });
}

start();
