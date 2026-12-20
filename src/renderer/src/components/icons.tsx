// SF Symbols-style line icons, drawn on a 16pt grid with round caps and joins.
// Each takes the current text color.

type IconProps = { size?: number; className?: string }

function Icon({
  size = 16,
  className,
  children
}: IconProps & { children: React.ReactNode }): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      {children}
    </svg>
  )
}

/** sidebar.left */
export const SidebarLeftIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <rect x="1.5" y="2.5" width="13" height="11" rx="2.2" />
    <path d="M6 2.5v11M3.3 5h1M3.3 7h1M3.3 9h1" />
  </Icon>
)

/** sidebar.right */
export const SidebarRightIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <rect x="1.5" y="2.5" width="13" height="11" rx="2.2" />
    <path d="M10 2.5v11M11.7 5h1M11.7 7h1M11.7 9h1" />
  </Icon>
)

/** scope (Now) */
export const NowIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="5.5" />
    <circle cx="8" cy="8" r="2" />
    <path d="M8 1v2M8 13v2M1 8h2M13 8h2" />
  </Icon>
)

/** arrow.counterclockwise (Reset) */
export const ResetIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M3.2 6.2A5.2 5.2 0 1 1 2.8 9" />
    <path d="M2.6 2.8v3.6h3.6" />
  </Icon>
)

/** doc.on.doc (All Entries) */
export const DocsIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M5.5 4.5V3a1.5 1.5 0 0 1 1.5-1.5h4.2L14 4.3V11a1.5 1.5 0 0 1-1.5 1.5H11" />
    <rect x="2" y="4.5" width="9" height="10" rx="1.5" />
    <path d="M4.3 8h4.4M4.3 10.5h4.4" />
  </Icon>
)

/** lightbulb (Thoughts) */
export const LightbulbIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M6 12.2h4M6.5 14.2h3M8 1.6a4.4 4.4 0 0 0-2.6 8c.4.3.6.8.6 1.3v.3h4v-.3c0-.5.2-1 .6-1.3A4.4 4.4 0 0 0 8 1.6Z" />
  </Icon>
)

/** folder */
export const FolderIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M1.8 4.2c0-.8.6-1.4 1.4-1.4h3l1.4 1.6h5.2c.8 0 1.4.6 1.4 1.4v6.4c0 .8-.6 1.4-1.4 1.4H3.2c-.8 0-1.4-.6-1.4-1.4V4.2Z" />
    <path d="M1.8 6.4h12.4" />
  </Icon>
)

/** trash */
export const TrashIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M2.5 4h11M6 4V2.6c0-.3.3-.6.6-.6h2.8c.3 0 .6.3.6.6V4M3.8 4l.7 9.2c.1.7.6 1.3 1.4 1.3h4.2c.8 0 1.3-.6 1.4-1.3l.7-9.2M6.6 6.8v4.8M9.4 6.8v4.8" />
  </Icon>
)

/** plus */
export const PlusIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M8 3v10M3 8h10" />
  </Icon>
)

/** square.and.pencil (New Entry) */
export const ComposeIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M13 8.8v3.7c0 .8-.7 1.5-1.5 1.5h-8c-.8 0-1.5-.7-1.5-1.5v-8C2 3.7 2.7 3 3.5 3h3.7" />
    <path d="M12.3 1.9a1.2 1.2 0 0 1 1.8 1.8L8.4 9.4 6 10l.6-2.4 5.7-5.7Z" />
  </Icon>
)

/** arrow.up.arrow.down (sort) */
export const SortIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M5 13V3M2.6 5.4 5 3l2.4 2.4M11 3v10M8.6 10.6 11 13l2.4-2.4" />
  </Icon>
)

/** textformat (Aa) */
export const TextFormatIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M1.5 12.5 5 3.5l3.5 9M2.8 9.5h4.4" />
    <path d="M14.5 7.2v5.3M14.5 9.8a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0Z" />
  </Icon>
)

/** bookmark (checkpoint) */
export const BookmarkIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M4 2.8c0-.7.6-1.3 1.3-1.3h5.4c.7 0 1.3.6 1.3 1.3v11.4L8 11.3l-4 2.9V2.8Z" />
  </Icon>
)

/** magnifyingglass */
export const SearchIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <circle cx="6.8" cy="6.8" r="4.6" />
    <path d="m10.3 10.3 4 4" />
  </Icon>
)

/** chevron.down */
export const ChevronDownIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
  </Icon>
)

/** link */
export const LinkIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.3-2.3a2.6 2.6 0 0 0-3.7-3.7l-.9.9" />
    <path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.2 9.1a2.6 2.6 0 0 0 3.7 3.7l.9-.9" />
  </Icon>
)

/** chevron.up.chevron.down (a popup button) */
export const ChevronUpDownIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="m5 6 3-3 3 3M5 10l3 3 3-3" />
  </Icon>
)

/** xmark.circle.fill (a search field's clear button) */
export const ClearIcon = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className={className}>
    <circle cx="8" cy="8" r="7" fill="currentColor" />
    <path d="m5.6 5.6 4.8 4.8m0-4.8-4.8 4.8" stroke="rgb(var(--content))" strokeWidth={1.4} strokeLinecap="round" />
  </svg>
)

/** doc.badge.arrow.up (Promote to Entry) */
export const PromoteIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M9.5 1.8H4.3c-.8 0-1.5.7-1.5 1.5v9.4c0 .8.7 1.5 1.5 1.5h7.4c.8 0 1.5-.7 1.5-1.5V5.5L9.5 1.8Z" />
    <path d="M8 12V7M5.8 9.2 8 7l2.2 2.2" />
  </Icon>
)

/** gearshape */
export const GearIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M13.06 6.43 L14.60 6.87 L14.60 9.13 L13.06 9.57 L12.69 10.47 L13.47 11.87 L11.87 13.47 L10.47 12.69 L9.57 13.06 L9.13 14.60 L6.87 14.60 L6.43 13.06 L5.53 12.69 L4.13 13.47 L2.53 11.87 L3.31 10.47 L2.94 9.57 L1.40 9.13 L1.40 6.87 L2.94 6.43 L3.31 5.53 L2.53 4.13 L4.13 2.53 L5.53 3.31 L6.43 2.94 L6.87 1.40 L9.13 1.40 L9.57 2.94 L10.47 3.31 L11.87 2.53 L13.47 4.13 L12.69 5.53Z" />
    <circle cx="8" cy="8" r="2.2" />
  </Icon>
)

/** arrow.up.left.and.arrow.down.right */
export const EnterFocusIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M2.5 6.5v-4h4M2.5 2.5l4.5 4.5M13.5 9.5v4h-4M13.5 13.5 9 9" />
  </Icon>
)

/** arrow.down.right.and.arrow.up.left */
export const ExitFocusIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="M7 3v4H3M7 7 2.5 2.5M9 13V9h4M9 9l4.5 4.5" />
  </Icon>
)

/** chevron.left */
export const ChevronLeftIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="m10 3.5-4.5 4.5 4.5 4.5" />
  </Icon>
)

/** chevron.right */
export const ChevronRightIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="m6 3.5 4.5 4.5-4.5 4.5" />
  </Icon>
)

/** xmark */
export const CloseIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <path d="m4 4 8 8M12 4l-8 8" />
  </Icon>
)

/** play.fill */
export const PlayIcon = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden className={className}>
    <path d="M5 3.2v9.6c0 .5.5.8.9.5l7.4-4.8a.6.6 0 0 0 0-1L5.9 2.7c-.4-.3-.9 0-.9.5Z" />
  </svg>
)

/** photo */
export const PhotoIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
    <circle cx="5.5" cy="6" r="1.2" />
    <path d="m1.8 12 3.7-3.5 2.5 2.3 2.5-2.8 3.7 4" />
  </Icon>
)

/** video */
export const VideoIcon = (p: IconProps): JSX.Element => (
  <Icon {...p}>
    <rect x="1.5" y="4" width="9" height="8" rx="2" />
    <path d="m10.5 7.2 4-2.2v6l-4-2.2" />
  </Icon>
)
