import React from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import { Demo } from './Demo.jsx';
import '../styles/aca.css';
import '../styles/archiva.css';

const root = createRoot(document.getElementById('root'));
async function boot() {
  const context = await view.getContext().catch(() => null);
  if (!context?.accountId || context.accountId === 'anonymous' ||
      context.accountType === 'anonymous' || location.hash === '#demo') {
    root.render(<Demo/>);
    return;
  }
  const { AcaApp } = await import('./AcaApp.jsx');
  const { createAcaClient } = await import('../services/create-aca-client.js');
  root.render(<AcaApp client={createAcaClient()}/>);
}
boot().catch(() => root.render(<p>Archiva could not load. Refresh to retry.</p>));
