import { BadgeCheck, CalendarClock, Flag, KeyRound, LoaderCircle, LogOut, Mail, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { AuthState } from '../hooks/useAuth';
import { isAdmin } from '../lib/admin';
import { deleteAccount, emailSignInEnabled, sendSignInEmail, signInWithGoogle, signOut, verifyEmailCode } from '../lib/signIn';
import { BottomSheet } from './BottomSheet';
import { Callout, CARD, INPUT, PRIMARY, SECONDARY, SheetHeader } from './ui';

interface Props {
  open: boolean;
  auth: AuthState;
  onClose: () => void;
  onOpenMine: () => void;
  onOpenReports: () => void;
  notify: (tone: 'success' | 'error', text: string) => void;
}

const errorText = (err: unknown) =>
  typeof err === 'object' && err !== null && 'message' in err && typeof err.message === 'string'
    ? err.message
    : 'Something went wrong. Please try again.';

export function AccountSheet({ open, auth, onClose, onOpenMine, onOpenReports, notify }: Props) {
  return (
    <BottomSheet open={open} onClose={onClose} labelledBy="account-title">
      <div className="space-y-5">
        <SheetHeader id="account-title" title={auth.userId ? 'Your account' : 'Sign in (optional)'} onClose={onClose} />
        {/* Remount on sign-in/out so form state doesn't leak between the two views. */}
        {auth.userId ? (
          <SignedIn key={auth.userId} auth={auth} onOpenMine={onOpenMine} onOpenReports={onOpenReports} onClose={onClose} notify={notify} />
        ) : (
          <SignedOut notify={notify} />
        )}
        <PrivacyNotice />
      </div>
    </BottomSheet>
  );
}

function SignedOut({ notify }: { notify: Props['notify'] }) {
  const [consent, setConsent] = useState(false);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'email' | 'code' | 'google' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: NonNullable<typeof busy>, action: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const sendLink = (e: FormEvent) => {
    e.preventDefault();
    const address = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(address)) return setError('Enter a valid email address.');
    void run('email', async () => {
      await sendSignInEmail(address);
      setSentTo(address);
    });
  };

  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    if (!sentTo) return;
    void run('code', async () => {
      await verifyEmailCode(sentTo, code.trim());
      notify('success', "You're signed in.");
    });
  };

  return (
    <div className="space-y-4">
      <ul className="space-y-2.5">
        <Benefit icon={<CalendarClock className="size-5" />}>Manage what you host from any device</Benefit>
        <Benefit icon={<BadgeCheck className="size-5" />}>A verified badge and your name on jama'ahs you host</Benefit>
        <Benefit icon={<ShieldCheck className="size-5" />}>Everything still works without an account</Benefit>
      </ul>

      {sentTo ? (
        <form onSubmit={submitCode} className={`${CARD} space-y-3 p-4`}>
          <p>
            We've emailed <strong>{sentTo}</strong>. Tap the link in it to sign in. If the email shows a 6-digit code, you
            can type it here instead.
          </p>
          <div className="flex gap-2">
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="123456"
              aria-label="6-digit code"
              className={`${INPUT} tracking-widest`}
            />
            <button
              type="submit"
              disabled={code.length !== 6 || busy !== null}
              className="flex shrink-0 items-center gap-1.5 rounded-[0.875rem] bg-brand px-4 font-semibold text-on-brand disabled:bg-sand disabled:text-muted"
            >
              {busy === 'code' ? <LoaderCircle className="size-4 animate-spin" /> : <KeyRound className="size-4" />} Verify
            </button>
          </div>
          <button type="button" onClick={() => setSentTo(null)} className="h-11 text-sm font-semibold text-link">
            Use a different email
          </button>
        </form>
      ) : (
        <>
          <label className={`${CARD} flex items-start gap-3 p-4 text-[0.9375rem]`}>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="size-6 shrink-0 accent-brand"
            />
            <span>
              I agree that Jama'ah Beacon stores my account and the jama'ahs I host or join. This can show that I'm Muslim. See
              the privacy notice below.
            </span>
          </label>

          {emailSignInEnabled && (
            <>
              <form onSubmit={sendLink} className="flex gap-2">
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  aria-label="Email address"
                  className={INPUT}
                />
                <button
                  type="submit"
                  disabled={!consent || busy !== null}
                  className="flex shrink-0 items-center gap-1.5 rounded-[0.875rem] bg-brand px-4 font-semibold text-on-brand disabled:bg-sand disabled:text-muted"
                >
                  {busy === 'email' ? <LoaderCircle className="size-4 animate-spin" /> : <Mail className="size-4" />} Send link
                </button>
              </form>

              <div className="flex items-center gap-3 text-sm text-muted">
                <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
              </div>
            </>
          )}

          <button
            type="button"
            disabled={!consent || busy !== null}
            onClick={() => void run('google', signInWithGoogle)}
            className={SECONDARY}
          >
            {busy === 'google' ? <LoaderCircle className="size-4 animate-spin" /> : <GoogleMark />} Continue with Google
          </button>
          {!consent && <p className="text-center text-sm text-muted">Tick the box above to continue.</p>}
        </>
      )}

      {error && (
        <Callout tone="error">{error}</Callout>
      )}
    </div>
  );
}

function SignedIn({ auth, onOpenMine, onOpenReports, onClose, notify }: Omit<Props, 'open'>) {
  const [name, setName] = useState(auth.profile?.display_name ?? '');
  const [showName, setShowName] = useState(auth.profile?.show_name ?? true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    isAdmin().then(setAdmin, (err) => console.warn('Not known whether this is an admin', err));
  }, []);

  // The profile arrives just after sign-in; fill the form when it does.
  useEffect(() => {
    if (!auth.profile) return;
    setName(auth.profile.display_name ?? '');
    setShowName(auth.profile.show_name);
  }, [auth.profile]);

  useEffect(() => {
    if (!confirmDelete) return;
    const id = setTimeout(() => setConfirmDelete(false), 5000);
    return () => clearTimeout(id);
  }, [confirmDelete]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await auth.updateProfile(name.trim() || null, showName);
      notify('success', "Saved. Your jama'ahs show the new name.");
    } catch (err) {
      notify('error', errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirmDelete) return setConfirmDelete(true);
    try {
      await deleteAccount();
      onClose();
      notify('success', 'Your account has been deleted.');
    } catch (err) {
      notify('error', errorText(err));
    }
  };

  return (
    <div className="space-y-4">
      <p className="-mt-3 break-words text-muted">
        Signed in as <strong className="font-semibold text-ink">{auth.email}</strong>
      </p>

      <button
        type="button"
        onClick={onOpenMine}
        className={PRIMARY}
      >
        <CalendarClock className="size-5" /> My jama'ahs
      </button>
      {admin && (
        <button type="button" onClick={onOpenReports} className={SECONDARY}>
          <Flag className="size-4" /> Reports
        </button>
      )}

      <form onSubmit={save} className={`${CARD} space-y-3 p-4`}>
        <label className="block">
          <span className="font-semibold">Name on jama'ahs you host</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={30}
            placeholder="First name or nickname"
            autoComplete="nickname"
            className={`${INPUT} mt-2`}
          />
        </label>
        <label className="flex min-h-11 items-center gap-3 text-[0.9375rem]">
          <input
            type="checkbox"
            checked={showName}
            onChange={(e) => setShowName(e.target.checked)}
            className="size-6 shrink-0 accent-brand"
          />
          Show my name (otherwise people just see "Verified host")
        </label>
        <button
          type="submit"
          disabled={saving}
          className="h-11 w-full rounded-[0.875rem] bg-sand text-sm font-semibold text-link disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <button
          type="button"
          onClick={() => void signOut().catch((err) => notify('error', errorText(err)))}
          className="-ml-2 flex h-11 items-center gap-2 rounded-full px-2 text-sm font-semibold"
        >
          <LogOut className="size-4" /> Sign out
        </button>
        <button
          type="button"
          onClick={() => void remove()}
          className={`h-11 rounded-full px-3.5 text-sm font-semibold ${confirmDelete ? 'bg-danger text-card' : '-mr-3.5 text-danger'}`}
        >
          {confirmDelete ? 'Tap again to delete everything' : 'Delete account'}
        </button>
      </div>
    </div>
  );
}

function Benefit({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <span className="text-link">{icon}</span>
      {children}
    </li>
  );
}

function PrivacyNotice() {
  return (
    <details className={`${CARD} px-4 text-sm text-muted`}>
      <summary className="flex min-h-12 cursor-pointer items-center font-semibold text-ink">Privacy notice</summary>
      <div className="space-y-2 pb-4">
        <p>
          <strong>Without an account</strong> we store nothing about you, unless you turn on notifications. Jama'ahs you host are
          public until they end, and your device keeps a private key so you can manage them.
        </p>
        <p>
          <strong>With an account</strong> we store your email (to sign you in), the display name you choose, and which
          jama'ahs you host or join. Places you save and jama'ahs you follow are only stored if you choose to keep them with your account. Because these are prayer gatherings, this can reveal your religion, which is
          special-category data. We only process it with your explicit consent, given when you sign in.
        </p>
        <p>
          Only your display name (if you choose to show it) is ever public. Who hosted or joined a jama'ah is never shown
          to other users. Jama'ahs and the links to them are deleted about a day after they end. Regular spots you set up
          are kept until you stop them, or until nobody joins for 30 days. You can delete your account at any time from
          this screen, which removes your email, name and all links to jama'ahs. Weekly backups are deleted after about 4 weeks.
        </p>
        <p>Data is stored with Supabase, our database provider. We don't use tracking cookies or sell data.</p>
        <p>
          <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-link underline underline-offset-4">
            Read the full privacy policy
          </a>
        </p>
      </div>
    </details>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.7-4.9H1.3v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.3 14.4a7.2 7.2 0 0 1 0-4.7V6.6H1.3a12 12 0 0 0 0 10.8l4-3z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z" />
    </svg>
  );
}
