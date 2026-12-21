import { useState } from 'react';
import { Brand } from './Brand';

const DEMO = [['Amira', 'tok-amira'], ['Karim', 'tok-karim'], ['Sana', 'tok-sana']];

export function Login({ onLogin, error }: { onLogin: (token: string, keep: boolean) => void; error?: string }) {
  const [token, setToken] = useState('');
  const [keep, setKeep] = useState(false);
  const [show, setShow] = useState(false);
  return (
    <main className="adobe">
      <div className="acard">
        <Brand size={36} />
        <h1>Sign in</h1>
        <p className="asub">New here? Ask your supervisor for an access key.</p>
        <form onSubmit={(e) => { e.preventDefault(); if (token.trim()) onLogin(token.trim(), keep); }}>
          <label htmlFor="key">Access key</label>
          <div className="afield">
            <input id="key" type={show ? 'text' : 'password'} value={token} onChange={(e) => setToken(e.target.value)} placeholder="Enter your access key" autoFocus autoComplete="current-password" aria-invalid={!!error} />
            <button type="button" className="aeye" onClick={() => setShow(!show)} aria-label={show ? 'Hide key' : 'Show key'}>{show ? 'Hide' : 'Show'}</button>
          </div>
          {error && <p className="aerr" role="alert">{error}</p>}
          <label className="akeep"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep me signed in</label>
          <button className="acont" type="submit" disabled={!token.trim()}>Continue</button>
        </form>
        <div className="aor"><span>Or</span></div>
        <p className="asmall">Use a demo account</p>
        <div className="ademo">{DEMO.map(([n, t]) => <button key={t} onClick={() => onLogin(t, false)}>{n}</button>)}</div>
        <p className="afoot">Advisor workspace · Psychotherapy</p>
      </div>
    </main>
  );
}
