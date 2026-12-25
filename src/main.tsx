import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register service worker automatically in production so the booth link works offline without installing an app
if (typeof window !== 'undefined' && import.meta.env.PROD) {
  registerSW({
    immediate: true,
    onOfflineReady() {
      // Cached silently for instant offline access
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
