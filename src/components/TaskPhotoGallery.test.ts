import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TaskPhotoGallery } from "./TaskPhotoGallery";

describe("TaskPhotoGallery", () => {
  it("shows completion photos even when a task has no reference image", () => {
    const markup = renderToStaticMarkup(
      createElement(TaskPhotoGallery, {
        title: "Inspect cabinet",
        referencePhotoUrl: null,
        completionPhotoUrls: [
          "https://storage.example/photo-1",
          "https://storage.example/photo-2",
        ],
        referenceLabel: "Task image",
        completionLabel: "Completion photos",
      }),
    );

    expect(markup).toContain("Completion photos");
    expect(markup).toContain('src="https://storage.example/photo-1"');
    expect(markup).toContain('src="https://storage.example/photo-2"');
    expect(markup).not.toContain("Task image");
  });
});
