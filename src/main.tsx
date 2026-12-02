import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { runtime } from './simulation/runtime';
import { useStore } from './state/store';

// Dev-only console hook: window.__inevitable.useStore.getState().setConfigPath('post.exposure', 1.4)
if (import.meta.env.DEV) Object.assign(window, { __inevitable: { runtime, useStore } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
