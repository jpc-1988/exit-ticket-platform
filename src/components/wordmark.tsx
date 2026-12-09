import Link from "next/link";

/**
 * « ET » in a square, then « Exit Ticket ». On the ink header bar the square is
 * white with ink letters; on a white page it is ink with white letters.
 */
export function Wordmark({ href, onInk = false }: { href?: string; onInk?: boolean }) {
  const body = (
    <>
      <span
        aria-hidden
        className={`grid h-6 w-6 shrink-0 place-items-center text-[11px] leading-none font-black tracking-tight ${onInk ? "bg-white text-ink" : "bg-ink text-white"}`}
      >
        ET
      </span>
      <span className="text-[17px] font-extrabold tracking-tight">Exit Ticket</span>
    </>
  );
  const cls = `inline-flex items-center gap-2 ${onInk ? "text-white" : "text-ink"}`;
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <span className={cls}>{body}</span>
  );
}
