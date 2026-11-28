// Stroke icons for the overlay (plan §7.8). Decorative: the button around each has the label.
import type { ReactNode } from "react";

function Icon({ children, width = 2 }: { children: ReactNode; width?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const CloseIcon = () => (
  <Icon>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);

export const SendIcon = () => (
  <Icon>
    <path d="M21 3L10 14" />
    <path d="M21 3l-7 18-4-7-7-4 18-7z" />
  </Icon>
);

export const TrashIcon = () => (
  <Icon>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </Icon>
);

export const CheckIcon = () => (
  <Icon width={2.2}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);

export const UnlinkIcon = () => (
  <Icon>
    <path d="M9 15l6-6" />
    <path d="M11 6l1.5-1.5a4 4 0 015.7 5.7L16.6 12M13 18l-1.5 1.5a4 4 0 01-5.7-5.7L7.4 12" />
  </Icon>
);

export const SparkIcon = () => (
  <Icon>
    <path d="M12 3v5M12 16v5M3 12h5M16 12h5M6.3 6.3l2.8 2.8M14.9 14.9l2.8 2.8M17.7 6.3l-2.8 2.8M9.1 14.9l-2.8 2.8" />
  </Icon>
);

export const TerminalIcon = () => (
  <Icon>
    <path d="M4 6l5 6-5 6M12 18h8" />
  </Icon>
);

export const PenIcon = () => (
  <Icon>
    <path d="M4 20h4L19 9l-4-4L4 16v4z" />
  </Icon>
);

/** A keyboard key, e.g. <Kbd>⌘⏎</Kbd>. */
export const Kbd = ({ children }: { children: ReactNode }) => <span className="pek-kbd">{children}</span>;

export const PageIcon = () => (
  <Icon>
    <rect x="4" y="3" width="16" height="18" rx="2" />
    <path d="M8 8h8M8 12h8M8 16h5" />
  </Icon>
);

export const PagePlusIcon = () => (
  <Icon>
    <path d="M13 21H6a2 2 0 01-2-2V5a2 2 0 012-2h12a2 2 0 012 2v7" />
    <path d="M8 8h8M8 12h5M18 15v6M15 18h6" />
  </Icon>
);
