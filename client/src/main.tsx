import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import './styles.css';
import './pages/downloads.css';

/**
 * No <StrictMode> here, deliberately.
 *
 * StrictMode mounts effects twice in development. For most apps that is a
 * useful bug-finder, but this one registers a SIP endpoint with Plivo on
 * mount: doing that twice produces two registrations for one agent, and Plivo
 * then rings whichever it feels like. The cure is worse than the disease, so
 * the SDK sees exactly one mount.
 */
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
