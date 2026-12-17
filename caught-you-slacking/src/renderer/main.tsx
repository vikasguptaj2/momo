import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles.css';
import App from './App.js';
import { AccountGate } from './Account.js';

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><AccountGate><App /></AccountGate></React.StrictMode>);
