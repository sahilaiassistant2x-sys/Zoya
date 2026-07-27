import React, { useEffect, useRef } from "react";
import { LiveState } from "../types";

interface VoiceVisualizerProps {
  state: LiveState;
  volume: number; // Normalized 0 to 1
}

export const VoiceVisualizer: React.FC<VoiceVisualizerProps> = ({ state, volume }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationId: number;
    let phase = 0;
    
    let targetTiltX = 0;
    let targetTiltY = 0;
    let currentTiltX = 0;
    let currentTiltY = 0;

    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (e.gamma !== null && e.beta !== null) {
        // gamma is left/right (-90 to 90)
        targetTiltX = Math.max(-1, Math.min(1, e.gamma / 45));
        // beta is front/back (-180 to 180), assume resting angle is around 45 degrees
        targetTiltY = Math.max(-1, Math.min(1, (e.beta - 45) / 45));
      }
    };
    window.addEventListener("deviceorientation", handleOrientation);

    // Resize canvas to its element size (device pixel ratio for sharpness)
    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.scale(dpr, dpr);
    };

    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);

    // Render loop
    const render = () => {
      const rect = canvas.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;
      
      currentTiltX += (targetTiltX - currentTiltX) * 0.08;
      currentTiltY += (targetTiltY - currentTiltY) * 0.08;
      
      const maxOffset = 25; // max pixels to shift
      const centerX = width / 2 + (currentTiltX * maxOffset);
      const centerY = height / 2 + (currentTiltY * maxOffset);

      ctx.clearRect(0, 0, width, height);
      phase += 0.05;

      // Draw shadow and glow settings
      ctx.shadowBlur = 20;

      if (state === "disconnected") {
        // Disconnected: Dim, slowly pulsing violet sphere
        const pulse = 1 + Math.sin(phase * 0.3) * 0.05;
        const radius = 50 * pulse;

        ctx.shadowColor = "rgba(99, 102, 241, 0.2)"; // Indigo
        ctx.fillStyle = "rgba(30, 27, 75, 0.6)"; // Deep dark indigo
        ctx.strokeStyle = "rgba(99, 102, 241, 0.4)";
        ctx.lineWidth = 1.5;

        ctx.beginPath();
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Outer slow-rotating ring
        ctx.strokeStyle = "rgba(99, 102, 241, 0.15)";
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius + 20 + Math.sin(phase * 0.1) * 5, 0, Math.PI * 2);
        ctx.stroke();

      } else if (state === "connecting") {
        // Connecting: Fast spinning scanning ring with cyan glow
        ctx.shadowColor = "rgba(6, 182, 212, 0.8)"; // Cyan
        ctx.strokeStyle = "rgba(6, 182, 212, 0.8)";
        ctx.lineWidth = 3;

        // Draw an arc spinning
        ctx.beginPath();
        ctx.arc(centerX, centerY, 60, phase * 1.5, phase * 1.5 + Math.PI * 0.6);
        ctx.stroke();

        // Draw a second dimmer arc spinning counter-clockwise
        ctx.strokeStyle = "rgba(6, 182, 212, 0.3)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(centerX, centerY, 70, -phase * 1.0, -phase * 1.0 + Math.PI * 1.2);
        ctx.stroke();

        // Central small core
        ctx.fillStyle = "rgba(6, 182, 212, 0.2)";
        ctx.beginPath();
        ctx.arc(centerX, centerY, 20 + Math.sin(phase * 2) * 2, 0, Math.PI * 2);
        ctx.fill();

      } else if (state === "idle") {
        // Idle: Breath-like pulsing pink-purple glowing orb
        const pulse = 1 + Math.sin(phase * 0.2) * 0.08;
        const radius = 60 * pulse;

        // Outer glow aura
        const gradient = ctx.createRadialGradient(centerX, centerY, radius * 0.3, centerX, centerY, radius + 40);
        gradient.addColorStop(0, "rgba(236, 72, 153, 0.4)"); // Pink-500
        gradient.addColorStop(0.5, "rgba(168, 85, 247, 0.15)"); // Purple-500
        gradient.addColorStop(1, "rgba(168, 85, 247, 0)");

        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius + 40, 0, Math.PI * 2);
        ctx.fill();

        // Core sphere
        ctx.shadowColor = "rgba(236, 72, 153, 0.6)";
        ctx.fillStyle = "rgba(15, 12, 30, 0.85)";
        ctx.strokeStyle = "rgba(236, 72, 153, 0.7)";
        ctx.lineWidth = 2.5;

        ctx.beginPath();
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Orbital particles (floating dots around orb)
        for (let i = 0; i < 4; i++) {
          const angle = phase * 0.15 + (i * Math.PI) / 2;
          const dist = radius + 25 + Math.sin(phase * 0.5 + i) * 6;
          const px = centerX + Math.cos(angle) * dist;
          const py = centerY + Math.sin(angle) * dist;

          ctx.fillStyle = "rgba(236, 72, 153, 0.8)";
          ctx.beginPath();
          ctx.arc(px, py, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }

      } else if (state === "listening") {
        // Listening: Fluid reactive wave that responds to microphone volume (green/cyan)
        const baseRadius = 60;
        const currentAmp = volume * 55; // Reacts to volume
        const pulse = 1 + Math.sin(phase * 0.3) * 0.05;
        const radius = baseRadius * pulse;

        // Radial glow
        ctx.shadowColor = "rgba(16, 185, 129, 0.5)"; // Emerald
        const grad = ctx.createRadialGradient(centerX, centerY, radius * 0.2, centerX, centerY, radius + 30 + currentAmp);
        grad.addColorStop(0, "rgba(16, 185, 129, 0.3)");
        grad.addColorStop(0.7, "rgba(6, 182, 212, 0.1)"); // Cyan
        grad.addColorStop(1, "rgba(6, 182, 212, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius + 30 + currentAmp, 0, Math.PI * 2);
        ctx.fill();

        // Render wavy outline based on frequency modulation simulation
        ctx.strokeStyle = "rgba(16, 185, 129, 0.9)";
        ctx.lineWidth = 3;
        ctx.shadowColor = "rgba(16, 185, 129, 0.8)";
        ctx.beginPath();

        const numPoints = 80;
        for (let i = 0; i < numPoints; i++) {
          const angle = (i * Math.PI * 2) / numPoints;
          const sineVal = Math.sin(angle * 7 + phase * 1.5) * (5 + currentAmp);
          const cosVal = Math.cos(angle * 4 - phase * 0.8) * (3 + currentAmp * 0.4);
          const r = radius + sineVal + cosVal;

          const px = centerX + Math.cos(angle) * r;
          const py = centerY + Math.sin(angle) * r;

          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();

        // Inner core
        ctx.fillStyle = "rgba(11, 25, 20, 0.9)";
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius - 8, 0, Math.PI * 2);
        ctx.fill();

      } else if (state === "speaking") {
        // Speaking: Gorgeous exploding soundwave rings in pink-magenta-gold
        const baseRadius = 65;
        const voiceAmp = volume * 100; // Multiplies reactive size significantly

        ctx.shadowColor = "rgba(244, 63, 94, 0.8)"; // Rose pink

        // Multiple overlapping wavy concentric rings
        const layers = [
          { color: "rgba(244, 63, 94, 0.75)", freq: 5, ampMult: 0.9, speed: 2 },
          { color: "rgba(168, 85, 247, 0.5)", freq: 8, ampMult: 0.6, speed: -1.4 },
          { color: "rgba(251, 191, 36, 0.45)", freq: 3, ampMult: 0.4, speed: 2.8 } // Gold accent
        ];

        layers.forEach((layer, lIdx) => {
          ctx.strokeStyle = layer.color;
          ctx.lineWidth = lIdx === 0 ? 3.5 : 1.8;
          ctx.beginPath();

          const numPoints = 120;
          for (let i = 0; i <= numPoints; i++) {
            const angle = (i * Math.PI * 2) / numPoints;
            // Ripple wave based on layer settings and current voice amplitude
            const wave = Math.sin(angle * layer.freq + phase * layer.speed) * (4 + voiceAmp * layer.ampMult);
            const r = baseRadius + wave;

            const px = centerX + Math.cos(angle) * r;
            const py = centerY + Math.sin(angle) * r;

            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        });

        // Glowing core
        const grad = ctx.createRadialGradient(centerX, centerY, 10, centerX, centerY, baseRadius - 10);
        grad.addColorStop(0, "rgba(244, 63, 94, 0.4)");
        grad.addColorStop(0.8, "rgba(15, 10, 25, 0.95)");
        grad.addColorStop(1, "rgba(244, 63, 94, 0.2)");

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(centerX, centerY, baseRadius - 5, 0, Math.PI * 2);
        ctx.fill();
        
        ctx.strokeStyle = "rgba(244, 63, 94, 0.5)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      animationId = requestAnimationFrame(render);
    };

    render();

    return () => {
      window.removeEventListener("resize", resizeCanvas);
      window.removeEventListener("deviceorientation", handleOrientation);
      cancelAnimationFrame(animationId);
    };
  }, [state, volume]);

  return (
    <div className="relative w-full h-full min-h-[220px] max-h-[350px] flex items-center justify-center overflow-hidden">
      <canvas ref={canvasRef} className="w-full h-full max-w-[400px] max-h-[400px] aspect-square" />
    </div>
  );
};
