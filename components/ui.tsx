"use client";

import { useFormStatus } from "react-dom";

/** Botao de submit que desabilita sozinho enquanto a server action roda. */
export function SubmitButton({
  children,
  className = "",
  confirmar,
}: {
  children: React.ReactNode;
  className?: string;
  confirmar?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      onClick={(event) => {
        if (confirmar && !window.confirm(confirmar)) event.preventDefault();
      }}
      className={`disabled:opacity-50 ${className}`}
    >
      {pending ? "..." : children}
    </button>
  );
}
