import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { PwaStatus } from '@/app/PwaStatus';
import { ThemeProvider } from '@/app/ThemeProvider';
import '@/app/styles.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Application root element was not found.');
}

createRoot(rootElement).render(
  <StrictMode>
    <ThemeProvider>
      <App />
      <PwaStatus />
    </ThemeProvider>
  </StrictMode>,
);
