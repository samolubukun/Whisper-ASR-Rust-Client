import { useState, useEffect, useRef } from 'react';
import { Mic, MicOff, Download, Trash2, Sparkles } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Utility for Tailwind class merging
 */
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface TranscriptEvent {
  type: 'partial' | 'final' | 'speech_started' | 'connected' | 'disconnected';
  transcript?: string;
  words?: Array<{ text: string; confidence: number }>;
  confidence?: number;
}

// ── Components ───────────────────────────────────────────────────────────────

/**
 * Visualizer Component
 * Renders a dynamic wave or bars based on audio frequency data.
 */
const Visualizer = ({ analyser, isRecording }: { analyser: AnalyserNode | null; isRecording: boolean }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!canvasRef.current || !analyser) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d')!;
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const draw = () => {
      animationRef.current = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(dataArray);

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      
      const width = canvas.width;
      const height = canvas.height;
      const barWidth = (width / bufferLength) * 2.5;
      let barHeight;
      let x = 0;

      // Draw symmetric wave bars
      for (let i = 0; i < bufferLength; i++) {
        barHeight = (dataArray[i] / 255) * height * 0.8;

        // Gradient for bars
        const gradient = ctx.createLinearGradient(0, height / 2 - barHeight / 2, 0, height / 2 + barHeight / 2);
        gradient.addColorStop(0, '#6366f1'); // Indigo-500
        gradient.addColorStop(1, '#a855f7'); // Purple-500

        ctx.fillStyle = isRecording ? gradient : '#e2e8f0'; // Slate-200 if idle
        
        // Rounded rect for bar
        const r = 4;
        const bx = x;
        const by = height / 2 - barHeight / 2;
        const bw = barWidth - 2;
        const bh = Math.max(barHeight, 4); // Always show a tiny sliver

        if (bh > 4 || isRecording) {
            ctx.beginPath();
            ctx.roundRect(bx, by, bw, bh, r);
            ctx.fill();
        }

        x += barWidth;
      }
    };

    draw();
    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [analyser, isRecording]);

  return (
    <div className="w-full h-24 flex items-center justify-center bg-white/50 rounded-2xl border border-slate-100 shadow-inner overflow-hidden">
      <canvas ref={canvasRef} width={600} height={100} className="w-full h-full opacity-80" />
    </div>
  );
};

// ── Main App ─────────────────────────────────────────────────────────────────

export default function App() {
  const [isRecording, setIsRecording] = useState(false);
  const [status, setStatus] = useState<'idle' | 'connected' | 'error' | 'speaking'>('idle');
  const [partial, setPartial] = useState<string>('');
  const [fullHistory, setFullHistory] = useState<Array<{ text: string; time: string; confidence?: number }>>([]);
  
  const wsRef = useRef<WebSocket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: 'smooth'
      });
    }
  }, [fullHistory, partial]);

  const startTranscription = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const ws = new WebSocket('ws://localhost:4002/ws');
      wsRef.current = ws;

      ws.onopen = () => setStatus('connected');
      ws.onclose = () => {
        setStatus('idle');
        setIsRecording(false);
      };
      ws.onerror = () => setStatus('error');

      ws.onmessage = (e) => {
        const event: TranscriptEvent = JSON.parse(e.data);
        switch (event.type) {
          case 'connected':
            setStatus('connected');
            break;
          case 'speech_started':
            setStatus('speaking');
            break;
          case 'partial':
            setPartial(event.transcript || '');
            break;
          case 'final':
            if (event.transcript) {
              setFullHistory(prev => [...prev, { 
                text: event.transcript!, 
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                confidence: event.confidence
              }]);
              setPartial('');
            }
            setStatus('connected');
            break;
        }
      };

      const audioCtx = new AudioContext({ sampleRate: 16000 });
      audioCtxRef.current = audioCtx;

      // Setup Analyser for Visualizer
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      analyserRef.current = analyser;

      await audioCtx.audioWorklet.addModule('/audio-processor.js');
      const source = audioCtx.createMediaStreamSource(stream);
      const processor = new AudioWorkletNode(audioCtx, 'audio-processor');

      processor.port.onmessage = (e) => {
        if (ws.readyState === WebSocket.OPEN) {
          const float32Data = e.data;
          const int16Data = new Int16Array(float32Data.length);
          for (let i = 0; i < float32Data.length; i++) {
            int16Data[i] = Math.max(-1, Math.min(1, float32Data[i])) * 0x7FFF;
          }
          ws.send(int16Data.buffer);
        }
      };

      source.connect(analyser);
      analyser.connect(processor);
      
      setIsRecording(true);
    } catch (err) {
      console.error('Failed to start:', err);
      setStatus('error');
    }
  };

  const stopTranscription = () => {
    setIsRecording(false);
    wsRef.current?.close();
    audioCtxRef.current?.close();
    streamRef.current?.getTracks().forEach(t => t.stop());
    setPartial('');
  };

  const clearHistory = () => {
    if (confirm('Clear transcription history?')) {
      setFullHistory([]);
    }
  };

  const downloadTranscript = () => {
    const text = fullHistory.map(h => `[${h.time}] ${h.text}`).join('\n');
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `whisper-transcript-${new Date().toISOString().split('T')[0]}.txt`;
    a.click();
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col font-sans selection:bg-indigo-100 selection:text-indigo-900">
      {/* Premium Header */}
      <header className="h-16 md:h-20 bg-white/70 backdrop-blur-xl border-b border-slate-200/60 flex items-center justify-between px-4 md:px-8 sticky top-0 z-50">
        <div className="flex items-center gap-3 md:gap-4">
          <div className="size-8 md:size-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-200">
            <Sparkles className="size-4 md:size-5 text-white animate-pulse" />
          </div>
          <div>
            <h1 className="text-sm md:text-base font-bold tracking-tight text-slate-900 leading-tight">Whisper Studio</h1>
            <p className="hidden md:block text-[10px] font-semibold text-slate-400 uppercase tracking-widest">Standalone Engine</p>
          </div>
        </div>
        
        <div className="flex items-center gap-1.5 md:gap-3">
          <div className={cn(
            "flex items-center gap-1.5 md:gap-2 px-3 md:px-4 py-1.5 md:py-2 rounded-full border text-[10px] md:text-xs font-bold transition-all shadow-sm",
            status === 'speaking' ? "bg-rose-50 border-rose-100 text-rose-600" :
            status === 'connected' ? "bg-emerald-50 border-emerald-100 text-emerald-600" :
            status === 'error' ? "bg-amber-50 border-amber-100 text-amber-600" :
            "bg-slate-100 border-slate-200 text-slate-400"
          )}>
            <div className={cn("size-1.5 md:size-2 rounded-full", 
              status === 'speaking' ? "bg-rose-500 animate-ping" :
              status === 'connected' ? "bg-emerald-500" :
              status === 'error' ? "bg-amber-500" : "bg-slate-300"
            )} />
            <span className="hidden sm:inline">{status.toUpperCase()}</span>
          </div>
          
          <div className="h-4 md:h-6 w-px bg-slate-200 mx-1 md:mx-2" />
          
          <button 
            onClick={clearHistory}
            className="p-2 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-rose-500 transition-colors"
            title="Clear History"
          >
            <Trash2 className="size-4 md:size-5" />
          </button>
          
          <button 
            onClick={downloadTranscript}
            disabled={fullHistory.length === 0}
            className="p-2 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-indigo-600 disabled:opacity-20 disabled:cursor-not-allowed transition-all"
            title="Download Transcript"
          >
            <Download className="size-4 md:size-5" />
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 md:px-6 py-6 md:py-10 flex flex-col gap-6 md:gap-10">
        
        {/* Visualizer & Hero */}
        <section className="flex flex-col gap-6 md:gap-8 items-center text-center max-w-2xl mx-auto w-full">
          <div className="space-y-1 md:space-y-2 px-2">
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-black tracking-tight text-slate-900">
              Local Speech <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-600 to-violet-600">Intelligence.</span>
            </h2>
            <p className="text-slate-500 font-medium text-sm md:text-lg">High-fidelity transcription with word-level accuracy.</p>
          </div>

          <Visualizer analyser={analyserRef.current} isRecording={isRecording} />
        </section>

        {/* Transcription Feed */}
        <div className="flex-1 flex flex-col bg-white rounded-[1.5rem] md:rounded-[2.5rem] shadow-xl shadow-slate-200/50 border border-slate-200/50 overflow-hidden relative">
          <div className="absolute top-0 left-0 right-0 h-12 md:h-16 bg-gradient-to-b from-white to-transparent z-10 pointer-events-none" />
          
          <div 
            ref={scrollRef}
            className="flex-1 p-6 md:p-10 overflow-y-auto scrollbar-thin scrollbar-thumb-slate-200 scrollbar-track-transparent space-y-8 md:space-y-10"
          >
            {fullHistory.length === 0 && !partial && (
              <div className="h-full flex flex-col items-center justify-center text-slate-300 gap-4 md:gap-6 opacity-60 py-10 md:py-20">
                <div className="size-16 md:size-20 rounded-2xl md:rounded-3xl bg-slate-50 border-2 border-dashed border-slate-200 flex items-center justify-center">
                  <Mic className="size-6 md:size-8" />
                </div>
                <div className="text-center space-y-1">
                  <p className="text-base md:text-lg font-bold text-slate-400">Quiet in the studio...</p>
                  <p className="text-xs md:text-sm">Click the button below to start your session</p>
                </div>
              </div>
            )}

            {fullHistory.map((item, i) => (
              <div key={i} className="group flex gap-4 md:gap-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
                <div className="flex flex-col items-center gap-2 pt-1 md:pt-1.5">
                  <div className="size-2.5 md:size-3 rounded-full bg-indigo-500 shadow-lg shadow-indigo-200" />
                  <div className="flex-1 w-px bg-slate-100" />
                </div>
                <div className="flex-1 space-y-1 md:space-y-2">
                  <div className="flex items-center gap-2 md:gap-3">
                    <span className="text-[9px] md:text-[10px] font-bold text-slate-400 uppercase tracking-tighter">{item.time}</span>
                    {item.confidence && (
                      <div className="px-1.5 md:px-2 py-0.5 rounded-md bg-emerald-50 text-[9px] md:text-[10px] font-bold text-emerald-600 border border-emerald-100">
                        {Math.round(item.confidence * 100)}% Match
                      </div>
                    )}
                  </div>
                  <p className="text-lg md:text-xl leading-relaxed text-slate-700 font-medium">{item.text}</p>
                </div>
              </div>
            ))}

            {partial && (
              <div className="flex gap-4 md:gap-6 opacity-60">
                <div className="flex flex-col items-center pt-1 md:pt-1.5">
                  <div className="size-2.5 md:size-3 rounded-full bg-violet-400 animate-pulse shadow-lg shadow-violet-200" />
                </div>
                <div className="flex-1 space-y-1 md:space-y-2">
                  <span className="text-[9px] md:text-[10px] font-bold text-slate-300 uppercase tracking-tighter">Real-time</span>
                  <p className="text-lg md:text-xl leading-relaxed text-slate-500 font-medium italic">{partial}...</p>
                </div>
              </div>
            )}
          </div>
          
          <div className="absolute bottom-0 left-0 right-0 h-12 md:h-16 bg-gradient-to-t from-white to-transparent z-10 pointer-events-none" />
        </div>
      </main>

      {/* Floating Control Bar */}
      <div className="h-24 md:h-32 flex items-center justify-center sticky bottom-0 z-50 px-4">
        <div className="bg-white/80 backdrop-blur-2xl border border-slate-200 p-1.5 md:p-2 rounded-2xl md:rounded-3xl shadow-2xl flex items-center gap-2 w-full max-w-sm md:max-w-none md:w-auto">
          <button
            onClick={isRecording ? stopTranscription : startTranscription}
            className={cn(
              "flex-1 md:flex-none group flex items-center justify-center gap-3 md:gap-4 px-6 md:px-10 py-4 md:py-5 rounded-xl md:rounded-2xl font-black transition-all active:scale-95 shadow-lg text-sm md:text-base",
              isRecording 
                ? "bg-rose-500 hover:bg-rose-600 text-white shadow-rose-200" 
                : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-200"
            )}
          >
            {isRecording ? (
              <><MicOff className="size-5 md:size-6" /> END SESSION</>
            ) : (
              <><Mic className="size-5 md:size-6" /> START RECORDING</>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
