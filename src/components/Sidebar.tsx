import { House, Image as ImageIcon, LayoutGrid, Palette, Puzzle, Settings, ChevronRight, Crown, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAppStore, type PageId } from '../store';
import { SkinFace } from './Avatar';

const NAV: Array<{ id: PageId; label: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Главная', icon: House },
  { id: 'library', label: 'Библиотека', icon: LayoutGrid },
  { id: 'builds', label: 'RP-сборки', icon: Palette },
  { id: 'packs', label: 'Ресурс-паки', icon: ImageIcon },
  { id: 'mods', label: 'Моды', icon: Puzzle },
  { id: 'settings', label: 'Настройки', icon: Settings },
];

export function Sidebar() {
  const page = useAppStore((s) => s.page);
  const setPage = useAppStore((s) => s.setPage);
  const config = useAppStore((s) => s.config);
  const appInfo = useAppStore((s) => s.appInfo);
  const licensed = useAppStore((s) => s.license?.active === true);
  const setAccountModalOpen = useAppStore((s) => s.setAccountModalOpen);

  const account = config?.accounts.find((a) => a.id === config.selectedAccountId) ?? config?.accounts[0];
  const installedCount = config?.profiles.filter((p) => p.installed).length ?? 0;
  const buildsCount = config?.builds.length ?? 0;

  return (
    <aside className="sidebar">
      <div className="sidebar-label">Меню</div>
      <nav className="sidebar-nav">
        {NAV.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            className={`nav-item ${page === id ? 'active' : ''}`}
            onClick={() => setPage(id)}
            aria-current={page === id ? 'page' : undefined}
          >
            <span className="nav-icon">
              <Icon size={19} strokeWidth={2} />
            </span>
            {label}
            {id === 'library' && installedCount > 0 && <span className="nav-badge">{installedCount}</span>}
            {id === 'builds' && buildsCount > 0 && <span className="nav-badge">{buildsCount}</span>}
          </button>
        ))}
      </nav>

      <div className="sidebar-spacer" />

      <div className="sidebar-tip">
        <div className="sidebar-tip-title">
          <Sparkles size={13} />
          Briton советует
        </div>
        <div className="sidebar-tip-text">
          Покрути <b>3D-скин</b> на главной — его можно вращать мышкой.
        </div>
      </div>

      {account && (
        <button className="sidebar-account" onClick={() => setAccountModalOpen(true)} title="Управление аккаунтами">
          <SkinFace name={account.name} size={40} radius={12} />
          <span className="sidebar-account-info">
            <span className="sidebar-account-name">{account.name}</span>
            <span className="sidebar-account-type">
              <span className={`dot ${account.type === 'microsoft' ? 'ms' : ''}`} />
              <span className="sidebar-account-type-text">
                {account.type === 'microsoft' ? 'Microsoft' : 'Офлайн-аккаунт'}
              </span>
            </span>
          </span>
          <ChevronRight size={16} />
        </button>
      )}

      <div className="sidebar-foot">
        <span>BritonLauncher v{appInfo?.version || '2.2.0'}</span>
        {licensed ? (
          <span className="sidebar-premium">
            <Crown size={10} />
            Premium
          </span>
        ) : (
          <span className="sidebar-free">Free</span>
        )}
      </div>
    </aside>
  );
}
