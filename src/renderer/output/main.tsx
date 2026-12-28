import { createRoot } from 'react-dom/client';
import '../render/fonts.css';
import './output.css';
import { OutputApp } from './OutputApp';

createRoot(document.getElementById('root')!).render(<OutputApp />);
