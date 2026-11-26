import { useId } from "react";
import type { ComponentProps, ReactNode } from "react";
export function Field({
  label,
  error,
  rightSlot,
  className,
  ...props
}: ComponentProps<"input"> & {
  label: string;
  error?: string;
  rightSlot?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {rightSlot ? (
        <div className="field-control">
          <input
            id={id}
            className={className ? `${className} has-right-slot` : "has-right-slot"}
            aria-invalid={!!error}
            aria-describedby={error ? id + "-error" : undefined}
            {...props}
          />
          {rightSlot}
        </div>
      ) : (
        <input
          id={id}
          className={className}
          aria-invalid={!!error}
          aria-describedby={error ? id + "-error" : undefined}
          {...props}
        />
      )}
      {error && (
        <small id={id + "-error"} role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
