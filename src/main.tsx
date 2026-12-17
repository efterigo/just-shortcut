import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { SettingsWindow } from './components/SettingsWindow';
import './styles/index.css';

function isSettingsWindow(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('window') === 'settings';
}

const settingsMode = isSettingsWindow();
if (settingsMode) {
  document.documentElement.dataset.window = 'settings';
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    {settingsMode ? <SettingsWindow /> : <App />}
  </React.StrictMode>
);
