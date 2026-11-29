/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy } from 'react';
import { MusicProvider, useMusic } from './context/MusicContext';
import { InteractionSplash } from './components/common/InteractionSplash';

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
  const { effectiveIsMobile, theme } = useMusic();

  return (
    <div
      data-theme={theme}
      className="min-h-screen w-full relative selection:bg-purple-500 selection:text-white"
      style={{ backgroundColor: 'var(--bg-primary)', color: 'var(--text-primary)' }}
    >
      {/* Starting splash logo screen */}
      <InteractionSplash />

      {/* Responsive Main Layout (code-split so mobile only loads mobile JS and desktop only loads desktop JS) */}
      <Suspense fallback={<LayoutFallback />}>
        {effectiveIsMobile ? <MobileAppLayout /> : <DesktopAppLayout />}
      </Suspense>

      {/* Lazy Global Modals */}
      <Suspense fallback={null}>
        <KaraokeLyricsModal />
        <LrcViewerModal />
        <BuySongModal />
        <DemoLimitModal />
        <TopUpModal />
        <PlaylistModal />
        <ShareModal />
        <DownloadModal />
        <AudioSettingsModal />
        <SleepTimerModal />
        <ThemeSelectorModal />
        <LoginModal />
        <DailyCheckInModal />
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
