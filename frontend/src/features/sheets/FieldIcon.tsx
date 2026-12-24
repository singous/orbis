import {
  AlignLeft,
  Calendar,
  CalendarClock,
  CalendarPlus,
  ChartNoAxesColumn,
  CircleCheck,
  Hash,
  Image,
  Link,
  ListChecks,
  Mail,
  Paperclip,
  Phone,
  SquareCheck,
  Star,
  User,
  UserPen,
  UserPlus,
} from "@orbis/ui/icons";
import type { Kind } from "./model";
const icons = {
  text: AlignLeft,
  number: Hash,
  select: CircleCheck,
  multi_select: ListChecks,
  datetime: Calendar,
  person: User,
  image: Image,
  attachment: Paperclip,
  checkbox: SquareCheck,
  url: Link,
  email: Mail,
  phone: Phone,
  rating: Star,
  progress: ChartNoAxesColumn,
  created_by: UserPlus,
  created_at: CalendarPlus,
  updated_by: UserPen,
  updated_at: CalendarClock,
};
export function FieldIcon({ kind, size = 14 }: { kind: Kind; size?: number }) {
  const Icon = icons[kind];
  return <Icon size={size} aria-hidden="true" />;
}

// Solid silhouettes use cutouts for the details that must remain legible at 16px.
const solidPaths = {
  number: "M6 1h2.4l-.8 4H13l.8-4h2.4l-.8 4H19v2.4h-4l-1 5h3.8v2.4h-4.2l-.8 4.2h-2.4l.8-4.2H5.8L5 19H2.6l.8-4.2H1v-2.4h2.9l1-5H2V5h3.2zM7 7.4l-1 5h5.6l1-5z",
  attachment: "M15.8 8.8 8 16.6a3.4 3.4 0 1 1-4.8-4.8l8.5-8.5a2.3 2.3 0 1 1 3.2 3.2l-7.6 7.6a1.1 1.1 0 1 1-1.6-1.6l6.7-6.7 1.35 1.35-5.1 5.1-1.1-1.1 5.9-5.9-1.4-1.4-7.6 7.6a3 3 0 0 0 4.2 4.2l7.7-7.7a4.3 4.3 0 1 0-6.1-6.1l-8.5 8.5a5.4 5.4 0 1 0 7.6 7.6l7.8-7.8z",
  url: "M7 6l3.3-3.3a5 5 0 0 1 7 7L14 13l-1.7-1.7 3.3-3.3a2.6 2.6 0 1 0-3.6-3.6L8.7 7.7zM6 7l1.7 1.7L4.4 12A2.6 2.6 0 1 0 8 15.6l3.3-3.3L13 14l-3.3 3.3a5 5 0 0 1-7-7zM6 12.3 12.3 6 14 7.7 7.7 14z",
  created_at: "M4 3h1V1h2v2h6V1h2v2h1q2 0 2 2v5h-6v3H9v5H4q-2 0-2-2V5q0-2 2-2M4 6h12v1.6H4zM14 11h2v3h3v2h-3v3h-2v-3h-3v-2h3z",
  updated_at: "M4 3h1V1h2v2h6V1h2v2h1q2 0 2 2v5a6 6 0 0 0-8 8H4q-2 0-2-2V5q0-2 2-2M4 6h12v1.6H4zM15 10.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 1 0 0-9M14 12h1.4v2.6l2 1.2-.7 1.2-2.7-1.6z",
  created_by: "M8 1a4 4 0 1 0 0 8 4 4 0 1 0 0-8M1 18v-2q0-5 7-5h3v7zM15 8h2v3h3v2h-3v3h-2v-3h-3v-2h3z",
  updated_by: "M8 1a4 4 0 1 0 0 8 4 4 0 1 0 0-8M1 18v-2q0-5 7-5h4l-3 3-1 4zM10 18l.5-3 6.2-6.2 2.5 2.5-6.2 6.2z",
  person: "M10 1.5a4 4 0 1 1 0 8 4 4 0 1 1 0-8M2.5 17.5c0-4.5 3.1-6.5 7.5-6.5s7.5 2 7.5 6.5q0 1-1 1h-13q-1 0-1-1",
  text: "M2 3h16v2.5H2zM2 8.75h10v2.5H2zM2 14.5h14V17H2z",
  progress: "M2 10h3.5v8H2zM8.25 2h3.5v16h-3.5zM14.5 6H18v12h-3.5z",
  datetime: "M5 1h2v2h6V1h2v2h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h1zM4 7h12V5.5H4zm2 3h3v3H6z",
  select: "M10 1a9 9 0 1 0 0 18 9 9 0 1 0 0-18M5 10l1.4-1.4L9 11.2l4.7-4.7 1.4 1.4L9 14z",
  checkbox: "M4 2h12q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V4q0-2 2-2M5 10l1.4-1.4L9 11.2l4.7-4.7 1.4 1.4L9 14z",
  multi_select: "M1 5l1.2-1.2 1.5 1.5L7 2l1.2 1.2L3.7 7.7zM10 4h9v2.5h-9zM1 14l1.2-1.2 1.5 1.5L7 11l1.2 1.2-4.5 4.5zM10 13h9v2.5h-9z",
  email: "M3 3h14q2 0 2 2v10q0 2-2 2H3q-2 0-2-2V5q0-2 2-2M3 5v2l7 4.8L17 7V5l-7 4.8z",
  image: "M4 2h12q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V4q0-2 2-2M6.5 5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3M4 15l4-4 2 2 3.5-4 2.5 3v3z",
  rating: "m10 1 2.85 5.7L19 7.6 14.5 12l1.05 6.3L10 15.4l-5.55 2.9L5.5 12 1 7.6l6.15-.9z",
  phone: "M3 2h3.2L8 6.5 6 8.6c1 2.3 3.1 4.4 5.4 5.4l2.1-2 4.5 1.8V17c0 1.2-1 2-2 2C8 18 2 12 1 4c0-1 .8-2 2-2",
  grid: "M4 2h12q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V4q0-2 2-2M4 6h12v1.6H8V16H6.4V7.6H4z",
  kanban: "M4 2h12q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V4q0-2 2-2M5 5h2v7H5zm4 0h2v10H9zm4 0h2v5h-2z",
  form: "M4 1h8l5 5v11q0 2-2 2H4q-1 0-1-1V2q0-1 1-1M6 9h8v2H6zm0 4h6v2H6z",
};

export function SolidIcon({ kind }: { kind: Kind | "grid" | "kanban" | "form" }) {
  return <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="currentColor">
    <path d={solidPaths[kind]} fillRule="evenodd" />
  </svg>;
}
