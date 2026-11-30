// @ts-nocheck
import { lazy, Suspense } from 'react';
import './styles.css';

const App = lazy(() => import('./App'));

export default function JssApp() {
  return (
    <Suspense fallback={<div style={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center', fontFamily: 'system-ui, sans-serif', fontSize: 18 }}>Loading JSS…</div>}>
      <App />
    </Suspense>
  );
}
