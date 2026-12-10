"use client";

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

let context: AudioContext | null = null;
let output: AudioNode | null = null;

/**
 * يجب استدعاؤها داخل ضغطة المستخدم: المتصفحات لا تسمح بتشغيل صوت قبل تفاعل.
 * على iOS 16.4+ نطلب جلسة "playback" كي لا يكتم مفتاح الصامت النغمة.
 */
export function unlockAudio(): boolean {
  try {
    const session = (navigator as AudioSessionNavigator).audioSession;
    if (session) session.type = "playback";
    if (!context) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return false;
      context = new Ctor();
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.ratio.value = 4;
      compressor.connect(context.destination);
      output = compressor;
    }
    void context.resume();
    const silent = context.createBufferSource();
    silent.buffer = context.createBuffer(1, 1, 22050);
    silent.connect(context.destination);
    silent.start();
    return true;
  } catch {
    return false;
  }
}

export function isAudioUnlocked() {
  return context?.state === "running";
}

/** نغمة جرس ثلاثية تُولَّد برمجياً، فلا ملفات صوتية تتأخر في التحميل. */
export function playChime(volume = 0.9) {
  if (!context || !output) return;
  if (context.state !== "running") void context.resume();
  const start = context.currentTime + 0.02;
  const notes: [frequency: number, offset: number][] = [
    [1318.5, 0],
    [1046.5, 0.2],
    [1568, 0.4],
  ];
  for (const [frequency, offset] of notes) {
    for (const [type, multiple, level] of [
      ["sine", 1, 1],
      ["triangle", 2, 0.25],
    ] as const) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      oscillator.frequency.value = frequency * multiple;
      const at = start + offset;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(volume * level, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
      oscillator.connect(gain).connect(output);
      oscillator.start(at);
      oscillator.stop(at + 0.95);
    }
  }
}

const VIBRATION = [500, 150, 500, 150, 900];

export function vibrate(pattern: number | number[] = VIBRATION) {
  try {
    navigator.vibrate?.(pattern);
  } catch {}
}

/** يرن ويهتز كل دورة حتى يُستدعى الإيقاف أو تنقضي المدة القصوى. */
export function startAlarm(maxDurationMs = 3 * 60 * 1000): () => void {
  const ring = () => {
    playChime();
    vibrate();
  };
  ring();
  const timer = setInterval(ring, 2600);
  const limit = setTimeout(() => clearInterval(timer), maxDurationMs);
  return () => {
    clearInterval(timer);
    clearTimeout(limit);
    try {
      navigator.vibrate?.(0);
    } catch {}
  };
}
