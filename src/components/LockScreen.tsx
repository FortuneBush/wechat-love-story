import { Eye, EyeOff, Heart, LoaderCircle, LockKeyhole, ShieldCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { canUnlock, lockHint, unlockSnapshot } from '../lib/snapshot'

/**
 * Shown instead of the app while an encrypted snapshot is still locked.
 * The password is only used to derive the decryption key in this browser.
 */
export default function LockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!password || busy) return
    setBusy(true)
    setError('')
    // let the button show its busy state before the key derivation starts
    await new Promise((resolve) => window.setTimeout(resolve, 30))
    const opened = await unlockSnapshot(password)
    setBusy(false)
    if (opened) onUnlocked()
    else setError('口令不对，再试一次')
  }

  return (
    <div className="lock-screen">
      <div className="story-bg theme-teal active" aria-hidden="true" />
      <div className="story-glow" aria-hidden="true"><span /><span /></div>
      <form className="lock-card" onSubmit={submit}>
        <div className="lock-mark"><Heart size={26} fill="currentColor" aria-hidden="true" /></div>
        <h1>这份聊天档案已加密</h1>
        <p>输入口令就能打开。解密只在你的浏览器里进行，口令和内容都不会发送到任何地方。</p>
        {canUnlock ? (
          <>
            <label className="lock-field">
              <LockKeyhole size={16} aria-hidden="true" />
              <input
                type={visible ? 'text' : 'password'}
                value={password}
                placeholder="口令"
                aria-label="口令"
                autoFocus
                autoComplete="off"
                onChange={(event) => {
                  setPassword(event.target.value)
                  setError('')
                }}
              />
              <button type="button" aria-label={visible ? '隐藏口令' : '显示口令'} onClick={() => setVisible((current) => !current)}>
                {visible ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </label>
            {lockHint ? <span className="lock-hint">提示：{lockHint}</span> : null}
            <span className="lock-error" role="alert">{error}</span>
            <button type="submit" className="lock-submit" disabled={!password || busy}>
              {busy ? <><LoaderCircle size={16} className="spin" /> 正在解锁…</> : '打开档案'}
            </button>
          </>
        ) : (
          <span className="lock-error" role="alert">
            这个浏览器或打开方式不支持本地解密。请用较新的 Chrome、Edge 或 Safari，通过 https 网址或直接打开文件。
          </span>
        )}
        <span className="lock-foot"><ShieldCheck size={13} aria-hidden="true" /> AES-256 加密 · 本地解密</span>
      </form>
    </div>
  )
}
