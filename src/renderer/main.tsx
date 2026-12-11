import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installPlatformApi } from './platformApi';
import './styles/app.css';

void installPlatformApi().then(() => {
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
