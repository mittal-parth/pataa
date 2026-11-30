/** Native option picker shared by dashboard forms and the map style switcher. */
import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";

/** Keeps the device's option menu and reserves space for a consistently inset chevron. */
export function Select(props: ComponentProps<"select">) {
  return <span className="select-control">
    <select {...props} />
    <ChevronDown size={16} aria-hidden="true" />
  </span>;
}
