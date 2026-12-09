export type DisplayEnvironment = "production" | "preview" | "local";

export function displayEnvironment(vercelEnvironment: string | undefined): DisplayEnvironment {
  if (vercelEnvironment === "production" || vercelEnvironment === "preview") return vercelEnvironment;
  return "local";
}
