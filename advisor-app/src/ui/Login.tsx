import { useState } from 'react';

const DEMO = [['Amira', 'tok-amira'], ['Karim', 'tok-karim'], ['Sana', 'tok-sana']];

export function Login({ onLogin, error }: { onLogin: (token: string) => void; error?: string }) {
  const [token, setToken] = useState('');
  return (
    <div className="login">
      <h1>Advisor workspace</h1>
      <p className="muted">Sign in with the token your admin gave you.</p>
      <form onSubmit={(e) => { e.preventDefault(); if (token.trim()) onLogin(token.trim()); }}>
        <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="Token" autoFocus />
        <button className="primary" type="submit">Sign in</button>
      </form>
      {error && <p className="err">{error}</p>}
      <p className="muted small">Test accounts:</p>
      <div className="row">{DEMO.map(([n, t]) => <button key={t} onClick={() => onLogin(t)}>{n}</button>)}</div>
    </div>
  );
}
