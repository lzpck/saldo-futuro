"use client";

import Link from "next/link";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";

const icon = "material-symbols-outlined";

/**
 * Menu "⋯" da linha (Editar e Excluir). A exclusão abre um diálogo de confirmação, como no template;
 * o formulário que de fato exclui vem em `children`.
 */
export function RowMenu({ label, editHref, skipping, children }: { label: string; editHref: string; skipping: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-label={`Ações para ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-9 w-9 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface max-sm:h-11 max-sm:w-11"
      >
        <span aria-hidden className={icon}>more_horiz</span>
      </button>

      {open && !confirming && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-1 min-w-[190px] rounded-xl bg-surface-container-highest p-1.5 text-on-surface shadow-lg shadow-black/40">
          <Link href={editHref} role="menuitem" className="flex items-center gap-2.5 rounded-lg px-3 py-2 max-sm:min-h-11 text-body-sm font-body-sm transition-colors hover:bg-surface-container">
            <span aria-hidden className={`${icon} text-[18px] text-on-surface-variant`}>edit</span>
            <span>Editar</span>
          </Link>
          <div className="my-1 h-px bg-surface-container-highest" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setConfirming(true);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 max-sm:min-h-11 text-left text-body-sm font-body-sm text-error transition-colors hover:bg-error-container/30"
          >
            <span aria-hidden className={`${icon} text-[18px] text-error`}>delete_forever</span>
            <span>{skipping ? "Pular ocorrência" : "Excluir"}</span>
          </button>
        </div>
      )}

      {confirming && (
        <ConfirmDialog
          label="Confirmar exclusão"
          title={skipping ? "Pular ocorrência" : "Excluir lançamento"}
          subtitle="O saldo previsto será recalculado."
          description={
            skipping
              ? "Só esta ocorrência deixa de valer; as demais continuam. Ela sai do saldo previsto."
              : "Remover este lançamento? Ele sai do saldo previsto."
          }
          onCancel={() => setConfirming(false)}
        >
          {children}
        </ConfirmDialog>
      )}
    </div>
  );
}
