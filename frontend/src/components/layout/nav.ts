import type { Role } from "../../types/domain";

export interface NavItem {
  readonly to: string;
  readonly label: string;
  readonly index: string;
  readonly roles: readonly Role[];
  readonly end?: boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", label: "Desk", index: "01", roles: ["owner", "regular"], end: true },
  { to: "/query", label: "Ask", index: "02", roles: ["owner", "regular"] },
  { to: "/history", label: "History", index: "03", roles: ["owner", "regular"] },
  { to: "/connection", label: "Connection", index: "04", roles: ["owner", "regular"] },
  { to: "/workspace", label: "Workspace", index: "05", roles: ["owner", "regular"] },
  { to: "/settings", label: "Settings", index: "06", roles: ["owner", "regular"] },
];
