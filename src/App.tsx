/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy } from 'react';
import { MusicProvider, useMusic } from './context/MusicContext';
import { LazyModalSlot } from './components/common/LazyModalSlot';
import { NewSongToast } from './components/common/NewSongToast';
import { PlaybackNoticeToast } from './components/common/PlaybackNoticeToast';
import { SnowfallOverlay } from './components/common/SnowfallOverlay';

const DesktopAppLayout = lazy(() =>
  import('./components/desktop/DesktopAppLayout').then((m) => ({ default: m.DesktopAppLayout }))
);
const MobileAppLayout = lazy(() =>
  import('./components/mobile/MobileAppLayout').then((m) => ({ default: m.MobileAppLayout }))
);
const KaraokeLyricsModal = lazy(() =>
  import('./components/lyrics/KaraokeLyricsModal').then((m) => ({ default: m.KaraokeLyricsModal }))
);
const LrcViewerModal = lazy(() =>
  import('./components/lyrics/LrcViewerModal').then((m) => ({ default: m.LrcViewerModal }))
);
const BuySongModal = lazy(() =>
  import('./components/store/BuySongModal').then((m) => ({ default: m.BuySongModal }))
);
const DemoLimitModal = lazy(() =>
  import('./components/store/DemoLimitModal').then((m) => ({ default: m.DemoLimitModal }))
);
const TopUpModal = lazy(() =>
  import('./components/store/TopUpModal').then((m) => ({ default: m.TopUpModal }))
);
const PlaylistModal = lazy(() =>
  import('./components/common/PlaylistModal').then((m) => ({ default: m.PlaylistModal }))
);
const ShareModal = lazy(() =>
  import('./components/common/ShareModal').then((m) => ({ default: m.ShareModal }))
);
const DownloadModal = lazy(() =>
  import('./components/common/DownloadModal').then((m) => ({ default: m.DownloadModal }))
);
const AudioSettingsModal = lazy(() =>
  import('./components/common/AudioSettingsModal').then((m) => ({ default: m.AudioSettingsModal }))
);
const SleepTimerModal = lazy(() =>
  import('./components/common/SleepTimerModal').then((m) => ({ default: m.SleepTimerModal }))
);
const ThemeSelectorModal = lazy(() =>
  import('./components/common/ThemeSelectorModal').then((m) => ({ default: m.ThemeSelectorModal }))
);
const LoginModal = lazy(() =>
  import('./components/auth/LoginModal').then((m) => ({ default: m.LoginModal }))
);
const DailyCheckInModal = lazy(() =>
  import('./components/common/DailyCheckInModal').then((m) => ({ default: m.DailyCheckInModal }))
);

const LayoutFallback: React.FC = () => (
  <div
    className="min-h-screen w-full flex items-center justify-center"
    style={{ backgroundColor: 'var(--bg-primary)', color: 'var(--text-primary)' }}
  >
    <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-[var(--color-accent)] animate-spin" />
  </div>
);

const MainAppContent: React.FC = () => {
  const {
    effectiveIsMobile,
    theme,
    isLyricsOpen,
    selectedLrcSong,
    isBuyModalOpen,
    songToBuy,
    isDemoLimitModalOpen,
    currentSong,
    isTopUpModalOpen,
    isPlaylistModalOpen,
    isShareModalOpen,
    isDownloadModalOpen,
    isAudioSettingsModalOpen,
    isSleepTimerModalOpen,
    isThemeModalOpen,
    isLoginModalOpen,
    isDailyCheckInModalOpen,
  } = useMusic();

  return (
    <div
      data-theme={theme}
      className="min-h-screen w-full relative selection:bg-purple-500 selection:text-white"
      style={{ backgroundColor: 'var(--bg-primary)', color: 'var(--text-primary)' }}
    >
      {/* Responsive Main Layout (code-split so mobile only loads mobile JS and desktop only loads desktop JS) */}
      <Suspense fallback={<LayoutFallback />}>
        {effectiveIsMobile ? <MobileAppLayout /> : <DesktopAppLayout />}
      </Suspense>

      <NewSongToast />
      <PlaybackNoticeToast />
      <SnowfallOverlay />

      {/* Lazy Global Modals (only download & mount once actually opened) */}
      <Suspense fallback={null}>
        <LazyModalSlot when={isLyricsOpen}>
          <KaraokeLyricsModal />
        </LazyModalSlot>
        <LazyModalSlot when={Boolean(selectedLrcSong)}>
          <LrcViewerModal />
        </LazyModalSlot>
        <LazyModalSlot when={isBuyModalOpen && Boolean(songToBuy)}>
          <BuySongModal />
        </LazyModalSlot>
        <LazyModalSlot when={(isDemoLimitModalOpen || isBuyModalOpen) && Boolean(songToBuy || currentSong)}>
          <DemoLimitModal />
        </LazyModalSlot>
        <LazyModalSlot when={isTopUpModalOpen}>
          <TopUpModal />
        </LazyModalSlot>
        <LazyModalSlot when={isPlaylistModalOpen}>
          <PlaylistModal />
        </LazyModalSlot>
        <LazyModalSlot when={isShareModalOpen}>
          <ShareModal />
        </LazyModalSlot>
        <LazyModalSlot when={isDownloadModalOpen}>
          <DownloadModal />
        </LazyModalSlot>
        <LazyModalSlot when={isAudioSettingsModalOpen}>
          <AudioSettingsModal />
        </LazyModalSlot>
        <LazyModalSlot when={isSleepTimerModalOpen}>
          <SleepTimerModal />
        </LazyModalSlot>
        <LazyModalSlot when={isThemeModalOpen}>
          <ThemeSelectorModal />
        </LazyModalSlot>
        <LazyModalSlot when={isLoginModalOpen}>
          <LoginModal />
        </LazyModalSlot>
        <LazyModalSlot when={isDailyCheckInModalOpen}>
          <DailyCheckInModal />
        </LazyModalSlot>
      </Suspense>
    </div>
  );
};

export default function App() {
  return (
    <MusicProvider>
      <MainAppContent />
    </MusicProvider>
  );
}
