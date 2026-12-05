import React, { Suspense, lazy, useEffect, useRef } from 'react';
import { useMusic } from '../../context/MusicContext';
import { DesktopSidebar } from './DesktopSidebar';
import { DesktopHeader } from './DesktopHeader';
import { DesktopPlayerBar } from './DesktopPlayerBar';
import { DesktopQueueDrawer } from './DesktopQueueDrawer';
import { DesktopSongListView } from './DesktopSongListView';
import { LazyModalSlot } from '../common/LazyModalSlot';
import { ScrollToTopButton } from '../common/ScrollToTopButton';

const DesktopChartPage = lazy(() =>
  import('./DesktopChartPage').then((m) => ({ default: m.DesktopChartPage }))
);
const DesktopLibraryPage = lazy(() =>
  import('./DesktopLibraryPage').then((m) => ({ default: m.DesktopLibraryPage }))
);
const StorePageView = lazy(() =>
  import('../store/StorePageView').then((m) => ({ default: m.StorePageView }))
);
const AdminPageView = lazy(() =>
  import('../admin/AdminPageView').then((m) => ({ default: m.AdminPageView }))
);
const DesktopWeeklyTopPage = lazy(() =>
  import('./DesktopWeeklyTopPage').then((m) => ({ default: m.DesktopWeeklyTopPage }))
);
const DesktopProfileModal = lazy(() =>
  import('./DesktopProfileModal').then((m) => ({ default: m.DesktopProfileModal }))
);
const CuratedAlbumsView = lazy(() =>
  import('../albums/CuratedAlbumsView').then((m) => ({ default: m.CuratedAlbumsView }))
);
const ArtistBioPageView = lazy(() =>
  import('../artists/ArtistBioPageView').then((m) => ({ default: m.ArtistBioPageView }))
);

const TabFallback: React.FC = () => (
  <div className="py-16 flex items-center justify-center">
    <div className="w-7 h-7 rounded-full border-2 border-white/15 border-t-[var(--color-accent)] animate-spin" />
  </div>
);

export const DesktopAppLayout: React.FC = () => {
  const { activeDesktopTab, selectedArtistName, isProfileModalOpen, setIsProfileModalOpen } = useMusic();
  const mainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (activeDesktopTab === 'artists' || selectedArtistName) {
      if (mainRef.current) {
        mainRef.current.scrollTop = 0;
      }
    }
  }, [activeDesktopTab, selectedArtistName]);

  const renderContent = () => {
    switch (activeDesktopTab) {
      case 'discover':
        return <DesktopSongListView />;

      case 'store':
        return <StorePageView />;

      case 'admin':
        return <AdminPageView />;

      case 'chart':
        return <DesktopChartPage />;

      case 'weeklyTop':
        return <DesktopWeeklyTopPage />;

      case 'library':
        return <DesktopLibraryPage />;

      case 'albums':
        return <CuratedAlbumsView />;

      case 'artists':
        return <ArtistBioPageView />;

      case 'radio':
        return <CuratedAlbumsView />;

      default:
        return <DesktopSongListView />;
    }
  };

  return (
    <div
      className="flex h-screen w-screen overflow-hidden text-white flex-col select-none transition-colors duration-200"
      style={{ backgroundColor: 'var(--bg-primary)', color: 'var(--text-primary)' }}
    >
      {/* Top Body Row (Sidebar + Main Content + Right Queue Drawer) */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Sidebar */}
        <DesktopSidebar />

        {/* Center Main Work Area */}
        <div className="flex-1 flex flex-col overflow-hidden relative">
          <DesktopHeader />
          <main ref={mainRef} className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 ambient-page-glow">
            <div className="w-full max-w-full mx-auto">
              <Suspense fallback={<TabFallback />}>{renderContent()}</Suspense>
            </div>
          </main>
          <ScrollToTopButton
            scrollContainerRef={mainRef}
            resetKey={`${activeDesktopTab}-${selectedArtistName || ''}`}
            className="absolute bottom-5 right-6"
          />
        </div>

        {/* Right Queue Drawer */}
        <DesktopQueueDrawer />
      </div>

      {/* Fixed Bottom Player Bar */}
      <DesktopPlayerBar />

      {/* Desktop Profile Modal (only loads when opened) */}
      <Suspense fallback={null}>
        <LazyModalSlot when={isProfileModalOpen}>
          <DesktopProfileModal
            isOpen={isProfileModalOpen}
            onClose={() => setIsProfileModalOpen(false)}
          />
        </LazyModalSlot>
      </Suspense>
    </div>
  );
};
