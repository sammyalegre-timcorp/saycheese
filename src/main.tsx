import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Production service worker is registered directly via VitePWA injectRegister: 'script'
// (/registerSW.js) so offline precaching starts immediately on first page load on Vercel.
createRoot(document.getElementById('root')!).render(<App />);
