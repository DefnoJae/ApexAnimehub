import React from "react";
import { Bell, BellRing } from "lucide-react";

export function ReminderBellButton({
  active,
  label,
  className,
  onClick,
  stopPropagation = true,
}: {
  active: boolean;
  label: string;
  className?: string;
  onClick: () => void;
  stopPropagation?: boolean;
}) {
  const Icon = active ? BellRing : Bell;
  return (
    <button
      type="button"
      className={"calendar-reminder-bell" + (active ? " is-active" : "") + (className ? ` ${className}` : "")}
      aria-pressed={active}
      aria-label={label}
      title={active ? "Reminder on" : "Set reminder"}
      onClick={(event) => {
        if (stopPropagation) event.stopPropagation();
        onClick();
      }}
      onKeyDown={(event) => {
        if (stopPropagation) event.stopPropagation();
      }}
    >
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}
