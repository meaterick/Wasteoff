import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '../src/theme.css';
import './operator.css';
import { applyTheme, readTheme } from '../src/theme';
import OperatorApp from './OperatorApp';

applyTheme(readTheme());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <OperatorApp />
  </StrictMode>,
);
