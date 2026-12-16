import { useState } from 'react';
import { useAuth } from '@/app/auth/AuthProvider';
import { checkDeviceEnvironment } from './IosPwaGuideModal';

/** 모바일 PWA 로그인 — 사번/이메일 + 비밀번호(자체 로그인). */
export default function MobileLogin() {
  const { signIn } = useAuth();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async () => {
    if (!loginId.trim() || !password) {
      setErr('사번(또는 이메일)과 비밀번호를 입력하세요.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await signIn(loginId.trim(), password);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '로그인에 실패했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const env = checkDeviceEnvironment();

  return (
    <div className="m-header flex flex-1 flex-col items-center justify-center px-7">
      <img src="/icons/icon-192.png" alt="워크핏" className="h-20 w-20 rounded-[1.375rem]" />
      <h1 className="mt-4 text-[1.25rem] font-extrabold text-white">워크핏 메신저</h1>
      <p className="mt-1 text-[0.75rem] text-white/60">사내 전용 메신저 &amp; 전자결재</p>

      <div className="mt-8 w-full rounded-2xl bg-white p-5">
        <input
          value={loginId}
          onChange={(e) => setLoginId(e.target.value)}
          placeholder="사번 또는 사내 이메일"
          autoCapitalize="none"
          autoCorrect="off"
          className="w-full rounded-lg border border-border px-3 py-2.5 text-[0.8125rem] text-ink outline-none focus:border-amber"
        />
        <input
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
          type="password"
          placeholder="비밀번호"
          className="mt-3 w-full rounded-lg border border-border px-3 py-2.5 text-[0.8125rem] text-ink outline-none focus:border-amber"
        />
        {err && <div className="mt-2 text-[0.71875rem] text-danger">{err}</div>}
        <button
          onClick={submit}
          disabled={busy}
          className="mt-4 w-full rounded-lg py-3 text-[0.875rem] font-bold text-white disabled:opacity-60"
          style={{ background: '#e6960c' }}
        >
          {busy ? '로그인 중…' : '로그인'}
        </button>
      </div>

      <button
        onClick={() => window.dispatchEvent(new CustomEvent('open-pwa-guide'))}
        className="mt-5 flex items-center gap-1.5 rounded-full bg-white/10 px-4 py-2 text-[0.75rem] font-medium text-white/90 hover:bg-white/20 active:scale-95 transition-all shadow-sm"
      >
        <span>{env.isAndroid ? '🤖' : env.isIos ? '🍎' : '📱'}</span>
        <span>
          {env.isAndroid
            ? '안드로이드(갤럭시) 설치 & 알림 가이드'
            : env.isIos
            ? '아이폰 설치 & 알림 설정 가이드'
            : '모바일 앱 설치 & 알림 설정 가이드'}
        </span>
      </button>

      <p className="mt-4 text-[0.65625rem] text-white/40">© Workfit Mobile</p>
    </div>
  );
}
