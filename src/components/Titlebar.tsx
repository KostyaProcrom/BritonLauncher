import { Minus, Square, Copy, Crown, X, TerminalSquare } from 'lucide-react';
import { bridge } from '../lib/bridge';
import { useAppStore, selectHomeTask } from '../store';
import { BrandMark } from './Brand';

export function Titlebar() {
  const maximized = useAppStore((s) => s.maximized);
  const config = useAppStore((s) => s.config);
  const licensed = useAppStore((s) => s.license?.active === true);
  const launch = useAppStore((s) => s.launch);
  const tasks = useAppStore((s) => s.tasks);
  const logDrawerOpen = useAppStore((s) => s.logDrawerOpen);
  const setLogDrawerOpen = useAppStore((s) => s.setLogDrawerOpen);
  const task = useAppStore(selectHomeTask);

  const selectedProfile = config?.profiles.find((p) => p.id === config.selectedProfileId);
  const busy = launch.status === 'preparing' || Boolean(task);
  const activeTask = task ?? Object.values(tasks).find((t) => !t.done) ?? null;

  let statusNode: React.ReactNode;
  let statusClass = '';
  if (launch.status === 'running') {
    statusNode = (
      <>
        <span className="dot dot-pulse" />
        <span className="titlebar-status-text">
          <strong>{launch.name || 'Minecraft'}</strong> запущена
        </span>
      </>
    );
  } else if (busy) {
    statusClass = 'is-busy';
    statusNode = (
      <>
        <span className="dot dot-pulse" />
        <span className="titlebar-status-text">{activeTask?.message || 'Подготовка к запуску…'}</span>
      </>
    );
  } else if (launch.status === 'error') {
    statusClass = 'is-error';
    statusNode = (
      <>
        <span className="dot" />
        <span className="titlebar-status-text">Ошибка запуска — подробности в консоли</span>
      </>
    );
  } else if (selectedProfile) {
    statusNode = (
      <>
        <span className="dot" />
        <span className="titlebar-status-text">
          <strong>{selectedProfile.name}</strong> · готова к запуску
        </span>
      </>
    );
  } else {
    statusNode = (
      <>
        <span className="dot" style={{ color: 'var(--faint)' }} />
        <span className="titlebar-status-text">Сборка не выбрана</span>
      </>
    );
  }

  const act = (action: 'minimize' | 'toggle-maximize' | 'close') => () => {
    void bridge.window.action(action);
  };

  return (
    <header className="titlebar">
      <div className="titlebar-brand">
        <BrandMark size={26} />
        <div className="titlebar-brand-text">
          <span className="titlebar-brand-name">BRITON</span>
          {licensed && (
            <span className="titlebar-brand-tag premium">
              <Crown size={9} />
              Premium
            </span>
          )}
        </div>
      </div>

      <div className="titlebar-drag" onDoubleClick={act('toggle-maximize')}>
        <div className={`titlebar-status ${statusClass}`}>{statusNode}</div>
      </div>

      <div className="titlebar-actions">
        <button
          className={`titlebar-console-btn ${logDrawerOpen ? 'active' : ''}`}
          onClick={() => setLogDrawerOpen(!logDrawerOpen)}
          title="Консоль (Ctrl + `)"
        >
          <TerminalSquare size={15} />
          Консоль
          {launch.status === 'running' && <span className="live-dot" />}
        </button>
        <button className="win-btn" onClick={act('minimize')} aria-label="Свернуть">
          <Minus size={16} />
        </button>
        <button className="win-btn" onClick={act('toggle-maximize')} aria-label={maximized ? 'Восстановить' : 'Развернуть'}>
          {maximized ? <Copy size={13} /> : <Square size={13} />}
        </button>
        <button className="win-btn close" onClick={act('close')} aria-label="Закрыть">
          <X size={17} />
        </button>
      </div>
    </header>
  );
}
