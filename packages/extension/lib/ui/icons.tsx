// Pek's stroke icons (plan §7.8, #26), for the overlay, the capture UI, the library and the settings page.
// Decorative: the control around each has the label.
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

/** «Fanget her» on another site (#30): what this tab saved, stacked. */
export const StackIcon = () => (
  <Icon>
    <path d="M12 3l9 5-9 5-9-5 9-5z" />
    <path d="M3 13l9 5 9-5" />
  </Icon>
);

/** The pin list on the rail (#30): rows with a dot. */
export const PinsIcon = () => (
  <Icon>
    <circle cx="5.5" cy="7" r="1.6" />
    <circle cx="5.5" cy="12" r="1.6" />
    <circle cx="5.5" cy="17" r="1.6" />
    <path d="M10 7h9M10 12h9M10 17h6" />
  </Icon>
);

/** Pek-modus (plan §7.12): a pointer, for «pek uten tast». */
export const PointerIcon = () => (
  <Icon>
    <path d="M5 3l13 6.5-5.5 1.8L10.7 17 5 3z" />
    <path d="M13 12l5 5" />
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

export const LibraryIcon = () => (
  <Icon>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
  </Icon>
);

export const GripIcon = () => (
  <Icon>
    <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" />
  </Icon>
);

export const MinimizeIcon = () => (
  <Icon>
    <path d="M6 12h12" />
  </Icon>
);

export const PinIcon = () => (
  <Icon>
    <path d="M12 17v5M8 3h8l-1 6 3 3H6l3-3-1-6z" />
  </Icon>
);

export const SearchIcon = () => (
  <Icon>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M20 20l-4.2-4.2" />
  </Icon>
);

export const GearIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
  </Icon>
);

export const PlusIcon = () => (
  <Icon width={2.2}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);

/** Opens somewhere else (a page in a new tab). */
export const ExternalIcon = () => (
  <Icon>
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
  </Icon>
);

/** The daemon cannot be reached: a plug pulled out. */
export const OfflineIcon = () => (
  <Icon>
    <path d="M9 3v4M15 3v4M6 7h12v3a6 6 0 01-6 6 6 6 0 01-6-6V7zM12 16v5" />
    <path d="M3 3l18 18" />
  </Icon>
);

/** The daemon: a plug. */
export const PlugIcon = () => (
  <Icon>
    <path d="M9 3v4M15 3v4M6 7h12v3a6 6 0 01-6 6 6 6 0 01-6-6V7zM12 16v5" />
  </Icon>
);

export const CameraIcon = () => (
  <Icon>
    <path d="M4 8a2 2 0 012-2h1.5l1.5-2h6l1.5 2H18a2 2 0 012 2v9a2 2 0 01-2 2H6a2 2 0 01-2-2V8z" />
    <circle cx="12" cy="12.5" r="3.5" />
  </Icon>
);

/** The look: half light, half dark. */
export const LookIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 4a8 8 0 010 16z" fill="currentColor" stroke="none" />
  </Icon>
);

export const KeyboardIcon = () => (
  <Icon>
    <rect x="3" y="6" width="18" height="12" rx="2" />
    <path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" />
  </Icon>
);

export const ChevronIcon = () => (
  <Icon>
    <path d="M9 6l6 6-6 6" />
  </Icon>
);
