import { Bell, CalendarClock, CircleHelp, Clock, Menu, Moon, Search, Sun, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ThemePref } from '../lib/theme';
import { Logo } from './Logo';

interface Props {
  demo: boolean;
  theme: ThemePref;
  onToggleTheme: () => void;
  onHelp: () => void;
  onTimes: () => void;
  onMine: () => void;
  /** Omitted while notifications aren't on offer. */
  onNotifications?: () => void;
  /** Omitted when there's nothing to search with. */
  onSearch?: () => void;
  /** Omitted when accounts aren't available (demo mode). */
  account?: { signedIn: boolean; onOpen: () => void };
}

const FLOATING = 'pointer-events-auto rounded-full bg-card shadow-float md:shadow-none';
const ROUND = `${FLOATING} grid size-12 shrink-0 place-items-center text-ink md:border md:border-line`;

/** The app's name, and one menu for help, theme and account. Sits at the top of the panel on wide screens. */
export function TopBar({ demo, theme, onToggleTheme, onHelp, onTimes, onMine, onNotifications, onSearch, account }: Props) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Only the menu: whatever's open underneath stays.
      e.stopImmediatePropagation();
      setOpen(false);
      button.current?.focus();
    };
    const onPress = (e: PointerEvent) => !menu.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPress, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, [open]);

  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-[1060] flex items-center justify-between px-3.5 pt-[calc(0.875rem+env(safe-area-inset-top))] md:right-auto md:w-panel md:px-5">
      <div className={`${FLOATING} flex h-12 items-center gap-2.5 pr-4.5 pl-2 whitespace-nowrap max-[22rem]:gap-1.5 max-[22rem]:pr-3 max-[22rem]:pl-1.5 max-[22rem]:text-[0.9375rem] md:bg-transparent md:pl-0`}>
        <Logo className="size-8.5" />
        <h1 className="font-semibold text-ink">Jama'ah Beacon</h1>
        {demo && <span className="rounded-full bg-now px-2 py-0.5 text-xs font-semibold text-on-now">Demo data</span>}
      </div>
      <div className="flex gap-2 max-[22rem]:gap-1.5">
        {onSearch && (
          <button type="button" onClick={onSearch} aria-label="Find a place" title="Find a place" className={ROUND}>
            <Search className="size-5.5" />
          </button>
        )}
        <div ref={menu} className="pointer-events-auto relative">
          <button
            ref={button}
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-label="Menu"
            aria-expanded={open}
            className={ROUND}
          >
            {open ? <X className="size-5.5" /> : <Menu className="size-5.5" />}
          </button>
          {open && (
            <div className="absolute top-14 right-0 w-60 animate-sheet-up rounded-3xl border border-line bg-card p-2 text-ink shadow-xl">
              {account && (
                <MenuItem icon={<UserRound className="size-5" />} onClick={choose(account.onOpen)}>
                  {account.signedIn ? 'Your account' : 'Sign in (optional)'}
                </MenuItem>
              )}
              <MenuItem icon={<CalendarClock className="size-5" />} onClick={choose(onMine)}>
                My jama'ahs
              </MenuItem>
              <MenuItem icon={<Clock className="size-5" />} onClick={choose(onTimes)}>
                Prayer times
              </MenuItem>
              {onNotifications && (
                <MenuItem icon={<Bell className="size-5" />} onClick={choose(onNotifications)}>
                  Notifications
                </MenuItem>
              )}
              <MenuItem icon={theme === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />} onClick={choose(onToggleTheme)}>
                {theme === 'dark' ? 'Light mode' : 'Dark mode'}
              </MenuItem>
              <MenuItem icon={<CircleHelp className="size-5" />} onClick={choose(onHelp)}>
                How it works
              </MenuItem>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

function MenuItem({ icon, onClick, children }: { icon: ReactNode; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex h-12 w-full items-center gap-3 rounded-2xl px-3 text-left text-[0.9375rem] font-medium hover:bg-sand">
      <span className="text-link">{icon}</span>
      {children}
    </button>
  );
}
