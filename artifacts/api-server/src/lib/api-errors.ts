import { m } from "./i18n";

type ValidationError = {
  issues: ReadonlyArray<{
    path: ReadonlyArray<PropertyKey>;
  }>;
};

export function formatValidationError(
  error: ValidationError,
  subject = m("subject.request"),
): string {
  const fields = Array.from(
    new Set(
      error.issues
        .map((issue) => issue.path.map(String).join("."))
        .filter(Boolean),
    ),
  );

  return fields.length > 0
    ? m("validation.invalidFields", { subject, fields: fields.join(", ") })
    : m("validation.invalid", { subject });
}
