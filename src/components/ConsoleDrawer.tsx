import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Copy, Terminal, Trash2, X } from 'lucide-react';
import { useAppStore } from '../store';

type Filter = 'all' | 'game' | 'launcher';

function timeLabel(ts: number) {
  const d = new Date(ts);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

export function ConsoleDrawer() {
  const open = useAppStore((s) => s.logDrawerOpen);
  const setOpen = useAppStore((s) => s.setLogDrawerOpen);
  const logs = useAppStore((s) => s.logs);
  const launch = useAppStore((s) => s.launch);
  const clearLogsView = useAppStore((s) => s.clearLogsView);
  const pushToast = useAppStore((s) => s.pushToast);

  const [filter, setFilter] = useState<Filter>('all');
  const [autoScroll, setAutoScroll] = useState(true);
  const bodyRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    if (filter === 'all') return logs;
    if (filter === 'launcher') return logs.filter((l) => l.stream === 'launcher');
    return logs.filter((l) => l.stream !== 'launcher');
  }, [logs, filter]);

  useEffect(() => {
    if (!open || !autoScroll) return;
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [filtered, open, autoScroll]);

  const copyLogs = async () => {
    try {
      await navigator.clipboard.writeText(filtered.map((l) => l.line).join('\n'));
      pushToast('success', 'Лог скопирован', `Строк: ${filtered.length}`);
    } catch {
      pushToast('error', 'Не удалось скопировать', 'Буфер обмена недоступен');
    }
  };

  const status = (() => {
    if (launch.status === 'running') return <span className="chip chip-success"><span className="dot" />Запущена · PID {launch.pid ?? '—'}</span>;
    if (launch.status === 'preparing') return <span className="chip chip-accent"><span className="spinner" style={{ width: 11, height: 11 }} />Подготовка</span>;
    if (launch.status === 'error') return <span className="chip chip-danger">Ошибка</span>;
    return <span className="chip">Ожидание</span>;
  })();

  return (
    <section className={`console-drawer ${open ? 'open' : ''}`} aria-hidden={!open}>
      <div className="console-head">
        <div className="console-title">
          <Terminal size={15} />
          Консоль
        </div>
        {status}
        <div className="console-filters">
          {(
            [
              ['all', 'Все'],
              ['game', 'Игра'],
              ['launcher', 'Лаунчер'],
            ] as Array<[Filter, string]>
          ).map(([id, label]) => (
            <button key={id} className={filter === id ? 'active' : ''} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="console-tools">
          <button
            className={`btn btn-ghost btn-sm ${autoScroll ? 'is-on' : ''}`}
            onClick={() => setAutoScroll((v) => !v)}
            title="Автопрокрутка"
            style={{ color: autoScroll ? 'var(--accent-3)' : undefined }}
          >
            <ArrowDownToLine size={14} />
            Автопрокрутка
          </button>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={copyLogs} title="Скопировать лог" disabled={filtered.length === 0}>
            <Copy size={14} />
          </button>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={clearLogsView} title="Очистить консоль" disabled={logs.length === 0}>
            <Trash2 size={14} />
          </button>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setOpen(false)} title="Закрыть консоль">
            <X size={15} />
          </button>
        </div>
      </div>
      <div
        className="console-body"
        ref={bodyRef}
        onWheel={() => {
          const el = bodyRef.current;
          if (!el) return;
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          if (!atBottom && autoScroll) setAutoScroll(false);
        }}
      >
        {filtered.length === 0 ? (
          <div className="console-empty">
            {filter === 'launcher' && logs.length > 0
              ? 'Сообщений лаунчера пока нет'
              : 'Здесь появится вывод игры и лаунчера после запуска'}
          </div>
        ) : (
          filtered.map((line, i) => (
            <div key={`${line.time}_${i}`} className={`console-line ${line.stream}`}>
              <span className="console-time">{timeLabel(line.time)}</span>
              <span className="console-text">{line.line}</span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
