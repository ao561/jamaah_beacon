import './early';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import './index.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { startFont } from './lib/font';
import { whenIdle } from './lib/idle';
import { initMonitoring } from './lib/monitoring';

initMonitoring();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

startFont();

// Keeps the app on the device, so it opens instantly and offline (see service-worker.js).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  whenIdle(() => navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Offline support is unavailable', err)));
}
