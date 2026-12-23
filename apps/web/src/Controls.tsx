export function ButtonIcon({
  label,
  onClick,
  children,
  disabled = false,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  )
}
export function Status({
  children,
  tone = 'mint',
}: {
  children: React.ReactNode
  tone?: 'mint' | 'amber' | 'cyan' | 'danger'
}) {
  return (
    <span className={'status ' + tone}>
      <i />
      {children}
    </span>
  )
}
