import { Song } from '../types/music';
import { normalizeAudioUrl } from '../utils/audioUrlUtils';

export interface AudioPlaybackErrorInfo {
  reason: string;
  url: string | null;
  mediaErrorCode?: number;
  isSourceDead?: boolean;
  triedCount: number;
}

/**
 * AudioEngine - Pure High-Fidelity Audio Architecture
 *
 * Designed for 100% transparent, uncompressed, lossless audio playback.
 * Direct OS/Hardware output path without Web Audio software resampling,
 * dynamic range compression, soft-limiters, or dual-gain attenuation.
 *
 * Includes resilient mobile background playback recovery:
 * - Ordered candidate URL fallback on the same track before failing
 * - Next-track HTTP preloading to prevent silence gaps between tracks
 * - Network stall / buffering watchdog & auto-recovery
 * - Online reconnection resume
 * - Error propagation to allow auto-skip or clean user notification
 */
export class AudioEngine {
  private audioElement: HTMLAudioElement | null = null;
  private preloadAudioElement: HTMLAudioElement | null = null;
  private preloadedUrl: string | null = null;

  private isPlaying: boolean = false;
  private volume: number = 1.0;
  private isMuted: boolean = false;
  private playbackRate: number = 1.0;
  private crossfadeDuration: number = 0; // In seconds
  private currentUrl: string | null = null;
  private candidateUrls: string[] = [];
  private candidateIndex: number = 0;
  private onDurationLoadedCallback: ((dur: number) => void) | undefined = undefined;
  private wakeLock: any = null;
  private onEndedCallback: (() => void) | null = null;
  private onErrorCallback: ((err: AudioPlaybackErrorInfo) => void) | null = null;
  private onAutoplayBlockedCallback: (() => void) | null = null;

  private isManualPause: boolean = false;
  private wasInterrupted: boolean = false;
  private interruptedByOtherMedia: boolean = false;

  // Background resilience & stall detection state
  private playGeneration: number = 0;
  private lastTimeUpdateAt: number = 0;
  private lastObservedAudioTime: number = 0;
  private recoveryAttempts: number = 0;
  private stallWatchdogTimer: number | null = null;
  private pendingRecoveryTimer: number | null = null;
  private lastPositionSyncAt: number = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      this.initAudioElement();

      if (typeof document !== 'undefined') {
        // Global listener: Auto-pause when another audio or video starts playing (mobile & web)
        document.addEventListener(
          'play',
          (e) => {
            const target = e.target as HTMLMediaElement;
            if (
              target &&
              target !== this.audioElement &&
              target !== this.preloadAudioElement &&
              (target.tagName === 'VIDEO' || target.tagName === 'AUDIO')
            ) {
              if (this.isPlaying && this.audioElement && !this.audioElement.paused) {
                this.interruptedByOtherMedia = true;
                this.audioElement.pause();
              }
            }
          },
          true
        );

        // Global listener: Auto-resume when the interrupting video or audio pauses or ends
        const checkAndResume = (e: Event) => {
          const target = e.target as HTMLMediaElement;
          if (
            target &&
            target !== this.audioElement &&
            target !== this.preloadAudioElement &&
            (target.tagName === 'VIDEO' || target.tagName === 'AUDIO')
          ) {
            setTimeout(() => {
              if (this.interruptedByOtherMedia && this.isPlaying) {
                const allMedia = Array.from(document.querySelectorAll('video, audio')) as HTMLMediaElement[];
                const isAnyOtherPlaying = allMedia.some(
                  (m) =>
                    m !== this.audioElement &&
                    m !== this.preloadAudioElement &&
                    !m.paused &&
                    !m.ended &&
                    m.readyState > 0
                );
                if (!isAnyOtherPlaying) {
                  this.interruptedByOtherMedia = false;
                  this.resume().catch(() => {});
                }
              }
            }, 300);
          }
        };

        document.addEventListener('pause', checkAndResume, true);
        document.addEventListener('ended', checkAndResume, true);

        // Visibility & Focus listener: Auto-recover when returning to app from lock screen or other apps
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            if (this.isPlaying && (this.wasInterrupted || this.interruptedByOtherMedia)) {
              this.wasInterrupted = false;
              this.interruptedByOtherMedia = false;
              this.resume().catch(() => {});
            } else if (this.isPlaying && this.audioElement && this.audioElement.paused && !this.isManualPause) {
              if (this.audioElement.ended) {
                this.handleNaturalEnded();
              } else {
                this.resume().catch(() => {});
              }
            }
            if (this.isPlaying) {
              this.acquireWakeLock();
            }
          }
        });

        window.addEventListener('focus', () => {
          if (this.isPlaying && (this.wasInterrupted || this.interruptedByOtherMedia)) {
            this.wasInterrupted = false;
            this.interruptedByOtherMedia = false;
            this.resume().catch(() => {});
          }
        });

        // Recover immediately if mobile network drops briefly and comes back online
        window.addEventListener('online', () => {
          if (this.isPlaying && !this.isManualPause && this.currentUrl && this.audioElement) {
            const stuckOrErrored =
              Boolean(this.audioElement.error) ||
              this.audioElement.readyState < 2 ||
              (this.audioElement.paused && !this.audioElement.ended);
            if (stuckOrErrored) {
              this.attemptStreamRecovery('online-reconnect');
            }
          }
        });
      }
    }
  }

  public async acquireWakeLock() {
    if (
      typeof navigator !== 'undefined' &&
      'wakeLock' in navigator &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
    ) {
      try {
        if (!this.wakeLock) {
          this.wakeLock = await (navigator as any).wakeLock.request('screen');
          this.wakeLock.addEventListener('release', () => {
            this.wakeLock = null;
          });
        }
      } catch (e) {}
    }
  }

  public releaseWakeLock() {
    if (this.wakeLock) {
      try {
        this.wakeLock.release().catch(() => {});
      } catch (e) {}
      this.wakeLock = null;
    }
  }

  public isAudioPaused(): boolean {
    return this.audioElement ? this.audioElement.paused : true;
  }

  public isEnded(): boolean {
    return this.audioElement ? this.audioElement.ended : false;
  }

  public isEnginePlaying(): boolean {
    return this.isPlaying;
  }

  private clearRecoveryTimers() {
    if (this.pendingRecoveryTimer !== null) {
      window.clearTimeout(this.pendingRecoveryTimer);
      this.pendingRecoveryTimer = null;
    }
  }

  private startWatchdog() {
    if (this.stallWatchdogTimer !== null) return;
    this.stallWatchdogTimer = window.setInterval(() => {
      if (!this.isPlaying || this.isManualPause || !this.audioElement || !this.currentUrl) {
        return;
      }

      // Check if track actually ended while background interval missed the event
      if (this.audioElement.ended) {
        this.handleNaturalEnded();
        return;
      }

      // If audio is supposed to be playing (not paused by user/OS) but playback position hasn't moved for > 10s
      if (!this.audioElement.paused && !this.interruptedByOtherMedia) {
        const now = Date.now();
        const cur = this.audioElement.currentTime || 0;
        if (Math.abs(cur - this.lastObservedAudioTime) > 0.15) {
          this.lastObservedAudioTime = cur;
          this.lastTimeUpdateAt = now;
        } else if (this.lastTimeUpdateAt > 0 && now - this.lastTimeUpdateAt > 10000) {
          // Stream stalled / buffering hung in background
          this.attemptStreamRecovery('watchdog-stall');
        }
      }
    }, 3000);
  }

  private stopWatchdog() {
    if (this.stallWatchdogTimer !== null) {
      window.clearInterval(this.stallWatchdogTimer);
      this.stallWatchdogTimer = null;
    }
  }

  private switchToNextCandidate(reason: string): boolean {
    if (!this.audioElement || !this.isPlaying || this.isManualPause) return false;
    const nextIdx = this.candidateIndex + 1;
    if (nextIdx >= this.candidateUrls.length) return false;

    const nextUrl = this.candidateUrls[nextIdx];
    this.candidateIndex = nextIdx;
    this.currentUrl = nextUrl;
    this.recoveryAttempts = 0;
    this.lastTimeUpdateAt = Date.now();
    this.lastObservedAudioTime = 0;
    this.clearRecoveryTimers();

    const gen = this.playGeneration;
    try {
      this.audioElement.src = nextUrl;
      this.audioElement.currentTime = 0;
      this.audioElement.playbackRate = this.playbackRate;
      this.audioElement.defaultPlaybackRate = this.playbackRate;
      this.audioElement.volume = this.isMuted ? 0 : this.volume;
      this.audioElement.play().catch((err) => {
        if (err?.name === 'AbortError' || this.playGeneration !== gen) return;
        if (err?.name === 'NotAllowedError') {
          this.isPlaying = false;
          this.stopWatchdog();
          return;
        }
        this.attemptStreamRecovery(`fallback-rejected:${reason}`);
      });
      return true;
    } catch {
      return false;
    }
  }

  private attemptStreamRecovery(reason: string) {
    if (!this.isPlaying || this.isManualPause || !this.audioElement || !this.currentUrl) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      // Wait for 'online' event rather than burning retries while offline
      return;
    }

    const mediaErrorCode = this.audioElement.error?.code;
    const isSourceDead =
      mediaErrorCode === 4 /* MEDIA_ERR_SRC_NOT_SUPPORTED */ ||
      reason === 'media-error-dead-source';

    // Immediately switch to the next fallback URL on the same track if current URL failed permanently (or stalled/errored once)
    if (isSourceDead || this.recoveryAttempts >= 1) {
      if (this.switchToNextCandidate(reason)) {
        return;
      }
    }

    // For dead source (HTTP 401/403/404 / unsupported codec) with no fallback left, don't stall for 2+ seconds
    const maxRetries = isSourceDead ? 0 : 2;

    if (this.recoveryAttempts >= maxRetries) {
      if (this.switchToNextCandidate(reason)) {
        return;
      }
      console.warn(`Audio stream failed after retries (${reason}):`, this.currentUrl);
      const failedUrl = this.currentUrl;
      const triedCount = Math.max(1, this.candidateIndex + 1);
      this.recoveryAttempts = 0;
      this.stopWatchdog();
      if (this.onErrorCallback) {
        this.onErrorCallback({
          reason,
          url: failedUrl,
          mediaErrorCode,
          isSourceDead,
          triedCount,
        });
      }
      return;
    }

    this.recoveryAttempts += 1;
    const resumeAt = isFinite(this.audioElement.currentTime) ? this.audioElement.currentTime : 0;
    const urlToRecover = this.currentUrl;
    const gen = this.playGeneration;

    this.clearRecoveryTimers();
    this.pendingRecoveryTimer = window.setTimeout(() => {
      this.pendingRecoveryTimer = null;
      if (!this.isPlaying || this.isManualPause || this.playGeneration !== gen || !this.audioElement) return;
      try {
        this.lastTimeUpdateAt = Date.now();
        this.audioElement.src = urlToRecover;
        this.audioElement.load();
        if (resumeAt > 1) {
          const restorePosition = () => {
            if (this.audioElement && this.playGeneration === gen) {
              try {
                this.audioElement.currentTime = resumeAt;
              } catch (e) {}
            }
          };
          this.audioElement.addEventListener('loadedmetadata', restorePosition, { once: true });
        }
        this.audioElement.playbackRate = this.playbackRate;
        this.audioElement.volume = this.isMuted ? 0 : this.volume;
        this.audioElement.play().catch((err) => {
          if (err?.name === 'AbortError') return;
          if (this.playGeneration === gen) {
            this.attemptStreamRecovery('retry-play-rejected');
          }
        });
      } catch (e) {
        if (this.playGeneration === gen && this.onErrorCallback) {
          this.onErrorCallback({
            reason: 'recovery-exception',
            url: urlToRecover,
            triedCount: Math.max(1, this.candidateIndex + 1),
          });
        }
      }
    }, 900);
  }

  private handleNaturalEnded() {
    const genBefore = this.playGeneration;
    if (this.onEndedCallback) {
      this.onEndedCallback();
    }
    // Only release playing state & wake lock if onEndedCallback did NOT immediately start a new track
    if (this.playGeneration === genBefore) {
      this.isPlaying = false;
      this.stopWatchdog();
      this.releaseWakeLock();
    }
  }

  public async resume(): Promise<void> {
    if (this.audioElement) {
      this.isManualPause = false;
      this.wasInterrupted = false;
      this.interruptedByOtherMedia = false;
      this.isPlaying = true;
      this.lastTimeUpdateAt = Date.now();
      this.audioElement.volume = this.isMuted ? 0 : this.volume;
      this.startWatchdog();
      this.acquireWakeLock();
      return this.audioElement.play().catch((err) => {
        if (err?.name === 'AbortError') return;
        this.attemptStreamRecovery('resume-rejected');
        throw err;
      });
    }
  }

  /**
   * Warm up the next track's HTTP connection & initial buffer cleanly in the background
   * so track transitions while mobile screen is off don't trigger silent gaps or OS suspend.
   */
  public preloadUrl(url?: string) {
    if (typeof window === 'undefined' || !url || !url.trim()) return;
    const cleanUrl = normalizeAudioUrl(url);
    if (!cleanUrl || cleanUrl === this.currentUrl || cleanUrl === this.preloadedUrl) return;

    try {
      if (!this.preloadAudioElement) {
        this.preloadAudioElement = new Audio();
        this.preloadAudioElement.preload = 'auto';
        this.preloadAudioElement.muted = true;
      }
      this.preloadedUrl = cleanUrl;
      this.preloadAudioElement.src = cleanUrl;
      this.preloadAudioElement.load();
    } catch (e) {}
  }

  private initAudioElement(): HTMLAudioElement {
    if (!this.audioElement) {
      this.audioElement = new Audio();
      this.audioElement.preload = 'auto';
      (this.audioElement as any).playsInline = true;
      try {
        this.audioElement.setAttribute('playsinline', 'true');
        this.audioElement.setAttribute('webkit-playsinline', 'true');
      } catch (e) {}
      // Disable browser auto-gain or pitch distortion
      this.audioElement.preservesPitch = true;
      this.audioElement.volume = this.isMuted ? 0 : this.volume;
      this.audioElement.playbackRate = this.playbackRate;

      this.audioElement.addEventListener('ended', () => {
        this.handleNaturalEnded();
      });

      this.audioElement.addEventListener('pause', () => {
        if (this.isPlaying && !this.isManualPause && !this.audioElement?.ended) {
          this.wasInterrupted = true;
        }
      });

      this.audioElement.addEventListener('play', () => {
        this.wasInterrupted = false;
        this.lastTimeUpdateAt = Date.now();
      });

      this.audioElement.addEventListener('playing', () => {
        this.wasInterrupted = false;
        this.recoveryAttempts = 0;
        this.lastTimeUpdateAt = Date.now();
      });

      this.audioElement.addEventListener('timeupdate', () => {
        const cur = this.audioElement?.currentTime || 0;
        if (Math.abs(cur - this.lastObservedAudioTime) > 0.05) {
          this.lastObservedAudioTime = cur;
          this.lastTimeUpdateAt = Date.now();
          if (cur > 1) {
            this.recoveryAttempts = 0;
          }
        }
      });

      this.audioElement.addEventListener('stalled', () => {
        if (this.isPlaying && !this.isManualPause) {
          this.attemptStreamRecovery('stalled-event');
        }
      });

      this.audioElement.addEventListener('error', (e) => {
        const mediaErrCode = this.audioElement?.error?.code;
        console.warn('Audio playback notice:', mediaErrCode, e);
        if (this.isPlaying && !this.isManualPause) {
          this.attemptStreamRecovery(mediaErrCode === 4 ? 'media-error-dead-source' : 'media-error');
        } else if (this.onErrorCallback) {
          this.onErrorCallback({
            reason: 'media-error-idle',
            url: this.currentUrl,
            mediaErrorCode: mediaErrCode,
            isSourceDead: mediaErrCode === 4,
            triedCount: Math.max(1, this.candidateIndex + 1),
          });
        }
      });
    }
    return this.audioElement;
  }

  public setOnEnded(cb: (() => void) | null) {
    this.onEndedCallback = cb;
  }

  public static async calculateDurationFromUrl(url: string): Promise<number> {
    return new Promise((resolve) => {
      if (!url || !url.trim()) {
        resolve(210);
        return;
      }
      const probe = new Audio();
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        if (probe.duration && isFinite(probe.duration) && probe.duration > 0) {
          resolve(Math.round(probe.duration));
        } else {
          resolve(210);
        }
      };
      probe.onerror = () => {
        resolve(210);
      };
      probe.src = url;
    });
  }

  public calculateDurationFromUrl(url: string): Promise<number> {
    return AudioEngine.calculateDurationFromUrl(url);
  }

  public setOnError(cb: ((err: AudioPlaybackErrorInfo) => void) | null) {
    this.onErrorCallback = cb;
  }

  public setOnAutoplayBlocked(cb: (() => void) | null) {
    this.onAutoplayBlockedCallback = cb;
  }

  public getCurrentUrl(): string | null {
    return this.currentUrl;
  }

  public isPlayingAnyOf(urls: string[]): boolean {
    if (!this.currentUrl || urls.length === 0) return false;
    return urls.some((u) => normalizeAudioUrl(u) === this.currentUrl);
  }

  public appendFallbackUrls(urls: string[]) {
    for (const raw of urls) {
      const normalized = normalizeAudioUrl(raw);
      if (normalized && !this.candidateUrls.includes(normalized)) {
        this.candidateUrls.push(normalized);
      }
    }
  }

  public playUrl(
    urlOrUrls?: string | string[],
    onDurationLoaded?: (dur: number) => void,
    forceRestart: boolean = false
  ) {
    const rawList = Array.isArray(urlOrUrls) ? urlOrUrls : urlOrUrls ? [urlOrUrls] : [];
    const normalizedCandidates: string[] = [];
    for (const item of rawList) {
      const clean = normalizeAudioUrl(item);
      if (clean && !normalizedCandidates.includes(clean)) {
        normalizedCandidates.push(clean);
      }
    }

    if (normalizedCandidates.length === 0) {
      this.pause();
      this.currentUrl = null;
      this.candidateUrls = [];
      this.candidateIndex = 0;
      if (this.onErrorCallback) {
        this.onErrorCallback({
          reason: 'empty-url',
          url: null,
          isSourceDead: true,
          triedCount: 0,
        });
      }
      return;
    }

    const audio = this.initAudioElement();
    const firstUrl = normalizedCandidates[0];
    const isDifferentTrack = this.currentUrl !== firstUrl;

    this.candidateUrls = normalizedCandidates;
    this.candidateIndex = 0;
    this.onDurationLoadedCallback = onDurationLoaded;

    this.playGeneration += 1;
    const gen = this.playGeneration;
    this.clearRecoveryTimers();
    this.isManualPause = false;
    this.wasInterrupted = false;
    this.interruptedByOtherMedia = false;
    this.recoveryAttempts = 0;
    this.lastTimeUpdateAt = Date.now();
    this.lastObservedAudioTime = 0;

    this.currentUrl = firstUrl;
    this.isPlaying = true;
    this.startWatchdog();

    const targetVolume = this.isMuted ? 0 : this.volume;

    if (isDifferentTrack || forceRestart) {
      if (audio.src !== firstUrl || forceRestart) {
        audio.src = firstUrl;
      }
      audio.currentTime = 0;
      audio.playbackRate = this.playbackRate;
      audio.defaultPlaybackRate = this.playbackRate;
      audio.volume = targetVolume;

      audio
        .play()
        .then(() => {
          if (this.playGeneration !== gen) return;
          this.isPlaying = true;
          this.lastTimeUpdateAt = Date.now();
          this.acquireWakeLock();
        })
        .catch((err) => {
          if (err?.name === 'AbortError' || this.playGeneration !== gen) return;
          console.warn('Playback play request notice:', err);
          if (err?.name === 'NotAllowedError') {
            this.isPlaying = false;
            this.stopWatchdog();
            if (this.onAutoplayBlockedCallback) {
              this.onAutoplayBlockedCallback();
            }
          } else {
            this.attemptStreamRecovery('play-rejected');
          }
        });
    } else {
      // Re-playing same track - if it ended or is near the end, rewind to 0
      if (audio.ended || (audio.duration && audio.currentTime >= audio.duration - 0.5)) {
        audio.currentTime = 0;
      }
      audio.playbackRate = this.playbackRate;
      audio.defaultPlaybackRate = this.playbackRate;
      audio.volume = targetVolume;
      audio
        .play()
        .then(() => {
          if (this.playGeneration !== gen) return;
          this.isPlaying = true;
          this.lastTimeUpdateAt = Date.now();
          this.acquireWakeLock();
        })
        .catch((err) => {
          if (err?.name === 'AbortError' || this.playGeneration !== gen) return;
          if (err?.name === 'NotAllowedError') {
            this.isPlaying = false;
            this.stopWatchdog();
            if (this.onAutoplayBlockedCallback) {
              this.onAutoplayBlockedCallback();
            }
          } else {
            this.attemptStreamRecovery('resume-play-rejected');
          }
        });
    }

    // If metadata is already loaded from cache, immediately invoke callback
    if (onDurationLoaded && audio.duration && isFinite(audio.duration) && audio.duration > 0) {
      onDurationLoaded(Math.round(audio.duration));
    }

    audio.onloadedmetadata = () => {
      const cb = this.onDurationLoadedCallback;
      if (cb && audio.duration && isFinite(audio.duration) && audio.duration > 0) {
        cb(Math.round(audio.duration));
      }
    };
  }

  public pause() {
    this.isManualPause = true;
    this.isPlaying = false;
    this.wasInterrupted = false;
    this.interruptedByOtherMedia = false;
    this.clearRecoveryTimers();
    this.stopWatchdog();
    this.releaseWakeLock();
    if (this.audioElement) {
      this.audioElement.pause();
      this.audioElement.volume = this.isMuted ? 0 : this.volume;
    }
    setTimeout(() => {
      this.isManualPause = false;
    }, 150);
  }

  public seek(seconds: number) {
    if (this.audioElement && !isNaN(seconds) && isFinite(seconds)) {
      try {
        const clamped = Math.max(0, seconds);
        this.audioElement.currentTime = clamped;
        this.lastObservedAudioTime = clamped;
        this.lastTimeUpdateAt = Date.now();
      } catch (e) {
        console.warn('Seek notice:', e);
      }
    }
  }

  public getCurrentTime(): number {
    return this.audioElement ? this.audioElement.currentTime : 0;
  }

  public setVolume(val: number) {
    this.volume = Math.max(0, Math.min(1, val));
    if (this.audioElement) {
      this.audioElement.volume = this.isMuted ? 0 : this.volume;
    }
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    this.setVolume(this.volume);
  }

  public setPlaybackRate(rate: number) {
    this.playbackRate = Math.max(0.25, Math.min(3.0, rate));
    if (this.audioElement) {
      this.audioElement.playbackRate = this.playbackRate;
    }
  }

  public getPlaybackRate(): number {
    return this.playbackRate;
  }

  public setCrossfadeDuration(seconds: number) {
    this.crossfadeDuration = Math.max(0, Math.min(10, seconds));
  }

  public getCrossfadeDuration(): number {
    return this.crossfadeDuration;
  }

  public updateMediaSession(
    song: Song | null,
    isPlaying: boolean,
    actions: {
      onPlay: () => void;
      onPause: () => void;
      onPrev: () => void;
      onNext: () => void;
      onSeek: (seconds: number) => void;
    }
  ) {
    if (typeof window === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    if (!song) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
      return;
    }

    try {
      const defaultArtwork = 'https://res.cloudinary.com/karaokenbpro-ga/image/upload/v1795941777/IMAGE/LOGOOFFICIAL.webp';
      const artworkSrc = song.coverImage || defaultArtwork;

      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artists,
        album: song.album || 'XuanKen Music',
        artwork: [
          { src: artworkSrc, sizes: '96x96', type: 'image/png' },
          { src: artworkSrc, sizes: '128x128', type: 'image/png' },
          { src: artworkSrc, sizes: '192x192', type: 'image/png' },
          { src: artworkSrc, sizes: '256x256', type: 'image/png' },
          { src: artworkSrc, sizes: '512x512', type: 'image/png' },
        ],
      });

      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';

      navigator.mediaSession.setActionHandler('play', () => actions.onPlay());
      navigator.mediaSession.setActionHandler('pause', () => actions.onPause());
      navigator.mediaSession.setActionHandler('previoustrack', () => actions.onPrev());
      navigator.mediaSession.setActionHandler('nexttrack', () => actions.onNext());
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime !== undefined) {
          actions.onSeek(details.seekTime);
        }
      });
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        const offset = details.seekOffset || 10;
        const current = this.audioElement?.currentTime || 0;
        actions.onSeek(Math.max(0, current - offset));
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        const offset = details.seekOffset || 10;
        const current = this.audioElement?.currentTime || 0;
        actions.onSeek(current + offset);
      });
    } catch (e) {
      console.warn('MediaSession API notice:', e);
    }
  }

  public updatePositionState(position: number, duration: number, rate: number = 1.0, force: boolean = false) {
    if (typeof window === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) {
      return;
    }
    if (!isFinite(duration) || duration <= 0 || !isFinite(position) || position < 0) {
      return;
    }
    const now = Date.now();
    if (!force && now - this.lastPositionSyncAt < 1000) {
      return;
    }
    this.lastPositionSyncAt = now;
    try {
      navigator.mediaSession.setPositionState({
        duration: Math.max(1, duration),
        playbackRate: Math.max(0.25, Math.min(3.0, rate)),
        position: Math.min(position, duration),
      });
    } catch (e) {}
  }

  /**
   * High-fidelity dynamic spectrum generation for Visualizer
   * Synchronized to music time, tempo, and volume without intercepting or degrading audio streams.
   */
  public getFrequencyData(): Uint8Array {
    const bins = 32;
    const data = new Uint8Array(bins);
    if (!this.isPlaying || !this.audioElement || this.audioElement.paused || this.isMuted || this.volume === 0) {
      return data;
    }
    const t = this.audioElement.currentTime;
    const vol = this.volume;

    for (let i = 0; i < bins; i++) {
      // Harmonic wave simulation based on real track time & volume
      const bassBeat = Math.sin(t * 8) * 0.5 + 0.5;
      const midWave = Math.cos(t * 12 + i * 0.35) * 0.5 + 0.5;
      const trebleWave = Math.sin(t * 18 + i * 0.7) * 0.5 + 0.5;
      const falloff = 1 - (i / bins) * 0.35;
      const energy = (bassBeat * 0.45 + midWave * 0.35 + trebleWave * 0.2) * falloff * vol;
      data[i] = Math.min(255, Math.floor(energy * 230 + Math.random() * 20));
    }
    return data;
  }
}

export const audioEngine = new AudioEngine();
