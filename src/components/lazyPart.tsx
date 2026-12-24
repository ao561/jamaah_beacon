import { LoaderCircle, RefreshCw } from 'lucide-react';
import { useEffect, useReducer, useState, type ComponentType } from 'react';

/**
 * A part of the app that's downloaded when it's first shown. Like React.lazy, except that a
 * failed download (weak signal) offers a way to retry instead of crashing the app, and that
 * `preload` can fetch it ahead of time.
 */
export function lazyPart<P extends object>(load: () => Promise<ComponentType<P>>) {
  let Part: ComponentType<P> | null = null;
  let request: Promise<void> | null = null;

  const preload = () =>
    (request ??= load().then(
      (loaded) => {
        Part = loaded;
      },
      (err) => {
        request = null;
        throw err;
      },
    ));

  function LazyPart(props: P) {
    const [, rerender] = useReducer((n: number) => n + 1, 0);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
      if (Part) return;
      let shown = true;
      preload().then(
        () => shown && rerender(),
        () => shown && setFailed(true),
      );
      return () => {
        shown = false;
      };
    }, []);

    return Part ? <Part {...props} /> : <Loading failed={failed} />;
  }

  return Object.assign(LazyPart, { preload });
}

function Loading({ failed }: { failed: boolean }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[1100] flex justify-center px-4" role="status">
      <div className="pointer-events-auto flex max-w-sm items-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm text-slate-700 shadow-lg ring-1 ring-black/5 dark:bg-slate-900 dark:text-slate-300 dark:ring-white/10">
        {failed ? (
          <>
            This part didn't load. Check your signal.
            {/* Browsers remember a failed module, so only a fresh page can fetch it again. */}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400"
            >
              <RefreshCw className="size-3.5" /> Reload
            </button>
          </>
        ) : (
          <>
            <LoaderCircle className="size-4 animate-spin text-emerald-700 dark:text-emerald-400" /> Opening…
          </>
        )}
      </div>
    </div>
  );
}
