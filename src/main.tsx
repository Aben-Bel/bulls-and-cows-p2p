import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './styles.css';

// No StrictMode: its double-mount would join the same WebRTC room twice.
createRoot(document.getElementById('root')!).render(<App />);
