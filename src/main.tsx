import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'prosemirror-view/style/prosemirror.css';
import './styles.css';
import { App } from './ui/App';

// The page is laid out by measuring letters, so the sheet's own fonts must be there first.
const sample = 'אבג abc ♯♭';
await Promise.all([document.fonts.load('400 14px "Sheet"', sample), document.fonts.load('700 14px "Sheet"', sample)]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
