import React from 'react';
import { createRoot } from 'react-dom/client';
import { AcaApp } from './AcaApp.jsx';
import { createAcaClient } from '../services/create-aca-client.js';
import '../styles/aca.css';

createRoot(document.getElementById('root')).render(<AcaApp client={createAcaClient()}/>);

import '../styles/archiva.css';
