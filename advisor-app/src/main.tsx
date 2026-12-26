import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import './neon.css';
import './veyora.css';
import { applyTheme, getTheme } from './ui/theme';

applyTheme(getTheme());

createRoot(document.getElementById('root')!).render(<App />);
