import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useAppStore } from '../store';

export function Toasts() {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.type}`}>
          <span className="toast-icon">
            {toast.type === 'success' && <CircleCheck size={17} />}
            {toast.type === 'error' && <CircleAlert size={17} />}
            {toast.type === 'info' && <Info size={17} />}
          </span>
          <div className="toast-content">
            <div className="toast-title">{toast.title}</div>
            {toast.message && <div className="toast-msg">{toast.message}</div>}
          </div>
          <button className="toast-close" onClick={() => dismiss(toast.id)} aria-label="Скрыть уведомление">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
