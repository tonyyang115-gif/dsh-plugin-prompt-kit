import React from "react";

const ICON_PATHS: Record<string, string> = {
  library: "M4 4v16M8 4v16M12 8v12M15 5l5 14",
  spark: "M9.4 4.5c.6 5.4 2.5 7.2 7.6 7.9-5.1.7-7 2.6-7.6 7.8-.7-5.2-2.5-7.1-7.4-7.8 4.9-.7 6.7-2.5 7.4-7.9ZM18 2v6M15 5h6M19.5 16v5M17 18.5h5",
  search: "M20.5 20.5 16 16M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z",
  close: "M6 6l12 12M6 18 18 6",
  plus: "M5 12h14M12 5v14",
  down: "m6 9 6 6 6-6",
  left: "m15 6-6 6 6 6",
  check: "m4 12 5 5L20 6",
  copy: "M9 9h11v12H9zM15 6V3H4v12h2",
  star: "m12 2 3 6.4 7 1-5 4.9 1.2 7L12 18l-6.2 3.3 1.2-7-5-4.9 7-1Z",
  pen: "m4 4 12 3 4.5 9.5L16 21l-9.5-4.5L4 4ZM4 4l7 7M14 20l6-6",
  movie: "M3 6l17-3 1 5-17 3zM4 11v9h17V10M9 5l3 4M15 4l3 4",
  chart: "M4 3v17h17M8 15l4-5 3 2 5-7M16 5h4v4",
  code: "m7 7-5 5 5 5M17 7l5 5-5 5M14 4l-4 16",
  translate: "M2 5h12M8 2v3M4 9q3 5 8 7M12 5Q10 14 3 17M12 21l5-12 5 12M14 17h6",
  book: "M4 3h14a2 2 0 0 1 2 2v15H6a2 2 0 0 1-2-2V3ZM4 17h16M8 3v14M12 8h4",
  list: "M9 5h11M9 12h11M9 19h11M3.5 4.5l1 1 1.6-2M3.5 11.5l1 1 1.6-2M3.5 18.5l1 1 1.6-2",
  file: "M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2",
  edit: "m3 21 1-5L16.5 3.5a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20zM14 6l4 4",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5M12 7.5v.2",
  more: "M5 12h.2M12 12h.2M19 12h.2",
  trash: "M4 6h16M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7M14 10v7",
  history: "M3 4v6h6M4 10a8.5 8.5 0 1 1 1.6 7M12 7v5l4 2",
  redo: "M20 9a8.5 8.5 0 1 0 0 6M20 3v6h-6",
  stop: "M6 6h12v12H6z",
  loader: "M21 12a9 9 0 1 1-9-9",
  bot: "M3 10a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3ZM12 7V3M10 3h4M8 12v3M16 12v3",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z",
  download: "M12 4v11M7 10l5 5 5-5M4 17v3h16v-3",
  upload: "M12 15V4M7 9l5-5 5 5M4 17v3h16v-3",
};

export function Icon({
  name,
  filled = false,
  className,
}: {
  name: string;
  filled?: boolean;
  className?: string;
}) {
  const path = ICON_PATHS[name] ?? ICON_PATHS.file;
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={name === "more" ? 3 : 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.cssText = "position:fixed;left:-10000px;top:0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
