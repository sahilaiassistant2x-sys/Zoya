/**
 * AudioStreamer manages microphone input capture (downsampled to 16kHz PCM16)
 * and model output playback (24kHz PCM16 gapless queue) with real-time visual analysis.
 */
export class AudioStreamer {
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  
  private micAnalyser: AnalyserNode | null = null;
  private speakerAnalyser: AnalyserNode | null = null;
  private speakerGain: GainNode | null = null;

  private nextStartTime = 0;
  private audioQueue: AudioBufferSourceNode[] = [];
  
  // Callbacks
  private onAudioInput: ((base64Pcm: string) => void) | null = null;
  private onPlaybackFinished: (() => void) | null = null;

  constructor(
    onAudioInput: (base64Pcm: string) => void,
    onPlaybackFinished: () => void
  ) {
    this.onAudioInput = onAudioInput;
    this.onPlaybackFinished = onPlaybackFinished;
  }

  /**
   * Initialize and start capture and playback
   */
  async start() {
    try {
      // 1. Initialize input AudioContext at 16000Hz (downsamples natively!)
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      this.inputCtx = new AudioContextClass({ sampleRate: 16000 });
      
      // 2. Initialize output AudioContext at 24000Hz
      this.outputCtx = new AudioContextClass({ sampleRate: 24000 });

      // 3. Request microphone access
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      // Resume context if suspended
      if (this.inputCtx.state === "suspended") {
        await this.inputCtx.resume();
      }
      if (this.outputCtx.state === "suspended") {
        await this.outputCtx.resume();
      }

      // 4. Connect microphone and analyser
      this.sourceNode = this.inputCtx.createMediaStreamSource(this.stream);
      this.micAnalyser = this.inputCtx.createAnalyser();
      this.micAnalyser.fftSize = 256;
      this.sourceNode.connect(this.micAnalyser);

      // 5. Connect capture processor
      // ScriptProcessorNode is highly reliable for real-time PCM streaming across browsers
      this.processorNode = this.inputCtx.createScriptProcessor(2048, 1, 1);
      this.micAnalyser.connect(this.processorNode);
      this.processorNode.connect(this.inputCtx.destination);

      this.processorNode.onaudioprocess = (e) => {
        const channelData = e.inputBuffer.getChannelData(0);
        const pcmBuffer = this.float32ToPcm16(channelData);
        const base64 = this.arrayBufferToBase64(pcmBuffer);
        if (this.onAudioInput) {
          this.onAudioInput(base64);
        }
      };

      // 6. Setup speaker output chain
      this.speakerGain = this.outputCtx.createGain();
      this.speakerAnalyser = this.outputCtx.createAnalyser();
      this.speakerAnalyser.fftSize = 256;
      
      this.speakerGain.connect(this.speakerAnalyser);
      this.speakerAnalyser.connect(this.outputCtx.destination);

      this.nextStartTime = 0;
      this.audioQueue = [];

      // Start tick to monitor speaking finish
      this.startPlaybackMonitor();

    } catch (err) {
      console.error("Failed to start AudioStreamer:", err);
      this.stop();
      throw err;
    }
  }

  /**
   * Stop both capture and playback, cleaning up all nodes
   */
  stop() {
    // 1. Stop mic capture
    if (this.processorNode) {
      this.processorNode.onaudioprocess = null;
      try { this.processorNode.disconnect(); } catch (e) {}
      this.processorNode = null;
    }

    if (this.sourceNode) {
      try { this.sourceNode.disconnect(); } catch (e) {}
      this.sourceNode = null;
    }

    if (this.micAnalyser) {
      try { this.micAnalyser.disconnect(); } catch (e) {}
      this.micAnalyser = null;
    }

    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }

    // 2. Stop audio playback and clear queue
    this.stopPlayback();

    if (this.speakerGain) {
      try { this.speakerGain.disconnect(); } catch (e) {}
      this.speakerGain = null;
    }

    if (this.speakerAnalyser) {
      try { this.speakerAnalyser.disconnect(); } catch (e) {}
      this.speakerAnalyser = null;
    }

    // 3. Close AudioContexts
    if (this.inputCtx) {
      this.inputCtx.close();
      this.inputCtx = null;
    }

    if (this.outputCtx) {
      this.outputCtx.close();
      this.outputCtx = null;
    }
  }

  /**
   * Stop current playing audio immediately and clear the queue
   */
  stopPlayback() {
    this.audioQueue.forEach((source) => {
      try {
        source.stop();
        source.disconnect();
      } catch (e) {
        // already stopped
      }
    });
    this.audioQueue = [];
    this.nextStartTime = 0;
  }

  /**
   * Feed a raw Base64 PCM16 chunk (at 24kHz) into the playback queue
   */
  playAudioChunk(base64Pcm: string) {
    if (!this.outputCtx || !this.speakerGain) return;

    try {
      const float32 = this.base64ToFloat32Pcm(base64Pcm);
      const buffer = this.outputCtx.createBuffer(1, float32.length, 24000);
      buffer.getChannelData(0).set(float32);

      const source = this.outputCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.speakerGain);

      const currentTime = this.outputCtx.currentTime;
      if (this.nextStartTime < currentTime) {
        // If the queue has stalled, catch up to current time
        this.nextStartTime = currentTime;
      }

      source.start(this.nextStartTime);
      this.nextStartTime += buffer.duration;
      this.audioQueue.push(source);

      // Clean up old source nodes from the queue to save memory
      source.onended = () => {
        const index = this.audioQueue.indexOf(source);
        if (index > -1) {
          this.audioQueue.splice(index, 1);
        }
      };

    } catch (e) {
      console.error("Error playing audio chunk:", e);
    }
  }

  /**
   * Periodically check if the queued speaker audio has finished playing.
   */
  private startPlaybackMonitor() {
    const check = () => {
      if (!this.outputCtx) return;
      
      const currentTime = this.outputCtx.currentTime;
      // If we are waiting, and the nextStartTime has passed, we've finished playback
      if (this.nextStartTime > 0 && currentTime >= this.nextStartTime) {
        this.nextStartTime = 0;
        if (this.onPlaybackFinished) {
          this.onPlaybackFinished();
        }
      }
      
      if (this.outputCtx) {
        requestAnimationFrame(check);
      }
    };
    requestAnimationFrame(check);
  }

  /**
   * Get the real-time volume level of the microphone (listening state)
   * Returns a value between 0.0 and 1.0
   */
  getMicVolume(): number {
    if (!this.micAnalyser) return 0;
    return this.getAnalyserVolume(this.micAnalyser);
  }

  /**
   * Get the real-time volume level of the speakers (speaking state)
   * Returns a value between 0.0 and 1.0
   */
  getSpeakerVolume(): number {
    if (!this.speakerAnalyser) return 0;
    return this.getAnalyserVolume(this.speakerAnalyser);
  }

  /**
   * Calculate average volume from frequency data
   */
  private getAnalyserVolume(analyser: AnalyserNode): number {
    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(dataArray);
    
    let sum = 0;
    let count = 0;
    // Look at middle-to-low range frequency bins for voice volume
    for (let i = 0; i < dataArray.length; i++) {
      sum += dataArray[i];
      count++;
    }
    
    const average = count > 0 ? sum / count : 0;
    return average / 255.0; // Normalised to [0, 1]
  }

  /**
   * Convert Float32 audio channel values to 16-bit PCM little-endian Buffer
   */
  private float32ToPcm16(float32Array: Float32Array): ArrayBuffer {
    const buffer = new ArrayBuffer(float32Array.length * 2);
    const view = new DataView(buffer);
    for (let i = 0; i < float32Array.length; i++) {
      const s = Math.max(-1, Math.min(1, float32Array[i]));
      const val = s < 0 ? s * 0x8000 : s * 0x7fff;
      view.setInt16(i * 2, val, true); // true = little-endian
    }
    return buffer;
  }

  /**
   * Decode Base64 raw 16-bit PCM to Float32 audio values
   */
  private base64ToFloat32Pcm(base64: string): Float32Array {
    const binaryString = atob(base64);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    const int16Array = new Int16Array(bytes.buffer);
    const float32Array = new Float32Array(int16Array.length);
    for (let i = 0; i < int16Array.length; i++) {
      float32Array[i] = int16Array[i] / 32768.0;
    }
    return float32Array;
  }

  /**
   * ArrayBuffer helper to Base64 String
   */
  private arrayBufferToBase64(buffer: ArrayBuffer): string {
    let binary = "";
    const bytes = new Uint8Array(buffer);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
}
