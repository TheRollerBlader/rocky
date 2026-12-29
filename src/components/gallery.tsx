import { MEDIA } from "@/lib/media";

export function Gallery() {
  if (MEDIA.length === 0) return null;
  return (
    <section className="band" id="gallery" aria-labelledby="gallery-title">
      <h2 id="gallery-title">Video and photos</h2>
      <div className="gallery-grid">
        {MEDIA.map((item) => (
          <figure key={item.src}>
            {item.type === "video" ? (
              <video src={item.src} poster={item.poster} controls playsInline preload="metadata" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.src} alt={item.caption} loading="lazy" />
            )}
            <figcaption>{item.caption}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
