import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {startScreenUpdates} from './live/screenUpdates';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Android app: once the screens are showing, confirm they started (a new copy that never gets
// here is undone by the app) and look for newer screens. Does nothing in a browser.
window.setTimeout(() => {
  if (document.getElementById('root')?.childElementCount) startScreenUpdates();
}, 3000);
