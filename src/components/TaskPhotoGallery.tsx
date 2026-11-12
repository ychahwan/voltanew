type TaskPhotoGalleryProps = {
  title: string;
  referencePhotoUrl: string | null;
  completionPhotoUrls: string[];
  referenceLabel: string;
  completionLabel: string;
};

/** Displays the original task photo separately from proof photos added on completion. */
export function TaskPhotoGallery({
  title,
  referencePhotoUrl,
  completionPhotoUrls,
  referenceLabel,
  completionLabel,
}: TaskPhotoGalleryProps) {
  return (
    <div className="space-y-3">
      {referencePhotoUrl && (
        <section aria-label={referenceLabel} className="space-y-1.5">
          <h3 className="text-sm font-medium">{referenceLabel}</h3>
          <a href={referencePhotoUrl} target="_blank" rel="noreferrer">
            <img
              src={referencePhotoUrl}
              alt={title}
              loading="lazy"
              className="max-h-64 w-full rounded-lg border object-contain"
            />
          </a>
        </section>
      )}
      {completionPhotoUrls.length > 0 && (
        <section aria-label={completionLabel} className="space-y-1.5">
          <h3 className="text-sm font-medium">{completionLabel}</h3>
          <div className="grid grid-cols-2 gap-2">
            {completionPhotoUrls.map((url, index) => (
              <a
                key={`${url}-${index}`}
                href={url}
                target="_blank"
                rel="noreferrer"
                aria-label={`${completionLabel} ${index + 1}`}
              >
                <img
                  src={url}
                  alt={`${title} ${completionLabel.toLowerCase()} ${index + 1}`}
                  loading="lazy"
                  className="max-h-48 w-full rounded-lg border object-contain"
                />
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
