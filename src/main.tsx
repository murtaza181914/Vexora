import { createRoot } from 'react-dom/client';
import { initPWAUpdater } from './utils/pwaUpdater';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};
const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

const scheduleSwRegistration = () => {
  initPWAUpdater();
};

if (typeof window !== 'undefined') {
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  const defer = () => {
    if (typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(scheduleSwRegistration, { timeout: 2000 });
    } else {
      globalThis.setTimeout(scheduleSwRegistration, 300);
    }
  };
  if (document.readyState === 'complete') {
    defer();
  } else {
    window.addEventListener('load', defer, { once: true });
  }
}
