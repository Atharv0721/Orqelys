export function OrqelysLogo({ size = 28, className = "" }) {
  return (
    <img
      src="/orqelys-logo.png"
      alt="Orqelys"
      width={size}
      height={size}
      className={`object-contain select-none shrink-0 ${className}`}
      style={{ width: size, height: size }}
      draggable={false}
    />
  );
}

export function OrqelysWordmark({ size = 28, showTagline = false }) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <OrqelysLogo size={size} />
      <div className="flex flex-col min-w-0 leading-none">
        <span className="text-[17px] font-semibold tracking-tight text-[var(--orq-text)] lowercase">
          orqelys
        </span>
        {showTagline && (
          <span className="text-[10px] font-medium tracking-wide text-[var(--orq-text-muted)] mt-0.5">
            Think. Connect. Execute.
          </span>
        )}
      </div>
    </div>
  );
}
