export type RuntimeErrorPresentation = {
  message: string;
  stack: string;
};

const PRODUCTION_ERROR_MESSAGE =
  "The app hit an unexpected problem. Reload the page and try again.";

/** Keep diagnostic details local to development builds. */
export function runtimeErrorPresentation(
  error: Error,
  isDevelopment: boolean,
): RuntimeErrorPresentation {
  if (!isDevelopment) {
    return { message: PRODUCTION_ERROR_MESSAGE, stack: "" };
  }

  return {
    message: error.message || "Unknown runtime error",
    stack: error.stack || "",
  };
}
