export function SignOutButton({ label = "Se déconnecter" }: { label?: string }) {
  return (
    <form action="/deconnexion" method="post">
      <button type="submit" className="text-sm text-neutral-600 underline hover:text-neutral-900">
        {label}
      </button>
    </form>
  );
}
