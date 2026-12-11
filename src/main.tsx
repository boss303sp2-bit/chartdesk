import { createRoot } from 'react-dom/client';
import App from './App';
import { makeFeed } from './core/app';
import './styles.css';
import { applyTheme } from './core/theme';
applyTheme();

makeFeed();
createRoot(document.getElementById('root')!).render(<App />);

// Offline support for the installed phone app (not needed inside the desktop app).
if ('serviceWorker' in navigator && location.protocol === 'https:' && !(window as any).__TAURI_INTERNALS__)
  navigator.serviceWorker.register('sw.js').catch(() => {});
