"use client";

export function SidebarBackdrop({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <button
      type="button"
      className="scrim"
      aria-label="Close navigation overlay"
      onClick={onClose}
    />
  );
}
