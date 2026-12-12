import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { connectSidePanelPort } from '../lib/messaging';
import App from './App';
import './index.css';

connectSidePanelPort();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
