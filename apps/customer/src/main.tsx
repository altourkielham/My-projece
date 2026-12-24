import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { configureApp } from '@shared/client';
import { AppRouter } from '@shared/theme';
import '@shared/styles.css';
import App from './App';

configureApp('customer');
createRoot(document.getElementById('root')!).render(<StrictMode><AppRouter><App /></AppRouter></StrictMode>);
