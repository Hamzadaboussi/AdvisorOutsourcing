import { createRoot } from 'react-dom/client';
import { App } from './App';
import './old.css';
import './rd.css';
import { applyTheme, getTheme } from './ui/theme';

applyTheme(getTheme());

createRoot(document.getElementById('root')!).render(<App />);
