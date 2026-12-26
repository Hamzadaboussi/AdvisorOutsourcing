import { useState } from 'react';
import { Brand } from './Brand';
import { Roll } from './Roll';

const DEMO = [['Amira', 'tok-amira'], ['Karim', 'tok-karim'], ['Sana', 'tok-sana']];

export function Login({ onLogin, error }: { onLogin: (token: string, keep: boolean) => void; error?: string }) {
  const [token, setToken] = useState('');
  const [keep, setKeep] = useState(false);
  const [show, setShow] = useState(false);
  return (
    <main className="login">
      <div className="lc">
        <Brand sub={null} />
        <h1>Sign in</h1>
        <p className="muted">New here? Ask your supervisor for an access key.</p>
        <form className="lf" onSubmit={(e) => { e.preventDefault(); if (token.trim()) onLogin(token.trim(), keep); }}>
          <label htmlFor="key">Access key</label>
          <div className="lf-field">
            <input id="key" type={show ? 'text' : 'password'} value={token} onChange={(e) => setToken(e.target.value)} placeholder="Enter your access key" autoFocus autoComplete="current-password" aria-invalid={!!error} />
            <button type="button" className="lf-eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide key' : 'Show key'}>{show ? 'Hide' : 'Show'}</button>
          </div>
          {error && <p className="lf-err" role="alert">{error}</p>}
          <label className="lf-keep"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep me signed in</label>
          <button className="go ar block" type="submit" disabled={!token.trim()}><Roll>Continue</Roll></button>
        </form>
        <div className="hr">or try a demo account</div>
        <div className="demo">{DEMO.map(([n, t]) => <button key={t} onClick={() => onLogin(t, false)}><span className="av" style={{ width: 30, height: 30, fontSize: 13, background: "#B4532A" }}>{n[0]}</span>{n}</button>)}</div>
        <p className="muted small" style={{ textAlign: "center" }}>Demo accounts are for testing only.</p>
        <p className="muted small" style={{ textAlign: "center" }}>Advisor workspace · VEYORA</p>
      </div>
    </main>
  );
}
