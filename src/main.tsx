import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import './styles.css';

document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl';
createRoot(document.getElementById('root')!).render(
  <StrictMode><MemoryRouter><App /></MemoryRouter></StrictMode>,
);
