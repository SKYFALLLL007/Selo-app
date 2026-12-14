import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { applyAppearancePreferences, loadAppearancePreferences } from './lib/preferences';

applyAppearancePreferences(loadAppearancePreferences());

createRoot(document.getElementById('root')!).render(<App />);
