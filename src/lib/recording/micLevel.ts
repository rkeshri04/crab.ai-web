// Listens to the microphone's level next to speech recognition, to tell whether
// someone is speaking. The audio is only measured: nothing is recorded, stored or
// sent anywhere.

const SAMPLE_MS = 200;
/** Anything quieter (about -40 dB) is never speech. */
const MIN_SPEECH_LEVEL = 0.01;
/** Speech stands this many times above the background noise. */
const SPEECH_OVER_NOISE = 3;
/** The least the background is taken to be, so that it can always rise again. */
const MIN_NOISE_LEVEL = 0.001;
/** How fast the background estimate climbs towards a louder room, per sample. */
const NOISE_RISE = 1.02;

/**
 * Tells speech from the room it is in. The background is the quietest recent
 * level: speech has gaps that keep it low, while a fan or a hum has none and
 * soon becomes the background itself.
 */
export function createSpeechDetector(): (level: number) => boolean {
  let noise: number | null = null;
  return (level) => {
    if (level <= 0) return false; // no signal yet, which says nothing about the room
    noise = Math.max(MIN_NOISE_LEVEL, Math.min(level, (noise ?? level) * NOISE_RISE));
    return level >= MIN_SPEECH_LEVEL && level >= noise * SPEECH_OVER_NOISE;
  };
}

/** Root mean square of the samples: 0 is silence, 1 is full scale. */
function loudness(samples: Float32Array) {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

export interface MicLevelMeter {
  /** Starts measuring, unless already doing so. Call once the microphone is allowed. */
  open(): void;
  /** Releases the microphone for good. */
  close(): void;
}

/**
 * `onSample` is told several times a second whether someone is speaking. If the
 * microphone can't be measured it is never called, and the next open() tries again.
 */
export function createMicLevelMeter(onSample: (speech: boolean) => void): MicLevelMeter {
  let release: (() => void) | null = null;
  let opening = false;
  let closed = false;

  async function measure() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const stopTracks = () => stream.getTracks().forEach((track) => track.stop());
    if (closed) return stopTracks();

    let context: AudioContext | undefined;
    try {
      context = new AudioContext();
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const isSpeech = createSpeechDetector();
      const resume = () => void context!.resume().catch((error: unknown) => console.warn("Couldn't measure the microphone yet.", error));

      const timer = window.setInterval(() => {
        // A suspended context reads silence; browsers may suspend it at any time.
        if (context!.state !== "running") return resume();
        analyser.getFloatTimeDomainData(samples);
        onSample(isSpeech(loudness(samples)));
      }, SAMPLE_MS);

      release = () => {
        release = null;
        window.clearInterval(timer);
        stopTracks();
        void context!.close().catch((error: unknown) => console.warn("Couldn't close the microphone meter.", error));
      };
      // The device was unplugged or taken away; the next open() finds another.
      stream.getTracks().forEach((track) => track.addEventListener("ended", () => release?.()));
    } catch (error) {
      stopTracks();
      void context?.close().catch(() => {});
      throw error;
    }
  }

  return {
    open() {
      if (closed || opening || release) return;
      opening = true;
      measure()
        .catch((error: unknown) => console.warn("Can't watch the microphone for stalled speech recognition.", error))
        .finally(() => (opening = false));
    },
    close() {
      closed = true;
      release?.();
    },
  };
}
