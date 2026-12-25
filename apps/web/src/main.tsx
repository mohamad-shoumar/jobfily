import './no-eval';
import '@fontsource-variable/fraunces/opsz.css';
import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/600.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/tracker.css';
import './styles/autofill.css';
import './styles/profile.css';
import './styles/stats.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
