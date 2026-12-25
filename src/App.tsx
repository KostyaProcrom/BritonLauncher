import { useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAppStore } from './store';
import { bridge } from './lib/bridge';
import { BrandMark } from './components/Brand';
import { Titlebar } from './components/Titlebar';
import { Sidebar } from './components/Sidebar';
import { ConsoleDrawer } from './components/ConsoleDrawer';
import { Toasts } from './components/Toasts';
import { AccountModal } from './components/AccountModal';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { BuildsPage } from './pages/BuildsPage';
import { ResourcePacksPage } from './pages/ResourcePacksPage';
import { ModsPage } from './pages/ModsPage';
import { SettingsPage } from './pages/SettingsPage';

export function App() {
  const ready = useAppStore((s) => s.ready);
  const bootError = useAppStore((s) => s.bootError);
  const config = useAppStore((s) => s.config);
  const license = useAppStore((s) => s.license);
  const page = useAppStore((s) => s.page);
  const init = useAppStore((s) => s.init);
  const setMaximized = useAppStore((s) => s.setMaximized);

  useEffect(() => {
    void init().catch(() => {});
  }, [init]);

  // Keep the CSS theme in sync with the accent saved in settings. The Premium
  // accent is only ever applied while a verified license is active.
  const savedAccent = config?.settings.accent ?? 'ember';
  const accent = savedAccent === 'premium' && !license?.active ? 'ember' : savedAccent;
  useEffect(() => {
    document.documentElement.dataset.theme = accent;
  }, [accent]);

  // Window maximize state from the Electron main process.
  useEffect(() => {
    return bridge.window.onMaximized((value) => setMaximized(Boolean(value)));
  }, [setMaximized]);

  // Ctrl + ` toggles the console drawer.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.code === 'Backquote') {
        event.preventDefault();
        const store = useAppStore.getState();
        store.setLogDrawerOpen(!store.logDrawerOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!ready || !config) {
    return (
      <div className={`boot-screen ${bootError ? 'error' : ''}`}>
        <div className="boot-logo">
          <BrandMark size={86} />
        </div>
        <div className="boot-name">
          BRITON<span>LAUNCHER</span>
        </div>
        {bootError ? (
          <>
            <div className="boot-note">
              Не удалось запустить лаунчер.
              <br />
              {bootError}
            </div>
            <button
              className="btn btn-primary"
              onClick={() => {
                void init().catch(() => {});
              }}
            >
              <RefreshCw size={15} />
              Попробовать снова
            </button>
          </>
        ) : (
          <>
            <div className="boot-bar">
              <i />
            </div>
            <div className="boot-note">Загружаем каталог версий и проверяем Java…</div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="app">
      <Titlebar />
      <div className="app-body">
        <Sidebar />
        <main className="main">
          {page === 'home' && (
            <div className="page-scroll" key="home">
              <HomePage />
            </div>
          )}
          {page === 'library' && (
            <div className="page-scroll" key="library">
              <LibraryPage />
            </div>
          )}
          {page === 'builds' && (
            <div className="page-scroll" key="builds">
              <BuildsPage />
            </div>
          )}
          {page === 'packs' && (
            <div className="page-scroll" key="packs">
              <ResourcePacksPage />
            </div>
          )}
          {page === 'mods' && (
            <div className="page-scroll" key="mods">
              <ModsPage />
            </div>
          )}
          {page === 'settings' && (
            <div className="page-scroll" key="settings">
              <SettingsPage />
            </div>
          )}
          <ConsoleDrawer />
        </main>
      </div>
      <AccountModal />
      <Toasts />
    </div>
  );
}
