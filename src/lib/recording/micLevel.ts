// Listens to the microphone's level next to speech recognition, to draw the wave
// on screen and to tell whether someone is speaking: a sound has to stand out from the room and have the pitch
// of a voice, so typing and knocks don't count. The audio is only measured: nothing is recorded, stored or
// sent anywhere.

/** How often speech is judged. The stall watch counts on this. */
const SAMPLE_MS = 200;
/** How often the loudness is read, often enough for the wave to look live. */
const LEVEL_MS = 50;
/** Anything quieter (about -40 dB) is never speech. */
const MIN_SPEECH_LEVEL = 0.01;
/** Speech stands this many times above the background noise. */
const SPEECH_OVER_NOISE = 3;
/** The least the background is taken to be, so that it can always rise again. */
const MIN_NOISE_LEVEL = 0.001;
/** How fast the background estimate climbs towards a louder room, per sample. */
const NOISE_RISE = 1.02;
/** The range a speaking voice's pitch falls in. */
const MIN_PITCH_HZ = 70;
const MAX_PITCH_HZ = 400;
/** How alike the sound and itself one pitch period later must be, out of 1. */
const MIN_PERIODICITY = 0.5;
/** A voice lasts through a reading; a knock leaves one half of it nearly empty. */
const MIN_HALF_ENERGY_RATIO = 0.1;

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

/** Whether both halves of the reading carry a comparable share of the sound. */
function sustained(samples: Float32Array) {
  const half = samples.length >> 1;
  const first = loudness(samples.subarray(0, half)) ** 2;
  const second = loudness(samples.subarray(half)) ** 2;
  return Math.min(first, second) >= Math.max(first, second) * MIN_HALF_ENERGY_RATIO;
}

/**
 * Whether the sound lasts and repeats at the pitch of a voice. Vowels do; key clicks,
 * knocks and hiss don't. Music and other people's voices do too: this can't tell
 * them from the speaker.
 */
export function isVoiced(samples: Float32Array, sampleRate: number): boolean {
  if (!sustained(samples)) return false;
  let mean = 0;
  for (const sample of samples) mean += sample / samples.length;

  const shortest = Math.floor(sampleRate / MAX_PITCH_HZ);
  const longest = Math.min(Math.ceil(sampleRate / MIN_PITCH_HZ), samples.length >> 1);
  // Any smooth sound is like itself a moment later. Only a likeness that returns
  // after having gone means that it repeats.
  let gone = false;
  for (let lag = 1; lag <= longest; lag++) {
    let product = 0;
    let energy = 0;
    for (let i = 0; i + lag < samples.length; i++) {
      const now = samples[i] - mean;
      const later = samples[i + lag] - mean;
      product += now * later;
      energy += now * now + later * later;
    }
    // Measured against both stretches, so a sound that is dying away scores lower.
    const likeness = energy > 0 ? (2 * product) / energy : 0;
    if (likeness < 0) gone = true;
    else if (gone && lag >= shortest && likeness >= MIN_PERIODICITY) return true;
  }
  return false;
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
  /** Releases the microphone until the next open(). */
  pause(): void;
  /** Releases the microphone for good. */
  close(): void;
}

/**
 * `onSample` is told several times a second whether someone is speaking, and
 * `onLevel` the loudness, more often. If the microphone can't be measured neither
 * is called, and the next open() tries again.
 */
export function createMicLevelMeter(onSample: (speech: boolean) => void, onLevel?: (level: number) => void): MicLevelMeter {
  let release: (() => void) | null = null;
  let opening = false;
  let closed = false;
  /** False once paused, also for a microphone that is still on its way. */
  let wanted = false;

  async function measure() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const stopTracks = () => stream.getTracks().forEach((track) => track.stop());
    if (closed || !wanted) return stopTracks();

    let context: AudioContext | undefined;
    try {
      context = new AudioContext();
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const standsOut = createSpeechDetector();
      const resume = () => void context!.resume().catch((error: unknown) => console.warn("Couldn't measure the microphone yet.", error));

      const levelTimer = window.setInterval(() => {
        if (context!.state !== "running") return;
        analyser.getFloatTimeDomainData(samples);
        onLevel?.(loudness(samples));
      }, LEVEL_MS);

      const timer = window.setInterval(() => {
        // A suspended context reads silence; browsers may suspend it at any time.
        if (context!.state !== "running") return resume();
        analyser.getFloatTimeDomainData(samples);
        onSample(standsOut(loudness(samples)) && isVoiced(samples, context!.sampleRate));
      }, SAMPLE_MS);

      release = () => {
        release = null;
        window.clearInterval(timer);
        window.clearInterval(levelTimer);
        onLevel?.(0);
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
      wanted = true;
      if (closed || opening || release) return;
      opening = true;
      measure()
        .catch((error: unknown) => console.warn("Can't watch the microphone for stalled speech recognition.", error))
        .finally(() => (opening = false));
    },
    pause() {
      wanted = false;
      release?.();
    },
    close() {
      closed = true;
      release?.();
    },
  };
}
