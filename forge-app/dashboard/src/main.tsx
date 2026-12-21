import { createRoot } from 'react-dom/client';
import '@atlaskit/css-reset';
import './styles.css';
import { App } from './App.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('No #root element');

createRoot(root).render(<App />);
