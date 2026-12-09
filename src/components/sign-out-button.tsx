export function SignOutButton({ label, onInk = false }: { label: string; onInk?: boolean }) {
  return (
    <form action="/deconnexion" method="post">
      <button
        type="submit"
        className={`text-sm underline-offset-2 hover:underline ${onInk ? "text-white/80 hover:text-white" : "text-neutral-600 hover:text-ink"}`}
      >
        {label}
      </button>
    </form>
  );
}
