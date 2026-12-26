import { createRoot } from 'react-dom/client';
import { App } from './App';
import './old.css';
import './rd.css';
import { applyTheme, followDevice, getTheme } from './ui/theme';
import { startEffects } from './ui/effects';

applyTheme(getTheme(), false);
followDevice();
startEffects();

createRoot(document.getElementById('root')!).render(<App />);
