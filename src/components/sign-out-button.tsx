export function SignOutButton() {
  return (
    <form action="/deconnexion" method="post">
      <button type="submit" className="text-sm text-neutral-600 underline hover:text-neutral-900">
        Se déconnecter
      </button>
    </form>
  );
}
