/**
 * Build and launch media. Put files in public/media and list them here.
 * The media section stays hidden while this list is empty.
 */
export type MediaItem = { type: "photo" | "video"; src: string; caption: string; poster?: string };

export const MEDIA: MediaItem[] = [
  { type: "video", src: "/media/rocky.mp4", poster: "/media/rocky.jpg", caption: "Video: the design and how it flies." },
];
