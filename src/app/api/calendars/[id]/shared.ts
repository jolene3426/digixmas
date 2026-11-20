/** Media kinds the studio may upload. */
export type UploadKind = "photo" | "audio";

export function isUploadKind(value: unknown): value is UploadKind {
  return value === "photo" || value === "audio";
}
