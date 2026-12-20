interface GoogleButtonProps {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

/**
 * Secondary federated authentication button matching Stitch Google OAuth styling.
 */
export function GoogleButton({
  label,
  onClick,
  disabled = false,
}: GoogleButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="w-full h-11 lg:h-10 rounded-base bg-surface border border-border text-on-surface font-label text-label-lg hover:bg-surface-subtle hover:border-border-strong disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-sm transition-colors duration-state-change ease-state-change focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
        />
        <path
          fill="#FBBC05"
          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
        />
        <path
          fill="#EA4335"
          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
        />
      </svg>
      <span>{label}</span>
    </button>
  );
}
